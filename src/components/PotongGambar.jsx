import { useEffect, useMemo, useRef, useState } from "react";

// Pemotong gambar banner (rasio tetap 16:7 = 1600 x 700 piksel), tanpa library tambahan.
//  - Geser gambar dengan jari/mouse untuk menentukan bagian yang masuk kotak.
//  - Slider memperbesar/memperkecil. Kalau diperkecil sampai seluruh gambar muat, sisa kotak diisi warna latar
//    (default hitam, bisa diganti) — cocok untuk logo yang tidak mau terpotong.
// Hasil: File JPG 1600 x 700 lewat onSelesai(file). onBatal() menutup tanpa menyimpan.
const LEBAR_HASIL = 1600;
const TINGGI_HASIL = 700;
const RASIO = LEBAR_HASIL / TINGGI_HASIL;
const MAKS_PERBESAR = 4; // kali dari ukuran "isi penuh kotak"

export default function PotongGambar({ file, onSelesai, onBatal }) {
  const bungkus = useRef(null);
  const geser = useRef(null);
  const [img, setImg] = useState(null);
  const [lebar, setLebar] = useState(480); // lebar kotak di layar
  const [skala, setSkala] = useState(1); // piksel layar per piksel asli
  const [pusat, setPusat] = useState({ x: 0, y: 0 }); // titik tengah gambar di dalam kotak
  const [warna, setWarna] = useState("#000000");
  const [galat, setGalat] = useState("");
  const tinggi = lebar / RASIO;

  // Muat gambar dari file.
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => setImg(i);
    i.onerror = () => setGalat("Gambar tidak bisa dibuka. Coba file lain (JPG atau PNG).");
    i.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Ikuti lebar jendela.
  useEffect(() => {
    const ukur = () => setLebar(Math.max(240, Math.min(640, (bungkus.current?.clientWidth || 480))));
    ukur();
    window.addEventListener("resize", ukur);
    return () => window.removeEventListener("resize", ukur);
  }, []);

  const batas = useMemo(() => {
    if (!img) return null;
    const isi = Math.max(lebar / img.width, tinggi / img.height); // gambar menutup penuh kotak
    const muat = Math.min(lebar / img.width, tinggi / img.height); // seluruh gambar kelihatan
    return { isi, muat, maks: isi * MAKS_PERBESAR };
  }, [img, lebar, tinggi]);

  // Posisi awal: seluruh kotak terisi gambar, di tengah.
  useEffect(() => {
    if (!batas) return;
    setSkala(batas.isi);
    setPusat({ x: lebar / 2, y: tinggi / 2 });
  }, [batas?.isi]); // eslint-disable-line react-hooks/exhaustive-deps

  // Jaga gambar tidak lepas dari kotak: kalau lebih besar dari kotak harus tetap menutup, kalau lebih kecil harus di dalam.
  const jaga = (p, s) => {
    if (!img) return p;
    const w = img.width * s, h = img.height * s;
    const klem = (v, ukuran, kotak) => (ukuran >= kotak ? Math.min(ukuran / 2, Math.max(kotak - ukuran / 2, v)) : Math.min(kotak - ukuran / 2, Math.max(ukuran / 2, v)));
    return { x: klem(p.x, w, lebar), y: klem(p.y, h, tinggi) };
  };

  const ubahSkala = (s) => {
    setSkala(s);
    setPusat((p) => jaga(p, s));
  };

  const mulaiGeser = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    geser.current = { x: e.clientX, y: e.clientY, p: pusat };
  };
  const gerak = (e) => {
    if (!geser.current) return;
    setPusat(jaga({ x: geser.current.p.x + (e.clientX - geser.current.x), y: geser.current.p.y + (e.clientY - geser.current.y) }, skala));
  };
  const lepas = () => { geser.current = null; };

  const simpan = () => {
    if (!img) return;
    const r = LEBAR_HASIL / lebar;
    const c = document.createElement("canvas");
    c.width = LEBAR_HASIL;
    c.height = TINGGI_HASIL;
    const g = c.getContext("2d");
    g.fillStyle = warna;
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, (pusat.x - (img.width * skala) / 2) * r, (pusat.y - (img.height * skala) / 2) * r, img.width * skala * r, img.height * skala * r);
    c.toBlob((b) => {
      if (!b) { setGalat("Gagal memotong gambar. Coba lagi."); return; }
      onSelesai(new File([b], `banner-${Date.now()}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.9);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3">
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 text-white p-4 space-y-3 max-h-full overflow-y-auto">
        <div className="font-bold">Atur potongan banner</div>
        <p className="text-xs text-slate-300">Geser gambar untuk memilih bagian yang tampil di dalam kotak. Hasilnya berukuran 1600 x 700 piksel, sama dengan yang dilihat pembeli.</p>
        <div ref={bungkus} className="w-full flex justify-center">
          <div
            className="relative overflow-hidden rounded-lg border-2 border-amber-400 touch-none cursor-grab active:cursor-grabbing select-none"
            style={{ width: lebar, height: tinggi, background: warna }}
            onPointerDown={mulaiGeser}
            onPointerMove={gerak}
            onPointerUp={lepas}
            onPointerCancel={lepas}
          >
            {img && (
              <img
                src={img.src}
                alt="Gambar banner"
                draggable={false}
                className="absolute max-w-none pointer-events-none"
                style={{ width: img.width * skala, height: img.height * skala, left: pusat.x - (img.width * skala) / 2, top: pusat.y - (img.height * skala) / 2 }}
              />
            )}
            {!img && !galat && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">Memuat gambar…</div>}
          </div>
        </div>
        {galat && <p className="text-sm text-red-400">{galat}</p>}
        {batas && (
          <div className="space-y-2">
            <label className="flex items-center gap-3 text-sm">
              <span className="w-14 shrink-0">Ukuran</span>
              <input type="range" className="flex-1" min={batas.muat} max={batas.maks} step={(batas.maks - batas.muat) / 200 || 0.001} value={skala} onChange={(e) => ubahSkala(Number(e.target.value))} />
            </label>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button type="button" onClick={() => { ubahSkala(batas.muat); setPusat({ x: lebar / 2, y: tinggi / 2 }); }} className="rounded-lg border border-slate-500 px-3 py-1.5">Muat utuh</button>
              <button type="button" onClick={() => { ubahSkala(batas.isi); setPusat({ x: lebar / 2, y: tinggi / 2 }); }} className="rounded-lg border border-slate-500 px-3 py-1.5">Penuhi kotak</button>
              <label className="flex items-center gap-2 ml-auto">Warna latar
                <input type="color" value={warna} onChange={(e) => setWarna(e.target.value)} className="h-8 w-10 rounded border border-slate-500 bg-transparent" />
              </label>
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onBatal} className="rounded-lg border border-slate-500 px-4 py-2">Batal</button>
          <button type="button" onClick={simpan} disabled={!img} className="rounded-lg bg-blue-600 text-white px-4 py-2 disabled:opacity-60">Pakai gambar ini</button>
        </div>
      </div>
    </div>
  );
}

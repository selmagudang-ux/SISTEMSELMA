import { useEffect, useState } from "react";
import { entitasBacaSaatIni, kompresFotoProduk, sbUploadFoto } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";

const KOLOM = "w-full rounded-lg border border-slate-500 bg-transparent px-2 py-1.5";
const MAKS_BANNER = 5;
const MAKS_SPESIAL = 10;
const MAKS_REKOM = 12;
const MAKS_PROMO = 10;
const idBaru = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const MEDSOS = [["instagram", "Instagram"], ["tiktok", "TikTok"], ["facebook", "Facebook"], ["shopee", "Shopee"]];

// Daftar SKU yang tampil di web jualan PT ini (aktif, ada stok, harga ecer terisi) — sama dengan syarat di pages/Toko.jsx.
async function ambilKatalog(ent) {
  const hasil = [];
  for (let off = 0; off < 50000; off += 1000) {
    const rows = await panggil(`sku_master?select=sku,nama,ecer,nonaktif,sku_stok!inner(stok)&sku_stok.entitas=eq.${encodeURIComponent(ent)}&sku_stok.stok=gt.0&order=sku&limit=1000&offset=${off}`);
    hasil.push(...rows);
    if (rows.length < 1000) break;
  }
  return hasil.filter((r) => !r.nonaktif && Number(r.ecer) > 0);
}

function PilihSku({ judul, petunjuk, nilai, setNilai, katalog, maks }) {
  const [q, setQ] = useState("");
  const nama = (sku) => katalog.find((k) => k.sku === sku)?.nama || "";
  const kata = q.trim().toLowerCase();
  const hasil = kata.length < 2 ? [] : katalog.filter((k) => !nilai.includes(k.sku) && `${k.sku} ${k.nama || ""}`.toLowerCase().includes(kata)).slice(0, 12);
  return (
    <div className="space-y-2">
      <div className="font-semibold">{judul} <span className="font-normal">({nilai.length}/{maks})</span></div>
      {petunjuk && <p className="text-xs">{petunjuk}</p>}
      {nilai.length > 0 && (
        <ul className="space-y-1">
          {nilai.map((sku) => (
            <li key={sku} className="flex items-center justify-between gap-2 rounded-lg border border-slate-500/40 px-2 py-1">
              <span className="min-w-0 break-words">{sku}{nama(sku) && <span className="text-xs"> · {nama(sku)}</span>}{!katalog.some((k) => k.sku === sku) && <span className="text-xs text-amber-500"> · stok habis, tidak tampil di web</span>}</span>
              <button type="button" onClick={() => setNilai(nilai.filter((x) => x !== sku))} className="shrink-0 text-red-500">Hapus</button>
            </li>
          ))}
        </ul>
      )}
      {nilai.length < maks && (
        <>
          <input value={q} onChange={(e) => setQ(e.target.value)} className={KOLOM} placeholder="Ketik kode SKU atau nama untuk mencari" />
          {hasil.map((k) => (
            <button key={k.sku} type="button" onClick={() => { setNilai([...nilai, k.sku]); setQ(""); }} className="block w-full text-left rounded-lg border border-slate-500/40 px-2 py-1">+ {k.sku}{k.nama && <span className="text-xs"> · {k.nama}</span>}</button>
          ))}
          {kata.length >= 2 && hasil.length === 0 && <p className="text-xs">Tidak ada SKU yang cocok (hanya SKU aktif dengan stok yang bisa dipilih).</p>}
        </>
      )}
    </div>
  );
}

// Tampilan Beranda web jualan publik: banner, Produk Spesial, Produk Rekomendasi, dan info toko.
export default function PengaturanTampilanWeb({ showToast }) {
  const ent = entitasBacaSaatIni() || "OPS";
  const [f, setF] = useState(null);
  const [katalog, setKatalog] = useState([]);
  const [galat, setGalat] = useState("");
  const [proses, setProses] = useState(false);

  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const [[row], kat] = await Promise.all([
          panggil(`toko_pembayaran?entitas=eq.${encodeURIComponent(ent)}&select=banner,spesial,rekomendasi,alamat,jam,medsos,tentang,promo`),
          ambilKatalog(ent),
        ]);
        if (batal) return;
        const arr = (v) => (Array.isArray(v) ? v : []);
        setKatalog(kat);
        setF({
          banner: arr(row?.banner), spesial: arr(row?.spesial), rekomendasi: arr(row?.rekomendasi),
          promo: arr(row?.promo).map((p) => ({ id: p.id || idBaru(), judul: p.judul || "", isi: p.isi || "", gambar: p.gambar || "", mulai: p.mulai || "", selesai: p.selesai || "" })),
          alamat: row?.alamat || "", jam: row?.jam || "", tentang: row?.tentang || "",
          medsos: { instagram: "", tiktok: "", facebook: "", shopee: "", ...(row?.medsos || {}) },
        });
      } catch (e) { if (!batal) setGalat(e.message); }
    })();
    return () => { batal = true; };
  }, [ent]);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const tambahBanner = async (e) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    setProses(true);
    try {
      const kecil = await kompresFotoProduk(file, { maxDim: 1600, quality: 0.8 });
      const url = await sbUploadFoto(kecil, `banner-web-${Date.now()}.jpg`);
      setF((x) => ({ ...x, banner: [...x.banner, url] }));
    } catch (er) { showToast?.(er.message, "err"); } finally { setProses(false); }
  };

  const ubahPromo = (id, tambah) => setF((x) => ({ ...x, promo: x.promo.map((p) => (p.id === id ? { ...p, ...tambah } : p)) }));
  const gambarPromo = async (id, e) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    setProses(true);
    try {
      const kecil = await kompresFotoProduk(file, { maxDim: 1400, quality: 0.8 });
      ubahPromo(id, { gambar: await sbUploadFoto(kecil, `promo-web-${Date.now()}.jpg`) });
    } catch (er) { showToast?.(er.message, "err"); } finally { setProses(false); }
  };

  const simpan = async () => {
    if (f.promo.some((p) => !p.judul.trim())) return showToast?.("Isi judul promo, atau hapus promo yang kosong.", "err");
    if (f.promo.some((p) => p.mulai && p.selesai && p.selesai < p.mulai)) return showToast?.("Tanggal selesai promo tidak boleh sebelum tanggal mulai.", "err");
    setProses(true);
    const medsos = Object.fromEntries(Object.entries(f.medsos).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    const data = {
      banner: f.banner, spesial: f.spesial, rekomendasi: f.rekomendasi,
      promo: f.promo.map((p) => ({ id: p.id, judul: p.judul.trim(), isi: p.isi.trim(), gambar: p.gambar || "", mulai: p.mulai || "", selesai: p.selesai || "" })),
      alamat: f.alamat.trim() || null, jam: f.jam.trim() || null, tentang: f.tentang.trim() || null, medsos,
    };
    try {
      // Baris PT ini mungkin belum ada (belum pernah simpan Pengaturan pembayaran): ubah dulu, kalau kosong baru buat.
      const hasil = await panggil(`toko_pembayaran?entitas=eq.${encodeURIComponent(ent)}`, { method: "PATCH", body: JSON.stringify(data) });
      if (!hasil?.length) await panggil("toko_pembayaran", { method: "POST", body: JSON.stringify({ entitas: ent, rekening: [], ...data }) });
      showToast?.("Tampilan web disimpan.");
    } catch (e) { showToast?.(e.message, "err"); } finally { setProses(false); }
  };

  if (galat) return <p className="text-sm text-red-500">{galat}</p>;
  if (!f) return <p className="text-sm">Memuat…</p>;
  return (
    <div className="max-w-xl space-y-6 text-sm">
      <div>
        <h2 className="text-lg font-bold">Tampilan web jualan</h2>
        <p>Mengatur Beranda web jualan <b>{ent}</b>. Perubahan baru tampil ke pembeli setelah menekan Simpan di bawah.</p>
      </div>

      <section className="space-y-2">
        <div className="font-semibold">Banner Beranda <span className="font-normal">({f.banner.length}/{MAKS_BANNER})</span></div>
        <p className="text-xs">Ukuran paling pas 1600 x 700 piksel (lebar, mendatar). Kalau lebih dari satu, banner bergeser otomatis. Tanpa banner, Beranda memakai kotak biru berisi nama toko.</p>
        {f.banner.map((u, i) => (
          <div key={u} className="flex items-center gap-3">
            <img src={u} alt={`Banner ${i + 1}`} className="w-40 aspect-[16/7] object-cover rounded-lg bg-white" />
            <button type="button" onClick={() => set("banner", f.banner.filter((x) => x !== u))} className="text-red-500">Hapus</button>
          </div>
        ))}
        {f.banner.length < MAKS_BANNER && <input type="file" accept="image/*" disabled={proses} onChange={tambahBanner} />}
      </section>

      <PilihSku judul="Produk Spesial" petunjuk="Tampil paling atas di Beranda. Beberapa SKU dari model yang sama digabung jadi satu kartu." nilai={f.spesial} setNilai={(v) => set("spesial", v)} katalog={katalog} maks={MAKS_SPESIAL} />
      <PilihSku judul="Produk Rekomendasi" petunjuk="Kalau kosong, web memilih acak dari barang yang punya foto." nilai={f.rekomendasi} setNilai={(v) => set("rekomendasi", v)} katalog={katalog} maks={MAKS_REKOM} />

      <section className="space-y-3">
        <div className="font-semibold">Promo <span className="font-normal">({f.promo.length}/{MAKS_PROMO})</span></div>
        <p className="text-xs">Tampil di halaman Promo web selama tanggalnya berlaku (kosongkan tanggal kalau tanpa batas). Ini pengumuman saja: harga di web tidak berubah otomatis, harga grosir mulai 24 pcs tetap berlaku seperti biasa.</p>
        {f.promo.map((p) => (
          <div key={p.id} className="rounded-xl border border-slate-500/40 p-3 space-y-2">
            <label className="block">Judul
              <input value={p.judul} onChange={(e) => ubahPromo(p.id, { judul: e.target.value })} className={KOLOM} />
            </label>
            <label className="block">Keterangan
              <textarea rows={3} value={p.isi} onChange={(e) => ubahPromo(p.id, { isi: e.target.value })} className={KOLOM} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">Mulai<input type="date" value={p.mulai} onChange={(e) => ubahPromo(p.id, { mulai: e.target.value })} className={KOLOM} /></label>
              <label className="block">Selesai<input type="date" value={p.selesai} onChange={(e) => ubahPromo(p.id, { selesai: e.target.value })} className={KOLOM} /></label>
            </div>
            <div className="space-y-1">
              <div>Gambar (boleh kosong)</div>
              {p.gambar && <img src={p.gambar} alt="" className="w-40 aspect-[16/7] object-cover rounded-lg bg-white" />}
              <div className="flex items-center gap-3">
                <input type="file" accept="image/*" disabled={proses} onChange={(e) => gambarPromo(p.id, e)} />
                {p.gambar && <button type="button" onClick={() => ubahPromo(p.id, { gambar: "" })} className="text-red-500">Hapus gambar</button>}
              </div>
            </div>
            <button type="button" onClick={() => setF((x) => ({ ...x, promo: x.promo.filter((y) => y.id !== p.id) }))} className="text-red-500">Hapus promo</button>
          </div>
        ))}
        {f.promo.length < MAKS_PROMO && <button type="button" onClick={() => setF((x) => ({ ...x, promo: [...x.promo, { id: idBaru(), judul: "", isi: "", gambar: "", mulai: "", selesai: "" }] }))} className="rounded-lg border border-slate-500 px-3 py-1.5">+ Tambah promo</button>}
      </section>

      <section className="space-y-3">
        <div className="font-semibold">Info toko <span className="font-normal">(dipakai di halaman Tentang Kami, Hubungi Kami, dan footer)</span></div>
        <label className="block">Alamat
          <textarea rows={3} value={f.alamat} onChange={(e) => set("alamat", e.target.value)} className={KOLOM} />
        </label>
        <label className="block">Jam operasional (satu baris per hari atau rentang)
          <textarea rows={3} value={f.jam} onChange={(e) => set("jam", e.target.value)} className={KOLOM} placeholder={"Senin - Sabtu: 08.00 - 17.00\nMinggu: libur"} />
        </label>
        <label className="block">Tentang kami
          <textarea rows={4} value={f.tentang} onChange={(e) => set("tentang", e.target.value)} className={KOLOM} />
        </label>
        {MEDSOS.map(([k, label]) => (
          <label key={k} className="block">{label} (tautan atau nama akun)
            <input value={f.medsos[k]} onChange={(e) => set("medsos", { ...f.medsos, [k]: e.target.value })} className={KOLOM} />
          </label>
        ))}
      </section>

      <button onClick={simpan} disabled={proses} className="rounded-lg bg-blue-600 text-white px-4 py-2 disabled:opacity-60">{proses ? "Memproses…" : "Simpan"}</button>
    </div>
  );
}

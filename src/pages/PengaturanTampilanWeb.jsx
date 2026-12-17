import { useEffect, useState } from "react";
import { entitasBacaSaatIni, kompresFotoProduk, sbUploadFoto } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";
import { inputClass } from "../components/ui";
import PotongGambar from "../components/PotongGambar";
import { JENIS_PROMO, MIN_GROSIR_DEFAULT, periksaPromo } from "../lib/promoWeb";

const KOLOM = "w-full rounded-lg border border-slate-500 bg-transparent px-2 py-1.5";
const TOKO_ORIGIN = "https://selmastore.vercel.app"; // sama dengan TOKO_ORIGIN di PesananWeb.jsx
const WARNA_BAWAAN = "#004aad";
const WARNA_PILIHAN = ["#004aad", "#0f766e", "#15803d", "#b45309", "#b91c1c", "#9d174d", "#6d28d9", "#1f2937"];
// Terang relatif 0 (hitam) – 1 (putih); dipakai untuk menolak warna yang terlalu terang untuk tulisan putih.
const terangWarna = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};
const MAKS_BANNER = 5;
const MAKS_SPESIAL = 10;
const MAKS_REKOM = 12;
const MAKS_PROMO = 10;
const MAKS_SKU_PROMO = 50;
const idBaru = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const MEDSOS = [["instagram", "Instagram"], ["tiktok", "TikTok"], ["facebook", "Facebook"], ["shopee", "Shopee"]];

// Daftar SKU yang tampil di web jualan PT ini (aktif, ada stok, harga ecer terisi) — sama dengan syarat di pages/Toko.jsx.
async function ambilKatalog(ent) {
  const hasil = [];
  for (let off = 0; off < 50000; off += 1000) {
    const rows = await panggil(`sku_master?select=sku,nama,kategori,ecer,nonaktif,sku_stok!inner(stok)&sku_stok.entitas=eq.${encodeURIComponent(ent)}&sku_stok.stok=gt.0&order=sku&limit=1000&offset=${off}`);
    hasil.push(...rows);
    if (rows.length < 1000) break;
  }
  return hasil.filter((r) => !r.nonaktif && Number(r.ecer) > 0);
}

// Bentuk promo untuk form (teks untuk kolom angka) dan dari form ke bentuk simpanan.
const promoKosong = () => ({ id: idBaru(), judul: "", isi: "", gambar: "", mulai: "", selesai: "", jenis: "info", aktif: true, nilai: "", minPcs: String(MIN_GROSIR_DEFAULT), cakupan: "semua", kategori: [], sku: [], pajang: false, kuota: "" });
const promoDariDb = (p) => ({
  ...promoKosong(),
  id: p.id || idBaru(), judul: p.judul || "", isi: p.isi || "", gambar: p.gambar || "", mulai: p.mulai || "", selesai: p.selesai || "",
  jenis: JENIS_PROMO.some(([k]) => k === p.jenis) ? p.jenis : "info", aktif: p.aktif !== false,
  nilai: p.nilai ? String(p.nilai) : "", minPcs: String(p.minPcs || MIN_GROSIR_DEFAULT),
  cakupan: ["kategori", "sku"].includes(p.cakupan) ? p.cakupan : "semua",
  kategori: Array.isArray(p.kategori) ? p.kategori.map(String) : [], sku: Array.isArray(p.sku) ? p.sku.map(String) : [],
  pajang: p.pajang === true, kuota: Number(p.kuota) > 0 ? String(Math.floor(Number(p.kuota))) : "",
});
const angkaForm = (v) => { const n = Number(String(v).replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const rp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
function promoUntukDb(p) {
  const dasar = { id: p.id, judul: p.judul.trim(), isi: p.isi.trim(), gambar: p.gambar || "", mulai: p.mulai || "", selesai: p.selesai || "", jenis: p.jenis, aktif: p.aktif !== false, pajang: p.jenis !== "info" && p.pajang === true };
  if (p.jenis === "grosir") return { ...dasar, minPcs: Math.max(1, Math.floor(angkaForm(p.minPcs)) || MIN_GROSIR_DEFAULT) };
  if (!["persen", "nominal", "khusus"].includes(p.jenis)) return dasar;
  const cakupan = p.jenis === "khusus" ? "sku" : p.cakupan;
  // Kuota: kosong = 0 = tanpa batas. Angka minus sengaja tidak dipotong jadi 0 supaya ditolak periksaPromo (bukan diam-diam jadi tanpa batas).
  return { ...dasar, nilai: angkaForm(p.nilai), cakupan, kategori: cakupan === "kategori" ? p.kategori : [], sku: cakupan === "sku" ? p.sku : [], kuota: Math.floor(angkaForm(p.kuota)) };
}
// Satu kalimat yang menjelaskan efek promo, supaya admin tidak salah paham.
function ringkasPromo(p, namaKat) {
  const n = angkaForm(p.nilai);
  const kuota = Math.floor(angkaForm(p.kuota));
  const batas = kuota > 0 ? ` Kuota ${kuota} pcs, setelah habis harga kembali normal.` : "";
  const untuk = p.cakupan === "kategori" ? `kategori ${p.kategori.map(namaKat).join(", ") || "(belum dipilih)"}` : p.cakupan === "sku" ? `${p.sku.length} SKU pilihan` : "semua barang";
  if (p.jenis === "grosir") return `Beli minimal ${Math.max(1, Math.floor(angkaForm(p.minPcs)) || MIN_GROSIR_DEFAULT)} pcs (boleh campur barang): semua barang yang punya harga grosir memakai harga grosir.`;
  if (p.jenis === "persen") return `Diskon ${n || 0}% dari harga ecer untuk ${untuk}.${batas}`;
  if (p.jenis === "nominal") return `Potongan ${rp(n)} per pcs dari harga ecer untuk ${untuk}.${batas}`;
  if (p.jenis === "khusus") return `Harga ${rp(n)} per pcs untuk ${p.sku.length} SKU pilihan.${batas}`;
  return "Pengumuman saja, harga tidak berubah.";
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
  const [labelKat, setLabelKat] = useState({});
  const [galat, setGalat] = useState("");
  const [proses, setProses] = useState(false);
  const [potong, setPotong] = useState(null); // file banner yang sedang dipotong (PotongGambar)
  const [terjual, setTerjual] = useState({}); // { idPromo: pcs yang sudah terjual } untuk promo berkuota

  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const [[row], kat, masterKat] = await Promise.all([
          panggil(`toko_pembayaran?entitas=eq.${encodeURIComponent(ent)}&select=banner,spesial,rekomendasi,alamat,jam,medsos,tentang,promo,warna`)
            .catch(() => panggil(`toko_pembayaran?entitas=eq.${encodeURIComponent(ent)}&select=banner,spesial,rekomendasi,alamat,jam,medsos,tentang,promo`)),
          ambilKatalog(ent),
          panggil("master_data?select=kode,label,entitas&tipe=eq.kategori&limit=2000").catch(() => []),
        ]);
        if (batal) return;
        const arr = (v) => (Array.isArray(v) ? v : []);
        setKatalog(kat);
        // Label kategori: yang khusus PT ini didahulukan, lalu yang umum; kalau tidak ada, pakai kodenya.
        const lb = {};
        arr(masterKat).forEach((m) => { if (m.entitas == null && !lb[m.kode]) lb[m.kode] = m.label; });
        arr(masterKat).forEach((m) => { if (m.entitas === ent) lb[m.kode] = m.label; });
        setLabelKat(lb);
        setF({
          banner: arr(row?.banner), spesial: arr(row?.spesial), rekomendasi: arr(row?.rekomendasi),
          promo: arr(row?.promo).map(promoDariDb),
          alamat: row?.alamat || "", jam: row?.jam || "", tentang: row?.tentang || "",
          medsos: { instagram: "", tiktok: "", facebook: "", shopee: "", ...(row?.medsos || {}) },
          warna: row?.warna || "", warnaAwal: row?.warna || "",
        });
        // Jumlah terjual per promo berkuota; kalau SQL kuota belum dijalankan cukup dilewati.
        panggil("rpc/kuota_promo_web", { method: "POST", body: JSON.stringify({ p_entitas: ent }) })
          .then((t) => { if (!batal && t && typeof t === "object") setTerjual(t); })
          .catch(() => {});
      } catch (e) { if (!batal) setGalat(e.message); }
    })();
    return () => { batal = true; };
  }, [ent]);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  // Pilih file -> buka pemotong 16:7 -> hasilnya baru dikompres dan diunggah.
  const tambahBanner = (e) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (file) setPotong(file);
  };
  const selesaiPotong = async (hasil) => {
    setPotong(null);
    setProses(true);
    try {
      const kecil = await kompresFotoProduk(hasil, { maxDim: 1600, quality: 0.8 });
      const url = await sbUploadFoto(kecil, `banner-web-${Date.now()}.jpg`);
      setF((x) => ({ ...x, banner: [...x.banner, url] }));
    } catch (er) { showToast?.(er.message, "err"); } finally { setProses(false); }
  };

  const ubahPromo = (id, tambah) => setF((x) => ({ ...x, promo: x.promo.map((p) => (p.id === id ? { ...p, ...tambah } : p)) }));
  const gantiJenis = (id, jenis) => ubahPromo(id, { jenis, cakupan: jenis === "khusus" ? "sku" : "semua" });
  // Kategori yang punya barang tampil di web PT ini (kode + label), urut label.
  const daftarKat = [...new Set(katalog.map((k) => k.kategori).filter(Boolean))].map((kode) => ({ kode, label: labelKat[kode] || kode })).sort((a, b) => a.label.localeCompare(b.label));
  const namaKat = (kode) => labelKat[kode] || kode;
  const adaGrosir = f ? f.promo.some((p) => p.jenis === "grosir") : false;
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
    for (const p of f.promo) {
      const galatPromo = periksaPromo(promoUntukDb(p));
      if (galatPromo) return showToast?.(galatPromo, "err");
    }
    if (f.warna && terangWarna(f.warna) > 0.6) return showToast?.("Warna tema terlalu terang, tulisan putih jadi sulit dibaca. Pilih warna yang lebih gelap.", "err");
    setProses(true);
    const medsos = Object.fromEntries(Object.entries(f.medsos).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    const data = {
      banner: f.banner, spesial: f.spesial, rekomendasi: f.rekomendasi,
      promo: f.promo.map(promoUntukDb),
      alamat: f.alamat.trim() || null, jam: f.jam.trim() || null, tentang: f.tentang.trim() || null, medsos,
    };
    // Kolom warna baru ikut disimpan kalau diubah (supaya simpan biasa tetap jalan sebelum SQL kolom warna dijalankan).
    if (f.warna !== f.warnaAwal) data.warna = f.warna || null;
    try {
      // Baris PT ini mungkin belum ada (belum pernah simpan Pengaturan pembayaran): ubah dulu, kalau kosong baru buat.
      const hasil = await panggil(`toko_pembayaran?entitas=eq.${encodeURIComponent(ent)}`, { method: "PATCH", body: JSON.stringify(data) });
      if (!hasil?.length) await panggil("toko_pembayaran", { method: "POST", body: JSON.stringify({ entitas: ent, rekening: [], ...data }) });
      showToast?.("Tampilan web disimpan.");
    } catch (e) { showToast?.(e.message, "err"); } finally { setProses(false); }
  };

  const linkToko = `${TOKO_ORIGIN}/toko/${encodeURIComponent(ent.toLowerCase())}`;
  const salinLink = async () => {
    try {
      await navigator.clipboard.writeText(linkToko);
    } catch {
      // Cadangan kalau clipboard diblokir: pilih teks lewat elemen sementara.
      const t = document.createElement("textarea");
      t.value = linkToko;
      document.body.appendChild(t);
      t.select();
      try { document.execCommand("copy"); } catch { /* biarkan */ }
      document.body.removeChild(t);
    }
    showToast?.("Link toko disalin.");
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
        <div className="font-semibold">Link toko</div>
        <p className="text-xs">Alamat web jualan {ent}. Salin lalu bagikan ke pembeli (WhatsApp, bio Instagram/TikTok, dan sebagainya).</p>
        <div className="flex items-center gap-2">
          <input readOnly value={linkToko} onFocus={(e) => e.target.select()} className={KOLOM} />
          <button type="button" onClick={salinLink} className="shrink-0 rounded-lg bg-blue-600 text-white px-3 py-1.5">Salin</button>
          <a href={linkToko} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-lg border border-slate-500 px-3 py-1.5">Buka</a>
        </div>
      </section>

      <section className="space-y-2">
        <div className="font-semibold">Warna tema</div>
        <p className="text-xs">Warna header, tombol, dan tautan di web jualan. Pilih warna yang cukup gelap supaya tulisan putih tetap terbaca.</p>
        <div className="flex flex-wrap items-center gap-2">
          {WARNA_PILIHAN.map((w) => (
            <button key={w} type="button" aria-label={`Warna ${w}`} onClick={() => set("warna", w === WARNA_BAWAAN ? "" : w)} className={`h-8 w-8 rounded-full border-2 ${(f.warna || WARNA_BAWAAN).toLowerCase() === w ? "border-amber-400" : "border-transparent"}`} style={{ background: w }} />
          ))}
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(f.warna) ? f.warna : WARNA_BAWAAN} onChange={(e) => set("warna", e.target.value)} className="h-8 w-10 rounded border border-slate-500 bg-transparent" />
          {f.warna && <button type="button" onClick={() => set("warna", "")} className="text-xs underline">Kembalikan biru bawaan</button>}
        </div>
        <div className="rounded-lg px-3 py-2 text-white font-semibold" style={{ background: f.warna || WARNA_BAWAAN }}>Contoh header toko</div>
      </section>

      <section className="space-y-2">
        <div className="font-semibold">Banner Beranda <span className="font-normal">({f.banner.length}/{MAKS_BANNER})</span></div>
        <p className="text-xs">Setelah memilih gambar, Anda bisa menggeser dan memperbesar untuk menentukan bagian yang tampil (hasil 1600 x 700 piksel, mendatar). Kalau lebih dari satu, banner bergeser otomatis. Tanpa banner, Beranda memakai kotak biru berisi nama toko.</p>
        {f.banner.map((u, i) => (
          <div key={u} className="flex items-center gap-3">
            <img src={u} alt={`Banner ${i + 1}`} className="w-40 aspect-[16/7] object-cover rounded-lg bg-white" />
            <button type="button" onClick={() => set("banner", f.banner.filter((x) => x !== u))} className="text-red-500">Hapus</button>
          </div>
        ))}
        {f.banner.length < MAKS_BANNER && <input type="file" accept="image/*" disabled={proses} onChange={tambahBanner} />}
        {potong && <PotongGambar file={potong} onSelesai={selesaiPotong} onBatal={() => setPotong(null)} />}
      </section>

      <PilihSku judul="Produk Spesial" petunjuk="Tampil paling atas di Beranda. Beberapa SKU dari model yang sama digabung jadi satu kartu." nilai={f.spesial} setNilai={(v) => set("spesial", v)} katalog={katalog} maks={MAKS_SPESIAL} />
      <PilihSku judul="Produk Rekomendasi" petunjuk="Kalau kosong, web memilih acak dari barang yang punya foto." nilai={f.rekomendasi} setNilai={(v) => set("rekomendasi", v)} katalog={katalog} maks={MAKS_REKOM} />

      <section className="space-y-3">
        <div className="font-semibold">Promo <span className="font-normal">({f.promo.length}/{MAKS_PROMO})</span></div>
        <p className="text-xs">Tampil di halaman Promo web selama tanggalnya berlaku (kosongkan tanggal kalau tanpa batas). Jenis selain "Pengumuman saja" ikut mengubah harga di web dan di pesanan. Kalau beberapa promo berlaku bersamaan, tiap barang memakai harga yang paling murah (tidak ditumpuk). Diskon persen dan nominal dihitung dari harga ecer.</p>
        {!adaGrosir && <p className="text-xs">Bawaan saat ini: beli {MIN_GROSIR_DEFAULT} pcs atau lebih (boleh campur barang) otomatis memakai harga grosir. Untuk mengubah jumlah minimalnya atau mematikannya, tambah promo berjenis "Harga grosir".</p>}
        {f.promo.map((p) => (
          <div key={p.id} className="rounded-xl border border-slate-500/40 p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2 items-end">
              <label className="block">Jenis
                <select value={p.jenis} onChange={(e) => gantiJenis(p.id, e.target.value)} className={inputClass}>
                  {JENIS_PROMO.map(([k, nama]) => <option key={k} value={k}>{nama}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 pb-2">
                <input type="checkbox" checked={p.aktif} onChange={(e) => ubahPromo(p.id, { aktif: e.target.checked })} className="accent-amber-500" /> Aktif
              </label>
            </div>
            <label className="block">Judul
              <input value={p.judul} onChange={(e) => ubahPromo(p.id, { judul: e.target.value })} className={KOLOM} />
            </label>
            <label className="block">Keterangan
              <textarea rows={3} value={p.isi} onChange={(e) => ubahPromo(p.id, { isi: e.target.value })} className={KOLOM} />
            </label>

            {p.jenis === "grosir" && (
              <label className="block">Minimal total pcs (boleh campur barang)
                <input type="number" min="1" value={p.minPcs} onChange={(e) => ubahPromo(p.id, { minPcs: e.target.value })} className={KOLOM} />
              </label>
            )}
            {p.jenis === "persen" && (
              <label className="block">Diskon (%)
                <input type="number" min="1" max="100" step="any" value={p.nilai} onChange={(e) => ubahPromo(p.id, { nilai: e.target.value })} className={KOLOM} placeholder="mis. 10" />
              </label>
            )}
            {p.jenis === "nominal" && (
              <label className="block">Potongan per pcs (Rp)
                <input type="number" min="1" value={p.nilai} onChange={(e) => ubahPromo(p.id, { nilai: e.target.value })} className={KOLOM} placeholder="mis. 5000" />
              </label>
            )}
            {p.jenis === "khusus" && (
              <label className="block">Harga khusus per pcs (Rp)
                <input type="number" min="1" value={p.nilai} onChange={(e) => ubahPromo(p.id, { nilai: e.target.value })} className={KOLOM} placeholder="mis. 45000" />
              </label>
            )}
            {["persen", "nominal", "khusus"].includes(p.jenis) && (
              <label className="block">Kuota promo (pcs, boleh kosong)
                <input type="number" min="1" step="1" value={p.kuota} onChange={(e) => ubahPromo(p.id, { kuota: e.target.value })} className={KOLOM} placeholder="kosong = tanpa batas, mis. 100" />
                <span className="block text-xs">Batas total pcs yang boleh terjual dengan harga promo ini (semua barang yang kena promo dihitung bersama). Setelah habis, harga kembali normal. Pesanan yang dibatalkan mengembalikan kuota.{terjual[p.id] != null && ` Sudah terjual ${terjual[p.id]} pcs.`}</span>
              </label>
            )}

            {["persen", "nominal"].includes(p.jenis) && (
              <label className="block">Berlaku untuk
                <select value={p.cakupan} onChange={(e) => ubahPromo(p.id, { cakupan: e.target.value })} className={inputClass}>
                  <option value="semua">Semua barang</option>
                  <option value="kategori">Kategori tertentu</option>
                  <option value="sku">SKU tertentu</option>
                </select>
              </label>
            )}
            {["persen", "nominal"].includes(p.jenis) && p.cakupan === "kategori" && (
              <div className="space-y-1">
                <div>Pilih kategori</div>
                {daftarKat.length === 0 && <p className="text-xs">Belum ada barang berstok di web PT ini.</p>}
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {daftarKat.map((k) => (
                    <label key={k.kode} className="flex items-center gap-1.5">
                      <input type="checkbox" className="accent-amber-500" checked={p.kategori.includes(k.kode)}
                        onChange={(e) => ubahPromo(p.id, { kategori: e.target.checked ? [...p.kategori, k.kode] : p.kategori.filter((x) => x !== k.kode) })} />
                      {k.label}
                    </label>
                  ))}
                </div>
              </div>
            )}
            {(p.jenis === "khusus" || (["persen", "nominal"].includes(p.jenis) && p.cakupan === "sku")) && (
              <PilihSku judul="SKU yang kena promo" petunjuk={p.jenis === "khusus" ? "Harga khusus berlaku untuk SKU yang dipilih saja." : ""} nilai={p.sku} setNilai={(v) => ubahPromo(p.id, { sku: v })} katalog={katalog} maks={MAKS_SKU_PROMO} />
            )}

            {p.jenis !== "info" && (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={p.pajang} onChange={(e) => ubahPromo(p.id, { pajang: e.target.checked })} className="accent-amber-500 mt-1" />
                <span>Pajang produk promo ini di Beranda web<span className="block text-xs">Barang yang kena promo tampil sebagai blok sendiri (maks. 12 kartu) selama promo berlaku. Kalau dimatikan, promo tetap berlaku tetapi hanya tampil di halaman Promo.</span></span>
              </label>
            )}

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
            <p className="text-xs">{ringkasPromo(p, namaKat)}{!p.aktif && " (sedang dimatikan)"}</p>
            <button type="button" onClick={() => setF((x) => ({ ...x, promo: x.promo.filter((y) => y.id !== p.id) }))} className="text-red-500">Hapus promo</button>
          </div>
        ))}
        {f.promo.length < MAKS_PROMO && <button type="button" onClick={() => setF((x) => ({ ...x, promo: [...x.promo, promoKosong()] }))} className="rounded-lg border border-slate-500 px-3 py-1.5">+ Tambah promo</button>}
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

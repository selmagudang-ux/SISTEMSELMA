// Aturan promo & perhitungan harga WEB JUALAN (/toko/<kode PT>).
// Dipakai Toko.jsx (etalase) dan PengaturanTampilanWeb.jsx (form admin).
// Tanpa React dan tanpa akses jaringan, jadi aman diuji sendiri.
//
// Promo disimpan di toko_pembayaran.promo (jsonb, daftar). Satu promo:
//   { id, judul, isi, gambar, mulai, selesai,          // sama seperti pengumuman lama (mulai/selesai: YYYY-MM-DD, boleh kosong)
//     jenis,      // "info" | "grosir" | "persen" | "nominal" | "khusus"
//     aktif,      // false = dimatikan (default aktif)
//     nilai,      // persen: 1-100 | nominal: Rp potongan per pcs | khusus: harga jual per pcs
//     minPcs,     // hanya "grosir": minimal total pcs (boleh campur barang)
//     cakupan,    // "semua" | "kategori" | "sku"  (tidak dipakai "info")
//     kategori,   // daftar KODE kategori seperti di sku_master.kategori (bila cakupan = "kategori")
//     sku,        // daftar SKU (bila cakupan = "sku"; wajib untuk "khusus")
//     pajang })   // true = produk yang kena promo ini dipajang sebagai blok sendiri di Beranda web (tidak untuk "info")
//
// Aturan harga (tidak ditumpuk): untuk tiap barang, harga = yang PALING MURAH di antara
//   - harga ecer,
//   - harga grosir (promo "grosir" berlaku DAN total pcs >= minPcs DAN barang punya harga grosir),
//   - ecer dikurangi persen / nominal (promo "persen" / "nominal" berlaku dan barangnya masuk cakupan),
//   - harga khusus (promo "khusus" berlaku dan SKU-nya termasuk).
// Potongan persen/nominal dihitung dari harga ECER, bukan dari harga grosir.
//
// Promo "info" = pengumuman saja (perilaku lama), tidak mengubah harga.
// Promo lama tanpa kolom "jenis" otomatis dianggap "info".

export const JENIS_PROMO = [
  ["info", "Pengumuman saja"],
  ["grosir", "Harga grosir"],
  ["persen", "Diskon persen"],
  ["nominal", "Diskon nominal"],
  ["khusus", "Harga khusus"],
];
export const MIN_GROSIR_DEFAULT = 24;

const angka = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const teks = (v) => String(v ?? "").trim();
const daftarTeks = (v) => (Array.isArray(v) ? v.map(teks).filter(Boolean) : []);
const kunci = (s) => teks(s).toLowerCase();

// Hari ini menurut WIB, format YYYY-MM-DD.
export function hariIniWib(d = new Date()) {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

// Rapikan satu promo dari database / form. Promo tanpa judul dibuang (null).
export function rapikanPromo(p) {
  if (!p || typeof p !== "object") return null;
  const jenis = JENIS_PROMO.some(([k]) => k === p.jenis) ? p.jenis : "info";
  const cakupan = ["kategori", "sku"].includes(p.cakupan) ? p.cakupan : "semua";
  const judul = teks(p.judul);
  if (!judul) return null;
  return {
    id: p.id,
    judul,
    isi: teks(p.isi),
    gambar: teks(p.gambar),
    mulai: teks(p.mulai),
    selesai: teks(p.selesai),
    jenis,
    aktif: p.aktif !== false,
    nilai: angka(p.nilai),
    minPcs: Math.max(1, Math.floor(angka(p.minPcs)) || MIN_GROSIR_DEFAULT),
    cakupan,
    kategori: daftarTeks(p.kategori),
    sku: daftarTeks(p.sku),
    pajang: jenis !== "info" && p.pajang === true,
  };
}

// Promo grosir bawaan: dipakai kalau admin belum pernah membuat promo grosir sama sekali,
// supaya aturan "24 pcs jadi harga grosir" tetap jalan seperti sebelum ada promo diskon.
export function promoGrosirBawaan() {
  return { id: "grosir-bawaan", judul: "Harga grosir", isi: "", gambar: "", mulai: "", selesai: "", jenis: "grosir", aktif: true, nilai: 0, minPcs: MIN_GROSIR_DEFAULT, cakupan: "semua", kategori: [], sku: [], pajang: false, bawaan: true };
}

// Daftar promo siap pakai: sudah dirapikan + promo grosir bawaan bila belum ada.
export function siapkanPromo(daftar) {
  const list = (Array.isArray(daftar) ? daftar : []).map(rapikanPromo).filter(Boolean);
  if (!list.some((p) => p.jenis === "grosir")) list.push(promoGrosirBawaan());
  return list;
}

// Promo sedang berlaku: aktif dan hari ini di antara mulai-selesai.
export function promoBerlaku(p, hari = hariIniWib()) {
  if (!p || p.aktif === false) return false;
  if (p.mulai && p.mulai > hari) return false;
  if (p.selesai && p.selesai < hari) return false;
  return true;
}

// Apakah barang masuk cakupan promo. item: { sku, kodeKategori }
// kodeKategori = kode kategori mentah dari sku_master (bukan label tampilan), sama dengan yang
// dibandingkan fungsi buat_pesanan_web di database. Kalau tidak ada, jatuh ke item.kategori.
export function masukCakupan(p, item) {
  if (p.cakupan === "kategori") return p.kategori.some((k) => kunci(k) === kunci(item.kodeKategori ?? item.kategori));
  if (p.cakupan === "sku") return p.sku.some((s) => kunci(s) === kunci(item.sku));
  return true;
}

// Promo yang tampil di halaman Promo etalase: semua jenis yang sedang berlaku.
// Promo grosir bawaan tidak ikut (tidak punya isi untuk ditampilkan).
export function promoTampil(promo, hari = hariIniWib()) {
  return (promo || []).filter((p) => !p.bawaan && promoBerlaku(p, hari));
}

// Promo grosir yang sedang berlaku (yang minimal pcs-nya paling kecil), atau null.
export function infoGrosir(promo, hari = hariIniWib()) {
  const g = (promo || []).filter((p) => p.jenis === "grosir" && promoBerlaku(p, hari)).sort((a, b) => a.minPcs - b.minPcs);
  return g[0] || null;
}

// Apakah barang ini benar-benar dapat harga lebih murah dari ecer berkat promo `p` (dipakai untuk blok promo di Beranda).
// Promo grosir dinilai pada jumlah minimalnya. item: { sku, kodeKategori, ecer, grosir }
export function barangKenaPromo(p, item, hari = hariIniWib()) {
  if (!p || p.jenis === "info") return false;
  return hargaBarang(item, Math.max(1, p.minPcs), [p], hari).asal !== "ecer";
}

// Teks pendek label promo untuk lencana di kartu blok Beranda: "50%", "-Rp 5.000", "Rp 45.000", "Grosir 24+".
export function labelPromo(p) {
  const rp = (n) => "Rp " + Math.round(angka(n)).toLocaleString("id-ID");
  if (p.jenis === "persen") return `${angka(p.nilai)}%`;
  if (p.jenis === "nominal") return `-${rp(p.nilai)}`;
  if (p.jenis === "khusus") return rp(p.nilai);
  if (p.jenis === "grosir") return `Grosir ${p.minPcs}+`;
  return "";
}

// Harga satu barang untuk total keranjang `totalPcs`. item: { sku, kodeKategori, ecer, grosir }
// Hasil: { harga, asal, promo }. asal = "ecer" | "grosir" | "persen" | "nominal" | "khusus".
export function hargaBarang(item, totalPcs, promo, hari = hariIniWib()) {
  const ecer = Math.max(0, angka(item.ecer));
  let terbaik = { harga: ecer, asal: "ecer", promo: null };
  const coba = (harga, asal, p) => {
    const h = Math.max(0, Math.round(harga));
    if (h < terbaik.harga) terbaik = { harga: h, asal, promo: p };
  };
  for (const p of promo || []) {
    if (!promoBerlaku(p, hari) || p.jenis === "info") continue;
    if (!masukCakupan(p, item)) continue;
    if (p.jenis === "grosir") { if (angka(item.grosir) > 0 && totalPcs >= p.minPcs) coba(item.grosir, "grosir", p); }
    else if (p.jenis === "persen") { if (p.nilai > 0 && p.nilai <= 100) coba((ecer * (100 - p.nilai)) / 100, "persen", p); }
    else if (p.jenis === "nominal") { if (p.nilai > 0) coba(ecer - p.nilai, "nominal", p); }
    else if (p.jenis === "khusus") { if (p.nilai > 0) coba(p.nilai, "khusus", p); }
  }
  return terbaik;
}

// Hitung seluruh keranjang. baris: [{ sku, kodeKategori, ecer, grosir, jml }]
// Hasil: { totalPcs, baris: [{...item, harga, hargaCoret, asal, promo, subtotal}], total, totalEcer, hemat, grosirAktif, kurangGrosir, minGrosir }
//   hargaCoret = harga ecer kalau harga akhir lebih murah, selain itu null (untuk dicoret di tampilan).
//   kurangGrosir = berapa pcs lagi supaya harga grosir berlaku (0 kalau sudah / tidak ada promo grosir).
export function hitungKeranjang(baris, promo, hari = hariIniWib()) {
  const totalPcs = (baris || []).reduce((n, b) => n + Math.max(0, angka(b.jml)), 0);
  const rinci = (baris || []).map((b) => {
    const { harga, asal, promo: p } = hargaBarang(b, totalPcs, promo, hari);
    const jml = Math.max(0, angka(b.jml));
    return { ...b, harga, asal, promo: p, hargaCoret: harga < angka(b.ecer) ? angka(b.ecer) : null, subtotal: harga * jml };
  });
  const total = rinci.reduce((n, b) => n + b.subtotal, 0);
  const totalEcer = rinci.reduce((n, b) => n + angka(b.ecer) * Math.max(0, angka(b.jml)), 0);
  const g = infoGrosir(promo, hari);
  return {
    totalPcs,
    baris: rinci,
    total,
    totalEcer,
    hemat: totalEcer - total,
    grosirAktif: !!g && totalPcs >= g.minPcs,
    kurangGrosir: g && totalPcs < g.minPcs ? g.minPcs - totalPcs : 0,
    minGrosir: g ? g.minPcs : 0,
  };
}

// Harga yang tampil di kartu produk sebelum ada keranjang (total pcs = jumlah yang sudah dipilih).
// Sama dengan hargaBarang; disediakan supaya etalase cukup memanggil satu nama.
export const hargaTampil = hargaBarang;

// Pemeriksaan form admin. Mengembalikan pesan galat (string) atau "" bila beres.
export function periksaPromo(p) {
  const r = rapikanPromo(p);
  if (!r) return "Isi judul promo, atau hapus promo yang kosong.";
  if (r.mulai && r.selesai && r.selesai < r.mulai) return `Promo "${r.judul}": tanggal selesai tidak boleh sebelum tanggal mulai.`;
  if (r.jenis === "persen" && !(r.nilai > 0 && r.nilai <= 100)) return `Promo "${r.judul}": persen harus antara 1 sampai 100.`;
  if (r.jenis === "nominal" && !(r.nilai > 0)) return `Promo "${r.judul}": isi nominal potongan per pcs.`;
  if (r.jenis === "khusus" && !(r.nilai > 0)) return `Promo "${r.judul}": isi harga khusus per pcs.`;
  if (r.jenis === "khusus" && !r.sku.length) return `Promo "${r.judul}": pilih minimal satu SKU untuk harga khusus.`;
  if (["persen", "nominal"].includes(r.jenis) && r.cakupan === "kategori" && !r.kategori.length) return `Promo "${r.judul}": pilih minimal satu kategori.`;
  if (["persen", "nominal"].includes(r.jenis) && r.cakupan === "sku" && !r.sku.length) return `Promo "${r.judul}": pilih minimal satu SKU.`;
  return "";
}

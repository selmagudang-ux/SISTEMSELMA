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
//     kuota,      // "persen" | "nominal" | "khusus": batas TOTAL pcs yang boleh terjual dengan harga promo ini (0 / kosong = tanpa batas).
//                 // Terhitung dari pesanan web yang belum dibatalkan. Setelah habis, harga kembali normal. Perlu id promo.
//     pajang })   // true = produk yang kena promo ini dipajang sebagai blok sendiri di Beranda web (tidak untuk "info")
//
// Aturan harga (tidak ditumpuk): untuk tiap barang, harga = yang PALING MURAH di antara
//   - harga ecer,
//   - harga grosir (promo "grosir" berlaku DAN total pcs >= minPcs DAN barang punya harga grosir),
//   - ecer dikurangi persen / nominal (promo "persen" / "nominal" berlaku dan barangnya masuk cakupan),
//   - harga khusus (promo "khusus" berlaku dan SKU-nya termasuk).
// Potongan persen/nominal dihitung dari harga ECER, bukan dari harga grosir.
//
// Kuota: kalau sisa kuota kurang dari jumlah di keranjang, pcs sebanyak sisa kuota memakai harga promo dan kelebihannya
// memakai harga terbaik berikutnya (ecer / grosir / promo tanpa kuota). Barang diproses sesuai urutan keranjang.
// Aturan ini sama dengan fungsi buat_pesanan_web di database (SQL kuota promo).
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
export const JENIS_BERKUOTA = ["persen", "nominal", "khusus"]; // jenis promo yang boleh diberi kuota
const KUOTA_MAKS = 1000000;

const angka = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const teks = (v) => String(v ?? "").trim();
const daftarTeks = (v) => (Array.isArray(v) ? v.map(teks).filter(Boolean) : []);
const kunci = (s) => teks(s).toLowerCase();

// Hari ini menurut WIB, format YYYY-MM-DD.
// Pemformat dibuat sekali saja: membuat pemformat baru di tiap panggilan itu lambat, dan fungsi ini dipanggil
// ribuan kali saat etalase menggambar daftar produk.
const FORMAT_WIB = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" });
export function hariIniWib(d = new Date()) {
  return FORMAT_WIB.format(d);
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
    kuota: JENIS_BERKUOTA.includes(jenis) ? Math.min(KUOTA_MAKS, Math.max(0, Math.floor(angka(p.kuota)))) : 0,
  };
}

// Sisa kuota promo (angka) atau null kalau tanpa kuota. Hanya terisi lewat siapkanPromo (butuh data terjual dari database).
export function sisaKuota(p) {
  return p && p.kuota > 0 && p.sisa != null ? Math.max(0, p.sisa) : null;
}
// Kuota sudah habis terjual.
export function kuotaHabis(p) {
  return !!p && p.kuota > 0 && p.sisa != null && p.sisa <= 0;
}
// Teks pendek untuk etalase / admin: "Sisa 40 dari 100 pcs", "Kuota habis", atau "" kalau tanpa kuota.
export function teksKuota(p) {
  if (!p || !(p.kuota > 0)) return "";
  if (p.sisa == null) return `Kuota ${p.kuota} pcs`;
  return p.sisa <= 0 ? "Kuota habis" : `Sisa ${p.sisa} dari ${p.kuota} pcs`;
}

// Pasang sisa kuota ke satu promo. terpakai = { [idPromo]: pcs terjual } dari fungsi database kuota_promo_web.
// Promo tanpa id tidak bisa berkuota (database juga mengabaikannya).
function denganSisa(p, terpakai) {
  if (!(p.kuota > 0) || !teks(p.id)) return { ...p, kuota: 0, sisa: null };
  const pakai = Math.max(0, angka(terpakai ? terpakai[p.id] : 0));
  return { ...p, sisa: Math.max(0, p.kuota - pakai) };
}

// Promo grosir bawaan: dipakai kalau admin belum pernah membuat promo grosir sama sekali,
// supaya aturan "24 pcs jadi harga grosir" tetap jalan seperti sebelum ada promo diskon.
export function promoGrosirBawaan() {
  return { id: "grosir-bawaan", judul: "Harga grosir", isi: "", gambar: "", mulai: "", selesai: "", jenis: "grosir", aktif: true, nilai: 0, minPcs: MIN_GROSIR_DEFAULT, cakupan: "semua", kategori: [], sku: [], pajang: false, kuota: 0, sisa: null, bawaan: true };
}

// Daftar promo siap pakai: sudah dirapikan + promo grosir bawaan bila belum ada.
// terpakai (boleh dikosongkan) = jumlah pcs terjual per id promo berkuota; kosong dianggap belum ada yang terjual.
export function siapkanPromo(daftar, terpakai = {}) {
  const list = (Array.isArray(daftar) ? daftar : []).map(rapikanPromo).filter(Boolean).map((p) => denganSisa(p, terpakai));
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

// Semua harga promo yang berlaku untuk satu barang pada total keranjang `totalPcs` (belum memperhatikan kuota).
// Hasil: [{ harga, asal, promo }]. item: { sku, kodeKategori, ecer, grosir }
function kandidat(item, totalPcs, promo, hari) {
  const hasil = [];
  const ecer = Math.max(0, angka(item.ecer));
  for (const p of promo || []) {
    if (!promoBerlaku(p, hari) || p.jenis === "info") continue;
    if (!masukCakupan(p, item)) continue;
    let h = null;
    if (p.jenis === "grosir") { if (angka(item.grosir) > 0 && totalPcs >= p.minPcs) h = angka(item.grosir); }
    else if (p.jenis === "persen") { if (p.nilai > 0 && p.nilai <= 100) h = (ecer * (100 - p.nilai)) / 100; }
    else if (p.jenis === "nominal") { if (p.nilai > 0) h = ecer - p.nilai; }
    else if (p.jenis === "khusus") { if (p.nilai > 0) h = p.nilai; }
    if (h === null) continue;
    hasil.push({ harga: Math.max(0, Math.round(h)), asal: p.jenis, promo: p });
  }
  return hasil;
}

// Harga satu barang (per pcs) untuk total keranjang `totalPcs`. item: { sku, kodeKategori, ecer, grosir }
// Hasil: { harga, asal, promo }. asal = "ecer" | "grosir" | "persen" | "nominal" | "khusus".
// Promo yang kuotanya sudah habis dilewati.
export function hargaBarang(item, totalPcs, promo, hari = hariIniWib()) {
  let terbaik = { harga: Math.max(0, angka(item.ecer)), asal: "ecer", promo: null };
  for (const k of kandidat(item, totalPcs, promo, hari)) {
    if (kuotaHabis(k.promo)) continue;
    if (k.harga < terbaik.harga) terbaik = k;
  }
  return terbaik;
}

// Bagi `jml` pcs satu barang ke harga-harganya, memakai & mengurangi `sisa` ({ [idPromo]: sisa pcs }).
// Hasil: [{ qty, harga, asal, promo }]. Sama dengan perulangan di buat_pesanan_web.
function bagiHarga(item, jml, totalPcs, promo, hari, sisa) {
  const kand = kandidat(item, totalPcs, promo, hari);
  let dasar = { harga: Math.max(0, angka(item.ecer)), asal: "ecer", promo: null };
  for (const k of kand) if (!(k.promo.kuota > 0) && k.harga < dasar.harga) dasar = k;
  const berkuota = kand
    .filter((k) => k.promo.kuota > 0 && k.harga < dasar.harga)
    .sort((a, b) => a.harga - b.harga || String(a.promo.id).localeCompare(String(b.promo.id)));
  const bagian = [];
  let sisaQty = jml;
  for (const k of berkuota) {
    if (sisaQty <= 0) break;
    const id = String(k.promo.id);
    const ada = sisa[id] ?? 0;
    const ambil = Math.min(sisaQty, ada);
    if (ambil <= 0) continue;
    bagian.push({ qty: ambil, harga: k.harga, asal: k.asal, promo: k.promo });
    sisa[id] = ada - ambil;
    sisaQty -= ambil;
  }
  if (sisaQty > 0) bagian.push({ qty: sisaQty, harga: dasar.harga, asal: dasar.asal, promo: dasar.promo });
  return bagian;
}

// Hitung seluruh keranjang. baris: [{ sku, kodeKategori, ecer, grosir, jml }]
// Hasil: { totalPcs, baris: [{...item, harga, hargaCoret, asal, promo, bagian, subtotal}], total, totalEcer, hemat, grosirAktif, kurangGrosir, minGrosir }
//   bagian = rincian [{ qty, harga, asal, promo }]; lebih dari satu kalau kuota promo tidak cukup untuk semua pcs barang itu.
//   harga / asal / promo = milik bagian pertama (harga satuan yang ditampilkan), subtotal = jumlah semua bagian.
//   hargaCoret = harga ecer kalau ada bagian yang lebih murah dari ecer, selain itu null (untuk dicoret di tampilan).
//   kurangGrosir = berapa pcs lagi supaya harga grosir berlaku (0 kalau sudah / tidak ada promo grosir).
export function hitungKeranjang(baris, promo, hari = hariIniWib()) {
  const totalPcs = (baris || []).reduce((n, b) => n + Math.max(0, angka(b.jml)), 0);
  const sisa = {};
  for (const p of promo || []) if (p.kuota > 0 && teks(p.id)) sisa[String(p.id)] = p.sisa ?? p.kuota;
  const rinci = (baris || []).map((b) => {
    const jml = Math.max(0, angka(b.jml));
    const ecer = angka(b.ecer);
    const bagian = bagiHarga(b, jml, totalPcs, promo, hari, sisa);
    const depan = bagian[0] || hargaBarang(b, totalPcs, promo, hari);
    const subtotal = bagian.reduce((n, x) => n + x.harga * x.qty, 0);
    const adaMurah = bagian.length ? bagian.some((x) => x.harga < ecer) : depan.harga < ecer;
    return { ...b, harga: depan.harga, asal: depan.asal, promo: depan.promo, bagian, hargaCoret: adaMurah ? ecer : null, subtotal };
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
  if (JENIS_BERKUOTA.includes(r.jenis) && teks(p.kuota) !== "" && !(Number(p.kuota) >= 0)) return `Promo "${r.judul}": kuota tidak boleh minus.`;
  return "";
}

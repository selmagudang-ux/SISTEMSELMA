// Satuan bertingkat barang habis pakai. Stok SELALU disimpan dalam satuan dasar (terkecil);
// perlengkapan.satuan_lain = [{ nama: "dus", isi: 20 }, ...] (isi = jumlah satuan dasar).
const angka = (n) => (Math.round(n * 100) / 100).toLocaleString("id-ID");

export const daftarSatuan = (p) => [
  { nama: p?.satuan || "pcs", isi: 1 },
  ...(p?.satuan_lain || []).filter((s) => s.nama && Number(s.isi) > 1).map((s) => ({ nama: s.nama, isi: Number(s.isi) })),
];

export const isiSatuan = (p, nama) => daftarSatuan(p).find((s) => s.nama === nama)?.isi || 1;

// 35 pak dengan 1 dus = 20 pak -> "1 dus + 15 pak"
export function fmtBertingkat(jumlah, p) {
  let sisa = Math.abs(Number(jumlah) || 0);
  const bagian = [];
  daftarSatuan(p).sort((a, b) => b.isi - a.isi).forEach(({ nama, isi }) => {
    const n = isi === 1 ? Math.round(sisa * 100) / 100 : Math.floor(sisa / isi);
    if (n > 0) bagian.push(`${angka(n)} ${nama}`);
    sisa -= n * isi;
  });
  const teks = bagian.join(" + ") || `0 ${p?.satuan || "pcs"}`;
  return Number(jumlah) < 0 ? `-(${teks})` : teks;
}

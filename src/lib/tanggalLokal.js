// Tanggal (YYYY-MM-DD) menurut jam perangkat (WIB di Indonesia).
// JANGAN pakai new Date().toISOString().slice(0, 10) untuk "hari ini": itu tanggal UTC,
// jadi antara jam 00.00-06.59 WIB hasilnya masih tanggal KEMARIN.
const pad2 = (n) => String(n).padStart(2, "0");
export function tanggalLokal(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function hariIniLokal() {
  return tanggalLokal(new Date());
}

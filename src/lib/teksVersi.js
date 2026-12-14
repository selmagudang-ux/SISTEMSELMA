// Teks versi yang ditampilkan di Beranda versi HP (/m).
// Hanya versi aplikasi Android ("APK v1.x"), dan hanya kalau dibuka dari APK yang punya fungsi versi().
// Di browser / PWA, atau APK lama tanpa fungsi versi(), hasilnya string kosong (tidak ada yang ditampilkan).
export function teksVersi() {
  try {
    const a = window.SelmaAndroid;
    const v = a && typeof a.versi === "function" ? a.versi() : "";
    return v ? `APK v${v}` : "";
  } catch {
    return "";
  }
}

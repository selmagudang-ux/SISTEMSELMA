// Teks versi yang ditampilkan di Beranda versi HP (/m).
//  - "web <id>"  = id build web yang sedang dipakai (berubah tiap deploy, lihat vite.config.js).
//  - "APK v1.x"  = versi aplikasi Android kalau dibuka dari APK dan APK-nya punya fungsi versi().
//  - "APK (versi tidak terbaca)" = dibuka dari APK tapi APK-nya belum punya fungsi versi() (perlu build APK baru).
export function teksVersi() {
  const web = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev";
  let apk = "";
  try {
    const a = window.SelmaAndroid;
    if (a) {
      const v = typeof a.versi === "function" ? a.versi() : "";
      apk = v ? ` · APK v${v}` : " · APK (versi tidak terbaca)";
    }
  } catch {
    apk = " · APK (versi tidak terbaca)";
  }
  return `web ${web}${apk}`;
}

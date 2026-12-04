// =========================================================
// LOGIN OFFLINE — khusus aplikasi kasir (/kasir)
//
// Masalah yang diselesaikan: kasir sudah bisa berjualan tanpa internet (lihat pages/kasir/kasirOffline.js),
// tapi LOGIN selalu butuh server (Edge Function verify-login). Kalau server/domain mati dan kasir sudah
// keluar atau sesinya habis, kasir tidak bisa masuk sama sekali.
//
// Cara kerja:
//  1. Saat login ONLINE berhasil dan kotak "Tetap masuk" dicentang, perangkat menyimpan "verifier":
//     hasil PBKDF2-SHA256 (garam acak, 150.000 putaran) dari password + salinan data akun (id, username,
//     nama, role, entitas). Password asli TIDAK pernah disimpan. Token/JWT juga tidak disimpan.
//  2. Saat login gagal karena server TIDAK terjangkau, password yang diketik dicocokkan dengan verifier itu.
//  3. Batas pengaman: berlaku maksimal 7 hari sejak login online terakhir di perangkat tersebut, dan
//     5 password salah berturut-turut mengunci login offline 5 menit.
//
// Yang tetap butuh internet: buka shift baru, tutup shift, void, retur, riwayat server.
// Perubahan password / role / penonaktifan akun di server baru berlaku di perangkat ini setelah login
// online berikutnya (paling lama 7 hari).
// =========================================================

const KUNCI = "selma_login_offline_v1"; // { [username huruf kecil]: { salt, iterasi, hash, simpan, sesi } }
const KUNCI_GAGAL = "selma_login_offline_gagal_v1"; // { n, sampai }
export const MASA_OFFLINE_MS = 7 * 24 * 60 * 60 * 1000;
const ITERASI = 150000;
const MAKS_AKUN = 5; // akun yang diingat per perangkat
const MAKS_GAGAL = 5;
const KUNCI_MS = 5 * 60 * 1000;

export const PESAN_BELUM_ADA =
  "Tidak bisa terhubung ke server, dan akun ini belum tersimpan untuk login offline di perangkat ini. " +
  "Login offline hanya bisa kalau sebelumnya pernah login online di perangkat ini dengan \"Tetap masuk\" dicentang.";
export const PESAN_HABIS =
  "Tidak bisa terhubung ke server, dan masa login offline (7 hari sejak login online terakhir) sudah habis. Sambungkan internet lalu login sekali.";

const heksa = (buf) =>
  Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
const dariHeksa = (h) => new Uint8Array((h.match(/.{2}/g) || []).map((x) => parseInt(x, 16)));
const nama = (u) => String(u || "").trim().toLowerCase();

async function turunkan(password, saltHeks, iterasi) {
  const kunci = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: dariHeksa(saltHeks), iterations: iterasi }, kunci, 256);
  return heksa(bits);
}

// Perbandingan waktu-tetap supaya waktu respons tidak membocorkan seberapa mirip hash-nya.
function samaPersis(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let beda = 0;
  for (let i = 0; i < a.length; i++) beda |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return beda === 0;
}

function bacaSemua() {
  try {
    const d = JSON.parse(localStorage.getItem(KUNCI) || "{}");
    return d && typeof d === "object" && !Array.isArray(d) ? d : {};
  } catch {
    return {};
  }
}
function tulisSemua(d) {
  try {
    localStorage.setItem(KUNCI, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}
function bacaGagal() {
  try {
    const d = JSON.parse(localStorage.getItem(KUNCI_GAGAL) || "{}");
    return { n: Number(d.n) || 0, sampai: Number(d.sampai) || 0 };
  } catch {
    return { n: 0, sampai: 0 };
  }
}
function tulisGagal(d) {
  try {
    if (!d.n && !d.sampai) localStorage.removeItem(KUNCI_GAGAL);
    else localStorage.setItem(KUNCI_GAGAL, JSON.stringify(d));
  } catch {
    /* abaikan */
  }
}

const galat = (pesan) => new Error(pesan);

// true = galat ini berarti server tidak terjangkau (bukan penolakan "password salah" dari server).
export function galatJaringanLogin(err) {
  if (!err || err.retryDetik) return false;
  if (err.status && err.status < 500) return false; // 4xx = server menjawab dan menolak
  if (err.jaringan) return true;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg = String(err.message || err);
  return /Failed to fetch|NetworkError|Load failed|Network request failed|AbortError|aborted|timeout|timed out|ERR_INTERNET|ERR_NETWORK|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED/i.test(msg);
}

// Dipanggil setelah login online berhasil. Mengembalikan true kalau tersimpan.
export async function simpanLoginOffline(username, password, session) {
  try {
    if (typeof crypto === "undefined" || !crypto.subtle) return false; // butuh HTTPS
    const u = nama(username);
    if (!u || !password || !session) return false;
    const salt = heksa(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await turunkan(password, salt, ITERASI);
    const semua = bacaSemua();
    semua[u] = {
      salt,
      iterasi: ITERASI,
      hash,
      simpan: Date.now(),
      sesi: { id: session.id, username: session.username, nama: session.nama, role: session.role, entitas: session.entitas },
    };
    const terbaru = Object.entries(semua)
      .sort((a, b) => (b[1].simpan || 0) - (a[1].simpan || 0))
      .slice(0, MAKS_AKUN);
    return tulisSemua(Object.fromEntries(terbaru));
  } catch {
    return false;
  }
}

// Hapus verifier satu akun (login online tanpa "Tetap masuk", atau server menolak kredensialnya).
export function hapusLoginOffline(username) {
  try {
    const u = nama(username);
    const semua = bacaSemua();
    if (u in semua) {
      delete semua[u];
      tulisSemua(semua);
    }
  } catch {
    /* abaikan */
  }
}

// Mencocokkan password dengan verifier. Berhasil -> data sesi (tanpa token/JWT). Gagal -> Error berpesan jelas.
export async function verifikasiLoginOffline(username, password) {
  if (typeof crypto === "undefined" || !crypto.subtle) throw galat(PESAN_BELUM_ADA);
  const g = bacaGagal();
  if (g.sampai > Date.now()) {
    const d = Math.ceil((g.sampai - Date.now()) / 1000);
    throw galat(`Terlalu banyak password salah. Login offline dikunci, coba lagi dalam ${Math.floor(d / 60)}:${String(d % 60).padStart(2, "0")}.`);
  }
  const u = nama(username);
  const rec = bacaSemua()[u];
  if (!rec || !rec.hash || !rec.salt || !rec.sesi) throw galat(PESAN_BELUM_ADA);
  if (Date.now() - (rec.simpan || 0) > MASA_OFFLINE_MS) {
    hapusLoginOffline(u);
    throw galat(PESAN_HABIS);
  }
  const hash = await turunkan(password, rec.salt, rec.iterasi || ITERASI);
  if (!samaPersis(hash, rec.hash)) {
    const n = (bacaGagal().n || 0) + 1;
    if (n >= MAKS_GAGAL) {
      tulisGagal({ n: 0, sampai: Date.now() + KUNCI_MS });
      throw galat("Password salah (login offline). Terlalu banyak percobaan, login offline dikunci 5 menit.");
    }
    tulisGagal({ n, sampai: 0 });
    throw galat(`Password salah (login offline). Sisa percobaan: ${MAKS_GAGAL - n}.`);
  }
  tulisGagal({ n: 0, sampai: 0 });
  return { ...rec.sesi, offline: true, offlineBatas: (rec.simpan || 0) + MASA_OFFLINE_MS };
}

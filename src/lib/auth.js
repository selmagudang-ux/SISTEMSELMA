import { sb, SUPABASE_URL, SUPABASE_ANON_KEY } from "./api";
import { verifikasiLoginOffline } from "./loginOffline";

const SESSION_KEY = "selma_session";

// "Ingat saya / tetap masuk": salinan sesi disimpan di localStorage (bawaan 7 hari untuk /m; aplikasi kasir /kasir memakai 12 jam,
// lewat opsi ingatMs di login()).
// Sesi kerja tetap di sessionStorage (banyak file membacanya langsung), jadi salinan ini hanya dipakai untuk
// MEMULIHKAN sesi saat HP membuka /m lagi (mis. dari ketukan notifikasi) tanpa login ulang.
const INGAT_KEY = "selma_session_ingat";
const INGAT_MS = 7 * 24 * 60 * 60 * 1000;

function hapusIngat() {
  try {
    localStorage.removeItem(INGAT_KEY);
  } catch {
    /* abaikan */
  }
}

function bacaIngat() {
  try {
    const raw = localStorage.getItem(INGAT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d?.session || !d.exp || Date.now() >= d.exp) {
      hapusIngat();
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

// Pulihkan sesi dari salinan "ingat saya" bila sesi tab kosong. Mengembalikan sesi aktif (atau null).
export function pulihkanSesiIngat() {
  const aktif = getSession();
  if (aktif) return aktif;
  const d = bacaIngat();
  if (!d) return null;
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(d.session));
  } catch {
    return null;
  }
  return d.session;
}

// Sengaja pakai sessionStorage (bukan localStorage): sesi otomatis hilang saat
// tab/browser ditutup, jadi user harus login lagi. Masih tetap login selama
// tab dibiarkan terbuka / di-refresh.

// Hash SHA-256 (hex) — masih dipakai di halaman Pengaturan buat bikin/ganti
// password (createUser, updateUserPassword, changeOwnPassword di bawah).
// KHUSUS login, verifikasi password TIDAK lagi dilakukan di sini — sudah
// dipindah ke Edge Function verify-login supaya password_hash tidak pernah
// terkirim ke browser (lihat supabase/functions/verify-login).
export async function sha256Hex(text) {
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// timeoutMs (opsional): batalkan permintaan login kalau server tidak menjawab dalam waktu itu. Dipakai aplikasi kasir
// supaya login offline bisa jalan cepat saat server mati; tanpa nilai ini perilakunya sama seperti semula.
export async function login(username, password, { ingat = false, ingatMs = INGAT_MS, timeoutMs = 0 } = {}) {
  const uname = (username || "").trim();
  if (!uname || !password) throw new Error("Username dan password wajib diisi");

  const ctl = timeoutMs ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/verify-login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ username: uname, password, ingat: !!ingat }), // ingat = minta token sesi 7 hari
      ...(ctl ? { signal: ctl.signal } : {}),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
  const user = await res.json().catch(() => null);
  if (!res.ok || !user) {
    const e = new Error(user?.error || "Gagal login");
    e.status = res.status; // dipakai login offline kasir: 5xx (server/tunnel mati) beda dengan 4xx (ditolak server)
    // 429 dari server = akun dikunci sementara; bawa sisa detiknya supaya halaman login bisa menampilkan timer.
    if (res.status === 429 && user?.retry_detik) e.retryDetik = Number(user.retry_detik);
    throw e;
  }

  const session = {
    id: user.id,
    username: user.username,
    nama: user.nama,
    role: user.role,
    entitas: user.entitas || "OPS", // PT tempat akun terikat (OPS = Selma)
    token: user.token || null, // token bertanda tangan untuk fitur Chat (lihat functions/chat)
    // JWT sesi dari verify-login, dipakai HANYA untuk fungsi Kelola User (header x-selma-jwt).
    // Sengaja bukan field "jwt": api.js memakai field itu sebagai Authorization untuk PostgREST.
    jwtUser: user.jwt || null,
    loginAt: new Date().toISOString(),
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  if (ingat) {
    try {
      localStorage.setItem(INGAT_KEY, JSON.stringify({ session, exp: Date.now() + ingatMs }));
    } catch {
      /* penyimpanan penuh/diblokir: sesi tab tetap jalan */
    }
  } else {
    hapusIngat(); // login tanpa dicentang = tidak ada salinan lama yang tersisa
  }
  return session;
}

// Login TANPA server, khusus aplikasi kasir: mencocokkan password dengan verifier yang disimpan saat login online
// terakhir (lib/loginOffline.js). Sesi yang dihasilkan bertanda `offline: true` dan tidak membawa token/JWT.
export async function loginOffline(username, password, { ingatMs = 0 } = {}) {
  const dasar = await verifikasiLoginOffline(username, password);
  const session = { ...dasar, token: null, jwtUser: null, loginAt: new Date().toISOString() };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  if (ingatMs) {
    try {
      // Salinan "tetap masuk" tidak boleh melewati batas 7 hari login offline.
      const exp = Math.min(Date.now() + ingatMs, dasar.offlineBatas || Date.now() + ingatMs);
      localStorage.setItem(INGAT_KEY, JSON.stringify({ session, exp }));
    } catch {
      /* penyimpanan penuh/diblokir: sesi tab tetap jalan */
    }
  }
  return session;
}

export function getSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  hapusIngat();
}

// ---- Pilihan PT untuk Super Appa ----
// Super Appa boleh berpindah PT dari header. Pindah PT = mengganti `entitas` di sesi (PT asli akun disimpan di
// `entitasAsli`), jadi semua menu, baca, dan tulis otomatis mengikuti PT yang dipilih. Halaman dimuat ulang
// setelahnya supaya data & cache PT sebelumnya tidak ikut terbawa.
export function ptAsliSesi() {
  const s = getSession();
  return s ? s.entitasAsli || s.entitas || "OPS" : "OPS";
}

export function gantiPtSesi(kode) {
  const s = getSession();
  if (!s || s.role !== "superappa" || !kode || kode === s.entitas) return false;
  const baru = { ...s, entitasAsli: s.entitasAsli || s.entitas || "OPS", entitas: kode };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(baru));
  const ingat = bacaIngat();
  if (ingat) {
    try {
      localStorage.setItem(INGAT_KEY, JSON.stringify({ session: baru, exp: ingat.exp })); // masa berlaku tidak diperpanjang
    } catch {
      /* abaikan */
    }
  }
  try {
    sessionStorage.removeItem("selma-entitas");
  } catch {
    /* abaikan */
  }
  return true;
}

// ---- Kelola user (dipakai di halaman Pengaturan, khusus superadmin) ----

// Tabel app_users dikunci total dari anon key, jadi ambil daftar user lewat
// Edge Function list-users (service_role) — bukan sb() langsung (lihat
// supabase/functions/list-users).
// Header identitas untuk Edge Function kelola user (server memeriksa role & PT dari JWT ini).
function headerKelolaUser() {
  const jwt = getSession()?.jwtUser;
  return jwt ? { "x-selma-jwt": jwt } : {};
}

export async function listUsers() {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/list-users`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      ...headerKelolaUser(),
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Gagal memuat daftar user");
  return data;
}

// Tabel app_users dikunci total dari anon key, jadi tambah user lewat Edge
// Function create-user (service_role) — bukan sb() langsung (lihat
// supabase/functions/create-user).
export async function createUser({ username, password, nama, role, entitas }) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/create-user`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      ...headerKelolaUser(),
    },
    body: JSON.stringify({ username: (username || "").trim(), password, nama, role, entitas: entitas || "OPS" }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Gagal menambah user");
  return data;
}

// PENTING: dulu fungsi ini PATCH langsung ke app_users pakai anon key. Kalau
// RLS memblokir UPDATE untuk anon, PostgREST tidak melempar error — dia
// balas "sukses" padahal 0 baris ke-update (password_hash lama tidak
// berubah), jadi kelihatan berhasil di UI tapi login pakai password baru
// tetap gagal. Sekarang lewat Edge Function update-user-password
// (service_role) supaya beneran ke-update atau melempar error yang jelas.
export async function updateUserPassword(id, newPassword) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/update-user-password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      ...headerKelolaUser(),
    },
    body: JSON.stringify({ id, newPassword }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || "Gagal mengganti password");
  return data;
}

// Ubah NAMA tampilan user (bukan username login). Sama seperti password: tabel
// app_users dikunci dari anon key, jadi lewat Edge Function update-user-nama
// (service_role, cek JWT sesi lewat header x-selma-jwt).
export async function updateUserNama(id, nama) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/update-user-nama`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      ...headerKelolaUser(),
    },
    body: JSON.stringify({ id, nama: (nama || "").trim() }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || "Gagal mengubah nama");
  return data;
}

// Tabel app_users dikunci total dari anon key, jadi hapus user lewat Edge
// Function delete-user (service_role) — bukan sb() langsung (lihat
// supabase/functions/delete-user).
export async function deleteUser(id) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/delete-user`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      ...headerKelolaUser(),
    },
    body: JSON.stringify({ id }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || "Gagal menghapus user");
  return data;
}

// ---- Ganti password sendiri (dipakai semua role lewat menu di Sidebar) ----
// Beda dengan updateUserPassword (khusus superadmin ubah password user lain
// tanpa perlu tahu password lama): fungsi ini WAJIB verifikasi password lama
// dulu sebelum boleh mengganti, supaya orang lain yang kebetulan lihat sesi
// masih terbuka tidak bisa asal ganti password akun orang.
export async function changeOwnPassword(userId, oldPassword, newPassword) {
  // Verifikasi password lama + simpan password baru dilakukan di Edge
  // Function change-password (service_role), password_hash tidak pernah
  // dibaca lewat anon key dari browser (lihat supabase/functions/change-password).
  const res = await fetch(`${SUPABASE_URL}/functions/v1/change-password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({ userId, oldPassword, newPassword }),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result?.ok) throw new Error(result?.error || "Gagal mengganti password");
}
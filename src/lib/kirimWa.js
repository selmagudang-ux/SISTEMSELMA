import { SUPABASE_URL, SUPABASE_ANON_KEY, normalisasiWa } from "./api";

// =========================================================
// KIRIM WA LANGSUNG (dengan FILE terlampir, bukan tautan) — pemanggil Edge Function `kirim-wa`.
// Server meneruskan ke gateway WhatsApp (Fonnte); token gateway hanya ada di server.
// Satu panggilan = satu penerima; antrean massal + jeda diatur pemanggil (lihat jedaAcak).
// =========================================================
const SESSION_KEY = "selma_session";
const TIMEOUT_MS = 90000; // kirim berkas + jeda antar berkas di server bisa belasan detik

function usernameSaatIni() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "{}").username || "";
  } catch {
    return "";
  }
}

// "0812-3456-7890" / "+62 812..." -> "62812..." ; "" kalau bukan nomor HP Indonesia yang masuk akal.
export function nomorWaTujuan(noHp) {
  const n = normalisasiWa(noHp);
  return /^8\d{7,12}$/.test(n) ? `62${n}` : "";
}

export function jedaAcak(minMs = 4000, maxMs = 9000) {
  return new Promise((r) => setTimeout(r, minMs + Math.random() * (maxMs - minMs)));
}

function keBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
    fr.onerror = () => reject(fr.error || new Error("Gagal membaca berkas."));
    fr.readAsDataURL(blob);
  });
}

// Ambil berkas dari tautan (mis. bukti transfer) supaya bisa dilampirkan sebagai file. null kalau gagal.
export async function unduhSebagaiBerkas(url, namaDasar = "bukti") {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > 6 * 1024 * 1024) return null;
    const mime = blob.type || "image/jpeg";
    const ext = mime.includes("pdf") ? "pdf" : mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
    return new File([blob], `${namaDasar}.${ext}`, { type: mime });
  } catch {
    return null;
  }
}

async function panggil(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/kirim-wa`, {
      method: "POST",
      cache: "no-store",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify({ username: usernameSaatIni(), ...body }),
    });
  } catch (e) {
    if (e?.name === "AbortError") throw new Error("Server terlalu lama menjawab.");
    throw new Error("Gagal terhubung ke server.");
  } finally {
    clearTimeout(timer);
  }
  const hasil = await res.json().catch(() => null);
  if (!res.ok || !hasil || hasil.error) {
    // 404 = Edge Function belum di-deploy: sama artinya dengan "belum diatur".
    const e = new Error(res.status === 404 ? "Fungsi kirim-wa belum di-deploy di server." : hasil?.error || `Gagal mengirim (kode ${res.status}).`);
    e.status = res.status;
    e.kode = res.status === 404 ? "BELUM_DIATUR" : hasil?.kode || "";
    throw e;
  }
  return hasil;
}

// true = server siap kirim; false = belum diatur (token/fungsi belum ada). Error lain (password salah, offline) dilempar.
export async function cekKirimWaSiap(password) {
  try {
    await panggil({ aksi: "cek", password });
    return true;
  } catch (e) {
    if (e.kode === "BELUM_DIATUR") return false;
    throw e;
  }
}

// berkas: [File]. File pertama membawa `pesan` sebagai keterangan, sisanya menyusul.
export async function kirimWaBerkas({ password, nomor, pesan, berkas = [] }) {
  const lampiran = [];
  for (const f of berkas) lampiran.push({ nama: f.name, mime: f.type, base64: await keBase64(f) });
  return panggil({ aksi: "kirim", password, target: nomor, pesan, berkas: lampiran });
}

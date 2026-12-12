import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./api";
import { getSession } from "./auth";

// Tabel pesanan_web hanya bisa dibuka dengan JWT login (bukan anon key), jadi tidak lewat sb().
export async function panggil(path, opsi = {}) {
  const jwt = getSession()?.jwtUser;
  if (!jwt) throw new Error("Keluar lalu login lagi untuk membuka pesanan web.");
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opsi,
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json", Prefer: "return=representation", ...opsi.headers },
  });
  const isi = await res.json().catch(() => null);
  if (!res.ok) throw new Error(res.status === 401 ? "Sesi habis, login lagi." : isi?.message || "Gagal memuat.");
  return isi;
}

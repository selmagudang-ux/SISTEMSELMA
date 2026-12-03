import { SUPABASE_URL, SUPABASE_ANON_KEY, sbUploadFoto, kompresFotoProduk } from "./api";
import { fileAdalahPdf } from "./bukti";

// Sisi HOST LIVE (karyawan): kirim sesi live sendiri lewat Edge Function sesi-live-karyawan.
// Server memverifikasi ID + password di setiap aksi (password hanya dipegang selama form dipakai).
// Sesi yang dikirim berstatus "menunggu" sampai admin menyetujuinya di Penggajian > Sesi Live.
const TIMEOUT_MS = 30000;

async function panggil(aksi, idKaryawan, password, data = {}) {
  const id = String(idKaryawan || "").trim();
  if (!id || !password) throw new Error("ID Karyawan dan password wajib diisi.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/sesi-live-karyawan`, {
      method: "POST",
      cache: "no-store",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify({ aksi, id_karyawan: id, password, data }),
    });
  } catch (e) {
    if (e?.name === "AbortError") throw new Error("Server terlalu lama menjawab. Coba lagi.");
    throw new Error("Gagal terhubung ke server. Periksa koneksi lalu coba lagi.");
  } finally {
    clearTimeout(timer);
  }
  const hasil = await res.json().catch(() => null);
  if (!res.ok || !hasil || hasil.error) throw new Error(hasil?.error || `Permintaan gagal diproses (kode ${res.status}).`);
  return hasil;
}

// Unggah foto/PDF bukti hasil live ke Storage; hasilnya daftar URL untuk dikirim bersama sesi.
export async function unggahBuktiLive(files, tanda = "live") {
  const urls = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (fileAdalahPdf(f)) {
      if (f.size > 10 * 1024 * 1024) throw new Error("PDF terlalu besar (maksimal 10 MB).");
      urls.push(await sbUploadFoto(f, `bukti-live-${Date.now()}-${tanda}-${i + 1}.pdf`));
    } else {
      // Foto tangkapan layar berisi angka: resolusi dijaga cukup tinggi supaya tetap terbaca.
      const kecil = await kompresFotoProduk(f, { maxDim: 1600, quality: 0.88 });
      urls.push(await sbUploadFoto(kecil, `bukti-live-${Date.now()}-${tanda}-${i + 1}.jpg`));
    }
  }
  return urls;
}

export const daftarSesiLiveSaya = (idKaryawan, password) => panggil("daftar", idKaryawan, password).then((r) => r.data || []);
export const kirimSesiLive = (idKaryawan, password, sesi) => panggil("kirim", idKaryawan, password, sesi);
export const hapusSesiLiveSaya = (idKaryawan, password, id) => panggil("hapus", idKaryawan, password, { id });

import { SUPABASE_URL, SUPABASE_ANON_KEY, kredensialGaji } from "./api";

// =========================================================
// GAJI OTOMATIS — pemanggil aksi baru di Edge Function gaji-admin:
//   pengaturan_daftar / pengaturan_simpan / hitung_otomatis
// plus sesi live host (gaji per jam): sesi_live_daftar / sesi_live_simpan / sesi_live_hapus
// Tarif gaji disimpan di tabel gaji_pengaturan yang terkunci dari anon key, jadi semua
// baca/tulis lewat gaji-admin. Bentuk request sama dengan aksi gaji lainnya:
//   { username, password, aksi, data } — server memverifikasi ulang password di setiap aksi.
// Sengaja dipisah dari api.js (yang sudah sangat besar); logika hitungnya ada di server.
// =========================================================
const SESSION_KEY = "selma_session";
const TIMEOUT_MS = 30000;

function usernameSaatIni() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "{}").username || "";
  } catch {
    return "";
  }
}

async function panggilGajiAdmin(aksi, passwordAdmin, data = {}) {
  if (!passwordAdmin) throw new Error("Password admin wajib diisi.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/gaji-admin`, {
      method: "POST",
      cache: "no-store",
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ aksi, username: usernameSaatIni(), ...kredensialGaji(passwordAdmin), data }),
    });
  } catch (e) {
    if (e?.name === "AbortError") throw new Error("Server terlalu lama menjawab. Coba lagi.");
    throw new Error("Gagal terhubung ke server. Periksa koneksi lalu coba lagi.");
  } finally {
    clearTimeout(timer);
  }
  const hasil = await res.json().catch(() => null);
  if (!res.ok || !hasil || hasil.error) {
    throw new Error(hasil?.error || `Permintaan gagal diproses (kode ${res.status}).`);
  }
  return hasil;
}

// Pengaturan gaji semua karyawan satu perusahaan.
// Hasil: [{ karyawan_id, tipe_gaji, tarif, pembagi_hari, premi_jabatan, premi_kehadiran, tarif_lembur }]
export const daftarPengaturanGaji = (passwordAdmin, entitas) =>
  panggilGajiAdmin("pengaturan_daftar", passwordAdmin, { entitas }).then((r) => r.data || []);

// Simpan pengaturan banyak karyawan sekaligus (maks 200 baris).
// baris: [{ karyawan_id, tipe_gaji: "harian"|"bulanan"|"per_jam", tarif, pembagi_hari, premi_jabatan, premi_kehadiran, tarif_lembur }]
// Hasil per baris: [{ index, ok, error? }] — sebagian bisa berhasil dan sebagian gagal.
export const simpanPengaturanGaji = (passwordAdmin, baris, entitas) =>
  panggilGajiAdmin("pengaturan_simpan", passwordAdmin, { baris, entitas }).then((r) => r.hasil || []);

// Hitung komponen gaji satu periode dari absensi (server tidak menyimpan apa pun).
// periode: "2026-10" | "2026-10-10" | "2026-10-01_2026-10-15"
// tipeGaji (opsional): "harian" | "bulanan" | "per_jam" = hanya hitung karyawan bertipe itu; kosong = semua.
// Karyawan "per_jam" (host live): gaji_pokok = tarif per jam x total jam sesi live di periode; tanpa premi/bonus.
// ringkasan-nya juga membawa jumlah_sesi dan total_jam.
// Hasil: { data: [{ karyawan_id, gaji_pokok, premi_jabatan, premi_kehadiran, bonus, ringkasan, catatan }],
//          dilewati: [{ karyawan_id, alasan }], lainTipe: jumlah karyawan tipe lain yang tidak ikut dihitung }
export const hitungGajiOtomatis = (passwordAdmin, periode, entitas, tipeGaji) =>
  panggilGajiAdmin("hitung_otomatis", passwordAdmin, { periode, entitas, tipe_gaji: tipeGaji || null }).then((r) => ({
    data: r.data || [],
    dilewati: r.dilewati || [],
    lainTipe: r.lain_tipe || 0,
  }));

// ---- Sesi live host (karyawan bertipe gaji "per_jam"): jam live diinput manual per sesi ----

// Daftar sesi live perusahaan (terbaru dulu, maks 1000). opsi: { periode?, karyawanId? }
// Hasil: [{ id, karyawan_id, tanggal ("YYYY-MM-DD"), shift, durasi_jam, gmv, catatan, bukti_urls, status, diajukan_oleh, alasan_tolak, dibuat_oleh, dibuat_pada }]
export const daftarSesiLive = (passwordAdmin, entitas, opsi = {}) =>
  panggilGajiAdmin("sesi_live_daftar", passwordAdmin, {
    entitas,
    status: opsi.status || undefined,
    periode: opsi.periode || undefined,
    karyawan_id: opsi.karyawanId || undefined,
  }).then((r) => r.data || []);

// Simpan satu sesi live. sesi: { id? (isi untuk mengubah), karyawan_id, tanggal, durasi_jam (jam, maks 24), catatan? }
// Server menolak bila karyawannya belum bertipe gaji "per_jam".
export const simpanSesiLive = (passwordAdmin, sesi, entitas) =>
  panggilGajiAdmin("sesi_live_simpan", passwordAdmin, { ...sesi, entitas });

// Bukti live (foto/PDF durasi & GMV) semua sesi DISETUJUI seorang host di sebuah periode gaji, untuk dilampirkan di
// pengajuan gaji host live. Hasil: { urls: [url unik], jumlahSesi }. Sesi menunggu/ditolak tidak ikut.
export async function buktiLiveHost(passwordAdmin, entitas, karyawanId, periode) {
  const sesi = await daftarSesiLive(passwordAdmin, entitas, { periode, karyawanId, status: "disetujui" });
  const urls = [...new Set((sesi || []).flatMap((x) => (Array.isArray(x.bukti_urls) ? x.bukti_urls : [])).filter(Boolean))];
  return { urls, jumlahSesi: (sesi || []).length };
}

// Hapus satu sesi live berdasarkan id.
export const hapusSesiLive = (passwordAdmin, id, entitas) =>
  panggilGajiAdmin("sesi_live_hapus", passwordAdmin, { id, entitas });

// Keputusan admin atas sesi kiriman host (status "menunggu"): keputusan "setuju" | "tolak" (tolak wajib alasan).
// Hanya sesi berstatus disetujui yang ikut dihitung di hitung_otomatis.
export const putuskanSesiLive = (passwordAdmin, id, keputusan, alasan, entitas) =>
  panggilGajiAdmin("sesi_live_putuskan", passwordAdmin, { id, keputusan, alasan: alasan || undefined, entitas });

import { sb, sbAll } from "./api";
import { entitasAbsensi, getAbsensiSettings, updateAbsensiSettings } from "./absensi";

// =========================================================
// JADWAL KERJA — satu baris per karyawan per tanggal (tabel `jadwal_kerja`, lihat karyawan_jadwal_kerja.sql).
// Nama shift mengacu ke Daftar Shift di SDM > Pengaturan (absensi_settings.shift_list), jadi jam kerjanya
// satu sumber dengan absensi. Aturan: 3 shift standar + libur tepat 1 hari per minggu per karyawan.
// =========================================================

export const LIBUR = "LIBUR";
export const LIBUR_PER_MINGGU = 1;

// Shift rutin: ikut masuk Daftar Shift absen (SDM > Pengaturan).
export const SHIFT_STANDAR = [
  { nama: "Pagi", jam_masuk: "08:00", jam_pulang: "17:00" },
  { nama: "Siang", jam_masuk: "11:00", jam_pulang: "20:00" },
];

// Hanya ada di jadwal (untuk saling backup): TIDAK masuk Daftar Shift absen.
export const SHIFT_JADWAL_SAJA = [{ nama: "Full Day", jam_masuk: "08:00", jam_pulang: "20:00" }];

export const isCadangan = (nama) =>
  SHIFT_JADWAL_SAJA.some((s) => s.nama.toLowerCase() === String(nama || "").toLowerCase());

// Jadwal satu rentang tanggal untuk satu PT → [{ karyawan_id, tanggal, shift, libur }]
export async function listJadwal(tglAwal, tglAkhir, entitas = entitasAbsensi()) {
  const q =
    `jadwal_kerja?select=karyawan_id,tanggal,shift,libur` +
    `&entitas=eq.${encodeURIComponent(entitas)}&tanggal=gte.${tglAwal}&tanggal=lte.${tglAkhir}&order=tanggal`;
  return (await sbAll(q)) || [];
}

// Simpan perubahan sekaligus.
//  ubah : [{ karyawan_id, tanggal, nilai }]  nilai = nama shift | LIBUR
//  hapus: [{ karyawan_id, tanggal }]         sel yang dikosongkan
export async function simpanJadwal({ ubah = [], hapus = [] }, entitas = entitasAbsensi()) {
  if (ubah.length) {
    const rows = ubah.map((r) => ({
      entitas,
      karyawan_id: r.karyawan_id,
      tanggal: r.tanggal,
      shift: r.nilai === LIBUR ? null : r.nilai,
      libur: r.nilai === LIBUR,
      updated_at: new Date().toISOString(),
    }));
    await sb("jadwal_kerja?on_conflict=karyawan_id,tanggal", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: JSON.stringify(rows),
    });
  }
  // Hapus dikelompokkan per tanggal (maks 7 request per minggu).
  const perTanggal = {};
  hapus.forEach((r) => { (perTanggal[r.tanggal] ||= []).push(r.karyawan_id); });
  for (const [tgl, ids] of Object.entries(perTanggal)) {
    await sb(`jadwal_kerja?tanggal=eq.${tgl}&karyawan_id=in.(${ids.join(",")})`, { method: "DELETE" });
  }
}

// Pastikan shift rutin (Pagi, Siang) ada di Daftar Shift PT ini. Shift lain yang sudah ada TIDAK diubah.
export async function pasangShiftStandar(entitas = entitasAbsensi()) {
  const settings = await getAbsensiSettings(entitas);
  const ada = Array.isArray(settings?.shift_list) ? settings.shift_list : [];
  const namaAda = new Set(ada.map((s) => String(s.nama || "").trim().toLowerCase()));
  const tambah = SHIFT_STANDAR.filter((s) => !namaAda.has(s.nama.toLowerCase())).map(({ nama, jam_masuk, jam_pulang }) => ({ nama, jam_masuk, jam_pulang }));
  if (tambah.length === 0) return false;
  await updateAbsensiSettings({ shift_list: [...ada, ...tambah] }, entitas);
  return true;
}

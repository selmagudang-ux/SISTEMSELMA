import { sb } from "./api";
import { entitasAbsensi } from "./absensi";

// =========================================================
// STRUKTUR DIVISI — Divisi -> Bagian + Kepala Divisi (tabel `divisi_struktur`, lihat karyawan_struktur_divisi.sql).
// Karyawan menyimpan NAMA divisi & bagian sebagai teks (kolom karyawan.divisi / karyawan.bagian), jadi mengganti
// nama divisi/bagian di sini ikut mengganti teks itu di karyawan (lihat gantiNama* di bawah).
// =========================================================

const enc = encodeURIComponent;

export async function listDivisi(entitas = entitasAbsensi()) {
  const rows = await sb(`divisi_struktur?select=*&entitas=eq.${enc(entitas)}&order=urutan,nama`);
  return (rows || []).map((r) => ({ ...r, bagian: Array.isArray(r.bagian) ? r.bagian : [] }));
}

export async function tambahDivisi({ nama, urutan = 99, bagian = [], kepala_karyawan_id = null }, entitas = entitasAbsensi()) {
  return sb("divisi_struktur", {
    method: "POST",
    body: JSON.stringify({ entitas, nama, urutan, bagian, kepala_karyawan_id }),
  });
}

export async function ubahDivisi(id, patch) {
  return sb(`divisi_struktur?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export async function hapusDivisi(id) {
  return sb(`divisi_struktur?id=eq.${id}`, { method: "DELETE" });
}

// Ganti nama divisi di semua karyawan PT ini.
export async function gantiNamaDivisiKaryawan(lama, baru, entitas = entitasAbsensi()) {
  return sb(`karyawan?entitas=eq.${enc(entitas)}&divisi=eq.${enc(lama)}`, { method: "PATCH", body: JSON.stringify({ divisi: baru }) });
}

// Ganti nama bagian (di dalam satu divisi) di semua karyawan PT ini.
export async function gantiNamaBagianKaryawan(divisi, lama, baru, entitas = entitasAbsensi()) {
  return sb(`karyawan?entitas=eq.${enc(entitas)}&divisi=eq.${enc(divisi)}&bagian=eq.${enc(lama)}`, {
    method: "PATCH",
    body: JSON.stringify({ bagian: baru }),
  });
}

export const rapikan = (v) => String(v ?? "").trim();

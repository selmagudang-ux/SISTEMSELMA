// =========================================================
// ISI OTOMATIS JADWAL KERJA — hanya mengisi sel yang masih kosong.
// Tidak ada aturan antar-orang atau antar-bagian. Libur 1 hari per orang: MAJU satu hari dari minggu lalu
// (Senin -> Selasa, ..., Minggu -> Senin). Yang belum punya jadwal minggu lalu disebar merata.
// hari lainnya diisi shift yang biasa dipakai orang itu minggu ini (kalau belum ada: Pagi).
// =========================================================
const kecil = (s) => String(s || "").trim().toLowerCase();

// baris: karyawan sesuai urutan tabel. draft: { "id|tanggal": nilai }.
// Hasil: { baru, terisi, catatan }
export function isiJadwalOtomatis({ baris, tanggal, draft, reguler, LIBUR, liburLalu = {} }) {
  const baru = { ...draft };
  const k = (o, i) => `${o.id}|${tanggal[i]}`;
  const ambil = (o, i) => baru[k(o, i)];
  const PAGI = reguler.find((n) => kecil(n) === "pagi") || reguler[0];
  let terisi = 0;
  const set = (o, i, v) => { baru[k(o, i)] = v; terisi++; };

  // 1a) Yang punya libur minggu lalu: maju satu hari. Kalau hari itu sudah diisi manual, pakai hari kosong berikutnya.
  baris.forEach((o) => {
    if (liburLalu[o.id] === undefined || tanggal.some((_, i) => ambil(o, i) === LIBUR)) return;
    for (let n = 1; n <= 7; n++) {
      const i = (liburLalu[o.id] + n) % 7;
      if (!ambil(o, i)) { set(o, i, LIBUR); break; }
    }
  });

  // 1b) Sisanya: maju berurutan dari orang di atasnya, disebar merata.
  const hitung = Array(7).fill(0);
  baris.forEach((o) => tanggal.forEach((_, i) => { if (ambil(o, i) === LIBUR) hitung[i]++; }));
  let berikut = 0;
  baris.forEach((o) => {
    if (!tanggal.some((_, i) => ambil(o, i) === LIBUR)) {
      const pilihan = [0, 1, 2, 3, 4, 5, 6]
        .filter((i) => !ambil(o, i))
        .sort((x, y) => ((x - berikut + 7) % 7) - ((y - berikut + 7) % 7));
      if (pilihan.length) {
        const hari = pilihan.reduce((x, y) => (hitung[y] < hitung[x] ? y : x));
        set(o, hari, LIBUR);
        hitung[hari]++;
      }
    }
    const libur = tanggal.findIndex((_, i) => ambil(o, i) === LIBUR);
    if (libur >= 0) berikut = (libur + 1) % 7;
  });

  // 2) Hari kerja: shift yang paling sering dipakai orang itu minggu ini (dari isian manual).
  baris.forEach((o) => {
    const n = {};
    tanggal.forEach((_, i) => { const v = draft[k(o, i)]; if (reguler.includes(v)) n[v] = (n[v] || 0) + 1; });
    const utama = Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || PAGI;
    tanggal.forEach((_, i) => { if (!ambil(o, i)) set(o, i, utama); });
  });

  return { baru, terisi, catatan: [] };
}

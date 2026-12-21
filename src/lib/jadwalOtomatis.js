// =========================================================
// ISI OTOMATIS JADWAL KERJA — hanya mengisi sel yang masih kosong.
// Aturan tim ada di ATURAN. Bagian/divisi dicocokkan dari potongan namanya,
// orang dicocokkan dari awal salah satu kata namanya.
// =========================================================
export const ATURAN = {
  // Satu libur -> rekannya Full Day. Saat sama-sama masuk, beda shift.
  backup: { label: "admin", kunci: ["admin"] },
  // Anggota tiap kelompok dibagi ke pagi dan siang (dihitung per bagian, tidak digabung).
  bedaShift: [
    { label: "checker", kunci: ["checker"] },
    { label: "packing", kunci: ["packing"] },
    { label: "toko offline", kunci: ["offline"] },
  ],
  pasanganBedaShift: ["desta", "jaya"],
};

const HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const kecil = (s) => String(s || "").trim().toLowerCase();

// baris: karyawan sesuai urutan tabel. draft: { "id|tanggal": nilai }.
// Hasil: { baru, terisi, catatan }
export function isiJadwalOtomatis({ baris, tanggal, draft, reguler, fullDay, LIBUR }) {
  const baru = { ...draft };
  const k = (o, i) => `${o.id}|${tanggal[i]}`;
  const ambil = (o, i) => (o ? baru[k(o, i)] : undefined);
  const PAGI = reguler.find((n) => kecil(n) === "pagi") || reguler[0];
  const SIANG = reguler.find((n) => kecil(n) === "siang") || reguler[1] || reguler[0];
  let terisi = 0;
  const otomatis = new Set(); // sel yang diisi fungsi ini (boleh disesuaikan lagi)
  const set = (o, i, v) => { baru[k(o, i)] = v; otomatis.add(k(o, i)); terisi++; };

  const kata = (o) => kecil(o.nama).split(/\s+/);
  const cari = (nama) => baris.find((o) => kata(o).includes(nama)) || baris.find((o) => kata(o).some((w) => w.startsWith(nama)));
  // Anggota kelompok: dilihat dari bagian atau divisinya.
  const anggota = (g) => baris.filter((o) => g.kunci.some((x) => kecil(o.bagian).includes(x) || kecil(o.divisi).includes(x)));
  const admin = anggota(ATURAN.backup);
  const kelompok = [{ label: ATURAN.backup.label, orang: admin }, ...ATURAN.bedaShift.map((g) => ({ label: g.label, orang: anggota(g) }))];
  const [p, q] = ATURAN.pasanganBedaShift.map(cari);

  // 1) Libur: maju berurutan dari orang di atasnya, disebar merata, satu kelompok jangan libur semua.
  const hitung = Array(7).fill(0);
  baris.forEach((o) => tanggal.forEach((_, i) => { if (ambil(o, i) === LIBUR) hitung[i]++; }));
  let berikut = 0;
  baris.forEach((o) => {
    if (!tanggal.some((_, i) => ambil(o, i) === LIBUR)) {
      const kosong = [0, 1, 2, 3, 4, 5, 6].filter((i) => !ambil(o, i));
      const aman = kosong.filter((i) => {
        // admin: cukup satu orang yang libur per hari
        if (admin.includes(o) && admin.some((x) => x !== o && ambil(x, i) === LIBUR)) return false;
        return !kelompok.some((g) => g.orang.length > 1 && g.orang.includes(o) && g.orang.every((x) => x === o || ambil(x, i) === LIBUR));
      });
      const pilihan = (aman.length ? aman : kosong).sort((x, y) => ((x - berikut + 7) % 7) - ((y - berikut + 7) % 7));
      if (pilihan.length) {
        const hari = pilihan.reduce((x, y) => (hitung[y] < hitung[x] ? y : x));
        set(o, hari, LIBUR);
        hitung[hari]++;
      }
    }
    const libur = tanggal.findIndex((_, i) => ambil(o, i) === LIBUR);
    if (libur >= 0) berikut = (libur + 1) % 7;
  });

  // Shift yang paling sering dipakai orang itu minggu ini (dari isian manual).
  const utama = (o) => {
    const n = {};
    tanggal.forEach((_, i) => { const v = draft[k(o, i)]; if (reguler.includes(v)) n[v] = (n[v] || 0) + 1; });
    return Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0];
  };
  const lawan = (v) => (v === SIANG ? PAGI : SIANG);
  const shiftBiasa = (v) => v === PAGI || v === SIANG;

  for (let i = 0; i < 7; i++) {
    const isi = (o, v) => { if (o && !ambil(o, i)) set(o, i, v); };
    // 2) Admin: ada yang libur -> yang masuk Full Day.
    if (admin.some((o) => ambil(o, i) === LIBUR)) admin.forEach((o) => isi(o, fullDay));
    // 3) Pasangan beda shift.
    if (p && q) {
      [[p, q], [q, p]].forEach(([o, lain]) => {
        if (ambil(o, i)) return;
        // lawan dari pasangannya; kalau belum terisi, lawan dari rekan sebagiannya
        const acuan = [lain, ...kelompok.filter((g) => g.orang.includes(o)).flatMap((g) => g.orang)]
          .map((x) => ambil(x, i)).find(shiftBiasa);
        isi(o, acuan ? lawan(acuan) : utama(o) || PAGI);
      });
    }
    // 4) Tiap kelompok dibagi: isi shift yang orangnya paling sedikit.
    kelompok.forEach(({ orang }) => {
      orang.forEach((o) => {
        const pagi = orang.filter((x) => ambil(x, i) === PAGI).length;
        const siang = orang.filter((x) => ambil(x, i) === SIANG).length;
        isi(o, pagi === siang ? utama(o) || PAGI : pagi < siang ? PAGI : SIANG);
      });
    });
    // 5) Lainnya pakai shift yang biasa dipakai.
    baris.forEach((o) => isi(o, utama(o) || PAGI));
  }

  // Cek akhir (termasuk isian manual).
  const catatan = [];
  const kosongnya = kelompok.filter((g) => !g.orang.length).map((g) => g.label);
  if (kosongnya.length) catatan.push(`bagian tidak ditemukan di tabel: ${kosongnya.join(", ")}`);
  for (let i = 0; i < 7; i++) {
    if (admin.filter((o) => ambil(o, i) === LIBUR).length > 1) catatan.push(`${HARI[i]}: admin libur lebih dari satu`);
    kelompok.forEach((g) => {
      const v = g.orang.map((o) => ambil(o, i)).filter((x) => x && x !== LIBUR);
      if (v.length > 1 && v.every((x) => x === v[0] && x !== fullDay)) catatan.push(`${HARI[i]}: ${g.label} satu shift semua`);
    });
    if (p && q && shiftBiasa(ambil(p, i)) && ambil(p, i) === ambil(q, i)) catatan.push(`${HARI[i]}: ${p.nama} dan ${q.nama} satu shift`);
  }
  return { baru, terisi, catatan };
}

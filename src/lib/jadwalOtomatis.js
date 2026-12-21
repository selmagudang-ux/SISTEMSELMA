// =========================================================
// ISI OTOMATIS JADWAL KERJA — hanya mengisi sel yang masih kosong.
// Aturan tim ada di ATURAN; ubah di sini kalau orang/divisinya berganti.
// Divisi dicocokkan dari potongan namanya, orang dicocokkan dari awal salah satu kata namanya ("isti" cocok dengan "Istiyanah").
// =========================================================
export const ATURAN = {
  divisiSelaluPagi: "gudang",
  divisiWajibAdaSiang: "offline",
  salingBackup: ["nurul", "isti"], // beda shift, tidak libur bersamaan; satu libur -> satunya Full Day
  jikaPagiMakaSiang: ["jaya", "desta"], // Jaya pagi -> Desta siang
  bedaShift: ["desta", "sapna"], // tidak pernah satu shift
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
  // Kata yang sama persis didahulukan, baru yang berawalan nama itu.
  const cari = (nama) => baris.find((o) => kata(o).includes(nama)) || baris.find((o) => kata(o).some((w) => w.startsWith(nama)));
  const diDivisi = (o, d) => kecil(o.divisi).includes(d);
  const [a, b] = ATURAN.salingBackup.map(cari);
  const [jaya, desta] = ATURAN.jikaPagiMakaSiang.map(cari);
  const sapna = cari(ATURAN.bedaShift[1]);
  const offline = baris.filter((o) => diDivisi(o, ATURAN.divisiWajibAdaSiang));

  // 1) Libur: maju berurutan dari orang di atasnya, disebar merata, hindari bentrok.
  const hitung = Array(7).fill(0);
  baris.forEach((o) => tanggal.forEach((_, i) => { if (ambil(o, i) === LIBUR) hitung[i]++; }));
  let berikut = 0;
  baris.forEach((o) => {
    if (!tanggal.some((_, i) => ambil(o, i) === LIBUR)) {
      const kosong = [0, 1, 2, 3, 4, 5, 6].filter((i) => !ambil(o, i));
      const aman = kosong.filter((i) => {
        if (a && b && (o === a || o === b) && ambil(o === a ? b : a, i) === LIBUR) return false;
        // jangan sampai seluruh offline store libur di hari yang sama
        if (offline.length > 1 && offline.includes(o) && offline.every((x) => x === o || ambil(x, i) === LIBUR)) return false;
        return true;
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
  const khusus = [...(a && b ? [a, b] : []), jaya, desta, sapna].filter(Boolean);

  for (let i = 0; i < 7; i++) {
    const isi = (o, v) => { if (o && !ambil(o, i)) set(o, i, v); };
    // 2) Gudang selalu pagi.
    baris.filter((o) => diDivisi(o, ATURAN.divisiSelaluPagi)).forEach((o) => isi(o, PAGI));
    // 3) Saling backup: satu libur, satunya Full Day.
    if (a && b) {
      if (ambil(a, i) === LIBUR && ambil(b, i) !== LIBUR) isi(b, fullDay);
      if (ambil(b, i) === LIBUR && ambil(a, i) !== LIBUR) isi(a, fullDay);
      // Sama-sama masuk: satu pagi, satu siang.
      const vb = ambil(b, i);
      isi(a, vb === PAGI || vb === SIANG ? lawan(vb) : utama(a) || (utama(b) ? lawan(utama(b)) : PAGI));
      isi(b, lawan(ambil(a, i)));
    }
    // 4) Jaya, Desta, Sapna.
    if (jaya && !ambil(jaya, i)) isi(jaya, ambil(desta, i) === PAGI ? SIANG : utama(jaya) || PAGI);
    if (desta && !ambil(desta, i)) {
      const s = ambil(sapna, i);
      let v = utama(desta) || SIANG;
      if (ambil(jaya, i) === PAGI) v = SIANG;
      else if (s === PAGI || s === SIANG) v = lawan(s);
      else if (ambil(jaya, i) === SIANG) v = PAGI;
      isi(desta, v);
    }
    if (sapna && !ambil(sapna, i)) {
      const d = ambil(desta, i);
      isi(sapna, d === PAGI || d === SIANG ? lawan(d) : utama(sapna) || PAGI);
    }
    // 5) Sisanya pakai shift yang biasa dipakai.
    baris.filter((o) => !khusus.includes(o)).forEach((o) => isi(o, utama(o) || PAGI));
    // 6) Offline store harus ada yang siang (Full Day ikut dihitung).
    if (offline.length && !offline.some((o) => [SIANG, fullDay].includes(ambil(o, i)))) {
      const ganti = [...offline]
        .sort((x, y) => khusus.includes(x) - khusus.includes(y))
        .find((o) => otomatis.has(k(o, i)) && ambil(o, i) !== LIBUR && !(o === desta && ambil(jaya, i) === SIANG));
      if (ganti) baru[k(ganti, i)] = SIANG;
    }
  }

  // Cek akhir (termasuk isian manual).
  const catatan = [];
  const hilang = [...ATURAN.salingBackup, ...ATURAN.jikaPagiMakaSiang, ATURAN.bedaShift[1]].filter((n) => !cari(n));
  if (hilang.length) catatan.push(`nama tidak ditemukan di tabel: ${hilang.join(", ")}`);
  const kerja = (v) => v && v !== LIBUR;
  for (let i = 0; i < 7; i++) {
    if (offline.length && !offline.some((o) => [SIANG, fullDay].includes(ambil(o, i)))) catatan.push(`${HARI[i]}: offline store tidak ada yang siang`);
    if (a && b && ambil(a, i) === LIBUR && ambil(b, i) === LIBUR) catatan.push(`${HARI[i]}: ${a.nama} dan ${b.nama} libur bersamaan`);
    if (ambil(jaya, i) === PAGI && kerja(ambil(desta, i)) && ambil(desta, i) !== SIANG) catatan.push(`${HARI[i]}: ${jaya.nama} pagi tapi ${desta.nama} tidak siang`);
    if (a && b && kerja(ambil(a, i)) && ambil(a, i) === ambil(b, i)) catatan.push(`${HARI[i]}: ${a.nama} dan ${b.nama} satu shift`);
    if (desta && sapna && kerja(ambil(desta, i)) && ambil(desta, i) === ambil(sapna, i)) catatan.push(`${HARI[i]}: ${desta.nama} dan ${sapna.nama} satu shift`);
  }
  return { baru, terisi, catatan };
}

// =========================================================
// SALJU NATAL — lapisan hiasan di atas layar, tidak menghalangi klik.
// Salju: otomatis tiap 20–30 Desember (coba: ?salju=1).
// Tahun baru: kembang api + ucapan tiap 31 Desember – 5 Januari (coba: ?tahunbaru=1).
// Ubah MULAI / SELESAI / JUMLAH di bawah kalau mau.
// =========================================================
const MULAI = 20; // tanggal Desember
const SELESAI = 30;
// Idul Fitri bergeser tiap tahun: isi satu baris per tahun (mulai, selesai, tahun Hijriah).
const LEBARAN = [
  { mulai: "2027-03-09", selesai: "2027-03-17", hijriah: 1448 },
];
const JUMLAH = 90; // butir salju di layar komputer (di HP otomatis lebih sedikit)

const KUNCI = "selma_tema_musim"; // "mati" kalau pengguna mematikan tema
let hentikan = null; // diisi selama tema sedang tampil

// Tema yang berlaku hari ini, atau null kalau tidak ada.
export function cekTema() {
  const kini = new Date();
  const des = kini.getMonth() === 11;
  const musim = des && kini.getDate() >= MULAI && kini.getDate() <= SELESAI;
  const coba = new URLSearchParams(window.location.search);
  const tahunBaru = coba.has("tahunbaru") || (!coba.has("salju") && ((des && kini.getDate() === 31) || (kini.getMonth() === 0 && kini.getDate() <= 5)));
  // Tanggal hari ini menurut jam perangkat, format YYYY-MM-DD.
  const hariIni = [kini.getFullYear(), kini.getMonth() + 1, kini.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const lebaran = coba.has("lebaran")
    ? LEBARAN[LEBARAN.length - 1]
    : !coba.has("salju") && !coba.has("tahunbaru") && LEBARAN.find((l) => hariIni >= l.mulai && hariIni <= l.selesai);
  if (!lebaran && !tahunBaru && !musim && !coba.has("salju")) return null;
  return {
    jenis: lebaran ? "lebaran" : tahunBaru ? "tahunbaru" : "salju",
    hijriah: lebaran && lebaran.hijriah,
    tahun: des ? kini.getFullYear() + 1 : kini.getFullYear(),
  };
}

export function temaNyala() {
  try {
    return localStorage.getItem(KUNCI) !== "mati";
  } catch {
    return true;
  }
}

export function aturTema(nyala) {
  try {
    localStorage.setItem(KUNCI, nyala ? "nyala" : "mati");
  } catch {
    /* penyimpanan diblokir: pilihan hanya berlaku sampai halaman dimuat ulang */
  }
  if (nyala) tampilkan();
  else if (hentikan) hentikan();
}

export function pasangSalju() {
  if (temaNyala()) tampilkan();
}

function tampilkan() {
  const tema = cekTema();
  if (!tema || hentikan) return;

  const kanvas = document.createElement("canvas");
  kanvas.className = "print:hidden";
  kanvas.setAttribute("aria-hidden", "true");
  kanvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999";
  document.body.appendChild(kanvas);
  const g = kanvas.getContext("2d");

  let lebar = 0;
  let tinggi = 0;
  const ukur = () => {
    lebar = kanvas.width = window.innerWidth;
    tinggi = kanvas.height = window.innerHeight;
  };
  ukur();
  window.addEventListener("resize", ukur);
  hentikan = () => {
    window.removeEventListener("resize", ukur);
    kanvas.remove(); // loop animasi berhenti sendiri begitu kanvas dilepas
    document.querySelectorAll("[data-ucapan]").forEach((el) => el.remove());
    hentikan = null;
  };
  if (tema.jenis === "lebaran") {
    pasangKetupat(g, () => [lebar, tinggi], tema.hijriah);
    return;
  }
  if (tema.jenis === "tahunbaru") {
    pasangKembangApi(g, () => [lebar, tinggi], tema.tahun);
    return;
  }

  pasangUcapan(`Selamat Natal dan Tahun Baru ${tema.tahun}`, "#7f1d1d");

  const butir = Array.from({ length: lebar < 640 ? Math.round(JUMLAH / 2) : JUMLAH }, () => ({
    x: Math.random() * lebar,
    y: Math.random() * tinggi,
    r: 1 + Math.random() * 2.5,
    laju: 20 + Math.random() * 40, // piksel per detik
    fase: Math.random() * Math.PI * 2,
  }));

  let lalu = performance.now();
  const gambar = (t) => {
    if (!g.canvas.isConnected) return;
    const dt = Math.min((t - lalu) / 1000, 0.05);
    lalu = t;
    g.clearRect(0, 0, lebar, tinggi);
    // Di tema terang salju putih tidak kelihatan, jadi dibuat kebiruan.
    g.fillStyle = document.documentElement.getAttribute("data-theme") === "light" ? "rgba(122,162,204,.7)" : "rgba(255,255,255,.75)";
    butir.forEach((b) => {
      b.y += b.laju * dt;
      b.fase += dt;
      b.x += Math.sin(b.fase) * 12 * dt;
      if (b.y > tinggi + 5) {
        b.y = -5;
        b.x = Math.random() * lebar;
      }
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.fill();
    });
    requestAnimationFrame(gambar); // otomatis berhenti saat tab tidak terlihat
  };
  requestAnimationFrame(gambar);
}

// ---------- Tahun baru ----------
function pasangKembangApi(g, ukuran, tahun) {
  pasangUcapan(`Selamat Tahun Baru ${tahun}`, "#1e1b4b");

  let percik = [];
  let lalu = performance.now();
  let tunggu = 0; // detik sampai ledakan berikutnya

  const ledakkan = () => {
    const [lebar, tinggi] = ukuran();
    const x = lebar * (0.1 + Math.random() * 0.8);
    const y = tinggi * (0.1 + Math.random() * 0.4);
    const warna = [45, 340, 190, 130, 275][Math.floor(Math.random() * 5)];
    const jumlah = lebar < 640 ? 30 : 55;
    for (let i = 0; i < jumlah; i++) {
      const arah = (Math.PI * 2 * i) / jumlah;
      const laju = 60 + Math.random() * 110;
      percik.push({ x, y, vx: Math.cos(arah) * laju, vy: Math.sin(arah) * laju, umur: 1, warna });
    }
  };

  const gambar = (t) => {
    if (!g.canvas.isConnected) return;
    const dt = Math.min((t - lalu) / 1000, 0.05);
    lalu = t;
    const [lebar, tinggi] = ukuran();
    g.clearRect(0, 0, lebar, tinggi);
    tunggu -= dt;
    if (tunggu <= 0) {
      ledakkan();
      tunggu = 0.6 + Math.random() * 1.2;
    }
    percik = percik.filter((p) => (p.umur -= dt * 0.7) > 0);
    g.lineWidth = 2;
    percik.forEach((p) => {
      p.vy += 60 * dt; // gravitasi
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.strokeStyle = `hsla(${p.warna}, 90%, 55%, ${p.umur})`;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - p.vx * 0.06, p.y - p.vy * 0.06);
      g.stroke();
    });
    requestAnimationFrame(gambar);
  };
  requestAnimationFrame(gambar);
}

// ---------- Ucapan di bagian bawah layar ----------
function pasangUcapan(teks, latar) {
  const ucapan = document.createElement("div");
  ucapan.className = "print:hidden";
  ucapan.dataset.ucapan = "";
  ucapan.textContent = teks;
  ucapan.style.cssText =
    "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);pointer-events:none;z-index:9999;" +
    "width:max-content;max-width:90vw;text-align:center;padding:8px 18px;border-radius:999px;" +
    `background:${latar};color:#fde68a;font-weight:700;font-size:14px`;
  document.body.appendChild(ucapan);
  // Ucapan hilang sendiri setelah 10 detik; animasinya tetap jalan.
  setTimeout(() => ucapan.remove(), 10000);
}

// ---------- Idul Fitri ----------
function pasangKetupat(g, ukuran, hijriah) {
  pasangUcapan(`Selamat Idul Fitri ${hijriah} H, mohon maaf lahir dan batin`, "#14532d");

  const [lebarAwal, tinggiAwal] = ukuran();
  const ketupat = Array.from({ length: lebarAwal < 640 ? 9 : 18 }, () => ({
    x: Math.random() * lebarAwal,
    y: Math.random() * tinggiAwal,
    s: 8 + Math.random() * 7, // setengah diagonal
    laju: 18 + Math.random() * 28,
    fase: Math.random() * Math.PI * 2,
  }));

  const satu = (k) => {
    const s = k.s;
    g.save();
    g.translate(k.x, k.y);
    g.rotate(Math.sin(k.fase) * 0.3);
    // pita di bawah
    g.strokeStyle = "#ca8a04";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, s);
    g.lineTo(-s * 0.4, s * 1.8);
    g.moveTo(0, s);
    g.lineTo(s * 0.4, s * 1.8);
    g.stroke();
    // badan ketupat dengan anyaman
    g.rotate(Math.PI / 4);
    const sisi = s * 1.41;
    g.fillStyle = "#65a30d";
    g.fillRect(-sisi / 2, -sisi / 2, sisi, sisi);
    g.strokeStyle = "#facc15";
    g.lineWidth = 1;
    g.beginPath();
    for (let i = -1; i <= 1; i++) {
      const p = (i * sisi) / 4;
      g.moveTo(p, -sisi / 2);
      g.lineTo(p, sisi / 2);
      g.moveTo(-sisi / 2, p);
      g.lineTo(sisi / 2, p);
    }
    g.stroke();
    g.restore();
  };

  let lalu = performance.now();
  const gambar = (t) => {
    if (!g.canvas.isConnected) return;
    const dt = Math.min((t - lalu) / 1000, 0.05);
    lalu = t;
    const [lebar, tinggi] = ukuran();
    g.clearRect(0, 0, lebar, tinggi);
    g.globalAlpha = 0.85;
    ketupat.forEach((k) => {
      k.y += k.laju * dt;
      k.fase += dt;
      if (k.y > tinggi + 30) {
        k.y = -30;
        k.x = Math.random() * lebar;
      }
      satu(k);
    });
    requestAnimationFrame(gambar);
  };
  requestAnimationFrame(gambar);
}

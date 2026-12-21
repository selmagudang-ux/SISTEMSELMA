// =========================================================
// PNG JADWAL KERJA — gambar jadwal satu minggu (dicetak dari SDM > Jadwal Kerja > "Cetak PNG").
// Digambar langsung di <canvas> (tanpa library). Isi = tampilan yang sedang terbuka (termasuk filter divisi).
//   kop    : { nama, alamat: [baris], telepon, logo (data URL, opsional) }
//   tanggal: 7 tanggal "YYYY-MM-DD" (Senin–Minggu)
//   grup   : [{ divisi, rows: [{ nama, bagian, kepala, nilai: [7 nilai: nama shift | "LIBUR" | ""] }] }]
//   legenda: [{ nama, label }]   nama dipakai untuk warna, label untuk teks
// =========================================================
const FONT = '"Segoe UI", Arial, sans-serif';
const NAMA_HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const WARNA = {
  pagi: { bg: "#FDE68A", fg: "#78350F" },
  siang: { bg: "#BAE6FD", fg: "#0C4A6E" },
  "full day": { bg: "#DDD6FE", fg: "#4C1D95" },
  libur: { bg: "#FECACA", fg: "#7F1D1D" },
};
const LAIN = { bg: "#99F6E4", fg: "#134E4A" };
const warna = (v) => WARNA[String(v || "").toLowerCase()] || LAIN;

const tglPanjang = (s) =>
  new Date(`${s}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });

function muatGambar(src) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

function kotakBulat(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Potong teks dengan "…" kalau melebihi lebar.
function muat(ctx, teks, lebar) {
  let t = String(teks ?? "");
  if (ctx.measureText(t).width <= lebar) return t;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > lebar) t = t.slice(0, -1);
  return `${t}…`;
}

export async function buatPngJadwal({ kop = {}, tanggal, grup, legenda = [], labelFilter = "" }) {
  const S = 2; // skala (tajam saat dicetak/zoom)
  const M = 36;
  const COL_NAMA = 250;
  const COL_HARI = 118;
  const ROW = 38;
  const ROW_GRUP = 28;
  const JARAK_GRUP = 16; // pemisah antar divisi
  const ROW_BAGIAN = 22;
  const JARAK_BAGIAN = 8; // pemisah antar bagian di dalam divisi
  // Tinggi sub-judul bagian sebelum baris ke-i.
  const bagianBaru = (rows, i) => (rows[i].bagian || "") !== (i ? rows[i - 1].bagian || "" : "");
  const tinggiBagian = (rows) =>
    rows.reduce((n, _, i) => n + (bagianBaru(rows, i) ? ROW_BAGIAN + (i ? JARAK_BAGIAN : 0) : 0), 0);
  const HEAD = 48;
  const W = M * 2 + COL_NAMA + COL_HARI * 7;

  const logo = kop.logo ? await muatGambar(kop.logo) : null;
  const alamat = kop.alamat || [];
  const hKop = Math.max(logo ? 70 : 0, 30 + alamat.length * 16 + (kop.telepon ? 16 : 0));
  const hTabel = HEAD + grup.reduce((n, g) => n + ROW_GRUP + g.rows.length * ROW + tinggiBagian(g.rows), 0) + Math.max(0, grup.length - 1) * JARAK_GRUP;
  const H = M + hKop + 14 + 74 + hTabel + 16 + 36 + 30 + M;

  const c = document.createElement("canvas");
  c.width = W * S;
  c.height = H * S;
  const ctx = c.getContext("2d");
  ctx.scale(S, S);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "middle";

  // ---- Kop
  let y = M;
  if (logo) ctx.drawImage(logo, M, y, 64, 64);
  ctx.fillStyle = "#111827";
  ctx.textAlign = "center";
  ctx.font = `700 20px ${FONT}`;
  ctx.fillText(muat(ctx, kop.nama || "", W - 2 * (M + 80)), W / 2, y + 14);
  ctx.font = `400 12px ${FONT}`;
  ctx.fillStyle = "#4B5563";
  let yy = y + 36;
  alamat.forEach((a) => { ctx.fillText(muat(ctx, a, W - 2 * (M + 80)), W / 2, yy); yy += 16; });
  if (kop.telepon) ctx.fillText(`Telp: ${kop.telepon}`, W / 2, yy);
  y += hKop + 6;
  ctx.strokeStyle = "#9CA3AF";
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke();
  y += 22;

  // ---- Judul
  ctx.fillStyle = "#111827";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText("JADWAL KERJA", W / 2, y);
  y += 26;
  ctx.font = `500 13px ${FONT}`;
  ctx.fillStyle = "#374151";
  ctx.fillText(`${tglPanjang(tanggal[0])} – ${tglPanjang(tanggal[6])}${labelFilter ? `   •   Divisi: ${labelFilter}` : ""}`, W / 2, y);
  y += 28;

  // ---- Header tabel
  ctx.fillStyle = "#1F2937";
  ctx.fillRect(M, y, W - 2 * M, HEAD);
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "left";
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText("Karyawan", M + 12, y + HEAD / 2);
  ctx.textAlign = "center";
  tanggal.forEach((t, i) => {
    const cx = M + COL_NAMA + COL_HARI * i + COL_HARI / 2;
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(NAMA_HARI[i], cx, y + 17);
    ctx.font = `400 11px ${FONT}`;
    ctx.fillStyle = "#D1D5DB";
    ctx.fillText(`${t.slice(8)}/${t.slice(5, 7)}`, cx, y + 34);
    ctx.fillStyle = "#FFFFFF";
  });
  y += HEAD;

  // ---- Isi
  grup.forEach((g, gi) => {
    if (gi > 0) y += JARAK_GRUP;
    ctx.fillStyle = "#E5E7EB";
    ctx.fillRect(M, y, W - 2 * M, ROW_GRUP);
    ctx.fillStyle = "#374151";
    ctx.textAlign = "left";
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText(String(g.divisi || "").toUpperCase(), M + 12, y + ROW_GRUP / 2);
    y += ROW_GRUP;

    g.rows.forEach((r, idx) => {
      if (bagianBaru(g.rows, idx)) {
        if (idx) y += JARAK_BAGIAN;
        ctx.fillStyle = "#F3F4F6";
        ctx.fillRect(M, y, W - 2 * M, ROW_BAGIAN);
        ctx.fillStyle = "#0369A1";
        ctx.textAlign = "left";
        ctx.font = `600 11px ${FONT}`;
        ctx.fillText(r.bagian || "Tanpa bagian", M + 12, y + ROW_BAGIAN / 2);
        y += ROW_BAGIAN;
      }
      ctx.fillStyle = idx % 2 ? "#F9FAFB" : "#FFFFFF";
      ctx.fillRect(M, y, W - 2 * M, ROW);
      ctx.strokeStyle = "#E5E7EB";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(M, y + ROW); ctx.lineTo(W - M, y + ROW); ctx.stroke();

      // nama (+ bagian di bawahnya, + label Kepala)
      const lebarNama = COL_NAMA - 24 - (r.kepala ? 52 : 0);
      ctx.textAlign = "left";
      ctx.fillStyle = "#111827";
      ctx.font = `600 14px ${FONT}`;
      ctx.fillText(muat(ctx, r.nama, lebarNama), M + 12, y + (r.bagian ? ROW / 2 - 7 : ROW / 2));
      if (r.bagian) {
        ctx.fillStyle = "#6B7280";
        ctx.font = `400 11px ${FONT}`;
        ctx.fillText(muat(ctx, r.bagian, lebarNama), M + 12, y + ROW / 2 + 9);
      }
      if (r.kepala) {
        const bx = M + COL_NAMA - 56;
        ctx.fillStyle = "#FDE68A";
        kotakBulat(ctx, bx, y + ROW / 2 - 9, 46, 18, 9); ctx.fill();
        ctx.fillStyle = "#78350F";
        ctx.textAlign = "center";
        ctx.font = `700 10px ${FONT}`;
        ctx.fillText("Kepala", bx + 23, y + ROW / 2);
      }

      // sel hari
      r.nilai.forEach((v, i) => {
        const x = M + COL_NAMA + COL_HARI * i;
        ctx.textAlign = "center";
        if (!v) {
          ctx.fillStyle = "#9CA3AF";
          ctx.font = `400 13px ${FONT}`;
          ctx.fillText("–", x + COL_HARI / 2, y + ROW / 2);
          return;
        }
        const w = warna(v);
        ctx.fillStyle = w.bg;
        kotakBulat(ctx, x + 6, y + 5, COL_HARI - 12, ROW - 10, 7); ctx.fill();
        ctx.fillStyle = w.fg;
        ctx.font = `700 12px ${FONT}`;
        ctx.fillText(muat(ctx, v === "LIBUR" ? "LIBUR" : v, COL_HARI - 22), x + COL_HARI / 2, y + ROW / 2);
      });
      y += ROW;
    });
  });

  // ---- Legenda
  y += 22;
  let x = M;
  ctx.textAlign = "left";
  ctx.font = `500 12px ${FONT}`;
  legenda.forEach((l) => {
    const w = warna(l.nama);
    const teks = l.label;
    const lebar = ctx.measureText(teks).width + 22;
    ctx.fillStyle = w.bg;
    kotakBulat(ctx, x, y - 12, lebar, 24, 12); ctx.fill();
    ctx.fillStyle = w.fg;
    ctx.fillText(teks, x + 11, y);
    x += lebar + 8;
  });

  // ---- Footer
  ctx.fillStyle = "#9CA3AF";
  ctx.textAlign = "right";
  ctx.font = `400 11px ${FONT}`;
  ctx.fillText(`Dicetak ${new Date().toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })}`, W - M, H - M + 6);

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Gagal membuat gambar"))), "image/png"));
}

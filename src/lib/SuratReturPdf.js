// =========================================================
// SURAT PENGAJUAN RETUR BARANG ke supplier — A4, diproses di browser.
// Dipanggil lewat dynamic import dari ModalRouter (modal "surat-retur")
// supaya jsPDF tidak ikut di bundle awal.
// d = { namaUsaha, alamat: [baris], telepon, retur, supplier: {nama, alamat, telepon}, baris: [{ sku, qty, bon, alasan }] }
// =========================================================
import { jsPDF } from "jspdf";

export function tanggalPanjang(iso) {
  const t = iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`) : new Date();
  return t.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

// Nomor WhatsApp dari telepon supplier: 08xx -> 628xx; kosong kalau tidak ada.
export function nomorWa(telepon) {
  const d = String(telepon || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("62")) return d;
  if (d.startsWith("0")) return `62${d.slice(1)}`;
  return d;
}

const totalQty = (d) => d.baris.reduce((s, b) => s + (Number(b.qty) || 0), 0);

// Teks surat versi singkat untuk WhatsApp / disalin.
export function teksSuratRetur(d) {
  const r = d.retur;
  const daftar = d.baris
    .map((b, i) => `${i + 1}. ${b.model || "-"} - ${b.qty} pcs${b.alasan ? ` (${b.alasan})` : ""}${b.bon ? ` [bon ${b.bon}]` : ""}`)
    .join("\n");
  return [
    `*SURAT PENGAJUAN RETUR BARANG*`,
    `No: ${r.kode_retur}`,
    `Tanggal: ${tanggalPanjang(r.tanggal)}`,
    ``,
    `Kepada Yth. ${d.supplier?.nama || r.supplier || "Supplier"}`,
    ``,
    `Dengan hormat, kami dari ${d.namaUsaha} mengajukan retur barang berikut karena diterima dalam kondisi rusak/cacat:`,
    ``,
    daftar,
    ``,
    `Total: ${totalQty(d)} pcs`,
    ``,
    `Mohon konfirmasi apakah retur ini dapat diganti dengan barang pengganti, pengembalian dana, atau potongan tagihan.`,
    ``,
    `Terima kasih atas kerja samanya.`,
    `${d.namaUsaha}`,
  ].join("\n");
}

export function buatPdfSuratRetur(d) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const H = 297;
  const M = 20;
  const LEBAR = W - M * 2;
  const r = d.retur;
  let y = M;

  const butuh = (t) => {
    if (y + t > H - M) {
      doc.addPage();
      y = M;
    }
  };
  const teks = (s, x, opt) => doc.text(String(s), x, y, opt);

  // ----- Kop -----
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(20, 20, 20);
  // Logo (kalau ada) di kiri kop; teks nama/alamat bergeser ke kanan logo.
  const LOGO = 20; // mm
  const yKop = y;
  let xKop = M;
  if (d.logo) {
    try {
      doc.addImage(d.logo, "PNG", M, yKop - 3, LOGO, LOGO);
      xKop = M + LOGO + 4;
    } catch {
      /* logo gagal dimuat: lanjut tanpa logo */
    }
  }
  teks(String(d.namaUsaha || "").toUpperCase(), xKop);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);
  (d.alamat || []).forEach((a) => {
    doc.splitTextToSize(String(a), W - M - xKop).forEach((ln) => {
      teks(ln, xKop);
      y += 4.2;
    });
  });
  if (d.telepon) {
    teks(`Telp. ${d.telepon}`, xKop);
    y += 4.2;
  }
  if (xKop > M) y = Math.max(y, yKop - 3 + LOGO + 1);
  y += 1;
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.6);
  doc.line(M, y, W - M, y);
  y += 8;

  // ----- Judul -----
  doc.setTextColor(20, 20, 20);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  teks("SURAT PENGAJUAN RETUR BARANG", W / 2, { align: "center" });
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  teks(`Nomor: ${r.kode_retur}`, W / 2, { align: "center" });
  y += 9;

  // ----- Tanggal & tujuan -----
  doc.setFontSize(10);
  teks(tanggalPanjang(r.tanggal), W - M, { align: "right" });
  y += 8;
  teks("Kepada Yth.", M);
  y += 5;
  doc.setFont("helvetica", "bold");
  teks(d.supplier?.nama || r.supplier || "Supplier", M);
  y += 5;
  doc.setFont("helvetica", "normal");
  [d.supplier?.alamat, d.supplier?.telepon ? `Telp. ${d.supplier.telepon}` : ""].filter(Boolean).forEach((a) => {
    doc.splitTextToSize(String(a), LEBAR).forEach((ln) => {
      teks(ln, M);
      y += 4.8;
    });
  });
  teks("di tempat", M);
  y += 9;

  // ----- Isi -----
  teks("Dengan hormat,", M);
  y += 6;
  const pembuka = `Bersama surat ini kami, ${d.namaUsaha}, mengajukan retur atas barang-barang berikut yang kami terima dari ${d.supplier?.nama || r.supplier || "pihak Bapak/Ibu"} dalam kondisi rusak/cacat:`;
  doc.splitTextToSize(pembuka, LEBAR).forEach((ln) => {
    teks(ln, M);
    y += 5;
  });
  y += 3;

  // ----- Tabel -----
  const kol = [
    { h: "No", w: 8, k: "no" },
    { h: "Model Supplier", w: 50, k: "model" },
    { h: "Qty", w: 14, k: "qty", a: "right" },
    { h: "No. Bon", w: 40, k: "bon" },
    { h: "Alasan / Keterangan", w: 58, k: "alasan" },
  ];
  const kepala = () => {
    doc.setFillColor(235, 238, 244);
    doc.rect(M, y, LEBAR, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(20, 20, 20);
    let x = M;
    kol.forEach((c) => {
      doc.text(c.h, c.a === "right" ? x + c.w - 2 : x + 2, y + 4.8, c.a === "right" ? { align: "right" } : undefined);
      x += c.w;
    });
    y += 7;
  };
  kepala();
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  d.baris.forEach((b, i) => {
    const sel = { no: String(i + 1), model: b.model || "-", qty: String(b.qty), bon: b.bon || "-", alasan: b.alasan || "-" };
    const baris = kol.map((c) => doc.splitTextToSize(String(sel[c.k]), c.w - 4));
    const tinggi = Math.max(...baris.map((l) => l.length)) * 4.4 + 3;
    if (y + tinggi > H - M - 50) {
      doc.addPage();
      y = M;
      kepala();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
    }
    let x = M;
    kol.forEach((c, j) => {
      baris[j].forEach((ln, n) => {
        doc.text(ln, c.a === "right" ? x + c.w - 2 : x + 2, y + 4.4 + n * 4.4, c.a === "right" ? { align: "right" } : undefined);
      });
      x += c.w;
    });
    y += tinggi;
    doc.setDrawColor(210, 214, 222);
    doc.setLineWidth(0.2);
    doc.line(M, y, W - M, y);
  });
  doc.setFont("helvetica", "bold");
  y += 5;
  doc.text(`Total: ${totalQty(d)} pcs`, M + LEBAR, y, { align: "right" });
  y += 9;

  // ----- Penutup -----
  butuh(70);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const penutup = [
    "Mohon konfirmasi dari pihak Bapak/Ibu mengenai penyelesaian retur ini, apakah dapat diganti dengan barang pengganti, dikembalikan dalam bentuk dana, atau dipotongkan dari tagihan pembelian berikutnya.",
    "Demikian surat ini kami sampaikan. Atas perhatian dan kerja samanya kami ucapkan terima kasih.",
  ];
  penutup.forEach((p) => {
    doc.splitTextToSize(p, LEBAR).forEach((ln) => {
      teks(ln, M);
      y += 5;
    });
    y += 2;
  });
  if (r.catatan) {
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 80);
    doc.splitTextToSize(`Catatan: ${r.catatan}`, LEBAR).forEach((ln) => {
      teks(ln, M);
      y += 4.5;
    });
    doc.setTextColor(20, 20, 20);
    doc.setFontSize(10);
  }
  y += 8;

  // ----- Tanda tangan -----
  butuh(40);
  const kiri = M + 10;
  const kanan = W - M - 50;
  teks("Hormat kami,", kiri);
  teks("Diterima oleh,", kanan);
  y += 24;
  doc.setLineWidth(0.3);
  doc.setDrawColor(40, 40, 40);
  doc.line(kiri, y, kiri + 45, y);
  doc.line(kanan, y, kanan + 45, y);
  y += 5;
  doc.setFontSize(9);
  teks(d.namaUsaha, kiri);
  teks(d.supplier?.nama || r.supplier || "Supplier", kanan);

  doc.save(`surat-retur_${r.kode_retur}.pdf`);
}

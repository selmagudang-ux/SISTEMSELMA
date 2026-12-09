// =========================================================
// PDF FORMULIR DATA KARYAWAN (A4) — dicetak dari Absensi > Data Karyawan > ikon Data diri.
// Isinya data diri yang tersimpan di tabel karyawan (lihat karyawan_data_diri.sql). Password TIDAK dicetak.
// Isian yang kosong tetap dicetak sebagai garis titik-titik, jadi formulir bisa diisi tangan lalu ditandatangani.
// kop: { nama, alamat: [baris], telepon, logo (data URL PNG, opsional) } — dari profil perusahaan.
// =========================================================
import { jsPDF } from "jspdf";
import { masaKerja } from "./absensi";

const tgl = (v) =>
  v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" }) : "";

// kosong = true: formulir KOSONG untuk diisi tangan (semua isian garis titik-titik, cara bayar berupa kotak centang).
export function buatFormulirKaryawan({ k = {}, kop, kosong = false }) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const H = 297;
  const M = 18;
  let y = M;

  // ---- Kop perusahaan (logo kiri, teks tengah)
  const LOGO = 22;
  const adaLogo = !!kop?.logo;
  const yKop = y;
  const lebarKop = adaLogo ? W - 2 * (M + LOGO + 3) : W - 2 * M;
  if (adaLogo) {
    try {
      doc.addImage(kop.logo, "PNG", M, yKop - 3, LOGO, LOGO);
    } catch {
      /* logo gagal dimuat: lanjut tanpa logo */
    }
  }
  doc.setFont("helvetica", "bold").setFontSize(14);
  doc.splitTextToSize(String(kop?.nama || ""), lebarKop).forEach((b) => {
    doc.text(b, W / 2, y + 2, { align: "center" });
    y += 6;
  });
  doc.setFont("helvetica", "normal").setFontSize(9);
  (kop?.alamat || []).forEach((a) => {
    doc.splitTextToSize(String(a), lebarKop).forEach((b) => {
      doc.text(b, W / 2, y + 2, { align: "center" });
      y += 4.2;
    });
  });
  if (kop?.telepon) {
    doc.text(`Telp: ${kop.telepon}`, W / 2, y + 2, { align: "center" });
    y += 4.2;
  }
  if (adaLogo) y = Math.max(y, yKop - 3 + LOGO + 1);
  y += 3;
  doc.setDrawColor(120).setLineWidth(0.5).line(M, y, W - M, y);
  y += 9;

  doc.setFont("helvetica", "bold").setFontSize(13);
  doc.text("FORMULIR DATA KARYAWAN", W / 2, y, { align: "center" });
  y += 9;

  // ---- Baris isian: label di kiri, nilai di kanan (kosong = garis titik-titik)
  const X_NILAI = M + 52;
  const LEBAR_NILAI = W - M - X_NILAI;
  const baris = (label, nilai, garis = 1) => {
    const teks = String(nilai ?? "").trim();
    const potong = teks ? doc.splitTextToSize(teks, LEBAR_NILAI) : Array.from({ length: garis }, () => "");
    doc.setFont("helvetica", "normal").setFontSize(10);
    doc.setTextColor(90);
    doc.text(label, M, y);
    doc.text(":", X_NILAI - 4, y);
    doc.setTextColor(0);
    potong.forEach((b, i) => {
      if (b) doc.text(b, X_NILAI, y + i * 5);
      else {
        doc.setDrawColor(160).setLineWidth(0.15).setLineDashPattern([0.6, 0.8], 0);
        doc.line(X_NILAI, y + 0.8 + i * 7, W - M, y + 0.8 + i * 7);
        doc.setLineDashPattern([], 0);
      }
    });
    y += teks ? potong.length * 5 + 2.5 : potong.length * 7 + 0.5;
  };
  // Pilihan berkotak (☐) digambar manual karena huruf bawaan PDF tidak punya simbolnya.
  const pilihan = (label, opsi, terpilih = "") => {
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(90);
    doc.text(label, M, y);
    doc.text(":", X_NILAI - 4, y);
    doc.setTextColor(0);
    let x = X_NILAI;
    opsi.forEach(([kunci, teks]) => {
      doc.setDrawColor(0).setLineWidth(0.3).rect(x, y - 3.2, 3.6, 3.6);
      if (terpilih && terpilih === kunci) doc.setFont("helvetica", "bold").text("x", x + 0.75, y - 0.1);
      doc.setFont("helvetica", "normal");
      doc.text(teks, x + 5.5, y);
      x += 6 + doc.getTextWidth(teks) + 8;
    });
    y += 7.5;
  };
  const judul = (t) => {
    y += 2;
    doc.setFillColor(238, 240, 244);
    doc.rect(M, y - 4.5, W - 2 * M, 6.5, "F");
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(0);
    doc.text(t, M + 2, y);
    y += 7;
  };

  const cash = !kosong && k.cara_bayar_gaji === "cash";
  const caraBayar = cash ? "Cash (tunai)" : k.cara_bayar_gaji === "transfer" ? "Transfer ke rekening" : "";

  judul("DATA PEKERJAAN");
  baris("ID Karyawan", k.id_karyawan);
  baris("Nama lengkap", k.nama);
  if (!kosong) baris("Status", k.aktif === false ? "Nonaktif" : "Aktif");
  baris("Tanggal masuk", tgl(k.tanggal_masuk));
  if (!kosong && k.tanggal_masuk) baris("Masa kerja", masaKerja(k.tanggal_masuk, k.aktif === false ? k.tanggal_keluar : null));
  if (!kosong && k.aktif === false && k.tanggal_keluar) baris("Tanggal keluar", tgl(k.tanggal_keluar));

  judul("PEMBAYARAN GAJI");
  if (kosong) pilihan("Cara bayar gaji", [["transfer", "Transfer ke rekening"], ["cash", "Cash (tunai)"]]);
  else baris("Cara bayar gaji", caraBayar);
  if (!cash) {
    baris("Nama bank", k.nama_bank);
    baris("Nomor rekening", k.no_rekening);
    baris("Atas nama rekening", k.atas_nama_rekening);
  }

  judul("DATA DIRI");
  baris("Nomor HP", k.no_hp);
  baris("Alamat", k.alamat, kosong ? 3 : 1);

  judul("KONTAK DARURAT");
  baris("Nama", k.kontak_darurat_nama);
  baris("Nomor HP", k.kontak_darurat_hp);

  if (kosong || String(k.catatan_karyawan || "").trim()) {
    judul("CATATAN");
    baris("Catatan", k.catatan_karyawan, kosong ? 2 : 1);
  }

  // ---- Tanda tangan (pindah halaman kalau tidak muat)
  if (y > H - 62) {
    doc.addPage();
    y = M;
  }
  y = Math.max(y + 8, H - 70);
  const kiri = M + 28;
  const kanan = W - M - 28;
  doc.setFont("helvetica", "normal").setFontSize(10);
  if (!kosong) doc.text(`Dicetak: ${tgl(new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" }))}`, W - M, y - 8, { align: "right" });
  doc.text("Karyawan,", kiri, y, { align: "center" });
  doc.text("Admin / Pimpinan,", kanan, y, { align: "center" });
  y += 26;
  doc.setDrawColor(0).setLineWidth(0.25);
  doc.line(kiri - 26, y, kiri + 26, y);
  doc.line(kanan - 26, y, kanan + 26, y);
  y += 4.5;
  doc.setFontSize(9);
  doc.text(kosong ? "( ........................................ )" : `( ${k.nama || ""} )`, kiri, y, { align: "center" });
  doc.text("( ........................................ )", kanan, y, { align: "center" });

  if (kosong) return { blob: doc.output("blob"), nama: "Formulir_Data_Karyawan_Kosong.pdf" };
  const nama = `Data_Karyawan_${String(k.nama || k.id_karyawan || "karyawan").replace(/[^\w-]+/g, "_")}.pdf`;
  return { blob: doc.output("blob"), nama };
}

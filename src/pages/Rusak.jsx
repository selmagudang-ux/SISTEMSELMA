import { useState, useEffect, useMemo, useRef } from "react";
import { Search, Download, Trash2, AlertTriangle, X, Receipt, Undo2, CheckCircle2, Clock } from "lucide-react";
import { PageHeader, EmptyState, formatTanggalID } from "../components/ui";
import { bisa } from "../lib/constants";
import { downloadCsv, fmtTgl, detailModelPesanan, fmtRp, sb, sbAll, statusPesananMasuk } from "../lib/api";

// Jumlah baris per halaman di tabel Barang Reject — sama seperti pola
// pagination di Pesanan Barang & Alur Barang, supaya konsisten & tabel
// tidak memanjang tanpa batas begitu catatannya sudah ratusan baris.
const BARIS_PER_HALAMAN = 10;

// Modal rincian bon — dibuka saat kode bon di kolom "Dari Bon" diklik.
// Menampilkan foto bon fisiknya beserta rincian tiap model yang ada di
// transaksi barang datang itu, supaya gampang dicocokkan dengan catatan
// rusak yang sedang dilihat.
function DetailBonModal({ pesanan, kodeBon, onClose }) {
  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 sticky top-0 bg-slate-900">
          <h3 className="font-semibold text-sm font-mono text-amber-400">{kodeBon}</h3>
          <button onClick={onClose} className="text-slate-500 hover:text-white">
            <X size={16} />
          </button>
        </div>

        <div className="p-5">
          {!pesanan ? (
            <div className="text-sm text-slate-500">
              Riwayat transaksi Barang Datang untuk bon ini tidak ditemukan (mungkin catatan lama sebelum kode bon
              dipakai, atau sudah dihapus).
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="flex-1 space-y-3">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Tanggal</div>
                    <div className="text-slate-300">{formatTanggalID(pesanan.tanggal_pesan)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Supplier</div>
                    <div className="text-slate-300">{pesanan.supplier || "—"}</div>
                  </div>
                </div>

                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[10px] uppercase text-slate-500">
                      <th className="pb-1.5 pr-4">Model</th>
                      <th className="pb-1.5 pr-4">Qty Rusak</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailModelPesanan(pesanan).map((m, idx) => (
                      <tr key={idx} className="border-t border-slate-800/60">
                        <td className="py-1.5 pr-4 text-slate-300">{m.nama || `Model ${idx + 1}`}</td>
                        <td className="py-1.5 pr-4">
                          {Number(m.rusak) > 0 ? (
                            <span className="text-red-400" title={m.alasan_rusak || ""}>
                              {m.rusak}x{m.alasan_rusak ? ` — ${m.alasan_rusak}` : ""}
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                    ))}                  </tbody>
                </table>
              </div>

              <div className="shrink-0 sm:w-40">
                <div className="text-[10px] uppercase text-slate-500 mb-1.5">Foto Bon</div>
                {(() => {
                  // Data lama cuma punya foto_bon_url tunggal; data baru
                  // (sejak foto bon boleh lebih dari satu) punya foto_bon_urls.
                  const fotoUrls =
                    pesanan.foto_bon_urls?.length > 0
                      ? pesanan.foto_bon_urls
                      : pesanan.foto_bon_url
                      ? [pesanan.foto_bon_url]
                      : [];
                  return fotoUrls.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-1 gap-1.5">
                      {fotoUrls.map((url, idx) => (
                        <a
                          key={idx}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="block w-full h-20 sm:h-40 rounded-lg overflow-hidden border border-slate-700 hover:border-amber-500"
                          title="Buka foto ukuran penuh"
                        >
                          <img src={url} alt={`Foto bon ${idx + 1}`} className="w-full h-full object-cover" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="w-full sm:w-40 h-40 rounded-lg border border-dashed border-slate-800 flex items-center justify-center text-slate-700">
                      <Receipt size={20} />
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const STATUS_RETUR = {
  diajukan: ["Diajukan — menunggu hasil", "text-amber-400"],
  diproses: ["Diproses — menunggu barang pengganti", "text-sky-400"],
  selesai: ["Selesai", "text-emerald-400"],
};
const LABEL_PENYELESAIAN = { ganti_barang: "Ganti barang", uang_kembali: "Uang kembali", potong_tagihan: "Potong tagihan / saldo" };

const LABEL_STATUS_PESANAN = {
  menunggu: "menunggu barang datang",
  draft: "draf — belum final",
  sebagian: "sebagian sudah datang",
  selesai: "sudah datang",
  batal: "dibatalkan",
};

// Pesanan pengganti (Barang Dagang) milik retur "Ganti barang"; null kalau tidak ada/sudah dihapus.
function pesananPengganti(r, pesananMasuk) {
  if (!r?.pesanan_pengganti_id) return null;
  return (pesananMasuk || []).find((p) => p.id === r.pesanan_pengganti_id) || null;
}

// No. invoice supplier untuk satu catatan reject, dari pesanan (bon) asalnya.
// Pesanan versi lama: kolom no_invoice di barisnya. Pesanan versi 2 punya banyak invoice di
// rincian_invoice: dipilih invoice yang memuat model/barcode barang itu; kalau tidak bisa
// dipastikan dan invoice-nya cuma satu, dipakai yang satu itu. Kosong kalau tidak ketemu.
function noInvoiceBon(pesanan, model) {
  if (!pesanan) return "";
  if (pesanan.versi_struktur === 2) {
    const rincian = Array.isArray(pesanan.rincian_invoice) ? pesanan.rincian_invoice : [];
    const punya = rincian.filter((inv) => String(inv.no_invoice || "").trim());
    if (!punya.length) return "";
    const cocok = model
      ? punya.filter((inv) => (Array.isArray(inv.models) ? inv.models : []).some((m) => String(m.nama || "").trim() === model))
      : [];
    const pakai = cocok.length ? cocok : punya.length === 1 ? punya : [];
    return [...new Set(pakai.map((inv) => String(inv.no_invoice).trim()))].join(", ");
  }
  return String(pesanan.no_invoice || "").trim();
}

// Daftar retur ke supplier + aksi tahap berikutnya (selesaikan / batalkan / tandai selesai).
function DaftarRetur({ retur, barangRusak, pesananMasuk, setModal, bolehHapus }) {
  if (!retur.length) return <EmptyState label="Belum ada retur ke supplier." />;
  return (
    <div className="space-y-2">
      {retur.map((r) => {
        const isi = (barangRusak || []).filter((b) => b.retur_id === r.id);
        const qty = isi.reduce((sum, b) => sum + (Number(b.qty) || 0), 0);
        const [label, warna] = STATUS_RETUR[r.status] || [r.status, "text-slate-400"];
        return (
          <div key={r.id} className="rounded-xl border border-slate-800 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-amber-400">{r.kode_retur}</div>
                <div className="text-sm text-slate-200 mt-0.5">{r.supplier || "—"}</div>
                <div className="text-[11px] text-slate-500">
                  Diajukan {formatTanggalID(r.tanggal)} · {isi.length} catatan · {qty}x
                </div>
              </div>
              <div className={`text-xs font-medium flex items-center gap-1 ${warna}`}>
                {r.status === "selesai" ? <CheckCircle2 size={13} /> : <Clock size={13} />} {label}
              </div>
            </div>

            {r.penyelesaian && (
              <div className="text-xs text-slate-400 mt-2">
                Hasil: <span className="text-slate-200">{LABEL_PENYELESAIAN[r.penyelesaian] || r.penyelesaian}</span>
                {Number(r.nilai) > 0 ? ` · ${fmtRp(Number(r.nilai))}` : ""}
                {r.tanggal_selesai ? ` · ${formatTanggalID(r.tanggal_selesai)}` : ""}
              </div>
            )}
            {r.catatan && <div className="text-[11px] text-slate-500 mt-1">{r.catatan}</div>}
            {(() => {
              const pp = pesananPengganti(r, pesananMasuk);
              if (!pp) return null;
              return (
                <div className="text-xs text-slate-400 mt-1">
                  Pesanan pengganti: <span className="font-mono text-amber-400">{pp.kode_pesanan}</span>
                  {" · "}
                  {LABEL_STATUS_PESANAN[statusPesananMasuk(pp)] || statusPesananMasuk(pp)}
                </div>
              );
            })()}

            <div className="flex flex-wrap gap-1.5 mt-2">
              {isi.map((b) => (
                <span key={b.id} className="font-mono text-[11px] bg-slate-900 border border-slate-800 rounded px-2 py-0.5 text-slate-300">
                  {b.sku}
                  {b.model_supplier ? <span className="text-slate-500"> · {b.model_supplier}</span> : null}{" "}
                  <span className="text-red-400">{b.qty}x</span>
                </span>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 mt-3">
              <button
                onClick={() => setModal({ type: "surat-retur", retur: r, items: isi })}
                className="border border-slate-700 hover:border-amber-500/50 text-slate-300 text-xs px-3 py-1.5 rounded-lg"
              >
                Surat Retur
              </button>
              {r.status === "selesai" && bolehHapus && (
                <button
                  onClick={() => setModal({ type: "hapus-retur", retur: r, items: isi })}
                  className="border border-slate-800 hover:border-red-500/50 text-slate-400 hover:text-red-400 text-xs px-3 py-1.5 rounded-lg flex items-center gap-1"
                >
                  <Trash2 size={12} /> Hapus Retur
                </button>
              )}
            </div>

            {r.status !== "selesai" && (
              <div className="flex gap-2 mt-3">
                {r.status === "diajukan" && (
                  <>
                    <button
                      onClick={() => setModal({ type: "selesaikan-retur", retur: r, items: isi })}
                      className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-1.5 rounded-lg"
                    >
                      Catat Hasil dari Supplier
                    </button>
                    <button
                      onClick={() => setModal({ type: "batal-retur", retur: r })}
                      className="border border-slate-800 hover:border-red-500/50 text-slate-400 hover:text-red-400 text-xs px-3 py-1.5 rounded-lg"
                    >
                      Batalkan Pengajuan
                    </button>
                  </>
                )}
                {r.status === "diproses" && (() => {
                  const pp = pesananPengganti(r, pesananMasuk);
                  // Ada pesanan pengganti: konfirmasi kedatangannya lewat pesanan itu, retur selesai otomatis.
                  if (pp) {
                    return (
                      <>
                        <button
                          onClick={() => setModal({ type: "konfirmasi-datang", item: pp })}
                          className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-1.5 rounded-lg"
                        >
                          Konfirmasi Barang Datang
                        </button>
                        <button
                          onClick={() => setModal({ type: "batal-hasil-retur", retur: r, pesanan: pp })}
                          className="border border-slate-800 hover:border-red-500/50 text-slate-400 hover:text-red-400 text-xs px-3 py-1.5 rounded-lg"
                        >
                          Batalkan Hasil
                        </button>
                        <span className="text-[11px] text-slate-500 self-center">Retur selesai otomatis begitu kedatangan dikonfirmasi Selesai.</span>
                      </>
                    );
                  }
                  // Retur lama (tanpa pesanan pengganti) atau pesanannya sudah dihapus: tetap manual.
                  return (
                    <>
                      <button
                        onClick={() => setModal({ type: "retur-tuntas", retur: r })}
                        className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-1.5 rounded-lg"
                      >
                        Barang Pengganti Sudah Datang
                      </button>
                      <button
                        onClick={() => setModal({ type: "batal-hasil-retur", retur: r, pesanan: null })}
                        className="border border-slate-800 hover:border-red-500/50 text-slate-400 hover:text-red-400 text-xs px-3 py-1.5 rounded-lg"
                      >
                        Batalkan Hasil
                      </button>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Halaman "Barang Reject" (dulu "Rusak") — daftar barang yang rusak, otomatis
// tercatat di sini begitu SKU-nya dibuat (lihat ModalRouter "buat-sku"): qty
// rusak yang sudah dicatat sejak Barang Datang baru resmi punya SKU setelah
// tahap ini, jadi baru muncul di menu ini begitu SKU sudah diketahui. Qty
// rusak TIDAK pernah ikut masuk stok — ini murni catatan/riwayat. Sekarang
// ditampilkan sebagai sub-menu di dalam "SKU & Harga" (bukan menu top-level
// terpisah lagi).
export default function Rusak({ barangRusak: barangRusakMentah, pesananMasuk, items, skuMaster, setModal, session }) {
  // Model / barcode supplier tiap catatan: dari item asalnya (items.barcode_supplier),
  // cadangan dari Master SKU (sku_master.barcode_supplier) kalau item-nya sudah tidak ada.
  const barangRusak = useMemo(() => {
    const petaItem = new Map((items || []).map((i) => [i.id, i.barcode_supplier]));
    // Harga per pcs dari supplier = harga yang diisi di Konfirmasi Datang (items.harga).
    const petaHarga = new Map((items || []).map((i) => [i.id, Number(i.harga) || 0]));
    const petaSku = new Map((skuMaster || []).map((m) => [m.sku, m.barcode_supplier]));
    // Nama supplier tiap catatan = supplier dari bon asalnya.
    const petaBon = new Map((pesananMasuk || []).map((p) => [p.kode_pesanan, p.supplier]));
    const petaPesanan = new Map((pesananMasuk || []).map((p) => [p.kode_pesanan, p]));
    return (barangRusakMentah || []).map((r) => ({
      ...r,
      model_supplier: String(petaItem.get(r.item_id) || petaSku.get(r.sku) || "").trim(),
      no_invoice: noInvoiceBon(
        petaPesanan.get(r.kode_bon || r.kode_pesanan),
        String(petaItem.get(r.item_id) || petaSku.get(r.sku) || "").trim()
      ),
      harga_supplier: petaHarga.get(r.item_id) || 0,
      supplier_nama: String(petaBon.get(r.kode_bon || r.kode_pesanan) || "").trim(),
    }));
  }, [barangRusakMentah, items, skuMaster, pesananMasuk]);

  const [q, setQ] = useState("");
  const [detailBon, setDetailBon] = useState(null);
  const [halaman, setHalaman] = useState(1);
  const [filterStatus, setFilterStatus] = useState("semua"); // semua | menunggu | diretur
  const [filterSupplier, setFilterSupplier] = useState(""); // "" = semua | nama supplier | "__tanpa"
  const [terpilih, setTerpilih] = useState(() => new Set());
  const [tab, setTab] = useState("catatan"); // catatan | retur
  const [retur, setRetur] = useState([]);

  // Daftar retur dimuat sendiri; ModalRouter memberi tahu lewat event "retur-berubah".
  useEffect(() => {
    let batal = false;
    const muat = () =>
      sbAll("retur_supplier?select=*&order=created_at.desc")
        .then((d) => !batal && setRetur(d || []))
        .catch(() => {});
    muat();
    // Pengajuan ke beberapa supplier sekaligus: pindah ke tab Retur ke Supplier.
    const bukaTab = () => {
      setTab("retur");
      setTerpilih(new Set());
    };
    window.addEventListener("retur-berubah", muat);
    window.addEventListener("retur-buka-tab", bukaTab);
    return () => {
      batal = true;
      window.removeEventListener("retur-berubah", muat);
      window.removeEventListener("retur-buka-tab", bukaTab);
    };
  }, [barangRusak]);
  // Retur "Ganti barang" selesai otomatis begitu pesanan penggantinya berstatus Selesai.
  const sudahSinkron = useRef(new Set());
  useEffect(() => {
    const siap = retur.filter((r) => {
      if (r.status !== "diproses" || sudahSinkron.current.has(r.id)) return false;
      const pp = pesananPengganti(r, pesananMasuk);
      return !!pp && statusPesananMasuk(pp) === "selesai";
    });
    if (!siap.length) return;
    siap.forEach((r) => sudahSinkron.current.add(r.id));
    const hariIni = new Date().toISOString().slice(0, 10);
    Promise.all(
      siap.map((r) =>
        sb(`retur_supplier?id=eq.${r.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "selesai", tanggal_selesai: hariIni }),
        })
      )
    )
      .then(() => window.dispatchEvent(new Event("retur-berubah")))
      .catch(() => siap.forEach((r) => sudahSinkron.current.delete(r.id)));
  }, [retur, pesananMasuk]);
  const returBerjalan = retur.filter((r) => r.status !== "selesai").length;

  // Nomor bon: kolom barang_rusak.kode_bon (yang ditulis ModalRouter); data
  // lama/alternatif mungkin masih memakai kode_pesanan.
  const kodeBonDari = (r) => r.kode_bon || r.kode_pesanan || "";
  const sudahDiretur = (r) => r.status_retur === "diretur";
  const sedangDiajukan = (r) => r.status_retur === "diajukan";
  const terkunci = (r) => sudahDiretur(r) || sedangDiajukan(r);
  const supplierDari = (r) => r.supplier_nama || "";

  const list = [...(barangRusak || [])]
    .filter((r) => `${r.sku || ""} ${r.model_supplier || ""} ${r.supplier_nama || ""} ${r.no_invoice || ""}`.toLowerCase().includes(q.toLowerCase()))
    .filter((r) =>
      !filterSupplier ? true : filterSupplier === "__tanpa" ? !r.supplier_nama : r.supplier_nama === filterSupplier
    )
    .filter((r) =>
      filterStatus === "semua" ? true : filterStatus === "diretur" ? sudahDiretur(r) : filterStatus === "diajukan" ? sedangDiajukan(r) : !terkunci(r)
    )
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  // Baris terpilih yang masih menunggu retur (id yang sudah diretur otomatis gugur).
  const dipilih = (barangRusak || [])
    .filter((r) => terpilih.has(r.id) && !terkunci(r))
    .map((r) => ({ ...r, supplier: supplierDari(r), kode_bon: kodeBonDari(r) }));
  const supplierDipilih = [...new Set(dipilih.map((r) => r.supplier).filter(Boolean))];
  const qtyDipilih = dipilih.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);

  const toggleBaris = (id) =>
    setTerpilih((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const totalQty = list.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);

  // Ganti pencarian -> balik ke halaman 1, biar tidak nyangkut di halaman
  // kosong kalau hasil pencarian barunya lebih sedikit halamannya.
  const ubahPencarian = (v) => {
    setQ(v);
    setHalaman(1);
  };
  const daftarSupplier = [...new Set(barangRusak.map((r) => r.supplier_nama).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const adaTanpaSupplier = barangRusak.some((r) => !r.supplier_nama);
  const ubahFilterSupplier = (v) => {
    setFilterSupplier(v);
    setHalaman(1);
  };
  // "Pilih semua" lintas halaman: semua catatan hasil filter/pencarian yang masih menunggu retur.
  const bisaDipilih = list.filter((r) => !terkunci(r));
  const semuaHasilTerpilih = bisaDipilih.length > 0 && bisaDipilih.every((r) => terpilih.has(r.id));
  const pilihSemuaHasil = () =>
    setTerpilih((prev) => {
      const n = new Set(prev);
      bisaDipilih.forEach((r) => (semuaHasilTerpilih ? n.delete(r.id) : n.add(r.id)));
      return n;
    });
  const ubahFilterStatus = (v) => {
    setFilterStatus(v);
    setHalaman(1);
  };

  const totalHalaman = Math.max(1, Math.ceil(list.length / BARIS_PER_HALAMAN));
  const halamanAktif = Math.min(halaman, totalHalaman);
  const paged = list.slice(
    (halamanAktif - 1) * BARIS_PER_HALAMAN,
    halamanAktif * BARIS_PER_HALAMAN
  );

  const barisMenungguHalaman = paged.filter((r) => !terkunci(r));
  const semuaHalamanTerpilih =
    barisMenungguHalaman.length > 0 && barisMenungguHalaman.every((r) => terpilih.has(r.id));
  const toggleSemuaHalaman = () =>
    setTerpilih((prev) => {
      const n = new Set(prev);
      barisMenungguHalaman.forEach((r) => (semuaHalamanTerpilih ? n.delete(r.id) : n.add(r.id)));
      return n;
    });

  const handleDownload = () => {
    downloadCsv(
      `rusak-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: "tanggal", label: "Tanggal" },
        { key: "sku", label: "SKU" },
        { key: "model_supplier", label: "Model/Barcode Supplier" },
        { key: "supplier_nama", label: "Supplier" },
        { key: "qty", label: "Qty Rusak" },
        { key: "no_invoice", label: "No. Invoice" },
        { key: "kode_pesanan", label: "Kode Bon" },
        { key: "status", label: "Status Retur" },
        { key: "catatan", label: "Catatan" },
      ],
      list.map((r) => ({
        tanggal: fmtTgl(r.created_at),
        sku: r.sku,
        model_supplier: r.model_supplier || "",
        supplier_nama: r.supplier_nama || "",
        qty: r.qty,
        no_invoice: r.no_invoice || "",
        kode_pesanan: kodeBonDari(r),
        status: sudahDiretur(r) ? "Diretur" : sedangDiajukan(r) ? "Diajukan" : "Menunggu retur",
        catatan: r.catatan || "",
      }))
    );
  };

  return (
    <div>
      {/* PageHeader + kolom cari dibungkus satu wrapper sticky supaya
          keduanya "freeze" di bawah header aplikasi (tinggi 64px) waktu
          daftar di bawahnya di-scroll — pola sama seperti di Alur Barang
          (DataBarang.jsx) / Peta Rak (Rak.jsx). */}
      <div className="sticky top-[64px] z-10 bg-md-surface py-3 -mt-3 mb-1">
        <PageHeader
          title="Barang Reject"
          description="Barang yang tercatat rusak sejak Barang Datang — otomatis dipisahkan dari stok begitu SKU-nya dibuat."
          action={
            <button
              onClick={handleDownload}
              disabled={list.length === 0}
              className="flex items-center gap-1.5 border border-slate-800 hover:border-amber-500/50 disabled:opacity-40 text-slate-300 text-xs font-medium px-3 py-2 rounded-lg"
            >
              <Download size={14} /> Download CSV
            </button>
          }
        />

        <div className="flex gap-1.5 mb-2">
          {[
            { k: "catatan", l: "Catatan Reject" },
            { k: "retur", l: `Retur ke Supplier${returBerjalan ? ` (${returBerjalan} berjalan)` : ""}` },
          ].map((t) => (
            <button
              key={t.k}
              type="button"
              onClick={() => setTab(t.k)}
              className={`px-3 py-1.5 rounded-lg text-xs border ${
                tab === t.k ? "border-amber-500 text-amber-400 bg-amber-500/10" : "border-slate-800 text-slate-400 hover:border-slate-700"
              }`}
            >
              {t.l}
            </button>
          ))}
        </div>

        {tab === "catatan" && (
        <>
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => ubahPencarian(e.target.value)}
            placeholder="Cari SKU, model, atau supplier…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-2">
          <select
            value={filterSupplier}
            onChange={(e) => ubahFilterSupplier(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 outline-none max-w-[220px]"
            title="Tampilkan catatan per supplier"
          >
            <option value="">Semua supplier</option>
            {daftarSupplier.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            {adaTanpaSupplier && <option value="__tanpa">Supplier belum diketahui</option>}
          </select>
          {[
            { k: "semua", l: "Semua" },
            { k: "menunggu", l: "Menunggu retur" },
            { k: "diajukan", l: "Diajukan" },
            { k: "diretur", l: "Sudah diretur" },
          ].map((f) => (
            <button
              key={f.k}
              type="button"
              onClick={() => ubahFilterStatus(f.k)}
              className={`px-3 py-1 rounded-full text-xs border ${
                filterStatus === f.k
                  ? "border-amber-500 text-amber-400 bg-amber-500/10"
                  : "border-slate-800 text-slate-400 hover:border-slate-700"
              }`}
            >
              {f.l}
            </button>
          ))}

          {dipilih.length > 0 && (
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs text-slate-400">
                {dipilih.length} catatan · {qtyDipilih}x
                {supplierDipilih.length === 1 ? ` · ${supplierDipilih[0]}` : supplierDipilih.length > 1 ? ` · ${supplierDipilih.length} supplier` : ""}
              </span>
              <button
                type="button"
                onClick={() => setModal({ type: "retur-supplier", items: dipilih })}
                className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold px-3 py-1.5 rounded-lg"
              >
                <Undo2 size={13} /> Ajukan Retur ke Supplier
              </button>
            </div>
          )}
        </div>
        </>
        )}
      </div>

      {tab === "retur" ? (
        <DaftarRetur retur={retur} barangRusak={barangRusak} pesananMasuk={pesananMasuk} setModal={setModal} bolehHapus={bisa(session?.role, "retur.hapus")} />
      ) : list.length === 0 ? (
        <EmptyState label={q || filterStatus !== "semua" ? "Tidak ada catatan yang cocok." : "Belum ada barang rusak yang tercatat."} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-3 text-xs">
            <span className="flex items-center gap-2 text-red-400">
              <AlertTriangle size={13} /> Total {totalQty}x rusak dari {list.length} catatan
            </span>
            {bisaDipilih.length > 0 && (
              <button type="button" onClick={pilihSemuaHasil} className="text-amber-400 hover:underline">
                {semuaHasilTerpilih
                  ? "Batal pilih semua"
                  : `Pilih semua ${bisaDipilih.length} catatan yang menunggu retur (semua halaman)`}
              </button>
            )}
            {terpilih.size > 0 && (
              <button type="button" onClick={() => setTerpilih(new Set())} className="text-slate-400 hover:text-slate-200 hover:underline">
                Kosongkan pilihan
              </button>
            )}
          </div>
          <div className="rounded-xl border border-slate-800">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[1040px]">
              <thead>
                <tr className="text-left text-[11px] uppercase text-slate-500 border-b border-slate-800">
                  <th className="px-4 py-2.5 w-8">
                    <input
                      type="checkbox"
                      checked={semuaHalamanTerpilih}
                      disabled={barisMenungguHalaman.length === 0}
                      onChange={toggleSemuaHalaman}
                      title="Pilih semua di halaman ini saja"
                    />
                  </th>
                  <th className="px-4 py-2.5">Tanggal</th>
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-4 py-2.5">Model / Barcode Supplier</th>
                  <th className="px-4 py-2.5">Qty Rusak</th>
                  <th className="px-4 py-2.5">Dari Invoice / Bon</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Catatan</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {paged.map((r) => (
                  <tr key={r.id} className="border-b border-slate-800/60 last:border-0">
                    <td className="px-4 py-2.5">
                      {!terkunci(r) && (
                        <input type="checkbox" checked={terpilih.has(r.id)} onChange={() => toggleBaris(r.id)} />
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-400 text-xs">{fmtTgl(r.created_at)}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{r.sku}</td>
                    <td className="px-4 py-2.5 text-[11px]">
                      {r.model_supplier || r.supplier_nama ? (
                        <>
                          <span className="font-mono text-slate-300">{r.model_supplier || "—"}</span>
                          {r.supplier_nama ? <span className="text-slate-500"> ({r.supplier_nama})</span> : null}
                        </>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-red-400 font-semibold">{r.qty}x</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      {kodeBonDari(r) ? (
                        <div className="flex flex-col items-start">
                          <button
                            onClick={() => setDetailBon(kodeBonDari(r))}
                            className="text-amber-400 hover:text-amber-300 hover:underline text-left"
                            title="Lihat rincian bon ini"
                          >
                            {r.no_invoice || kodeBonDari(r)}
                          </button>
                          {r.no_invoice ? <span className="text-[10px] text-slate-500">{kodeBonDari(r)}</span> : null}
                        </div>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                      {sudahDiretur(r) ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 size={12} /> Diretur
                        </span>
                      ) : sedangDiajukan(r) ? (
                        <span className="inline-flex items-center gap-1 text-sky-400">
                          <Clock size={12} /> Diajukan
                        </span>
                      ) : (
                        <span className="text-amber-400">Menunggu retur</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 text-xs">{r.catatan || "—"}</td>
                    <td className="px-4 py-2.5 text-right">
                      {!terkunci(r) && (
                        <button
                          onClick={() => setModal({ type: "hapus-barang-rusak", item: r })}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-400"
                          title="Hapus catatan ini"
                        >
                          <Trash2 size={13} /> Hapus
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalHalaman > 1 && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-800 text-xs text-slate-400">
              <span>
                Halaman {halamanAktif} dari {totalHalaman}{" "}
                <span className="text-slate-600">({list.length} data)</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHalaman((h) => Math.max(1, h - 1))}
                  disabled={halamanAktif <= 1}
                  className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  onClick={() => setHalaman((h) => Math.min(totalHalaman, h + 1))}
                  disabled={halamanAktif >= totalHalaman}
                  className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
          </div>
        </>
      )}

      {detailBon && (
        <DetailBonModal
          kodeBon={detailBon}
          pesanan={(pesananMasuk || []).find((p) => p.kode_pesanan === detailBon) || null}
          onClose={() => setDetailBon(null)}
        />
      )}
    </div>
  );
}
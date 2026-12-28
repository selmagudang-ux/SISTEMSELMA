import { useState, useEffect, lazy, Suspense } from "react";
import { Trash2, AlertTriangle, Download, RotateCcw, Printer, ArrowRight, Loader2, Pencil } from "lucide-react";
import { ModalShell, Badge, suggestKode, Field, inputClass, ZoomableImage } from "./ui";
import GabungSkuModal, { jalankanGabungSku } from "./GabungSkuModal";
import { STAGE_META, COLOR, STAGE_ROLE, canAdvanceStage, roleLabel, isSuperadminLike, bisa, KONFIRMASI_DATANG_META, KATEGORI_ONGKIR_BARANG_DATANG, KATEGORI_PEMBAYARAN_SUPPLIER, REKENING_PEMBAYARAN_SUPPLIER, REKENING_ONGKIR_BARANG_DATANG } from "../lib/constants";
import { sinkronCatatanOngkirGrosir, hapusCatatanOngkirGrosir, ongkirPesanan, ongkirTertagih } from "../lib/ongkirGrosir";
import { hariIniLokal } from "../lib/tanggalLokal";
import {
  sb, sbAll, sbUploadFoto, kompresFotoProduk, calcHarga, fmtRp, labelFor, downloadFotos, nextKode, resolveHargaSku,
  totalDibayarPesanan, sisaHutangPesanan, hitungStatusBayar, saldoDepositPelanggan, rincianDepositPelanggan, todayDDMMYYYY,
  detailModelPesanan, cariTujuanPencairan, ingatTujuanPencairan, statusKonfirmasiDatang, statusPesananMasuk, lingkupEntitas, cariAtauBuatRekeningTetap, identitasNotaEntitas, entitasSesi, ENTITAS_DEFAULT, rekeningEntitasSesi, gantiNamaSku, namaUsahaEntitas, alamatEntitas, teleponEntitas,
} from "../lib/api";
import { ambilSaldoKreditSupplier } from "../lib/kreditSupplier";
import {
  BarangMasukForm, SkuEntryForm, BuatSkuBanyakForm, TempatkanRakForm, PindahRakForm, VerifikasiForm, VerifikasiBanyakForm, TambahRakForm, EditRakForm, AturZonaForm, BarangKeluarForm,
  GantiPasswordForm, PelangganForm, TokoForm, SupplierForm, BayarHutangForm, BayarHutangPelangganForm, CairkanDepositForm, KeuanganTransaksiForm, EditPembayaranForm,
  LABEL_KATEGORI_PENCAIRAN_RESELLER_CEKOUT,
  PesanBarangForm, KonfirmasiDatangForm, TandaiStatusKedatanganForm, EditBarangDatangForm, AjukanRestockForm, AjukanRestockZonaForm, ResponPengajuanForm, BatalkanPesananForm,
  MarketplaceTransaksiForm, MarketplaceIklanCatatForm, MarketplacePencairanForm, MarketplaceTokoForm,
} from "./forms";
import VerifikasiIndukForm from "./VerifikasiIndukForm";
import TempatkanRakBanyakForm from "./TempatkanRakBanyakForm";
import ReturSupplierForm from "./ReturSupplierForm";

// Pratinjau + aksi surat retur (PDF dimuat dinamis supaya jsPDF tidak ikut bundle awal).
function SuratReturModal({ data, onClose, showToast }) {
  const [teks, setTeks] = useState(null);
  const [bukti, setBukti] = useState(Array.isArray(data.retur.bukti_urls) ? data.retur.bukti_urls : []);
  const [mengunggah, setMengunggah] = useState(false);
  // Foto surat bertanda tangan / resi / serah terima — ditambahkan ke retur setelah suratnya dibuat.
  const unggahBukti = async (files) => {
    if (!files.length) return;
    setMengunggah(true);
    try {
      const baru = await unggahBuktiBanyak(files, "retur-supplier");
      const gabung = [...bukti, ...baru];
      await sb(`retur_supplier?id=eq.${data.retur.id}`, { method: "PATCH", body: JSON.stringify({ bukti_urls: gabung }) });
      setBukti(gabung);
      window.dispatchEvent(new Event("retur-berubah"));
      showToast("Bukti tersimpan");
    } catch (e) {
      showToast(e?.message || "Gagal mengunggah bukti", "err");
    } finally {
      setMengunggah(false);
    }
  };
  useEffect(() => {
    let batal = false;
    import("../lib/SuratReturPdf").then((m) => !batal && setTeks(m.teksSuratRetur(data)));
    return () => {
      batal = true;
    };
  }, []);
  const unduh = async () => {
    try {
      const m = await import("../lib/SuratReturPdf");
      const logo = data.ambilLogo ? await data.ambilLogo().catch(() => null) : null;
      m.buatPdfSuratRetur({ ...data, logo });
    } catch (e) {
      showToast(`Gagal membuat PDF: ${e?.message || e}`, "err");
    }
  };
  const kirimWa = async () => {
    const m = await import("../lib/SuratReturPdf");
    const no = m.nomorWa(data.supplier?.telepon);
    window.open(`https://wa.me/${no}?text=${encodeURIComponent(teks || "")}`, "_blank");
  };
  const salin = async () => {
    try {
      await navigator.clipboard.writeText(teks || "");
      showToast("Teks surat disalin");
    } catch {
      showToast("Gagal menyalin teks", "err");
    }
  };
  return (
    <ModalShell title={`Surat Retur ${data.retur.kode_retur}`} onClose={onClose}>
      <pre className="text-[11px] leading-relaxed whitespace-pre-wrap bg-slate-950 border border-slate-800 rounded-lg p-3 max-h-72 overflow-y-auto text-slate-300 mb-3">
        {teks ?? "Memuat…"}
      </pre>
      <div className="grid grid-cols-3 gap-2">
        <button onClick={unduh} className="py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950">
          Unduh PDF
        </button>
        <button onClick={kirimWa} disabled={!teks} className="py-2.5 rounded-lg text-xs font-medium border border-slate-700 text-slate-200 hover:border-amber-500/50 disabled:opacity-40">
          Kirim WhatsApp
        </button>
        <button onClick={salin} disabled={!teks} className="py-2.5 rounded-lg text-xs font-medium border border-slate-700 text-slate-200 hover:border-amber-500/50 disabled:opacity-40">
          Salin Teks
        </button>
      </div>
      <div className="mt-4 pt-3 border-t border-slate-800">
        <div className="text-xs text-slate-400 mb-1.5">Bukti (surat yang sudah ditandatangani, resi pengiriman, atau serah terima)</div>
        {bukti.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {bukti.map((u, i) => (
              <a key={i} href={u} target="_blank" rel="noreferrer" className="text-[11px] text-amber-400 hover:underline border border-slate-800 rounded px-2 py-0.5">
                Bukti {i + 1}
              </a>
            ))}
          </div>
        )}
        <label className="flex items-center justify-center gap-2 border border-dashed border-slate-700 hover:border-amber-500/60 rounded-lg px-3 py-3 text-xs text-slate-400 hover:text-slate-200 cursor-pointer">
          {mengunggah ? "Mengunggah…" : "Unggah foto atau PDF bukti (bisa nanti)"}
          <input
            type="file"
            accept="image/*,application/pdf"
            multiple
            disabled={mengunggah}
            className="hidden"
            onChange={(e) => {
              unggahBukti(Array.from(e.target.files || []));
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {!data.supplier?.telepon && (
        <div className="text-[11px] text-slate-500 mt-2">
          Nomor telepon supplier belum diisi di Data Supplier, jadi WhatsApp terbuka tanpa nomor tujuan.
        </div>
      )}
    </ModalShell>
  );
}
import { changeOwnPassword } from "../lib/auth";
import { unggahBuktiBanyak, gabungUrlBuktiJadiPdf } from "../pages/AlurKas";
import { daftarBukti, urlAdalahPdf, BUKTI_MAKS_TANPA_GABUNG } from "../lib/bukti";
import { skuForRak, rakForSku, rencanaKurangiRak } from "../pages/Rak";

// Lazy-load: EditPesananForm/BuatPesanan (pages/Grosir.jsx) dan
// NotaPesananModal/LabelPengirimanModal (pages/NotaGrosir.jsx) sengaja
// TIDAK diimpor statis di sini. Sebelumnya import statis ini bikin Vite
// gagal code-split kedua file itu ke chunk terpisah (walau App.jsx sudah
// lazy-load halaman Grosir), jadi semua kode Grosir ikut ke-bundle di
// chunk awal yang wajib didownload semua pengguna. Dengan lazy() di sini,
// kodenya cuma diambil browser saat salah satu modal ini benar-benar dibuka.
const EditPesananForm = lazy(() => import("../pages/Grosir").then((m) => ({ default: m.EditPesananForm })));
const BuatPesanan = lazy(() => import("../pages/Grosir").then((m) => ({ default: m.BuatPesanan })));
// Reseller Toko — varian BuatPesanan yang selalu hutang & nomor manual
// (lihat catatan panjang di pages/Reseller.jsx). Sama pola lazy-load-nya.
const BuatPesananReseller = lazy(() => import("../pages/Reseller").then((m) => ({ default: m.BuatPesananReseller })));
// Reseller Cekout — kebalikan Reseller Toko: dibayar sesuai nominal yang
// cair dari marketplace (bukan selalu hutang), kelebihannya jadi deposit
// pelanggan (lihat catatan panjang di pages/Reseller.jsx). Sama pola
// lazy-load-nya juga.
const BuatPesananResellerCekout = lazy(() => import("../pages/Reseller").then((m) => ({ default: m.BuatPesananResellerCekout })));
const NotaPesananModal = lazy(() => import("../pages/NotaGrosir").then((m) => ({ default: m.NotaPesananModal })));
const LabelPengirimanModal = lazy(() => import("../pages/NotaGrosir").then((m) => ({ default: m.LabelPengirimanModal })));

// Reseller Cekout: hapus (atau kurangi) baris marketplace_transaksi
// "pemasukan" milik SATU pesanan tertentu dari saldo toko Shopee "Gudang"
// (dicocokkan lewat keterangan yang menyebut nomor_pesanan ini persis —
// lihat pages/Reseller.jsx & modal "grosir-bayar-hutang" metode
// Marketplace). Kalau saldo Gudang jadi minus gara-gara sebagian uang itu
// sudah kadung ikut "dicairkan" ke Keuangan sebelum ini dipanggil, riwayat
// pencairan yang paling BARU dikurangi (LIFO) sebesar kekurangannya, dan
// baris keuangan_transaksi yang nyambung ke pencairan itu
// (keuangan_transaksi_id) ikut dikurangi/dihapus dengan jumlah yang sama —
// supaya saldo Gudang & Keuangan tidak pernah "nyangkut" uang dari pesanan
// yang sudah batal/dihapus.
//
// Dipakai BARENG oleh dua alur:
//  1. "grosir-batalkan-pesanan" — begitu pesanan dibatalkan, uang yang
//     sempat "cair" langsung dilepas dari saldo Gudang di saat yang sama
//     dengan uangnya dijadiin deposit pelanggan (supaya tidak kehitung
//     dobel: sekali sebagai deposit pelanggan, sekali lagi masih nangkring
//     di saldo Gudang seolah beneran diterima dari Shopee).
//  2. "grosir-hapus-pesanan" — sebagai jaring pengaman kalau pesanan ini
//     dibatalkan SEBELUM perbaikan ini ada (data lama), jadi baris Gudang-
//     nya belum sempat dibersihkan waktu batalkan.
// Aman dipanggil dua kali (idempotent) — kalau baris pemasukannya sudah
// tidak ada lagi (karena sudah dibersihkan sebelumnya), fungsi ini cuma
// diam saja tanpa efek apa-apa.
async function lepasPemasukanCekoutDariGudang(p, { master, marketplaceTransaksi, keuanganTransaksi }) {
  if (p.jenis_transaksi !== "reseller_cekout") return;
  // Pemasukan pesanan ini bisa tertampung di toko/platform MANA PUN milik PT ini (tujuan
  // pencairan dipilih per transaksi), jadi dicari lewat keterangan yang menyebut nomor
  // pesanan persis, tanpa membatasi ke satu toko.
  const pemasukanTerkait = (marketplaceTransaksi || []).filter(
    (t) =>
      t.tipe === "pemasukan" &&
      typeof t.keterangan === "string" &&
      (t.keterangan === `Cair pesanan reseller cekout ${p.nomor_pesanan}` ||
        t.keterangan.startsWith(`Pelunasan ${p.nomor_pesanan} ·`))
  );
  if (pemasukanTerkait.length === 0) return;

  for (const t of pemasukanTerkait) {
    await sb(`marketplace_transaksi?id=eq.${t.id}`, { method: "DELETE" });
  }

  // Per (platform, toko) yang terdampak: kalau saldonya jadi minus gara-gara sebagian uang
  // itu sudah kadung "dicairkan" ke Keuangan, kurangi riwayat pencairan terbaru (LIFO).
  const kunciToko = (t) => `${t.platform}::${t.toko || ""}`;
  const tokoTerdampak = new Map();
  pemasukanTerkait.forEach((t) => tokoTerdampak.set(kunciToko(t), { platform: t.platform, toko: t.toko || null }));

  for (const { platform, toko } of tokoTerdampak.values()) {
    const sisaTransaksiToko = (marketplaceTransaksi || []).filter(
      (t) =>
        t.platform === platform &&
        (t.toko || null) === toko &&
        !pemasukanTerkait.some((x) => x.id === t.id)
    );
    const saldoSetelahHapus = sisaTransaksiToko.reduce((saldo, t) => {
      const jumlah = Number(t.jumlah) || 0;
      if (t.tipe === "pemasukan") return saldo + jumlah;
      if (t.tipe === "pencairan") return saldo - jumlah;
      if (t.tipe === "iklan") return t.rekening ? saldo : saldo - jumlah;
      return saldo;
    }, 0);

    if (saldoSetelahHapus >= -0.0001) continue;

    let kekurangan = -saldoSetelahHapus;
    const riwayatPencairan = sisaTransaksiToko
      .filter((t) => t.tipe === "pencairan")
      .sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));

    for (const pencairan of riwayatPencairan) {
      if (kekurangan <= 0.0001) break;
      const jumlahPencairan = Number(pencairan.jumlah) || 0;
      const potong = Math.min(jumlahPencairan, kekurangan);
      const jumlahBaru = jumlahPencairan - potong;

      if (jumlahBaru <= 0.0001) {
        await sb(`marketplace_transaksi?id=eq.${pencairan.id}`, { method: "DELETE" });
      } else {
        await sb(`marketplace_transaksi?id=eq.${pencairan.id}`, {
          method: "PATCH",
          body: JSON.stringify({ jumlah: jumlahBaru }),
        });
      }

      if (pencairan.keuangan_transaksi_id) {
        const tKeuangan = (keuanganTransaksi || []).find((x) => x.id === pencairan.keuangan_transaksi_id);
        if (tKeuangan) {
          const jumlahKeuanganBaru = (Number(tKeuangan.jumlah) || 0) - potong;
          if (jumlahKeuanganBaru <= 0.0001) {
            await sb(`keuangan_transaksi?id=eq.${pencairan.keuangan_transaksi_id}`, { method: "DELETE" });
          } else {
            await sb(`keuangan_transaksi?id=eq.${pencairan.keuangan_transaksi_id}`, {
              method: "PATCH",
              body: JSON.stringify({ jumlah: jumlahKeuanganBaru }),
            });
          }
        }
      }

      kekurangan -= potong;
    }
  }
}

// Fallback singkat dipakai selagi modal-modal yang di-lazy-load (Grosir/
// NotaGrosir) sedang didownload — biasanya cuma sekejap sekali, tapi harus
// tetap ada supaya tidak blank kalau koneksinya lambat.
function ModalLoading({ onClose }) {
  return (
    <ModalShell title="Memuat…" onClose={onClose}>
      <div className="flex items-center justify-center gap-2 py-6 text-sm text-slate-400">
        <Loader2 size={18} className="animate-spin" /> Memuat…
      </div>
    </ModalShell>
  );
}

// Sinkronkan nama supplier & nama model yang diketik di form-form Pesanan
// Barang (Pesan Barang, Input Barang Datang, Konfirmasi Datang, Edit Riwayat)
// ke master data Supplier (tabel "suppliers"), supaya tidak perlu didaftarkan
// manual dua kali di menu "Data Supplier". Kalau nama supplier belum ada di
// master, dibuatkan baru (langsung dengan model yang baru diketik). Kalau
// sudah ada, model yang belum tercatat ditambahkan ke daftar models supplier
// itu (dedup case-insensitive, model lama tidak dihapus/ditimpa). Nama
// supplier kosong tidak melakukan apa-apa. Best-effort & senyap — gagal sync
// di sini TIDAK boleh menggagalkan penyimpanan pesanan/barang datang itu
// sendiri (makanya errornya ditelan, cuma dicatat ke console).
async function syncSupplierMaster(suppliers, namaSupplier, modelNames = []) {
  const nama = (namaSupplier || "").trim();
  if (!nama) return;
  const modelBaru = [...new Set((modelNames || []).map((m) => (m || "").trim()).filter(Boolean))];

  try {
    const existing = (suppliers || []).find(
      (s) => s.nama?.trim().toLowerCase() === nama.toLowerCase()
    );

    if (!existing) {
      await sb("suppliers", {
        method: "POST",
        body: JSON.stringify({ kode: nextKode(suppliers, "kode", "SUP-"), nama, models: modelBaru }),
      });
      return;
    }

    const modelLama = Array.isArray(existing.models) ? existing.models : [];
    const modelLamaLower = new Set(modelLama.map((m) => m.toLowerCase()));
    const tambahan = modelBaru.filter((m) => !modelLamaLower.has(m.toLowerCase()));
    if (tambahan.length === 0) return;

    await sb(`suppliers?id=eq.${existing.id}`, {
      method: "PATCH",
      body: JSON.stringify({ models: [...modelLama, ...tambahan] }),
    });
  } catch (e) {
    console.error("Gagal sinkronkan supplier/model ke master data:", e);
  }
}

// Modal Detail Barang — dipisah jadi komponen sendiri karena butuh state lokal
// (status unduh foto) yang harus aman dari Rules of Hooks saat modal.type berpindah.
function DetailItemModal({ item, setModal, saving, run, showToast, close, session, quickAdvance }) {
  const [unduh, setUnduh] = useState(false);
  const meta = STAGE_META[item.stage];
  const c = COLOR[meta.color];
  const rows = [
    ["Tanggal masuk", item.tanggal],
    ["Jenis", item.gudang || "—"],
    ["Jumlah", `${item.jumlah}x`],
    ...(item.jumlah_rusak > 0 && item.stage === "sku" ? [["Termasuk Rusak", `${item.jumlah_rusak}x`]] : []),
    ["SKU", item.sku || "Belum ada"],
    ["Model/Barcode Supplier", item.barcode_supplier || "—"],
    ["Rak", item.rak_code || "Belum ditempatkan"],
  ];

  // Tahap yang masih punya aksi lanjutan (selesai = tidak ada lagi). Untuk
  // setiap tahap ini, klik tombol "Lanjut" akan membuka form/aksi yang sama
  // seperti yang dipakai di halaman kerja masing-masing role (Buat SKU,
  // Tempatkan Rak, Verifikasi Foto, Upload Marketplace) — TAPI hanya kalau
  // role yang login memang "pemilik" tahap itu (lihat STAGE_ROLE), atau
  // owner/superadmin yang selalu boleh lewat semua tahap.
  const stageAksi = { sku: "buat-sku", rak: "advance-rak", verifikasi: "advance-verifikasi" };
  const bisaLanjut = item.stage in stageAksi || item.stage === "marketplace";

  const handleLanjut = () => {
    if (!canAdvanceStage(session?.role, item.stage)) {
      const pemilik = roleLabel(STAGE_ROLE[item.stage]);
      showToast(
        `Anda tidak bisa melanjutkan ke tahap selanjutnya. Hanya role ${pemilik} (atau Owner/Superadmin) yang bisa melanjutkan.`,
        "err"
      );
      return;
    }
    if (item.stage === "marketplace") {
      quickAdvance(item, "marketplace");
      close();
      return;
    }
    setModal({ type: stageAksi[item.stage], item });
  };

  return (
    <ModalShell title={`Detail Barang — ${item.sku || `#${item.id.slice(0, 8)}`}`} onClose={close}>
      {item.foto_url && (
        <img
          src={item.foto_url}
          alt={item.sku || "foto barang"}
          onClick={() => setModal({ type: "lihat-foto", item })}
          className="w-full max-h-56 object-contain rounded-lg border border-slate-800 bg-slate-950 mb-3 cursor-zoom-in hover:opacity-90"
        />
      )}
      <div className="mb-3">
        <span className={`text-[11px] px-2 py-0.5 rounded-full ${c.bg} ${c.text}`}>{meta.label}</span>
      </div>
      <div className="rounded-lg border border-slate-800 overflow-hidden">
        {rows.map(([label, val], i) => (
          <div
            key={label}
            className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
          >
            <span className="text-slate-500 text-xs">{label}</span>
            <span className="text-slate-200 font-mono text-xs">{val}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 space-y-2">
        {bisaLanjut && (
          <button
            disabled={saving}
            onClick={handleLanjut}
            className="w-full flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-semibold py-2.5 rounded-lg"
          >
            Lanjut ke Tahap Berikutnya <ArrowRight size={14} />
          </button>
        )}
        {item.foto_url && (
          <button
            disabled={unduh}
            onClick={async () => {
              setUnduh(true);
              try {
                await downloadFotos([{ sku: item.sku || item.id, url: item.foto_url }]);
              } catch (e) {
                showToast(e.message || "Gagal mengunduh foto", "err");
              } finally {
                setUnduh(false);
              }
            }}
            className="w-full flex items-center justify-center gap-1.5 border border-slate-700 text-slate-300 hover:border-slate-600 disabled:opacity-50 text-xs font-semibold py-2.5 rounded-lg"
          >
            <Download size={14} /> {unduh ? "Mengunduh…" : "Download Foto"}
          </button>
        )}
        {item.stage === "marketplace" && (
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`items?id=eq.${item.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ stage: "verifikasi" }),
                });
              }, "Barang dikembalikan ke Pemotretan")
            }
            className="w-full flex items-center justify-center gap-1.5 border border-amber-500/30 text-amber-300 hover:bg-amber-500/10 disabled:opacity-50 text-xs font-semibold py-2.5 rounded-lg"
          >
            <RotateCcw size={14} /> Kembalikan ke Pemotretan
          </button>
        )}
        <button
          onClick={() => setModal({ type: "hapus-item", item })}
          className="w-full flex items-center justify-center gap-1.5 border border-red-500/30 text-red-300 hover:bg-red-500/10 text-xs font-semibold py-2.5 rounded-lg"
        >
          <Trash2 size={14} /> Hapus Barang
        </button>
      </div>
    </ModalShell>
  );
} 

// Modal pilih Harga Lama / Harga Baru. Dibuka dari kartu Master Barang lewat
// tanda merah "Harga Baru" — pemilihan lama/baru dilakukan DI DALAM modal ini
// (bukan langsung di kartu), supaya tampilan awal daftar tetap ringkas.
function PilihHargaModal({ item, settings, saving, onClose, onConfirm }) {
  const [pilih, setPilih] = useState(null); // null | "lama" | "baru"
  const hargaTerpilih = pilih === "baru" ? item.harga_asli_baru : pilih === "lama" ? item.harga_asli : null;
  const preview = pilih && settings ? calcHarga(hargaTerpilih, settings) : null;

  return (
    <ModalShell title="Pilih Harga Asli" onClose={onClose}>
      <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
        <div className="text-[11px] text-slate-500">SKU</div>
        <div className="font-mono text-sm text-amber-400">{item.sku}</div>
      </div>
      <p className="text-xs text-slate-400 mb-2">
        Barang ini masuk lagi dengan harga asli yang berbeda. Pilih dulu mau pakai harga yang mana:
      </p>
      <div className="grid grid-cols-2 gap-2 text-xs mb-3">
        <button
          type="button"
          onClick={() => setPilih("lama")}
          className={`text-left rounded-lg border px-3 py-2 transition ${
            pilih === "lama" ? "border-amber-500/60 bg-amber-500/10" : "border-slate-800 hover:border-slate-700"
          }`}
        >
          <div className="text-slate-500">Harga Lama</div>
          <div className="text-slate-200 font-semibold mt-0.5">{fmtRp(item.harga_asli)}</div>
        </button>
        <button
          type="button"
          onClick={() => setPilih("baru")}
          className={`text-left rounded-lg border px-3 py-2 transition ${
            pilih === "baru" ? "border-amber-500/60 bg-amber-500/10" : "border-slate-800 hover:border-slate-700"
          }`}
        >
          <div className="text-slate-500">Harga Baru</div>
          <div className="text-slate-200 font-semibold mt-0.5">{fmtRp(item.harga_asli_baru)}</div>
        </button>
      </div>
      {pilih ? (
        <>
          <p className="text-xs text-slate-400 mb-3">
            Kamu memilih pakai{" "}
            <span className="text-amber-400 font-medium">{pilih === "baru" ? "Harga Baru" : "Harga Lama"}</span> (
            {fmtRp(hargaTerpilih)}) sebagai Harga Asli SKU ini. Harga jual (HPP, Grosir, Tengah, Ecer) akan dihitung
            ulang otomatis dari harga ini.
          </p>
          {preview && (
            <div className="rounded-lg border border-slate-800 overflow-hidden mb-4 text-xs">
              {[
                ["HPP", fmtRp(preview.hpp)],
                ["Grosir", fmtRp(preview.grosir)],
                ["Tengah", fmtRp(preview.tengah)],
                ["Ecer", fmtRp(preview.ecer)],
              ].map(([label, val], i) => (
                <div
                  key={label}
                  className={`flex items-center justify-between px-3 py-2 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
                >
                  <span className="text-slate-500">{label}</span>
                  <span className="text-slate-200">{val}</span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-slate-500 mb-4">Pilih salah satu kartu harga di atas dulu.</p>
      )}
      <div className="flex gap-2">
        <button
          onClick={onClose}
          disabled={saving}
          className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
        >
          Batal
        </button>
        <button
          disabled={saving || !settings || !pilih}
          onClick={() => onConfirm(hargaTerpilih)}
          className="flex-1 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50"
        >
          {saving ? "Menyimpan…" : "Pakai Harga Ini"}
        </button>
      </div>
    </ModalShell>
  );
}

// Modal edit harga langsung dari Master Barang — khusus superadmin (tombol
// pensil di SkuHarga.jsx hanya muncul untuk role itu, tapi modal ini juga
// dijaga sendiri lewat pengecekan session di ModalRouter sebelum dirender).
function GantiNamaSkuModal({ item, saving, onClose, onConfirm }) {
  const [skuBaru, setSkuBaru] = useState(item.sku || "");
  const bersih = skuBaru.trim();
  const siap = bersih !== "" && bersih !== item.sku;
  return (
    <ModalShell title="Ganti Nama SKU" onClose={onClose}>
      <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
        <div className="text-[11px] text-slate-500">SKU sekarang</div>
        <div className="font-mono text-sm text-amber-400 break-all">{item.sku}</div>
      </div>
      <label className="block text-xs text-slate-400 mb-1">SKU baru</label>
      <input
        value={skuBaru}
        onChange={(e) => setSkuBaru(e.target.value)}
        autoFocus
        className={`${inputClass} font-mono mb-3`}
      />
      <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs px-3 py-2 rounded-lg mb-4">
        <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
        <div>
          Nama baru ikut dipakai di stok, rak, riwayat stok, barang, pesanan grosir, dan kode live marketplace PT ini.
          Barcode/label yang sudah dicetak dengan SKU lama perlu dicetak ulang.
        </div>
      </div>
      <div className="flex gap-2">
        <button
          onClick={onClose}
          disabled={saving}
          className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
        >
          Batal
        </button>
        <button
          disabled={saving || !siap}
          onClick={() => onConfirm(bersih)}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-900 disabled:opacity-50"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Pencil size={14} />} Simpan
        </button>
      </div>
    </ModalShell>
  );
}

function EditHargaModal({ item, settings, saving, onClose, onConfirm }) {
  const [hargaAsli, setHargaAsli] = useState(String(item.harga_asli ?? ""));
  const [otomatis, setOtomatis] = useState(true);
  const [grosir, setGrosir] = useState(String(item.grosir ?? ""));
  const [tengah, setTengah] = useState(String(item.tengah ?? ""));
  const [ecer, setEcer] = useState(String(item.ecer ?? ""));

  const preview = otomatis && settings && hargaAsli !== "" ? calcHarga(hargaAsli, settings) : null;
  const ready =
    hargaAsli !== "" && (otomatis ? !!settings : grosir !== "" && tengah !== "" && ecer !== "");

  const handleConfirm = () => {
    if (otomatis) {
      const harga = calcHarga(hargaAsli, settings);
      onConfirm({
        harga_asli: Number(hargaAsli),
        harga_dasar: harga.hargaDasar,
        hpp: harga.hpp,
        grosir: harga.grosir,
        tengah: harga.tengah,
        ecer: harga.ecer,
      });
    } else {
      // Manual: harga jual dipakai apa adanya, HPP & harga dasar tetap
      // dihitung dari harga asli supaya laporan lain tetap konsisten.
      const otomatisHpp = settings ? calcHarga(hargaAsli, settings) : null;
      onConfirm({
        harga_asli: Number(hargaAsli),
        harga_dasar: otomatisHpp ? otomatisHpp.hargaDasar : Number(hargaAsli),
        hpp: otomatisHpp ? otomatisHpp.hpp : Number(hargaAsli) * 1.1,
        grosir: Number(grosir),
        tengah: Number(tengah),
        ecer: Number(ecer),
      });
    }
  };

  return (
    <ModalShell title="Edit Harga (Superadmin)" onClose={onClose}>
      <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
        <div className="text-[11px] text-slate-500">SKU</div>
        <div className="font-mono text-sm text-amber-400">{item.sku}</div>
      </div>

      <Field label="Harga Asli (Rp)">
        <input
          type="number"
          className={inputClass}
          value={hargaAsli}
          onChange={(e) => setHargaAsli(e.target.value)}
          placeholder="0"
        />
      </Field>

      <div className="mb-3">
        <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={!otomatis}
            onChange={(e) => setOtomatis(!e.target.checked)}
            className="accent-amber-500"
          />
          Isi harga Grosir/Tengah/Ecer manual
        </label>
      </div>

      {otomatis ? (
        preview && (
          <div className="rounded-lg border border-slate-800 overflow-hidden mb-4 text-xs">
            {[
              ["HPP", fmtRp(preview.hpp)],
              ["Grosir", fmtRp(preview.grosir)],
              ["Tengah", fmtRp(preview.tengah)],
              ["Ecer", fmtRp(preview.ecer)],
            ].map(([label, val], i) => (
              <div
                key={label}
                className={`flex items-center justify-between px-3 py-2 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
              >
                <span className="text-slate-500">{label}</span>
                <span className="text-slate-200">{val}</span>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="grid grid-cols-3 gap-x-2 mb-3">
          <Field label="Grosir">
            <input type="number" className={inputClass} value={grosir} onChange={(e) => setGrosir(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Tengah">
            <input type="number" className={inputClass} value={tengah} onChange={(e) => setTengah(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Ecer">
            <input type="number" className={inputClass} value={ecer} onChange={(e) => setEcer(e.target.value)} placeholder="0" />
          </Field>
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={onClose}
          disabled={saving}
          className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
        >
          Batal
        </button>
        <button
          disabled={saving || !ready}
          onClick={handleConfirm}
          className="flex-1 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50"
        >
          {saving ? "Menyimpan…" : "Simpan Harga"}
        </button>
      </div>
    </ModalShell>
  );
}

// Tipe modal yang membaca detail item pesanan grosir (lihat komentar di
// dalam ModalRouter). Semuanya memakai modal.item = baris grosir_pesanan.
const MODAL_BUTUH_DETAIL_GROSIR = new Set([
  "grosir-detail-pesanan",
  "grosir-hapus-pesanan",
  "grosir-cetak-nota",
  "grosir-cetak-label",
  "grosir-edit-pesanan",
  "grosir-batalkan-pesanan",
]);

// ---------------------------------------------------------------------------
// Biaya iklan marketplace — SATU entri = SATU top-up saldo iklan, langsung tercatat di Keuangan.
// Top-up memotong saldo marketplace (bukan uang di rekening bank), jadi di Keuangan dicatat sepasang baris
// di rekening KHUSUS "Saldo Iklan Marketplace" (otomatis dibuat per entitas, selalu bersaldo 0):
// Pemasukan "Pencairan Marketplace" + Pengeluaran "Biaya Iklan Marketplace". Rekening bank tidak tersentuh
// (jadi tidak ikut jadi kandidat Setor ke Holding), tapi biaya iklan muncul sebagai beban per top-up
// di Laba Rugi; pencairan yang masuk bank sudah bersih dari iklan, jadi laba tidak terpotong dua kali.
// Kolom marketplace_transaksi: keuangan_transaksi_id = baris Biaya Iklan (keluar),
// keuangan_transaksi_id_iklan = baris pasangannya (masuk). Kolom `rekening` SENGAJA tidak diisi
// supaya top-up tetap memotong saldo marketplace (lihat saldoMarketplace di lib/api.js).
async function cariAtauBuatKategoriMaster(master, tipeKategori, label) {
  const daftar = master?.[tipeKategori] || [];
  const cocok = daftar.find((m) => (m.label || "").trim().toLowerCase() === label.toLowerCase());
  if (cocok) return cocok.kode;
  let kode = suggestKode(label);
  if (daftar.some((m) => m.kode === kode)) kode = `${kode}${daftar.length + 1}`;
  await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: tipeKategori, kode, label }) });
  return kode;
}

function namaSumberMarketplace(platform, tokoLabel) {
  const nama = platform.charAt(0).toUpperCase() + platform.slice(1);
  return tokoLabel ? `${tokoLabel} (${nama})` : nama;
}

// Buat sepasang baris Keuangan untuk satu top-up iklan. Mengembalikan { keluar, masuk } (baris hasil insert).
async function buatBarisKeuanganIklan({ master, platform, tokoLabel, tanggal, jumlah, keterangan, fotoList }) {
  const rekening = await cariAtauBuatRekeningTetap(master, "Saldo Iklan Marketplace", suggestKode, "saldo_iklan_marketplace");
  const namaSumber = namaSumberMarketplace(platform, tokoLabel);
  const bukti = fotoList?.length ? await unggahBuktiBanyak(fotoList, `iklan-${platform}`) : [];
  const kategoriBeban = await cariAtauBuatKategoriMaster(master, "kategori_keluar", "Biaya Iklan Marketplace");
  const kategoriMasuk = await cariAtauBuatKategoriMaster(master, "kategori_masuk", "Pencairan Marketplace");
  const ket = keterangan ? ` — ${keterangan}` : "";
  const [keluar] = await sb("keuangan_transaksi", {
    method: "POST",
    body: JSON.stringify({
      tanggal, tipe: "keluar", rekening, kategori: kategoriBeban, jumlah,
      keterangan: `Biaya Iklan ${namaSumber} (top-up saldo iklan)${ket}`,
      ...(bukti.length ? { bukti_urls: bukti, bukti_url: bukti[0] } : {}),
    }),
  });
  let masuk = null;
  try {
    [masuk] = await sb("keuangan_transaksi", {
      method: "POST",
      body: JSON.stringify({
        tanggal, tipe: "masuk", rekening, kategori: kategoriMasuk, jumlah,
        keterangan: `Saldo marketplace dipakai untuk iklan ${namaSumber}${ket}`,
      }),
    });
  } catch (e) {
    if (keluar?.id) await sb(`keuangan_transaksi?id=eq.${keluar.id}`, { method: "DELETE" }).catch(() => {});
    throw e;
  }
  return { keluar, masuk };
}

async function hapusBarisKeuanganIklan(keluar, masuk) {
  if (keluar?.id) await sb(`keuangan_transaksi?id=eq.${keluar.id}`, { method: "DELETE" }).catch(() => {});
  if (masuk?.id) await sb(`keuangan_transaksi?id=eq.${masuk.id}`, { method: "DELETE" }).catch(() => {});
}

export default function ModalRouter({
  modal, setModal, master, settings, rakList, skuMaster, penempatan, items, pesananMasuk, suppliers, keuanganTransaksi, marketplaceTransaksi, saving, setSaving, reload, showToast, session,
  quickAdvance,
  pelangganGrosir, tokoGrosir, produkManualGrosir, pesananGrosir, pembayaranGrosir, depositGrosir,
}) {
  const close = () => setModal(null);

  // Detail item pesanan grosir (tabel grosir_detail_pesanan, baris per barang
  // per pesanan — tabel grosir yang paling cepat membesar) TIDAK lagi ikut
  // ditarik di loadGrosir(). Dulu semua barisnya ditarik tiap buka menu
  // Grosir/Reseller/Dashboard, padahal cuma dibaca modal-modal di bawah yang
  // masing-masing hanya butuh detail SATU pesanan (modal.item). Sekarang
  // ditarik on-demand per pesanan begitu modalnya dibuka, dan modalnya
  // menampilkan "Memuat…" dulu sampai datanya siap (penting: form edit
  // membaca detailItems sebagai nilai awal, jadi tidak boleh dirender
  // sebelum datanya ada). Ditarik ulang setiap modal dibuka, jadi selalu
  // fresh setelah edit/hapus. Kalau ada modal BARU yang membaca
  // detailPesananGrosir, tambahkan type-nya ke MODAL_BUTUH_DETAIL_GROSIR.
  const butuhDetailGrosir = MODAL_BUTUH_DETAIL_GROSIR.has(modal.type) && !!modal.item?.id;
  const [detailGrosir, setDetailGrosir] = useState({ modal: null, rows: [] });
  useEffect(() => {
    if (!butuhDetailGrosir) return undefined;
    let batal = false;
    sb(`grosir_detail_pesanan?select=*&pesanan_id=eq.${modal.item.id}`)
      .then((rows) => {
        if (!batal) setDetailGrosir({ modal, rows: rows || [] });
      })
      .catch((e) => {
        if (batal) return;
        showToast(e.message || "Gagal memuat detail pesanan", "err");
        setModal(null);
      });
    return () => {
      batal = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal, butuhDetailGrosir]);
  if (butuhDetailGrosir && detailGrosir.modal !== modal) {
    return <ModalLoading onClose={close} />;
  }
  const detailPesananGrosir = detailGrosir.rows;

  // opts.keepOpen: true = modal TIDAK ditutup setelah sukses (dipakai form
  // yang menyimpan bertahap, mis. simpan per bon di "Konfirmasi Datang").
  // Balikan: true kalau sukses, false kalau gagal — pemanggil lama yang
  // mengabaikan balikan ini tidak terpengaruh.
  const run = async (fn, successMsg, opts = {}) => {
    setSaving(true);
    try {
      // Kalau fn() mengembalikan string, dipakai sebagai pesan sukses
      // (buat kasus pesan yang beda-beda tergantung apa yang sebenarnya
      // terjadi, mis. dihapus vs dinonaktifkan). Kalau tidak, pakai successMsg.
      const result = await fn();
      // Data SUDAH tersimpan begitu fn() selesai. Refresh data hanya boleh
      // menunggu sebentar (maks 12 detik) — kalau koneksi lambat, modal tetap
      // ditutup dan refresh lanjut jalan di belakang layar, bukan bikin
      // tombol Simpan muter terus. Gagal refresh juga tidak boleh dianggap
      // "Gagal menyimpan" karena simpanannya sendiri sudah berhasil.
      try {
        await Promise.race([
          Promise.resolve(reload()),
          new Promise((resolve) => setTimeout(resolve, 12000)),
        ]);
      } catch {
        /* abaikan: data sudah tersimpan, user bisa klik Muat ulang */
      }
      showToast(typeof result === "string" ? result : successMsg);
      if (!opts.keepOpen) close();
      return true;
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (modal.type === "ajukan-restock") {
    const s = modal.item;
    return (
      <AjukanRestockForm
        sku={s}
        onClose={close}
        saving={saving}
        onSubmit={(catatan) =>
          run(async () => {
            await sb("pengajuan_restock", {
              method: "POST",
              body: JSON.stringify({
                jenis: "sku",
                sku: s.sku,
                stok_saat_ajuan: s.stok || 0,
                catatan,
                status: "menunggu",
                dibuat_oleh_id: session?.id || null,
                dibuat_oleh_nama: session?.nama || session?.username || null,
              }),
            });
          }, "Pengajuan restock terkirim ke owner")
        }
      />
    );
  }

  // Ajukan ke owner dari Peta Rak — bukan per SKU, tapi per ZONA (mis. "Gelang
  // Jurai"): melaporkan jumlah rak kosong di zona itu sebagai perkiraan jumlah
  // model baru yang bisa dibeli untuk mengisinya. Ditandai jenis:"zona" supaya
  // beda alur tampil dari pengajuan per-SKU, tapi tetap satu tabel & satu alur
  // Setujui/Tolak yang sama (lihat "respon-pengajuan-restock" di bawah).
  if (modal.type === "ajukan-restock-zona") {
    const { zona, jumlahKosong } = modal.item;
    return (
      <AjukanRestockZonaForm
        zona={zona}
        jumlahKosong={jumlahKosong}
        onClose={close}
        saving={saving}
        onSubmit={(catatan) =>
          run(async () => {
            await sb("pengajuan_restock", {
              method: "POST",
              body: JSON.stringify({
                jenis: "zona",
                zona,
                jumlah_rak_kosong: jumlahKosong,
                catatan,
                status: "menunggu",
                dibuat_oleh_id: session?.id || null,
                dibuat_oleh_nama: session?.nama || session?.username || null,
              }),
            });
          }, "Pengajuan restock zona terkirim ke owner")
        }
      />
    );
  }

  if (modal.type === "respon-pengajuan-restock") {
    const p = modal.item;
    const skuRow = (skuMaster || []).find((s) => s.sku === p.sku) || null;
    // Foto disimpan per-barang (items.foto_url), bukan di pengajuan_restock —
    // ambil dari barang dengan SKU yang sama, yang paling baru diberi foto.
    const fotoItem = (items || [])
      .filter((i) => i.sku === p.sku && i.foto_url)
      .sort((a, b) => new Date(b.tanggal || 0) - new Date(a.tanggal || 0))[0];
    // Nama toko/supplier ditelusuri dari barang masuk TERBARU untuk SKU ini
    // (items.kode_pesanan -> pesanan_masuk.kode_pesanan -> pesanan_masuk.supplier) —
    // supaya owner langsung tahu SKU ini biasanya dipasok dari toko/supplier
    // mana saat meninjau pengajuan restock-nya.
    const itemTerbaru = (items || [])
      .filter((i) => i.sku === p.sku && i.kode_pesanan)
      .sort((a, b) => new Date(b.tanggal || 0) - new Date(a.tanggal || 0))[0];
    const pesananTerkait = itemTerbaru
      ? (pesananMasuk || []).find((pm) => pm.kode_pesanan === itemTerbaru.kode_pesanan)
      : null;
    return (
      <ResponPengajuanForm
        pengajuan={p}
        fotoUrl={fotoItem?.foto_url}
        barcodeSupplier={skuRow?.barcode_supplier}
        namaSupplier={pesananTerkait?.supplier}
        onLihatFoto={fotoItem ? () => setModal({ type: "lihat-foto", item: fotoItem }) : null}
        onClose={close}
        saving={saving}
        onSubmitSetujui={() =>
          run(async () => {
            await sb(`pengajuan_restock?id=eq.${p.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                status: "disetujui",
                direspon_oleh_nama: session?.nama || session?.username || null,
                direspon_pada: new Date().toISOString(),
              }),
            });
          }, "Pengajuan disetujui")
        }
        onSubmitTolak={(catatanOwner) =>
          run(async () => {
            await sb(`pengajuan_restock?id=eq.${p.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                status: "ditolak",
                catatan_owner: catatanOwner || null,
                direspon_oleh_nama: session?.nama || session?.username || null,
                direspon_pada: new Date().toISOString(),
              }),
            });
          }, "Pengajuan ditolak")
        }
        onBuatPesanBarang={
          p.status === "disetujui" && p.jenis !== "zona"
            ? () => setModal({ type: "pesan-barang", item: { dariRestock: true, sku: p.sku, catatanRestock: p.catatan } })
            : undefined
        }
      />
    );
  }

  if (modal.type === "hapus-pengajuan-restock") {
    const p = modal.item;
    const labelItem = p.jenis === "zona" ? `zona "${p.zona}"` : <span className="font-mono">{p.sku}</span>;
    return (
      <ModalShell title="Hapus Riwayat Pengajuan" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Pengajuan restock {labelItem} ({p.status === "disetujui" ? "Disetujui" : "Ditolak"}) akan
            dihapus permanen. {p.jenis === "zona" ? "Zona ini" : "SKU ini"} akan kembali tampil sebagai "belum pernah
            diajukan" di {p.jenis === "zona" ? "Peta Rak" : "Stok Menipis"}. Tindakan ini tidak bisa dibatalkan.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`pengajuan_restock?id=eq.${p.id}`, { method: "DELETE" });
              }, "Riwayat pengajuan dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "ganti-password") {
    return (
      <GantiPasswordForm
        onClose={close}
        saving={saving}
        onSubmit={(passwordLama, passwordBaru) =>
          run(async () => {
            await changeOwnPassword(session.id, passwordLama, passwordBaru);
          }, "Password berhasil diganti")
        }
      />
    );
  }

  if (modal.type === "grosir-pelanggan-form") {
    const p = modal.item; // null = tambah baru, ada isinya = edit
    return (
      <PelangganForm
        pelanggan={p}
        pelangganList={pelangganGrosir}
        kodeBaru={p ? null : nextKode(pelangganGrosir, "kode", "PLG-")}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            if (p) {
              await sb(`grosir_pelanggan?id=eq.${p.id}`, {
                method: "PATCH",
                body: JSON.stringify({ nama: data.nama, kategori: data.kategori, wa: data.wa, alamat: data.alamat, kota: data.kota, catatan: data.catatan }),
              });
            } else {
              await sb("grosir_pelanggan", { method: "POST", body: JSON.stringify(data) });
            }
          }, p ? "Pelanggan diperbarui" : "Pelanggan ditambahkan")
        }
      />
    );
  }

  if (modal.type === "grosir-riwayat-pelanggan") {
    const p = modal.item;
    const pesananPelanggan = (pesananGrosir || [])
      .filter((ps) => ps.pelanggan_id === p.id)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const pembayaranPelanggan = (pembayaranGrosir || [])
      .filter((b) => b.pelanggan_id === p.id)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const depositPelanggan = (depositGrosir || [])
      .filter((d) => d.pelanggan_id === p.id)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const totalHutang = pesananPelanggan
      .filter((ps) => ps.status !== "Batal")
      .reduce((a, ps) => a + sisaHutangPesanan(ps, pembayaranGrosir), 0);
    const saldoDeposit = saldoDepositPelanggan(p.id, depositGrosir);
    const netTotal = saldoDeposit - totalHutang; // digabung: positif = kelebihan/deposit, negatif = hutang neto

    return (
      <ModalShell title={`Riwayat — ${p.nama}`} onClose={close}>
        <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2.5 mb-4">
          <div className="text-[11px] text-slate-500">{netTotal >= 0 ? "Saldo Deposit" : "Total Hutang"}</div>
          <div className={`text-lg font-bold ${netTotal >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {fmtRp(Math.abs(netTotal))}
          </div>
        </div>

        {netTotal < -0.0001 && (
          <button
            onClick={() => setModal({ type: "grosir-bayar-hutang-pelanggan", item: p })}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white mb-4"
          >
            Bayar Hutang
          </button>
        )}
        {netTotal > 0.0001 && (
          <button
            onClick={() => setModal({ type: "grosir-cairkan-deposit", item: p })}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 mb-4"
          >
            Cairkan Deposit ke Pelanggan
          </button>
        )}

        <div className="text-xs text-slate-500 mb-1.5">Pesanan ({pesananPelanggan.length})</div>
        {pesananPelanggan.length === 0 ? (
          <div className="text-xs text-slate-600 mb-4">Belum ada pesanan.</div>
        ) : (
          <div className="rounded-lg border border-slate-800 overflow-hidden mb-4">
            {pesananPelanggan.map((ps, i) => {
              const dibayar = totalDibayarPesanan(ps.id, pembayaranGrosir);
              const sisa = sisaHutangPesanan(ps, pembayaranGrosir);
              const lebih = Math.max(0, dibayar - (Number(ps.total) || 0));
              return (
                <button
                  key={ps.id}
                  onClick={() => setModal({ type: "grosir-detail-pesanan", item: ps })}
                  className={`w-full flex items-center justify-between px-3 py-2 text-left text-sm ${
                    i % 2 ? "bg-slate-950" : "bg-slate-900"
                  } hover:bg-slate-800/60`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-amber-400">{ps.nomor_pesanan}</span>
                      {ps.status === "Batal" && <Badge color="red">Batal</Badge>}
                    </div>
                    <div className="text-[11px] text-slate-500">{ps.tanggal}</div>
                  </div>
                  <div className="text-right flex-shrink-0 ml-2">
                    <Badge color={ps.status_bayar === "Lunas" ? "emerald" : ps.status_bayar === "Sebagian" ? "sky" : "amber"}>
                      {ps.status_bayar}
                    </Badge>
                    <div className="text-[11px] text-slate-500 mt-1">
                      Tagihan <span className="text-slate-300 font-medium">{fmtRp(ps.total)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Dibayar <span className="text-slate-300 font-medium">{fmtRp(dibayar)}</span>
                    </div>
                    {ps.status !== "Batal" && sisa > 0 && (
                      <div className="text-[11px] text-red-400">Sisa Hutang {fmtRp(sisa)}</div>
                    )}
                    {ps.status !== "Batal" && lebih > 0 && (
                      <div className="text-[11px] text-emerald-400">Lebih Bayar {fmtRp(lebih)}</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="text-xs text-slate-500 mb-1.5">Riwayat Pembayaran ({pembayaranPelanggan.length})</div>
        {pembayaranPelanggan.length === 0 ? (
          <div className="text-xs text-slate-600 mb-4">Belum ada pembayaran.</div>
        ) : (
          <div className="rounded-lg border border-slate-800 overflow-hidden mb-4">
            {pembayaranPelanggan.map((b, i) => {
              const pesananTerkait = pesananPelanggan.find((ps) => ps.id === b.pesanan_id);
              return (
                <div
                  key={b.id}
                  className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 text-xs">
                      {pesananTerkait?.nomor_pesanan || "—"} · {b.metode_bayar}
                    </div>
                    <div className="text-[11px] text-slate-500">{new Date(b.created_at).toLocaleString("id-ID")}</div>
                  </div>
                  <div className="text-emerald-400 font-medium flex-shrink-0 ml-2">{fmtRp(b.jumlah)}</div>
                </div>
              );
            })}
          </div>
        )}

        <div className="text-xs text-slate-500 mb-1.5">Riwayat Deposit ({depositPelanggan.length})</div>
        {depositPelanggan.length === 0 ? (
          <div className="text-xs text-slate-600">Belum ada mutasi deposit.</div>
        ) : (
          <div className="rounded-lg border border-slate-800 overflow-hidden">
            {depositPelanggan.map((d, i) => (
              <div
                key={d.id}
                className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
              >
                <div className="min-w-0">
                  <div className="text-slate-200 text-xs">{d.keterangan || "—"}</div>
                  <div className="text-[11px] text-slate-500">{new Date(d.created_at).toLocaleString("id-ID")}</div>
                </div>
                <div className={`font-medium flex-shrink-0 ml-2 ${Number(d.jumlah) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {Number(d.jumlah) >= 0 ? "+" : ""}
                  {fmtRp(d.jumlah)}
                </div>
              </div>
            ))}
          </div>
        )}
      </ModalShell>
    );
  }

  if (modal.type === "hapus-grosir-pelanggan") {
    const p = modal.item;
    return (
      <ModalShell title="Hapus Pelanggan" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Pelanggan <span className="font-mono">{p.kode}</span> ({p.nama}) akan dihapus permanen. Tindakan ini
            tidak bisa dibatalkan.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`grosir_pelanggan?id=eq.${p.id}`, { method: "DELETE" });
              }, "Pelanggan dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "grosir-toko-form") {
    const t = modal.item;
    return (
      <TokoForm
        toko={t}
        tokoList={tokoGrosir}
        kodeBaru={t ? null : nextKode(tokoGrosir, "kode", "TKO-")}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            if (t) {
              await sb(`grosir_toko?id=eq.${t.id}`, {
                method: "PATCH",
                body: JSON.stringify({ nama_toko: data.nama_toko, alamat: data.alamat, telepon: data.telepon, jenis_toko: data.jenis_toko }),
              });
            } else {
              await sb("grosir_toko", { method: "POST", body: JSON.stringify(data) });
            }
          }, t ? "Toko diperbarui" : "Toko ditambahkan")
        }
      />
    );
  }

  // SUPPLIER — master data supplier/distributor (tabel "suppliers"), dipakai
  // sebagai saran nama di form Pesan Barang / Input Barang Datang / Edit
  // Riwayat Barang Datang. Pola sama persis dengan "grosir-toko-form" di atas.
  if (modal.type === "supplier-form") {
    const s = modal.item;
    return (
      <SupplierForm
        supplier={s}
        kodeBaru={s ? null : nextKode(suppliers, "kode", "SUP-")}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            if (s) {
              await sb(`suppliers?id=eq.${s.id}`, {
                method: "PATCH",
                body: JSON.stringify({ nama: data.nama, alamat: data.alamat, telepon: data.telepon, catatan: data.catatan, models: data.models }),
              });
            } else {
              await sb("suppliers", { method: "POST", body: JSON.stringify(data) });
            }
          }, s ? "Supplier diperbarui" : "Supplier ditambahkan")
        }
      />
    );
  }

  if (modal.type === "hapus-supplier") {
    const s = modal.item;
    return (
      <ModalShell title="Hapus Supplier" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Supplier <span className="font-mono">{s.kode}</span> ({s.nama}) akan dihapus permanen. Riwayat barang
            datang yang sudah pernah mencatat nama supplier ini TIDAK ikut berubah (nama disimpan sebagai teks di
            riwayatnya sendiri) — supplier ini cuma tidak akan muncul lagi sebagai saran.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`suppliers?id=eq.${s.id}`, { method: "DELETE" });
              }, "Supplier dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "hapus-grosir-produk-manual") {
    const p = modal.item;
    return (
      <ModalShell title="Hapus Produk Manual" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Produk <span className="font-mono">{p.kode}</span> ({p.nama_produk}) akan dihapus permanen. Kalau
            produk ini sudah pernah dipakai di pesanan sebelumnya, penghapusan akan ditolak — pesanan lama tetap
            harus punya datanya.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`grosir_produk_manual?id=eq.${p.id}`, { method: "DELETE" });
              }, "Produk manual dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "hapus-bulk-grosir-produk-manual") {
    const items = modal.item || [];
    return (
      <ModalShell title={`Hapus ${items.length} Produk Manual`} onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            {items.length} produk akan dihapus permanen. Yang sudah pernah dipakai di pesanan sebelumnya otomatis
            DILEWATI (tidak dihapus) — pesanan lama tetap harus punya datanya.
          </div>
        </div>
        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-800 mb-4">
          {items.map((p, i) => (
            <div
              key={p.id}
              className={`px-3 py-2 text-xs flex items-center gap-2 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
            >
              <span className="font-mono text-amber-400">{p.kode}</span>
              <span className="text-slate-300 truncate">{p.nama_produk}</span>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                // Dihapus satu-satu (bukan satu request batch) SENGAJA —
                // supaya kalau ada beberapa yang ternyata masih dipakai di
                // pesanan (foreign key), yang lain tetap berhasil dihapus,
                // bukan ikut gagal semua gara-gara satu baris bermasalah.
                let berhasil = 0;
                let dilewati = [];
                for (const p of items) {
                  try {
                    await sb(`grosir_produk_manual?id=eq.${p.id}`, { method: "DELETE" });
                    berhasil++;
                  } catch {
                    dilewati.push(p);
                  }
                }
                modal.onDone?.();
                if (dilewati.length === 0) return `${berhasil} produk manual dihapus`;
                return `${berhasil} dihapus, ${dilewati.length} dilewati (masih dipakai di pesanan)`;
              }, "Produk manual dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus Semua
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "hapus-grosir-toko") {    const t = modal.item;
    return (
      <ModalShell title="Hapus Toko" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Toko <span className="font-mono">{t.kode}</span> ({t.nama_toko}) akan dihapus permanen. Tindakan ini
            tidak bisa dibatalkan.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`grosir_toko?id=eq.${t.id}`, { method: "DELETE" });
              }, "Toko dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "keuangan-transaksi-form") {
    const t = modal.item; // null = tambah baru, ada isinya = edit
    // Pilihan rekening di form dibatasi ke entitas menu yang sedang dibuka
    // (Keuangan SELMA = OPS, Holding = Holding; lihat pages/Keuangan.jsx).
    // Transaksi yang melintasi entitas (transfer antar entitas) tetap dibuka
    // dengan daftar rekening penuh supaya rekening tujuannya masih ada.
    let masterForm = master;
    try {
      const eAktif = sessionStorage.getItem("selma-entitas") || "";
      const terbatas = lingkupEntitas([], master, eAktif).master;
      const ada = (k) => !k || (terbatas.rekening || []).some((r) => r.kode === k);
      if (eAktif && (!t || (ada(t.rekening) && ada(t.rekening_tujuan)))) masterForm = terbatas;
    } catch {}
    return (
      <KeuanganTransaksiForm
        transaksi={t}
        master={masterForm}
        keuanganTransaksi={keuanganTransaksi}
        reload={reload}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            // Field Rekening & Kategori sekarang pakai pola "pilih yang sudah
            // ada ATAU tambah baru dengan Kode + Nama sendiri" (kode disarankan
            // otomatis di form, tapi user bisa ubah manual — lihat
            // SearchableSelectOrNew di components/ui.jsx). Kalau user ketik
            // baru, entri master_data-nya belum ada sama sekali dan harus
            // dibuat dulu di sini sebelum transaksi disimpan, pakai persis
            // kode yang diisi user (bukan dibikin otomatis lagi di sini).
            const buatEntriBaru = async (tipe, kodeInput, label) => {
              const kode = kodeInput.trim().toUpperCase();
              const daftar = master[tipe] || [];
              if (daftar.some((m) => m.kode === kode)) {
                throw new Error(`Kode "${kode}" sudah dipakai — pilih dari daftar atau ganti kode.`);
              }
              await sb("master_data", {
                method: "POST",
                body: JSON.stringify({ tipe, kode, label: label.trim() }),
              });
              return kode;
            };

            // Rekening baru ikut entitas pembukuan yang sedang aktif (Keuangan > Pembukuan);
            // entitas default (OPS) tidak perlu penanda.
            const petakanEntitasBaru = async (kodeRek) => {
              let e = "";
              try {
                e = sessionStorage.getItem("selma-entitas") || "";
              } catch {}
              if (e && e !== "OPS" && (master.entitas || []).some((x) => x.kode === e)) {
                await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "rekening_entitas", kode: kodeRek, label: e }) });
              }
            };

            let rekening = data.rekening;
            if (!rekening && data.rekeningBaru) {
              rekening = await buatEntriBaru("rekening", data.rekeningBaruKode || suggestKode(data.rekeningBaru), data.rekeningBaru);
              // Rekening baru yang dipilih sebagai Bank ditandai di master_data
              // tipe "kas_grup". Tanpa penanda = Kas Kecil (lihat petaKasRekening di lib/api.js).
              if (data.kasBaru === "bank") {
                await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "kas_grup", kode: rekening, label: data.kasBaru }) });
              }
              await petakanEntitasBaru(rekening);
            }

            let rekeningTujuan = data.rekening_tujuan;
            if (!rekeningTujuan && data.rekeningTujuanBaru) {
              rekeningTujuan = await buatEntriBaru(
                "rekening",
                data.rekeningTujuanBaruKode || suggestKode(data.rekeningTujuanBaru),
                data.rekeningTujuanBaru
              );
              if (data.kasTujuanBaru === "bank") {
                await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "kas_grup", kode: rekeningTujuan, label: data.kasTujuanBaru }) });
              }
              await petakanEntitasBaru(rekeningTujuan);
            }

            const tipeKategori = data.tipe === "masuk" ? "kategori_masuk" : "kategori_keluar";
            let kategori = data.kategori;
            if (!kategori && data.kategoriBaru) {
              kategori = await buatEntriBaru(tipeKategori, data.kategoriBaruKode || suggestKode(data.kategoriBaru), data.kategoriBaru);
            }

            const body = {
              tanggal: data.tanggal,
              tipe: data.tipe,
              rekening,
              rekening_tujuan: rekeningTujuan,
              kategori,
              jumlah: data.jumlah,
            };

            // Bukti (foto/PDF): file baru diunggah SEKALI lalu URL-nya dipakai semua baris.
            // Saat edit, bukti lama yang tidak dilepas ikut dipertahankan; kolom bukti_url
            // (lama) selalu diisi file PERTAMA supaya kode lain yang membacanya tetap jalan.
            const buktiBaru = data.fotoList?.length ? await unggahBuktiBanyak(data.fotoList, `trx-${data.tipe}`) : [];
            let buktiSemua = [...(data.buktiLama || []), ...buktiBaru];
            // Bukti lama + bukti baru (2 atau lebih) dijadikan satu PDF.
            if (buktiSemua.length > BUKTI_MAKS_TANPA_GABUNG) buktiSemua = [await gabungUrlBuktiJadiPdf(buktiSemua, `trx-${data.tipe}`)];
            if (t || buktiSemua.length) {
              body.bukti_urls = buktiSemua;
              body.bukti_url = buktiSemua[0] || null;
            }

            if (t) {
              await sb(`keuangan_transaksi?id=eq.${t.id}`, {
                method: "PATCH",
                body: JSON.stringify({ ...body, keterangan: data.keteranganList[0] }),
              });
            } else {
              // Satu baris keterangan = satu transaksi terpisah (tanggal, tipe,
              // rekening, kategori, dan jumlah sama persis) — dikirim satu-satu
              // (bukan bulk insert) supaya kalau salah satu gagal, transaksi lain
              // yang sudah berhasil tetap tersimpan (tidak semuanya batal).
              for (const keterangan of data.keteranganList) {
                await sb("keuangan_transaksi", { method: "POST", body: JSON.stringify({ ...body, keterangan }) });
              }
            }
          }, t ? "Transaksi diperbarui" : data.keteranganList.length > 1 ? `${data.keteranganList.length} transaksi ditambahkan` : "Transaksi ditambahkan")
        }
      />
    );
  }

  if (modal.type === "hapus-keuangan-transaksi") {
    const t = modal.item;
    return (
      <ModalShell title="Hapus Transaksi" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Transaksi{" "}
            <span className="font-semibold">
              {t.tipe === "transfer" ? "Transfer Antar Rekening" : t.kategori}
            </span>{" "}
            sebesar <span className="font-semibold">{fmtRp(t.jumlah)}</span> ({t.tanggal}) akan dihapus permanen.
            Kalau transaksi ini tertaut ke Marketplace (pencairan atau top-up iklan), tautannya dilepas otomatis: entri
            Marketplace-nya tetap ada, dan top-up iklan yang tertaut akan muncul lagi dengan tombol "Catat ke Keuangan"
            (pasangan baris Keuangan-nya ikut dihapus). Tindakan ini tidak bisa dibatalkan.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                // Baris marketplace_transaksi (pencairan/iklan) menunjuk ke baris ini lewat foreign key
                // (keuangan_transaksi_id / keuangan_transaksi_id_iklan), jadi DELETE langsung ditolak database
                // (23503, "masih dipakai di bagian lain"). Lepas dulu tautannya, baru hapus.
                const idHapus = new Set([t.id]);
                const refs = (await sb(
                  `marketplace_transaksi?or=(keuangan_transaksi_id.eq.${t.id},keuangan_transaksi_id_iklan.eq.${t.id})&select=id,tipe,keuangan_transaksi_id,keuangan_transaksi_id_iklan`
                ).catch(() => [])) || [];
                // Top-up iklan gaya baru = sepasang baris Keuangan (masuk + keluar). Hapus salah satu -> pasangannya ikut,
                // supaya tidak ada sisa baris yang tidak seimbang.
                refs.forEach((r) => {
                  if (r.tipe === "iklan" && r.keuangan_transaksi_id && r.keuangan_transaksi_id_iklan) {
                    idHapus.add(r.keuangan_transaksi_id);
                    idHapus.add(r.keuangan_transaksi_id_iklan);
                  }
                });
                for (const id of idHapus) {
                  await sb(`marketplace_transaksi?keuangan_transaksi_id=eq.${id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ keuangan_transaksi_id: null }),
                  });
                  await sb(`marketplace_transaksi?keuangan_transaksi_id_iklan=eq.${id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ keuangan_transaksi_id_iklan: null }),
                  });
                }
                for (const id of idHapus) {
                  await sb(`keuangan_transaksi?id=eq.${id}`, { method: "DELETE" });
                }
              }, "Transaksi dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  // =========================================================
  // MARKETPLACE (Shopee/TikTok/Lazada) — lihat catatan lengkap soal desain
  // datanya di saldoMarketplace() (lib/api.js) & Penjualanmarketplace.jsx.
  // =========================================================

  if (modal.type === "marketplace-toko-form") {
    // modal.platform = "shopee"|"tiktok"|"lazada" — dibuat/diedit sebagai
    // master_data tipe "toko_<platform>" (lihat daftarTokoMarketplace di
    // lib/api.js). Kode dibuat otomatis, sequential per platform.
    // modal.toko diisi ({kode,label}) kalau mode EDIT (ganti nama toko yang
    // sudah ada) — kalau kosong berarti mode TAMBAH baru.
    const tipeMaster = `toko_${modal.platform}`;
    const isEdit = !!modal.toko;
    // Toko dimiliki per PT (pemetaan master_data tipe "toko_entitas", lihat lingkupTokoMarketplace
    // di lib/api.js). Kode toko harus unik di SEMUA PT (master_data tidak punya kolom entitas),
    // jadi PT selain Selma memakai awalan sendiri: "TOKO-ALV-0001" vs "TOKO-0001" milik Selma.
    const entToko = entitasSesi();
    const awalanKodeToko = entToko === ENTITAS_DEFAULT ? "TOKO-" : `TOKO-${String(entToko).replace(/[^A-Za-z0-9]/g, "").toUpperCase()}-`;
    return (
      <MarketplaceTokoForm
        platform={modal.platform}
        toko={modal.toko}
        kodeBaru={isEdit ? null : nextKode(master?.[tipeMaster] || [], "kode", awalanKodeToko)}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            // Cek dulu ke master_data (bukan cuma andalkan state `master` yang
            // ada di tangan sekarang) — supaya tetap kedeteksi kalau toko yang
            // sama baru saja dibuat dari device/tab lain dan belum sempat
            // ter-reload di sini. Dibandingkan case-insensitive + trim biar
            // "Toko A" dan "toko a " dianggap sama. Waktu EDIT, toko yang lagi
            // diedit sendiri dikecualikan dari pengecekan ini (boleh "ganti
            // nama" ke nama yang persis sama seperti sebelumnya).
            const existingSemua = await sb(
              `master_data?tipe=eq.${tipeMaster}&select=id,kode,label`
            );
            // Nama toko hanya dibandingkan dengan toko PT yang sama (PT lain boleh punya
            // toko bernama sama), tapi KODE dicek di semua PT karena kode harus unik.
            const petaToko = {};
            ((await sb(`master_data?tipe=eq.toko_entitas&select=kode,label`)) || []).forEach((m) => {
              petaToko[m.kode] = m.label;
            });
            const existing = (existingSemua || []).filter(
              (m) => (petaToko[`${modal.platform}:${m.kode}`] || ENTITAS_DEFAULT) === entToko
            );
            const namaBaru = data.nama.trim().toLowerCase();
            const bentrok = existing.find(
              (m) => (m.label || "").trim().toLowerCase() === namaBaru && m.kode !== data.kode
            );
            if (bentrok) {
              throw new Error(`Toko "${data.nama}" sudah ada di master data (kode: ${bentrok.kode}).`);
            }
            // Kode toko baru dihitung ulang dari SEMUA toko (bukan cuma milik PT ini) supaya tidak
            // bentrok kalau toko baru saja dibuat dari device/tab lain.
            const kodeToko = isEdit ? data.kode : nextKode(existingSemua || [], "kode", awalanKodeToko);
            if (isEdit) {
              await sb(`master_data?tipe=eq.${tipeMaster}&kode=eq.${data.kode}`, {
                method: "PATCH",
                body: JSON.stringify({ label: data.nama }),
              });
            } else {
              await sb("master_data", {
                method: "POST",
                body: JSON.stringify({ tipe: tipeMaster, kode: kodeToko, label: data.nama }),
              });
              // Catat pemilik toko untuk PT selain Selma (Selma = tanpa pemetaan).
              if (entToko !== ENTITAS_DEFAULT) {
                await sb("master_data", {
                  method: "POST",
                  body: JSON.stringify({ tipe: "toko_entitas", kode: `${modal.platform}:${kodeToko}`, label: entToko }),
                });
              }
            }
          }, isEdit ? "Nama toko diperbarui" : "Toko ditambahkan")
        }
      />
    );
  }

  // Hapus toko marketplace (master_data tipe "toko_<platform>" + pemetaan PT-nya).
  // Hanya boleh kalau toko BELUM punya data apa pun, supaya saldo/penjualan/iklan yang
  // sudah tercatat tidak menjadi yatim ("Tanpa Nama Toko") dan laporan tidak berubah.
  if (modal.type === "hapus-marketplace-toko") {
    const tk = modal.toko;
    const namaPf = { shopee: "Shopee", tiktok: "TikTok", lazada: "Lazada" }[modal.platform] || modal.platform;
    return (
      <ModalShell title={`Hapus Toko — ${namaPf}`} onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Toko <span className="font-semibold">{tk.label}</span> akan dihapus dari daftar toko {namaPf}. Toko yang
            sudah punya transaksi saldo, data penjualan, iklan, atau pemetaan produk tidak bisa dihapus — data itu
            harus dihapus dulu. Tindakan ini tidak bisa dibatalkan.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                const kodeEnc = encodeURIComponent(tk.kode);
                const cek = [
                  ["marketplace_transaksi", "transaksi saldo"],
                  ["marketplace_penjualan", "data penjualan"],
                  ["marketplace_iklan", "data iklan"],
                  ["marketplace_produk_map", "pemetaan produk"],
                ];
                const terpakai = [];
                for (const [tabel, nama] of cek) {
                  const rows = await sb(`${tabel}?platform=eq.${modal.platform}&toko=eq.${kodeEnc}&select=platform&limit=1`);
                  if (rows && rows.length > 0) terpakai.push(nama);
                }
                if (terpakai.length > 0) {
                  throw new Error(`Toko "${tk.label}" belum bisa dihapus: masih punya ${terpakai.join(", ")}.`);
                }
                await sb(`master_data?tipe=eq.toko_${modal.platform}&kode=eq.${kodeEnc}`, { method: "DELETE" });
                await sb(`master_data?tipe=eq.toko_entitas&kode=eq.${encodeURIComponent(`${modal.platform}:${tk.kode}`)}`, { method: "DELETE" });
                if (typeof modal.onSelesai === "function") modal.onSelesai();
              }, "Toko dihapus")
            }
            className="flex-1 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            {saving ? "Menghapus…" : "Hapus Toko"}
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "marketplace-transaksi-form") {
    // modal.tipe = "pemasukan" | "iklan", modal.platform = "shopee"|"tiktok"|"lazada",
    // modal.toko = kode toko (dari master_data toko_<platform>) yang lagi dibuka
    return (
      <MarketplaceTransaksiForm
        tipe={modal.tipe}
        platform={modal.platform}
        tokoLabel={modal.tokoLabel}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            let keluar = null;
            let masuk = null;
            if (modal.tipe === "iklan") {
              // Top-up iklan: baris Keuangan dibuat DULU, lalu entri marketplace ditautkan ke id-nya.
              ({ keluar, masuk } = await buatBarisKeuanganIklan({
                master, platform: modal.platform, tokoLabel: modal.tokoLabel, tanggal: data.tanggal,
                jumlah: data.jumlah, keterangan: data.keterangan, fotoList: data.fotoList,
              }));
            }
            try {
              await sb("marketplace_transaksi", {
                method: "POST",
                body: JSON.stringify({
                  platform: modal.platform,
                  toko: modal.toko || null,
                  tipe: modal.tipe,
                  tanggal: data.tanggal,
                  jumlah: data.jumlah,
                  keterangan: data.keterangan || null,
                  ...(modal.tipe === "iklan"
                    ? { keuangan_transaksi_id: keluar?.id || null, keuangan_transaksi_id_iklan: masuk?.id || null }
                    : {}),
                }),
              });
            } catch (e) {
              if (modal.tipe === "iklan") await hapusBarisKeuanganIklan(keluar, masuk);
              throw e;
            }
          }, modal.tipe === "pemasukan" ? "Pemasukan ditambahkan" : "Top-up iklan dicatat — tercatat juga di Keuangan")
        }
      />
    );
  }

  if (modal.type === "marketplace-iklan-catat") {
    // modal.item = baris marketplace_transaksi tipe iklan lama yang belum tercatat di Keuangan
    const it = modal.item;
    return (
      <MarketplaceIklanCatatForm
        item={it}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            const tokoLabelIt = it.toko ? (master?.[`toko_${it.platform}`] || []).find((tk) => tk.kode === it.toko)?.label || it.toko : null;
            const { keluar, masuk } = await buatBarisKeuanganIklan({
              master, platform: it.platform, tokoLabel: tokoLabelIt, tanggal: it.tanggal,
              jumlah: Number(it.jumlah) || 0, keterangan: it.keterangan || "", fotoList: data.fotoList,
            });
            try {
              await sb(`marketplace_transaksi?id=eq.${it.id}`, {
                method: "PATCH",
                body: JSON.stringify({ keuangan_transaksi_id: keluar?.id || null, keuangan_transaksi_id_iklan: masuk?.id || null }),
              });
            } catch (e) {
              await hapusBarisKeuanganIklan(keluar, masuk);
              throw e;
            }
          }, "Iklan tercatat di Keuangan")
        }
      />
    );
  }

  if (modal.type === "marketplace-pencairan") {
    // modal.platform, modal.toko (kode toko), modal.tokoLabel, modal.saldo
    // (saldo toko ini saat tombol diklik). Iklan TIDAK ikut di sini: tiap top-up iklan sudah dicatat
    // sendiri-sendiri di Keuangan lewat tombol + Iklan (lihat buatBarisKeuanganIklan).
    const rekeningList = rekeningEntitasSesi(master);

    return (
      <MarketplacePencairanForm
        platform={modal.platform}
        tokoLabel={modal.tokoLabel}
        saldo={modal.saldo}
        rekeningList={rekeningList}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            // Saldo sudah dikurangi iklan, jadi yang bisa dicairkan = saldo saat ini.
            const saldoRiil = modal.saldo;
            if (data.jumlah > saldoRiil + 0.0001) {
              throw new Error(`Saldo ${modal.tokoLabel || modal.platform} (${fmtRp(saldoRiil)}) tidak cukup untuk dicairkan sebesar ${fmtRp(data.jumlah)}`);
            }
            const rekeningLabel = rekeningList.find((r) => r.kode === data.rekening)?.label || data.rekening;
            const namaSumber = namaSumberMarketplace(modal.platform, modal.tokoLabel);
            const keteranganKeuangan = `Pencairan ${namaSumber}${data.keterangan ? ` — ${data.keterangan}` : ""}`;

            const kategoriPemasukan = await cariAtauBuatKategoriMaster(master, "kategori_masuk", "Pencairan Marketplace");

            // Bukti pencairan (foto/PDF, boleh banyak) diunggah DULU supaya kalau gagal upload,
            // belum ada baris yang tersimpan. URL-nya ikut di baris Pemasukan Keuangan.
            const buktiCair = data.fotoList?.length ? await unggahBuktiBanyak(data.fotoList, `cair-${modal.platform}`) : [];

            const [rowKeuanganMasuk] = await sb("keuangan_transaksi", {
              method: "POST",
              body: JSON.stringify({
                tanggal: data.tanggal,
                tipe: "masuk",
                rekening: data.rekening,
                kategori: kategoriPemasukan,
                jumlah: data.jumlah,
                keterangan: keteranganKeuangan,
                ...(buktiCair.length ? { bukti_urls: buktiCair, bukti_url: buktiCair[0] } : {}),
              }),
            });

            // Baris keuangan_transaksi dibuat DULU, baru marketplace_transaksi ditautkan ke id-nya,
            // supaya kalau pencairan ini dihapus, baris Keuangan yang nyambung ikut terhapus.
            await sb("marketplace_transaksi", {
              method: "POST",
              body: JSON.stringify({
                platform: modal.platform,
                toko: modal.toko || null,
                tipe: "pencairan",
                tanggal: data.tanggal,
                jumlah: data.jumlah,
                rekening: data.rekening,
                keterangan: data.keterangan || `Dicairkan ke ${rekeningLabel}`,
                keuangan_transaksi_id: rowKeuanganMasuk?.id || null,
              }),
            });
          }, "Saldo dicairkan — tercatat juga di Keuangan")
        }
      />
    );
  }

  if (modal.type === "hapus-marketplace-transaksi") {
    const t = modal.item;
    const labelTipe = t.tipe === "pemasukan" ? "Pemasukan" : t.tipe === "iklan" ? "Iklan" : "Pencairan";
    const tokoLabelHapus = t.toko
      ? (master?.[`toko_${t.platform}`] || []).find((tk) => tk.kode === t.toko)?.label || t.toko
      : null;
    return (
      <ModalShell title="Hapus Transaksi Marketplace" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            {labelTipe}{tokoLabelHapus ? ` (${tokoLabelHapus})` : ""} sebesar <span className="font-semibold">{fmtRp(t.jumlah)}</span> ({t.tanggal}) akan dihapus
            permanen.
            {t.tipe === "pencairan" && (t.keuangan_transaksi_id || t.keuangan_transaksi_id_iklan) && (
              <> Baris transaksi terkait di Keuangan (Pemasukan{t.keuangan_transaksi_id_iklan ? " & Biaya Iklan" : ""}) juga akan ikut dihapus{t.keuangan_transaksi_id_iklan ? ", dan Iklan yang tadi diselesaikan akan dilepas lagi supaya bisa ikut pencairan berikutnya" : ""}.</>
            )}
            {t.tipe === "iklan" && t.keuangan_transaksi_id && t.keuangan_transaksi_id_iklan && (
              <> Baris Biaya Iklan di Keuangan (beserta pasangannya) juga akan ikut dihapus.</>
            )}{" "}
            Tindakan ini tidak bisa dibatalkan.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                // PENTING: hapus dulu baris pencairan (marketplace_transaksi)
                // ini SENDIRI sebelum menghapus baris keuangan_transaksi yang
                // ditautkan. Baris `t` masih punya kolom keuangan_transaksi_id
                // & keuangan_transaksi_id_iklan yang jadi foreign key ke
                // keuangan_transaksi — kalau baris Keuangan dihapus duluan
                // selagi `t` belum dihapus, DELETE-nya gagal (foreign key
                // violation 23503). Sebelumnya gagal ini ditelan diam-diam
                // oleh .catch(() => {}), jadi baris Biaya Iklan (& Pemasukan)
                // di Keuangan nyangkut terus walau toast bilang "Transaksi
                // dihapus". Urutan yang benar: bereskan referensinya dulu,
                // baru hapus yang direferensikan (sama seperti pola yang
                // dipakai lepasPemasukanCekoutDariGudang() di atas).
                if (t.tipe === "pencairan" && t.keuangan_transaksi_id_iklan) {
                  // Lepas tanda semua Iklan yang tadi diselesaikan lewat pencairan
                  // ini, supaya otomatis ikut ke perhitungan pencairan berikutnya.
                  await sb(`marketplace_transaksi?keuangan_transaksi_id=eq.${t.keuangan_transaksi_id_iklan}`, {
                    method: "PATCH",
                    body: JSON.stringify({ keuangan_transaksi_id: null, rekening: null }),
                  });
                }

                await sb(`marketplace_transaksi?id=eq.${t.id}`, { method: "DELETE" });

                if (t.tipe === "pencairan" && t.keuangan_transaksi_id) {
                  await sb(`keuangan_transaksi?id=eq.${t.keuangan_transaksi_id}`, { method: "DELETE" }).catch(() => {});
                }
                // Top-up iklan gaya baru (punya pasangan baris masuk di keuangan_transaksi_id_iklan). Iklan lama yang
                // diselesaikan lewat pencairan memakai baris Keuangan bersama, jadi TIDAK ikut dihapus di sini.
                if (t.tipe === "iklan" && t.keuangan_transaksi_id && t.keuangan_transaksi_id_iklan) {
                  await hapusBarisKeuanganIklan({ id: t.keuangan_transaksi_id }, { id: t.keuangan_transaksi_id_iklan });
                }
                if (t.tipe === "pencairan" && t.keuangan_transaksi_id_iklan) {
                  await sb(`keuangan_transaksi?id=eq.${t.keuangan_transaksi_id_iklan}`, { method: "DELETE" }).catch(() => {});
                }
              }, "Transaksi dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "grosir-detail-pesanan") {
    const p = modal.item;
    const pelanggan = (pelangganGrosir || []).find((x) => x.id === p.pelanggan_id);
    const toko = (tokoGrosir || []).find((x) => x.id === p.toko_id);
    const detailItems = (detailPesananGrosir || []).filter((d) => d.pesanan_id === p.id);
    const riwayatBayar = (pembayaranGrosir || [])
      .filter((b) => b.pesanan_id === p.id)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const totalDibayar = totalDibayarPesanan(p.id, pembayaranGrosir);
    const sisaHutang = sisaHutangPesanan(p, pembayaranGrosir);
    // Saldo yang masuk deposit dari pesanan ini (termasuk hasil edit pesanan, yang hanya menyebut nomornya).
    const masukDeposit = (depositGrosir || []).filter(
      (d) =>
        d.pelanggan_id === p.pelanggan_id &&
        Number(d.jumlah) > 0 &&
        (d.pesanan_id_terkait === p.id ||
          (d.keterangan || "").match(/pesanan\s+(\S+)/i)?.[1] === p.nomor_pesanan)
    );
    const cairKePesanan = riwayatBayar
      .filter((b) => b.metode_bayar === "Marketplace")
      .reduce((a, b) => a + (Number(b.jumlah) || 0), 0);
    const danaCair =
      cairKePesanan +
      masukDeposit.filter((d) => /kelebihan/i.test(d.keterangan || "")).reduce((a, d) => a + Number(d.jumlah), 0);
    const dibatalkan = p.status === "Batal";
    return (
      <ModalShell title={`Pesanan ${p.nomor_pesanan}`} onClose={close}>
        <div className="flex items-center gap-2 mb-3">
          <Badge color={p.status_bayar === "Lunas" ? "emerald" : p.status_bayar === "Sebagian" ? "sky" : "amber"}>
            {p.status_bayar}
          </Badge>
          {dibatalkan && <Badge color="red">Dibatalkan</Badge>}
        </div>
        {dibatalkan && p.alasan_batal && (
          <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-3 py-2 rounded-lg mb-3">
            <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
            <div>
              <span className="text-red-400/80">Alasan pembatalan: </span>
              {p.alasan_batal}
            </div>
          </div>
        )}
        <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
          {[
            ["Pelanggan", pelanggan ? `${pelanggan.nama} (${pelanggan.kode})` : "—"],
            ["Toko Pengirim", toko ? `${toko.nama_toko} (${toko.kode})` : "—"],
            ["Tanggal", p.tanggal],
            ["Metode Bayar", p.metode_bayar || "—"],
            ["Catatan", p.catatan || "—"],
          ].map(([label, val], i) => (
            <div
              key={label}
              className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
            >
              <span className="text-slate-500 text-xs">{label}</span>
              <span className="text-slate-200 text-right">{val}</span>
            </div>
          ))}
        </div>
        <div className="text-xs text-slate-500 mb-1.5">Item</div>
        <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
          {detailItems.map((d, i) => (
            <div
              key={d.id}
              className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
            >
              <div className="min-w-0">
                <div className="text-slate-200 truncate">
                  <span className="inline-block min-w-[1.5rem] text-slate-500 tabular-nums">{i + 1}.</span>
                  {d.nama_produk}
                </div>
                <div className="text-[11px] text-slate-500 pl-6">
                  {d.qty} x {fmtRp(d.harga)} {d.sumber_produk === "manual" ? "· manual" : ""}
                </div>
              </div>
              <div className="text-slate-200 font-medium flex-shrink-0 ml-2">{fmtRp(d.subtotal)}</div>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
          {[
            ...(ongkirPesanan(p) > 0
              ? ongkirTertagih(p) > 0
                ? [
                    ["Subtotal Barang", fmtRp((Number(p.total) || 0) - ongkirTertagih(p))],
                    ["Ongkir (ditagihkan)", fmtRp(ongkirTertagih(p))],
                  ]
                : [["Ongkir (ditanggung toko)", fmtRp(ongkirPesanan(p))]]
              : []),
            ["Total", fmtRp(p.total)],
            ["Sudah Dibayar", fmtRp(totalDibayar)],
            ["Sisa Hutang", sisaHutang > 0 ? fmtRp(sisaHutang) : "Lunas"],
          ].map(([label, val], i) => (
            <div
              key={label}
              className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
            >
              <span className="text-slate-500 text-xs">{label}</span>
              <span className={`text-right font-semibold ${label === "Sisa Hutang" && sisaHutang > 0 ? "text-red-400" : "text-slate-200"}`}>
                {val}
              </span>
            </div>
          ))}
        </div>

        {(riwayatBayar.length > 0 || masukDeposit.length > 0) && (
          <>
            <div className="text-xs text-slate-500 mb-1.5">Riwayat Pembayaran</div>
            <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
              {riwayatBayar.map((b, i) => (
                <div
                  key={b.id}
                  className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 text-xs">{new Date(b.created_at).toLocaleString("id-ID")}</div>
                    <div className="text-[11px] text-slate-500">{b.metode_bayar}{b.catatan ? ` · ${b.catatan}` : ""}</div>
                    {(() => {
                      const kt = (keuanganTransaksi || []).find((k) => k.id === b.keuangan_transaksi_id);
                      const bukti = daftarBukti(kt);
                      return bukti.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {bukti.map((u, i) => (
                            <a key={u} href={u} target="_blank" rel="noreferrer" title="Buka bukti"
                               className="block h-9 w-9 rounded border border-slate-700 overflow-hidden bg-slate-950 text-center text-[10px] leading-9 text-emerald-400">
                              {urlAdalahPdf(u) ? "PDF" : <img src={u} alt={`Bukti ${i + 1}`} className="h-full w-full object-cover" />}
                            </a>
                          ))}
                        </div>
                      ) : null;
                    })()}
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                    <div className="text-emerald-400 font-medium">{fmtRp(b.jumlah)}</div>
                    {bisa(session?.role, "grosir.edit_pembayaran") && (
                      <button
                        onClick={() => setModal({ type: "grosir-edit-pembayaran", item: { pesanan: p, pembayaran: b } })}
                        className="p-1 rounded text-slate-500 hover:text-sky-400 hover:bg-slate-800"
                        title="Edit pembayaran ini (superappa)"
                      >
                        <Pencil size={12} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {/* Kelebihan dari pesanan ini yang masuk ke saldo deposit pelanggan. */}
              {masukDeposit.map((d) => (
                <div key={d.id} className="flex items-center justify-between px-3 py-2 text-sm bg-slate-900 border-t border-slate-800">
                  <div className="min-w-0">
                    <div className="text-slate-200 text-xs">{new Date(d.created_at).toLocaleString("id-ID")}</div>
                    <div className="text-[11px] text-sky-400">Masuk Deposit</div>
                  </div>
                  <div className="text-sky-400 font-medium flex-shrink-0 ml-2">+{fmtRp(d.jumlah)}</div>
                </div>
              ))}
              {/* Ringkasan: dana cair = dipakai bayar (Marketplace) + kelebihan yang masuk deposit. */}
              {!dibatalkan && danaCair > 0 && (
                <div className="px-3 py-2 border-t border-slate-800 bg-slate-950 space-y-1 text-xs">
                  {[
                    ["Dana Cair", danaCair, "text-emerald-400"],
                    ["Dipakai bayar pesanan ini", cairKePesanan, "text-slate-200"],
                    ["Masuk Deposit", danaCair - cairKePesanan, "text-sky-400"],
                  ].map(([label, nilai, warna]) => (
                    <div key={label} className="flex items-center justify-between">
                      <span className="text-slate-500">{label}</span>
                      <span className={`font-semibold ${warna}`}>{fmtRp(nilai)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        <button
          onClick={() => setModal({ type: "grosir-cetak-nota", item: p })}
          className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold border border-slate-700 text-slate-200 hover:bg-slate-800 mb-2"
        >
          <Printer size={14} /> Cetak Nota
        </button>
        <button
          onClick={() => setModal({ type: "grosir-cetak-label", item: p })}
          className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold border border-slate-700 text-slate-200 hover:bg-slate-800 mb-2"
        >
          <Printer size={14} /> Cetak Label Pengiriman
        </button>
        {!dibatalkan && sisaHutang > 0 && (
          <button
            onClick={() => setModal({ type: "grosir-bayar-hutang", item: p })}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 mb-2"
          >
            Catat Pembayaran
          </button>
        )}
        {!dibatalkan && (
          <button
            onClick={() => setModal({ type: "grosir-edit-pesanan", item: p })}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold border border-amber-500/30 text-amber-300 hover:bg-amber-500/10 mb-2"
          >
            Edit Item Pesanan
          </button>
        )}
        {/* Pindah jenis pesanan Grosir -> Reseller Toko: cuma tinggal ubah
            kolom jenis_transaksi (lihat catatan panjang di pages/Reseller.jsx
            kenapa ini aman — semua modal pesanan generik, tidak peduli
            jenis_transaksi-nya apa). Dibatasi KHUSUS role "superappa" (bukan
            superadmin biasa) sesuai permintaan — jangan pakai isSuperadminLike
            di sini karena itu akan ikut meloloskan superadmin biasa juga. */}
        {!dibatalkan && (!p.jenis_transaksi || p.jenis_transaksi === "grosir") && bisa(session?.role, "grosir.pindah_ke_reseller") && (
          <button
            onClick={() => setModal({ type: "grosir-pindah-ke-reseller", item: p })}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold border border-sky-500/30 text-sky-300 hover:bg-sky-500/10 mb-2"
          >
            Pindah ke Reseller Toko
          </button>
        )}
        {!dibatalkan && (
          <button
            onClick={() => setModal({ type: "grosir-batalkan-pesanan", item: p })}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold border border-red-500/30 text-red-300 hover:bg-red-500/10"
          >
            <Trash2 size={14} /> Batalkan Pesanan
          </button>
        )}
        {dibatalkan && bisa(session?.role, "grosir.hapus_pesanan") && (
          <button
            onClick={() => setModal({ type: "grosir-hapus-pesanan", item: p })}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white mt-2"
          >
            <Trash2 size={14} /> Hapus Permanen
          </button>
        )}
      </ModalShell>
    );
  }

  if (modal.type === "grosir-hapus-pesanan") {
    const p = modal.item;
    // Lapis keamanan kedua di sisi UI — tombol pemicu di modal detail pesanan
    // sudah disembunyikan untuk role selain superadmin, tapi modal ini juga
    // dijaga sendiri kalau-kalau modal.type ini terpanggil dari jalur lain.
    if (!bisa(session?.role, "grosir.hapus_pesanan")) {
      return (
        <ModalShell title="Tidak Diizinkan" onClose={close}>
          <p className="text-xs text-slate-400">Menghapus riwayat pesanan permanen hanya bisa dilakukan oleh Super Admin.</p>
        </ModalShell>
      );
    }
    const detailItems = (detailPesananGrosir || []).filter((d) => d.pesanan_id === p.id);
    const skuTerpakai = Array.from(
      new Set(detailItems.filter((d) => d.sumber_produk === "sku" && d.sku).map((d) => d.sku))
    );
    // Kredit deposit yang sumbernya pesanan ini (kelebihan bayar / refund
    // batal) tapi SUDAH KEPAKAI di pesanan lain milik pelanggan yang sama
    // — kalau ada, bagian yang sudah kepakai itu TIDAK akan ikut terhapus
    // (cuma dilepas tautannya), supaya saldo deposit pelanggan tidak jadi
    // minus. Lihat penjelasan lengkap di tombol "Ya, Hapus Permanen".
    const depositTerkaitPesanan = (depositGrosir || []).filter((d) => d.pesanan_id_terkait === p.id);
    const netDepositPesananIni = depositTerkaitPesanan.reduce((a, d) => a + (Number(d.jumlah) || 0), 0);
    const saldoPelangganSaatIni = saldoDepositPelanggan(p.pelanggan_id, depositGrosir);
    const depositSudahKepakai =
      netDepositPesananIni > 0.0001 ? Math.max(0, netDepositPesananIni - Math.max(0, saldoPelangganSaatIni)) : 0;
    return (
      <ModalShell title={`Hapus Pesanan ${p.nomor_pesanan}`} onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Pesanan ini akan dihapus <span className="font-semibold">permanen</span> beserta seluruh riwayat
            pembayarannya, termasuk saldo deposit yang tercatat dari pesanan ini (mis. kelebihan bayar atau
            pembayaran yang dikembalikan saat pesanan dibatalkan), dan baris transaksi pemasukan yang tercatat
            di Laporan Keuangan dari pesanan ini. Tindakan ini tidak bisa dibatalkan.
            {skuTerpakai.length > 0 && (
              <div className="mt-1.5 text-red-200/90">
                SKU yang dipakai di pesanan ini ({skuTerpakai.join(", ")}) akan lepas dari riwayat pesanan, jadi
                nanti bisa dihapus permanen juga kalau memang mau (kalau tidak dipakai di pesanan lain lagi).
              </div>
            )}
            {p.jenis_transaksi === "reseller_cekout" && (
              <div className="mt-1.5 text-red-200/90">
                Karena ini pesanan Reseller Cekout, uang yang sempat tercatat "cair" dari pesanan ini juga akan
                dihapus dari saldo Marketplace (toko Shopee "Gudang"). Kalau uang itu sudah kadung ikut dicairkan
                ke Keuangan, riwayat pencairan yang paling baru akan otomatis dikurangi (atau dihapus kalau
                habis) sebesar nilai pesanan ini, supaya saldo Gudang tetap akurat.
              </div>
            )}
            {depositSudahKepakai > 0.0001 && (
              <div className="mt-1.5 text-red-200/90">
                Pesanan ini sumber saldo deposit sebesar {fmtRp(netDepositPesananIni)}, tapi {fmtRp(depositSudahKepakai)}{" "}
                dari situ sudah kepakai pelanggan (mis. sudah dicairkan). Bagian yang sudah kepakai itu{" "}
                <span className="font-semibold">akan tetap ikut dihapus total</span> bersama baris pemakaian/pencairan
                lain milik pelanggan ini yang senilai itu (diambil dari yang paling lama) — kalau baris pencairan itu
                ketemu pasangannya di Laporan Keuangan (baris pengeluaran "Pengembalian deposit"/"R.CO · Pencairan"),
                baris Keuangan itu juga ikut dihapus/dikurangi senilai yang sama, supaya tidak ada yang nyangkut di
                kedua tempat.
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                // Ambil dulu baris grosir_pembayaran milik pesanan ini SEBELUM
                // dihapus, supaya tahu baris keuangan_transaksi mana saja yang
                // pernah menerima kontribusi dari pesanan ini — baik dari
                // "Catat Pembayaran" per-pesanan maupun dari Penagihan Hutang
                // gabungan (Grosir/Reseller) — dan berapa porsinya
                // masing-masing (lihat keuangan_transaksi_id yang ditautkan
                // waktu pembayaran dicatat).
                const pembayaranPesananIni = (pembayaranGrosir || []).filter((b) => b.pesanan_id === p.id);
                const porsiPerKeuangan = new Map(); // keuangan_transaksi_id -> total jumlah dari pesanan ini
                for (const b of pembayaranPesananIni) {
                  if (!b.keuangan_transaksi_id) continue;
                  const sebelumnya = porsiPerKeuangan.get(b.keuangan_transaksi_id) || 0;
                  porsiPerKeuangan.set(b.keuangan_transaksi_id, sebelumnya + (Number(b.jumlah) || 0));
                }

                // Urutan hapus mengikuti relasi foreign key ke grosir_pesanan.id:
                // baris deposit yang tercatat dari pesanan ini (kelebihan bayar,
                // deposit yang dipakai buat bayar pesanan ini pakai saldo
                // deposit, atau pembayaran yang dikembalikan sebagai deposit
                // saat dibatalkan) ikut dihapus permanen — TERMASUK kalau
                // pesanan ini net-nya jadi SUMBER kredit (kelebihan bayar/
                // refund batal) dan kredit itu sebagian/semua SUDAH KEPAKAI
                // pelanggan (mis. sudah dicairkan lewat "Cairkan Deposit").
                // Supaya tidak ada baris "nyangkut" yang merujuk ke pesanan
                // yang sudah tidak ada, bagian yang sudah kepakai itu TETAP
                // dihapus — tapi dibarengi menghapus/mengurangi baris DEBIT
                // lain milik pelanggan yang sama senilai itu (bukan yang
                // tertaut ke pesanan ini, diambil dari yang paling lama),
                // supaya kedua baris saling meniadakan dan saldo deposit
                // pelanggan TIDAK berubah. Kalau baris debit itu adalah
                // "Dicairkan ke pelanggan..." (dibuat sepasang dengan satu
                // baris pengeluaran "Pengembalian deposit"/"R.CO · Pencairan"
                // di keuangan_transaksi waktu Cairkan Deposit dijalankan),
                // baris Keuangan pasangannya JUGA ikut dihapus/dikurangi
                // senilai yang sama — dicocokkan lewat pola teks keterangan +
                // nama pelanggan + jumlah + tanggal (skema tidak menyimpan FK
                // eksplisit antara keduanya). Kalau (jarang terjadi) baris
                // debit lain tidak cukup buat menutupi seluruhnya, sisa yang
                // tidak tertutup tetap disimpan (dilepas tautan) sebagai
                // jaring pengaman supaya saldo deposit pelanggan tidak jadi
                // minus.
                {
                  // Kelebihan bayar hasil EDIT pesanan Cekout sengaja tidak punya
                  // pesanan_id_terkait (lihat catatan di edit pesanan), jadi
                  // dikenali lewat teks keterangan persis + pelanggan yang sama
                  // — supaya tidak tertinggal jadi saldo "yatim" setelah
                  // pesanannya dihapus.
                  const ketKelebihanEdit = `Kelebihan bayar akibat edit pesanan ${p.nomor_pesanan}`;
                  const depositYatimEdit = (depositGrosir || []).filter(
                    (d) =>
                      d.pelanggan_id === p.pelanggan_id &&
                      !d.pesanan_id_terkait &&
                      (Number(d.jumlah) || 0) > 0 &&
                      (d.keterangan || "").trim() === ketKelebihanEdit
                  );
                  const depositTerkaitPesanan = [
                    ...(depositGrosir || []).filter((d) => d.pesanan_id_terkait === p.id),
                    ...depositYatimEdit,
                  ];
                  const netDariPesananIni = depositTerkaitPesanan.reduce((a, d) => a + (Number(d.jumlah) || 0), 0);
                  const saldoPelangganSaatIni = saldoDepositPelanggan(p.pelanggan_id, depositGrosir);

                  if (netDariPesananIni > 0.0001 && saldoPelangganSaatIni - netDariPesananIni < -0.0001) {
                    // Baris DEBIT (jumlah negatif — pemakaian deposit OLEH
                    // pesanan ini sendiri) selalu aman dihapus penuh: itu
                    // bagian dari riwayat pembayaran pesanan ini sendiri,
                    // bukan sumber kredit yang dipakai pesanan lain.
                    let sisaAmanDihapus = Math.max(0, saldoPelangganSaatIni);
                    const debitDulu = depositTerkaitPesanan.filter((d) => (Number(d.jumlah) || 0) < 0);
                    const kreditBelakangan = depositTerkaitPesanan.filter((d) => (Number(d.jumlah) || 0) > 0);

                    for (const d of debitDulu) {
                      await sb(`grosir_deposit?id=eq.${d.id}`, { method: "DELETE" });
                    }

                    // Nama pelanggan dipakai buat mencocokkan baris
                    // pengeluaran "Pencairan" di Keuangan — baris itu cuma
                    // menyimpan nama pelanggan di keterangannya, bukan
                    // pesanan_id atau referensi lain.
                    const namaPelangganIni = (pelangganGrosir || []).find((x) => x.id === p.pelanggan_id)?.nama || "";
                    const keuanganTerpakai = new Set();

                    const cariKeuanganPencairanTerkait = (depositRow) => {
                      let prefix = null;
                      if ((depositRow.keterangan || "").startsWith("Dicairkan ke pelanggan Reseller Cekout")) {
                        prefix = `R.CO · Pencairan — ${namaPelangganIni}`;
                      } else if ((depositRow.keterangan || "").startsWith("Dicairkan ke pelanggan")) {
                        prefix = `Pengembalian deposit — ${namaPelangganIni}`;
                      } else {
                        return null;
                      }
                      const tglDeposit = (depositRow.created_at || "").slice(0, 10);
                      const jumlahAsli = Math.abs(Number(depositRow.jumlah) || 0);
                      return (
                        (keuanganTransaksi || []).find(
                          (t) =>
                            !keuanganTerpakai.has(t.id) &&
                            t.tipe === "keluar" &&
                            typeof t.keterangan === "string" &&
                            t.keterangan.startsWith(prefix) &&
                            Math.abs((Number(t.jumlah) || 0) - jumlahAsli) < 0.0001 &&
                            (!tglDeposit || t.tanggal === tglDeposit)
                        ) || null
                      );
                    };

                    // Pool baris debit LAIN milik pelanggan yang sama (bukan
                    // tertaut ke pesanan ini) yang bisa dipakai buat menutupi
                    // porsi kredit yang "sudah kepakai" — dari yang paling
                    // lama, magnitudonya dilacak lokal (sisaMagnitude) supaya
                    // satu baris bisa dipotong sebagian oleh lebih dari satu
                    // kredit kalau perlu. Kalau baris ini ketemu pasangannya
                    // di Keuangan, pasangan itu ikut dilacak (keuanganTerkaitId)
                    // supaya ikut dipotong/dihapus di jumlah yang sama.
                    const poolDebitLain = (depositGrosir || [])
                      .filter(
                        (d) =>
                          d.pelanggan_id === p.pelanggan_id &&
                          d.pesanan_id_terkait !== p.id &&
                          (Number(d.jumlah) || 0) < 0
                      )
                      .map((d) => {
                        const keuanganTerkait = cariKeuanganPencairanTerkait(d);
                        if (keuanganTerkait) keuanganTerpakai.add(keuanganTerkait.id);
                        return {
                          id: d.id,
                          sisaMagnitude: Math.abs(Number(d.jumlah) || 0),
                          created_at: d.created_at,
                          keuanganTerkaitId: keuanganTerkait?.id || null,
                          keuanganSisaMagnitude: keuanganTerkait ? Math.abs(Number(keuanganTerkait.jumlah) || 0) : 0,
                        };
                      })
                      .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));

                    const tutupDenganDebitLain = async (target) => {
                      let sisa = target;
                      for (const row of poolDebitLain) {
                        if (sisa <= 0.0001) break;
                        if (row.sisaMagnitude <= 0.0001) continue;
                        const potong = Math.min(row.sisaMagnitude, sisa);
                        const habisDeposit = row.sisaMagnitude <= sisa + 0.0001;

                        if (habisDeposit) {
                          await sb(`grosir_deposit?id=eq.${row.id}`, { method: "DELETE" });
                        } else {
                          await sb(`grosir_deposit?id=eq.${row.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ jumlah: -(row.sisaMagnitude - potong) }),
                          });
                        }

                        if (row.keuanganTerkaitId) {
                          const habisKeuangan = row.keuanganSisaMagnitude <= potong + 0.0001;
                          if (habisKeuangan) {
                            await sb(`keuangan_transaksi?id=eq.${row.keuanganTerkaitId}`, { method: "DELETE" });
                          } else {
                            await sb(`keuangan_transaksi?id=eq.${row.keuanganTerkaitId}`, {
                              method: "PATCH",
                              body: JSON.stringify({ jumlah: row.keuanganSisaMagnitude - potong }),
                            });
                          }
                          row.keuanganSisaMagnitude = Math.max(0, row.keuanganSisaMagnitude - potong);
                        }

                        row.sisaMagnitude = habisDeposit ? 0 : row.sisaMagnitude - potong;
                        sisa -= potong;
                      }
                      return sisa; // >0 kalau baris debit lain tidak cukup
                    };

                    for (const d of kreditBelakangan) {
                      const jumlahKredit = Number(d.jumlah) || 0;
                      if (sisaAmanDihapus >= jumlahKredit - 0.0001) {
                        // Belum kepakai sama sekali — aman dihapus penuh.
                        await sb(`grosir_deposit?id=eq.${d.id}`, { method: "DELETE" });
                        sisaAmanDihapus -= jumlahKredit;
                      } else {
                        const sudahKepakai = jumlahKredit - Math.max(0, sisaAmanDihapus);
                        sisaAmanDihapus = 0;
                        const tidakTertutup = await tutupDenganDebitLain(sudahKepakai);
                        if (tidakTertutup > 0.0001) {
                          // Jaring pengaman: baris debit lain tidak cukup
                          // buat menutupi seluruhnya — simpan sisa yang
                          // belum tertutup itu saja (dilepas tautan) supaya
                          // saldo pelanggan tidak jadi minus.
                          await sb(`grosir_deposit?id=eq.${d.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({
                              jumlah: tidakTertutup,
                              pesanan_id_terkait: null,
                              keterangan: `${d.keterangan} (pesanan asal sudah dihapus, sisa kredit ini sudah kepakai pelanggan)`,
                            }),
                          });
                        } else {
                          await sb(`grosir_deposit?id=eq.${d.id}`, { method: "DELETE" });
                        }
                      }
                    }
                  } else {
                    await sb(`grosir_deposit?pesanan_id_terkait=eq.${p.id}`, { method: "DELETE" });
                    for (const d of depositYatimEdit) {
                      await sb(`grosir_deposit?id=eq.${d.id}`, { method: "DELETE" });
                    }
                  }
                }
                await sb(`grosir_pembayaran?pesanan_id=eq.${p.id}`, { method: "DELETE" });
                await sb(`grosir_detail_pesanan?pesanan_id=eq.${p.id}`, { method: "DELETE" });

                // Baris keuangan_transaksi yang keterangannya langsung menyebut
                // nomor_pesanan ini (dari "Catat Pembayaran" per-pesanan, format
                // lama sebelum ada keuangan_transaksi_id) — hapus penuh seperti
                // sebelumnya. Data lama yang dibuat sebelum kolom
                // keuangan_transaksi_id ada cuma bisa dikenali lewat cara ini.
                const penandaTransaksi = `Grosir · ${p.nomor_pesanan} —`;
                const transaksiTerkait = (keuanganTransaksi || []).filter(
                  (t) => typeof t.keterangan === "string" && t.keterangan.startsWith(penandaTransaksi)
                );
                const idSudahDihapus = new Set();
                for (const t of transaksiTerkait) {
                  await sb(`keuangan_transaksi?id=eq.${t.id}`, { method: "DELETE" });
                  idSudahDihapus.add(t.id);
                }

                // Baris keuangan_transaksi gabungan (mis. "Grosir/Reseller ·
                // Bayar Hutang" dari Penagihan Hutang, mencakup beberapa
                // pesanan pelanggan sekaligus) — dikurangi sebesar porsi
                // pesanan ini saja, atau dihapus penuh kalau porsi pesanan ini
                // ternyata SATU-SATUNYA isi baris itu. Ini yang bikin uang
                // pesanan lain di baris yang sama tetap aman waktu pesanan ini
                // dihapus.
                for (const [keuanganId, porsi] of porsiPerKeuangan) {
                  if (idSudahDihapus.has(keuanganId)) continue; // sudah kehapus di atas
                  const t = (keuanganTransaksi || []).find((x) => x.id === keuanganId);
                  if (!t) continue;
                  const jumlahBaru = (Number(t.jumlah) || 0) - porsi;
                  if (jumlahBaru <= 0.0001) {
                    await sb(`keuangan_transaksi?id=eq.${keuanganId}`, { method: "DELETE" });
                  } else {
                    await sb(`keuangan_transaksi?id=eq.${keuanganId}`, {
                      method: "PATCH",
                      body: JSON.stringify({ jumlah: jumlahBaru }),
                    });
                  }
                }

                // Khusus Reseller Cekout: sebagai jaring pengaman, tetap coba
                // lepas uang yang sempat "cair" dari pesanan ini dari saldo
                // Gudang di sini juga (idempotent — kalau sudah dibersihkan
                // waktu "Batalkan Pesanan" tadi, ini tidak akan menemukan apa-
                // apa lagi dan tidak melakukan apa-apa). Lihat catatan di
                // lepasPemasukanCekoutDariGudang di atas.
                await lepasPemasukanCekoutDariGudang(p, { master, marketplaceTransaksi, keuanganTransaksi });

                // Catatan ongkir (Pengeluaran "Ongkir Grosir") ikut terhapus.
                if (p.keuangan_ongkir_id) {
                  await hapusCatatanOngkirGrosir(p.keuangan_ongkir_id);
                }

                await sb(`grosir_pesanan?id=eq.${p.id}`, { method: "DELETE" });
              }, "Pesanan dihapus permanen")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus Permanen
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "grosir-cetak-nota") {
    const p = modal.item;
    const pelanggan = (pelangganGrosir || []).find((x) => x.id === p.pelanggan_id);
    const detailItems = (detailPesananGrosir || []).filter((d) => d.pesanan_id === p.id);
    const totalDibayar = totalDibayarPesanan(p.id, pembayaranGrosir);
    const sisaHutang = sisaHutangPesanan(p, pembayaranGrosir);
    const pembayaran = (pembayaranGrosir || []).filter((b) => b.pesanan_id === p.id);
    return (
      <Suspense fallback={<ModalLoading onClose={close} />}>
        <NotaPesananModal
          pesanan={p}
          pelanggan={pelanggan}
          detailItems={detailItems}
          totalDibayar={totalDibayar}
          sisaHutang={sisaHutang}
          pembayaran={pembayaran}
          identitas={identitasNotaEntitas(master)}
          bolehSimpanPdf={bisa(session?.role, "grosir.simpan_pdf_nota")}
          onClose={close}
        />
      </Suspense>
    );
  }

  if (modal.type === "grosir-cetak-label") {
    const p = modal.item;
    const pelanggan = (pelangganGrosir || []).find((x) => x.id === p.pelanggan_id);
    const toko = (tokoGrosir || []).find((x) => x.id === p.toko_id);
    const detailItems = (detailPesananGrosir || []).filter((d) => d.pesanan_id === p.id);
    return (
      <Suspense fallback={<ModalLoading onClose={close} />}>
        <LabelPengirimanModal
          pesanan={p}
          pelanggan={pelanggan}
          toko={toko}
          tokoOptions={tokoGrosir}
          identitas={identitasNotaEntitas(master)}
          onGantiToko={async (tokoId) => {
            // Ganti toko pengirim langsung dari dialog cetak label, tanpa
            // lewat form Edit Pesanan. Disimpan ke pesanan (bukan cuma
            // dipakai sekali cetak) supaya kalau labelnya dicetak ulang
            // nanti, toko yang dipilih masih konsisten. Sengaja tidak pakai
            // helper run() di atas karena run() nutup modal setelah sukses
            // — di sini modalnya harus tetap kebuka biar bisa lanjut cetak.
            await sb(`grosir_pesanan?id=eq.${p.id}`, {
              method: "PATCH",
              body: JSON.stringify({ toko_id: tokoId }),
            });
            p.toko_id = tokoId; // biar tampilan lain (mis. detail pesanan) ikut update tanpa nunggu buka-tutup modal
            await reload();
            showToast("Toko pengirim disimpan");
          }}
          detailItems={detailItems}
          onClose={close}
        />
      </Suspense>
    );
  }

  // Buat Pesanan Grosir — sekarang dibuka sebagai modal (tombol "+ Buat
  // Pesanan" di halaman Semua Pesanan), bukan halaman tersendiri di sidebar.
  // Komponennya sendiri (BuatPesanan di pages/Grosir.jsx) sudah menangani
  // penyimpanan ke Supabase-nya sendiri (pola lama, konsisten dengan
  // sebelumnya saat masih jadi halaman) — di sini cuma diteruskan saja.
  if (modal.type === "grosir-buat-pesanan") {
    return (
      <Suspense fallback={<ModalLoading onClose={close} />}>
        <BuatPesanan
          pelangganGrosir={pelangganGrosir}
          tokoGrosir={tokoGrosir}
          produkManualGrosir={produkManualGrosir}
          skuMaster={skuMaster}
          penempatan={penempatan}
          master={master}
          reload={reload}
          showToast={showToast}
          onClose={close}
        />
      </Suspense>
    );
  }

  // Buat Pesanan Reseller — pola sama persis dengan "grosir-buat-pesanan" di
  // atas, cuma komponennya beda (BuatPesananReseller, di pages/Reseller.jsx)
  // & butuh tambahan pesananGrosir (dipakai buat validasi nomor pesanan
  // manual tidak boleh bentrok dengan pesanan lain, grosir maupun reseller).
  if (modal.type === "reseller-buat-pesanan") {
    return (
      <Suspense fallback={<ModalLoading onClose={close} />}>
        <BuatPesananReseller
          pelangganGrosir={pelangganGrosir}
          produkManualGrosir={produkManualGrosir}
          skuMaster={skuMaster}
          penempatan={penempatan}
          pesananGrosir={pesananGrosir}
          reload={reload}
          showToast={showToast}
          onClose={close}
        />
      </Suspense>
    );
  }

  // Buat Pesanan Reseller Cekout — pola sama persis dengan "reseller-buat-
  // pesanan" di atas, cuma komponennya beda (BuatPesananResellerCekout).
  if (modal.type === "reseller-cekout-buat-pesanan") {
    return (
      <Suspense fallback={<ModalLoading onClose={close} />}>
        <BuatPesananResellerCekout
          pelangganGrosir={pelangganGrosir}
          produkManualGrosir={produkManualGrosir}
          skuMaster={skuMaster}
          penempatan={penempatan}
          pesananGrosir={pesananGrosir}
          master={master}
          reload={reload}
          showToast={showToast}
          onClose={close}
        />
      </Suspense>
    );
  }

  if (modal.type === "grosir-edit-pesanan") {
    const p = modal.item;
    const detailItems = (detailPesananGrosir || []).filter((d) => d.pesanan_id === p.id);
    const totalDibayar = totalDibayarPesanan(p.id, pembayaranGrosir);

    return (
      <Suspense fallback={<ModalLoading onClose={close} />}>
      <EditPesananForm
        pesanan={p}
        detailItems={detailItems}
        tokoGrosir={tokoGrosir}
        skuMaster={skuMaster}
        produkManualGrosir={produkManualGrosir}
        pelangganGrosir={pelangganGrosir}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            // 1+2. Versi cepat (batch) — sebelumnya tiap langkah di sini
            // (kembalikan stok lama, hapus detail lama, simpan detail baru,
            // potong stok baru) jalan SATU-SATU per baris item, jadi edit
            // pesanan isi banyak item jadi lambat. Sekarang: semua
            // perhitungan stok tetap dihitung berurutan di JS (supaya
            // urutan qty lama-dikembalikan lalu qty baru-dipotong tetap
            // benar walau SKU yang sama muncul di beberapa baris), tapi
            // permintaan ke server digabung/dijalankan paralel.
            const stokWorking = {}; // { sku: stokTerbaruSementara }
            const getStok = (sku) => {
              if (stokWorking[sku] === undefined) {
                stokWorking[sku] = Number(skuMaster.find((s) => s.sku === sku)?.stok) || 0;
              }
              return stokWorking[sku];
            };
            const riwayatStokBaru = [];

            for (const d of detailItems) {
              if (d.sumber_produk !== "sku" || !d.sku) continue;
              const stokSebelum = getStok(d.sku);
              const stokBaru = stokSebelum + Number(d.qty);
              stokWorking[d.sku] = stokBaru;
              riwayatStokBaru.push({
                sku: d.sku,
                type: "masuk",
                qty_before: stokSebelum,
                qty_change: Number(d.qty),
                qty_after: stokBaru,
                note: `Edit pesanan grosir ${p.nomor_pesanan} — qty lama dikembalikan`,
              });
            }

            // Resolusi produk manual baru — berurutan (kode PRM-xxxx antar
            // baris tidak boleh tabrakan), tapi daftar produk manual cuma
            // diambil SEKALI lalu dipakai/di-update lokal (bukan fetch ulang
            // tiap baris seperti sebelumnya).
            let produkManualList = null;
            const itemsResolved = [];
            for (const it of data.items) {
              let produkManualId = it.produk_manual_id || null;
              if (it.sumber_produk === "manual" && !produkManualId) {
                // sbAll (bukan sb) — grosir_produk_manual sudah lewat 1000
                // baris, dan sb() cuma balikin 1000 baris pertama dari
                // PostgREST (default page size), jadi kode PRM- terbesar
                // bisa nggak kebaca -> nextKode() ngasih kode yang
                // KELIHATANNYA baru padahal sudah dipakai baris lain yang
                // kebetulan nggak kebaca, dan tabrakan unique constraint kode.
                if (!produkManualList) produkManualList = await sbAll("grosir_produk_manual?select=id,kode");
                const kodeBaru = nextKode(produkManualList, "kode", "PRM-");
                const [produkBaru] = await sb("grosir_produk_manual", {
                  method: "POST",
                  body: JSON.stringify({
                    kode: kodeBaru,
                    nama_produk: it.nama_produk.trim(),
                    harga: Number(it.harga) || 0,
                    stok: 0,
                  }),
                });
                produkManualId = produkBaru.id;
                produkManualList = [...produkManualList, produkBaru];
              }
              itemsResolved.push({ ...it, produkManualId });

              if (it.sumber_produk === "sku") {
                const stokSebelum = getStok(it.sku);
                const stokBaru = Math.max(stokSebelum - it.qty, 0);
                stokWorking[it.sku] = stokBaru;
                riwayatStokBaru.push({
                  sku: it.sku,
                  type: "keluar",
                  qty_before: stokSebelum,
                  qty_change: -it.qty,
                  qty_after: stokBaru,
                  note: `Edit pesanan grosir ${p.nomor_pesanan}`,
                });
              }
            }

            const detailPayloadBaru = itemsResolved.map((it) => ({
              pesanan_id: p.id,
              sumber_produk: it.sumber_produk,
              sku: it.sumber_produk === "sku" ? it.sku : null,
              produk_manual_id: it.sumber_produk === "manual" ? it.produkManualId : null,
              nama_produk: it.nama_produk,
              qty: it.qty,
              harga: it.harga,
              subtotal: it.qty * it.harga,
            }));

            await Promise.all([
              // Hapus semua detail item lama dalam SATU request (bukan satu-satu per id).
              detailItems.length > 0
                ? sb(`grosir_detail_pesanan?pesanan_id=eq.${p.id}`, { method: "DELETE" })
                : null,
              // Stok akhir per SKU (setelah qty lama dikembalikan & qty baru
              // dipotong) — satu PATCH per SKU, paralel.
              ...Object.entries(stokWorking).map(([sku, stokAkhir]) =>
                sb(`sku_master?sku=eq.${encodeURIComponent(sku)}`, {
                  method: "PATCH",
                  body: JSON.stringify({ stok: stokAkhir }),
                })
              ),
              riwayatStokBaru.length > 0
                ? sb("stock_history", { method: "POST", body: JSON.stringify(riwayatStokBaru) })
                : null,
            ].filter(Boolean));

            // Detail baru BARU disimpan setelah yang lama pasti sudah
            // terhapus (delete & insert sengaja tidak digabung paralel di
            // atas supaya tidak ada risiko keduanya nabrak di baris yang
            // sama kalau ID kebetulan dipakai ulang).
            if (detailPayloadBaru.length > 0) {
              await sb("grosir_detail_pesanan", { method: "POST", body: JSON.stringify(detailPayloadBaru) });
            }

            // 3. Update header pesanan: toko, catatan, total, dan status
            //    bayar dihitung ulang otomatis dari total baru vs total yang
            //    sudah dibayar (StatusBayar tidak pernah diisi manual).
            //    metode_bayar SENGAJA tidak disentuh di sini (2026-09) —
            //    field itu cuma valid buat "lunas langsung saat pesanan
            //    dibuat", jadi biarkan nilai lamanya apa adanya (null kalau
            //    memang belum dibayar saat dibuat) daripada ke-overwrite
            //    tiap kali item pesanan diedit.
            //    data.total = total tagihan (barang + ongkir kalau ditagihkan ke pelanggan).
            //    Kolom ongkir hanya ikut dikirim kalau pesanan ini punya / pernah punya ongkir,
            //    jadi edit pesanan biasa tidak butuh migrasi_ongkir_grosir.sql.
            const ongkirBaru = Number(data.ongkir) || 0;
            const adaOngkirSebelumnya = ongkirPesanan(p) > 0 || !!p.keuangan_ongkir_id;
            const statusBaru = hitungStatusBayar(data.total, totalDibayar);
            await sb(`grosir_pesanan?id=eq.${p.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                toko_id: data.tokoId,
                catatan: data.catatan,
                total: data.total,
                status_bayar: statusBaru,
                // Promo grosir: kolom ikut dikirim hanya kalau pesanan ini punya / pernah punya promo
                // (butuh migrasi_promo_grosir.sql), jadi edit pesanan biasa tidak terpengaruh.
                ...(Number(data.potonganPromo) > 0 || Number(p.potongan_promo) > 0
                  ? {
                      potongan_promo: Number(data.potonganPromo) > 0 ? Number(data.potonganPromo) : 0,
                      promo_nama: Number(data.potonganPromo) > 0 ? data.promoNama || "Promo Grosir" : null,
                    }
                  : {}),
                ...(ongkirBaru > 0 || adaOngkirSebelumnya
                  ? {
                      ongkir_jumlah: ongkirBaru > 0 ? ongkirBaru : null,
                      ongkir_ditagihkan: ongkirBaru > 0 ? !!data.ongkirDitagihkan : null,
                    }
                  : {}),
              }),
            });

            // 3b. Ongkir -> Pengeluaran "Ongkir Grosir" di Keuangan. Baris yang SAMA (lewat
            //     keuangan_ongkir_id) diperbarui kalau nominal berubah, dihapus kalau ongkir
            //     dikosongkan, dibuat kalau baru — jadi tidak pernah ada catatan ganda.
            if (ongkirBaru > 0 || adaOngkirSebelumnya) {
              const namaPelangganOngkir = (pelangganGrosir || []).find((x) => x.id === p.pelanggan_id)?.nama;
              const idKeuanganOngkir = await sinkronCatatanOngkirGrosir({
                master,
                pesanan: p,
                namaPelanggan: namaPelangganOngkir,
                ongkir: ongkirBaru,
              });
              if ((idKeuanganOngkir || null) !== (p.keuangan_ongkir_id || null)) {
                await sb(`grosir_pesanan?id=eq.${p.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ keuangan_ongkir_id: idKeuanganOngkir }),
                });
              }
            }

            // 4. Kelebihan bayar akibat edit (total baru diedit turun sampai
            //    di bawah yang sudah dibayar) tidak boleh hangus — sama
            //    seperti pola "Batalkan Pesanan" di atas, otomatis dicatat
            //    sebagai saldo deposit pelanggan supaya kelihatan & bisa
            //    dicairkan lewat "Cairkan Deposit ke Pelanggan". Berlaku
            //    untuk SEMUA jenis_transaksi, termasuk Reseller Cekout.
            const kelebihanEdit = totalDibayar - data.total;
            if (kelebihanEdit > 0.0001) {
              const isCekout = p.jenis_transaksi === "reseller_cekout";
              await sb("grosir_deposit", {
                method: "POST",
                body: JSON.stringify({
                  nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                  pelanggan_id: p.pelanggan_id,
                  jumlah: kelebihanEdit,
                  keterangan: `Kelebihan bayar akibat edit pesanan ${p.nomor_pesanan}`,
                  // Reseller Cekout: pesanan_id_terkait SENGAJA dibiarkan null.
                  // Laporan Reseller Cekout (Dashboard.jsx & RiwayatPenagihan-
                  // Pencairan di pages/Reseller.jsx) mengumpulkan deposit
                  // cekout lewat filter "pesanan_id_terkait ada di daftar
                  // pesanan cekout ATAU keterangan menyebut 'Reseller
                  // Cekout'" — dua-duanya sengaja dihindari di sini supaya
                  // deposit dari edit pesanan ini TIDAK ikut ke laporan
                  // cekout, tapi tetap masuk ke saldo deposit umum pelanggan
                  // (saldoDepositPelanggan tidak peduli pesanan_id_terkait)
                  // dan tetap bisa dicairkan lewat "Cairkan Deposit ke
                  // Pelanggan" seperti biasa.
                  pesanan_id_terkait: isCekout ? null : p.id,
                }),
              });
            }
          }, "Pesanan diperbarui")
        }
      />
      </Suspense>
    );
  }

  // Pindah pesanan Grosir -> Reseller Toko. Cuma butuh update jenis_transaksi
  // ('grosir'/null -> 'reseller') — nomor_pesanan, item, riwayat pembayaran,
  // dan semua modal terkait tetap jalan apa adanya karena semuanya generik
  // (lihat catatan di pages/Reseller.jsx). Khusus role "superappa" (tombolnya
  // sendiri sudah disembunyikan untuk role lain di grosir-detail-pesanan,
  // tapi modal ini juga dijaga di sini untuk jaga-jaga).
  if (modal.type === "grosir-pindah-ke-reseller") {
    const p = modal.item;
    if (!bisa(session?.role, "grosir.pindah_ke_reseller")) {
      return (
        <ModalShell title="Tidak diizinkan" onClose={close}>
          <div className="text-sm text-slate-400">Fitur ini khusus untuk role superappa.</div>
        </ModalShell>
      );
    }
    return (
      <ModalShell title={`Pindah ke Reseller Toko — ${p.nomor_pesanan}`} onClose={close}>
        <div className="flex items-start gap-3 bg-sky-500/10 border border-sky-500/30 text-sky-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Pesanan <span className="font-semibold">{p.nomor_pesanan}</span> akan dipindah dari daftar Grosir ke
            daftar Reseller Toko (menu Reseller). Item, riwayat pembayaran, dan sisa hutangnya tetap sama persis —
            cuma jenis pesanannya yang berubah. Setelah dipindah, pesanan ini juga akan ikut ditagih lewat
            "Penagihan Hutang" reseller (kalau masih ada sisa hutang) dan kategori Keuangan untuk pembayarannya
            nanti pakai "Reseller Toko", bukan "Grosir Cash/Transfer".
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`grosir_pesanan?id=eq.${p.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ jenis_transaksi: "reseller" }),
                });
              }, "Pesanan dipindah ke Reseller Toko")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950"
          >
            {saving ? "Memindahkan…" : "Ya, Pindahkan"}
          </button>
        </div>
      </ModalShell>
    );
  }

  // Edit satu baris pembayaran yang sudah tercatat (grosir_pembayaran) —
  // beserta baris keuangan_transaksi yang tertaut, kalau ada. Khusus role
  // "superappa" (tombolnya sendiri sudah disembunyikan untuk role lain di
  // grosir-detail-pesanan, tapi modal ini juga dijaga di sini untuk
  // jaga-jaga). Hanya untuk metode Cash/Transfer yang TIDAK gabungan dengan
  // pembayaran pesanan lain (lihat catatan panjang di EditPembayaranForm,
  // components/forms.jsx) — kalau tidak, resiko salah ubah nominal Keuangan
  // gabungan dari "Bayar Hutang Pelanggan".
  if (modal.type === "grosir-edit-pembayaran") {
    const { pesanan: p, pembayaran: b } = modal.item;
    if (!bisa(session?.role, "grosir.edit_pembayaran")) {
      return (
        <ModalShell title="Tidak diizinkan" onClose={close}>
          <div className="text-sm text-slate-400">Fitur ini khusus untuk role superappa.</div>
        </ModalShell>
      );
    }
    const eligible = (b.metode_bayar === "Cash" || b.metode_bayar === "Transfer") && b.keuangan_transaksi_id;
    const gabungan =
      eligible &&
      (pembayaranGrosir || []).filter((x) => x.keuangan_transaksi_id === b.keuangan_transaksi_id).length > 1;
    if (!eligible || gabungan) {
      return (
        <ModalShell title="Tidak Bisa Diedit" onClose={close}>
          <div className="text-sm text-slate-400">
            {gabungan
              ? 'Baris Keuangan untuk pembayaran ini gabungan dari pembayaran beberapa pesanan sekaligus (dari "Bayar Hutang Pelanggan") — tidak bisa diedit dari sini supaya nominal gabungannya tidak jadi salah. Edit langsung baris transaksinya di menu Keuangan kalau memang perlu, lalu sesuaikan manual.'
              : "Edit pembayaran cuma didukung untuk metode Cash/Transfer yang tercatat langsung ke Keuangan (bukan Deposit atau Pencairan Marketplace)."}
          </div>
        </ModalShell>
      );
    }
    const keuanganRow = (keuanganTransaksi || []).find((k) => k.id === b.keuangan_transaksi_id);
    return (
      <EditPembayaranForm
        pembayaran={b}
        pesanan={p}
        keuanganRow={keuanganRow}
        master={master}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            const jumlahBaru = Number(data.jumlah) || 0;
            if (jumlahBaru <= 0) throw new Error("Jumlah harus lebih dari 0");

            await sb(`grosir_pembayaran?id=eq.${b.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                jumlah: jumlahBaru,
                metode_bayar: data.metodeBayar,
                catatan: data.catatan || null,
                ...(data.waktuBayar ? { created_at: data.waktuBayar } : {}),
              }),
            });

            await sb(`keuangan_transaksi?id=eq.${b.keuangan_transaksi_id}`, {
              method: "PATCH",
              body: JSON.stringify({
                jumlah: jumlahBaru,
                rekening: data.rekening,
                kategori: data.kategoriKode,
                ...(data.tanggalBayar ? { tanggal: data.tanggalBayar } : {}),
              }),
            });

            const totalDibayarBaru = (pembayaranGrosir || [])
              .filter((x) => x.pesanan_id === p.id)
              .reduce((a, x) => a + (x.id === b.id ? jumlahBaru : Number(x.jumlah) || 0), 0);
            const statusBaru = hitungStatusBayar(Number(p.total) || 0, totalDibayarBaru);
            await sb(`grosir_pesanan?id=eq.${p.id}`, {
              method: "PATCH",
              body: JSON.stringify({ status_bayar: statusBaru }),
            });
          }, "Pembayaran diperbarui")
        }
      />
    );
  }

  if (modal.type === "grosir-bayar-hutang") {
    const p = modal.item;
    const pelanggan = (pelangganGrosir || []).find((x) => x.id === p.pelanggan_id);
    const sisaHutang = sisaHutangPesanan(p, pembayaranGrosir);
    const saldoDeposit = pelanggan ? saldoDepositPelanggan(pelanggan.id, depositGrosir) : 0;

    return (
      <BayarHutangForm
        pesanan={p}
        sisaHutang={sisaHutang}
        saldoDeposit={saldoDeposit}
        master={master}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            const jumlahDiterima = Number(data.jumlah) || 0;
            if (jumlahDiterima <= 0) throw new Error("Jumlah pembayaran harus lebih dari 0");
            const metode = data.metodeBayar || "Cash";

            // Pembayaran ini HANYA berlaku untuk pesanan ini — tidak lagi
            // otomatis merembet melunasi pesanan lain milik pelanggan yang
            // sama. Kalau bayar melebihi sisa hutang pesanan ini, selisihnya
            // langsung masuk sebagai saldo deposit (titipan), pesanan lain
            // yang masih belum lunas tidak ikut berubah statusnya.
            const bayarKePesanan = Math.min(jumlahDiterima, sisaHutang);
            if (metode === "Deposit" && bayarKePesanan > saldoDeposit + 0.0001) {
              throw new Error(
                `Saldo deposit pelanggan (${fmtRp(saldoDeposit)}) tidak cukup untuk membayar ${fmtRp(bayarKePesanan)}`
              );
            }

            const nomorBayar = `BYR-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`;

            // Kalau pembayaran ini bikin baris pemasukan baru di Keuangan
            // (Cash/Transfer), buat baris itu DULU supaya dapat id-nya, lalu
            // tautkan id itu ke baris grosir_pembayaran lewat kolom
            // keuangan_transaksi_id. Tujuannya: waktu pesanan ini dihapus
            // permanen nanti, sistem tahu persis baris Keuangan mana yang
            // terkait — termasuk kalau baris itu ternyata gabungan dari
            // Penagihan Hutang beberapa pesanan sekaligus (lihat
            // grosir-hapus-pesanan).
            let keuanganTransaksiId = null;
            if (metode !== "Deposit" && metode !== "Marketplace" && data.rekening && data.kategoriKode) {
              const namaPelangganBayar = pelanggan?.nama || "Pelanggan";
              // Reseller Toko: "nama pembeli · nomor pesanan (resi)" — TANPA
              // prefix "R.T", nama duluan baru id pesanan/resi, supaya lebih
              // gampang dibaca di Laporan Keuangan (nomor resi panjang-panjang
              // jadi tidak jadi hal pertama yang keliatan). Grosir biasa masih
              // pakai label "Grosir" seperti sebelumnya.
              const keteranganKeuangan =
                p.jenis_transaksi === "reseller"
                  ? `${namaPelangganBayar} · ${p.nomor_pesanan}`
                  : `Grosir · ${p.nomor_pesanan} — ${namaPelangganBayar}`;
              const buktiBayar = data.fotoList?.length ? await unggahBuktiBanyak(data.fotoList, `bayar-${p.id}`) : [];
              const [rowKeuangan] = await sb("keuangan_transaksi", {
                method: "POST",
                body: JSON.stringify({
                  tanggal: data.tanggalBayar,
                  ...(buktiBayar.length ? { bukti_urls: buktiBayar, bukti_url: buktiBayar[0] } : {}),
                  tipe: "masuk",
                  rekening: data.rekening,
                  kategori: data.kategoriKode,
                  jumlah: jumlahDiterima,
                  keterangan: keteranganKeuangan,
                }),
              });
              keuanganTransaksiId = rowKeuangan?.id ?? null;
            } else if (metode === "Marketplace") {
              // Pelunasan piutang Reseller Cekout lewat pencairan
              // marketplace — uang ditampung dulu sebagai "pemasukan" di
              // saldo toko Shopee "Gudang" (marketplace_transaksi), BUKAN
              // langsung ke Keuangan seperti Reseller Toko/Grosir. Baru
              // pindah ke Keuangan belakangan saat admin "Cairkan" saldo
              // toko itu (menu Marketplace → Shopee → Gudang) — pola sama
              // persis dengan nominal cair saat pesanan cekout pertama kali
              // dibuat (lihat pages/Reseller.jsx).
              const tujuanCair = cariTujuanPencairan(master, data.tujuan);
              if (!tujuanCair) {
                throw new Error(
                  "Toko marketplace tujuan pencairan belum dipilih / belum ada — buat dulu lewat menu Marketplace → Tambah Toko, lalu catat pembayaran ini lagi."
                );
              }
              ingatTujuanPencairan(data.tujuan);
              await sb("marketplace_transaksi", {
                method: "POST",
                body: JSON.stringify({
                  platform: tujuanCair.platform,
                  toko: tujuanCair.toko,
                  tipe: "pemasukan",
                  tanggal: data.tanggalBayar,
                  jumlah: jumlahDiterima,
                  keterangan: `Pelunasan ${p.nomor_pesanan} · ${pelanggan?.nama || "Pelanggan"}`,
                }),
              });
            }

            if (bayarKePesanan > 0.0001) {
              await sb("grosir_pembayaran", {
                method: "POST",
                body: JSON.stringify({
                  nomor_bayar: nomorBayar,
                  pesanan_id: p.id,
                  pelanggan_id: p.pelanggan_id,
                  jumlah: bayarKePesanan,
                  metode_bayar: metode,
                  catatan: data.catatan || null,
                  keuangan_transaksi_id: keuanganTransaksiId,
                  created_at: data.waktuBayar,
                }),
              });
              const totalDibayarBaru = totalDibayarPesanan(p.id, pembayaranGrosir) + bayarKePesanan;
              const statusBaru = hitungStatusBayar(Number(p.total) || 0, totalDibayarBaru);
              await sb(`grosir_pesanan?id=eq.${p.id}`, {
                method: "PATCH",
                body: JSON.stringify({ status_bayar: statusBaru }),
              });
            }

            if (metode === "Deposit") {
              if (bayarKePesanan > 0.0001) {
                await sb("grosir_deposit", {
                  method: "POST",
                  body: JSON.stringify({
                    nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                    created_at: data.waktuBayar,
                    pelanggan_id: p.pelanggan_id,
                    jumlah: -bayarKePesanan,
                    keterangan: `Dipakai bayar pesanan ${p.nomor_pesanan}`,
                    pesanan_id_terkait: p.id,
                  }),
                });
              }
            } else {
              const kelebihan = jumlahDiterima - bayarKePesanan;
              if (kelebihan > 0.0001) {
                await sb("grosir_deposit", {
                  method: "POST",
                  body: JSON.stringify({
                    nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                    created_at: data.waktuBayar,
                    pelanggan_id: p.pelanggan_id,
                    jumlah: kelebihan,
                    keterangan: `Kelebihan bayar pesanan ${p.nomor_pesanan}`,
                    pesanan_id_terkait: p.id,
                  }),
                });
              }
            }
          }, "Pembayaran tercatat")
        }
      />
    );
  }

  if (modal.type === "grosir-bayar-hutang-pelanggan") {
    const p = modal.item; // p = pelanggan
    // Pesanan yang masih hutang, diurutkan dari yang paling lama dulu — uang
    // yang masuk dialokasikan ke urutan ini sampai habis atau semua lunas.
    const pesananHutang = (pesananGrosir || [])
      .filter((ps) => ps.pelanggan_id === p.id && ps.status !== "Batal")
      .map((ps) => ({ ps, sisa: sisaHutangPesanan(ps, pembayaranGrosir) }))
      .filter((x) => x.sisa > 0.0001)
      .sort((a, b) => new Date(a.ps.created_at) - new Date(b.ps.created_at));
    const totalHutang = pesananHutang.reduce((a, x) => a + x.sisa, 0);
    const saldoDeposit = saldoDepositPelanggan(p.id, depositGrosir);
    const daftarPesananHutang = pesananHutang.map((x) => ({
      id: x.ps.id,
      nomor_pesanan: x.ps.nomor_pesanan,
      created_at: x.ps.created_at,
      sisa: x.sisa,
    }));

    return (
      <BayarHutangPelangganForm
        pelanggan={p}
        totalHutang={totalHutang}
        daftarPesanan={daftarPesananHutang}
        saldoDeposit={saldoDeposit}
        master={master}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            const jumlahDiterima = Number(data.jumlah) || 0;
            if (jumlahDiterima <= 0) throw new Error("Jumlah pembayaran harus lebih dari 0");
            const metode = data.metodeBayar || "Cash";

            const bayarKeHutang = Math.min(jumlahDiterima, totalHutang);
            const kelebihan = metode === "Deposit" ? 0 : Math.max(0, jumlahDiterima - totalHutang);

            if (metode === "Deposit" && bayarKeHutang > saldoDeposit + 0.0001) {
              throw new Error(
                `Saldo deposit pelanggan (${fmtRp(saldoDeposit)}) tidak cukup untuk membayar ${fmtRp(bayarKeHutang)}`
              );
            }

            const nomorBayarBase = `BYR-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`;

            // Sama seperti "grosir-bayar-hutang" (per-pesanan): kalau
            // Cash/Transfer, baris pemasukan di Keuangan dibuat DULU supaya
            // dapat id-nya, lalu ditautkan ke tiap baris grosir_pembayaran
            // lewat keuangan_transaksi_id. Baris ini gabungan beberapa
            // pesanan sekaligus — dengan link ini, waktu salah satu pesanan
            // dihapus permanen nanti, sistem cuma mengurangi porsi pesanan
            // itu dari baris Keuangan (bukan ikut menghapus uang milik
            // pesanan lain yang masih ditagih di baris yang sama).
            let keuanganTransaksiId = null;
            if (metode !== "Deposit" && data.rekening && data.kategoriKode) {
              const buktiBayar = data.fotoList?.length ? await unggahBuktiBanyak(data.fotoList, `bayar-${p.id}`) : [];
              const [rowKeuangan] = await sb("keuangan_transaksi", {
                method: "POST",
                body: JSON.stringify({
                  tanggal: data.tanggalBayar,
                  ...(buktiBayar.length ? { bukti_urls: buktiBayar, bukti_url: buktiBayar[0] } : {}),
                  tipe: "masuk",
                  rekening: data.rekening,
                  kategori: data.kategoriKode,
                  jumlah: jumlahDiterima,
                  keterangan: `Grosir · Bayar Hutang — ${p.nama}`,
                }),
              });
              keuanganTransaksiId = rowKeuangan?.id ?? null;
            }


            let sisa = bayarKeHutang;
            let idx = 0;
            for (const { ps, sisa: sisaPs } of pesananHutang) {
              if (sisa <= 0.0001) break;
              const bayarKePs = Math.min(sisa, sisaPs);
              idx += 1;
              await sb("grosir_pembayaran", {
                method: "POST",
                body: JSON.stringify({
                  nomor_bayar: `${nomorBayarBase}-${idx}`,
                  pesanan_id: ps.id,
                  pelanggan_id: p.id,
                  jumlah: bayarKePs,
                  metode_bayar: metode,
                  catatan: data.catatan || null,
                  keuangan_transaksi_id: keuanganTransaksiId,
                  created_at: data.waktuBayar,
                }),
              });
              const totalDibayarBaru = totalDibayarPesanan(ps.id, pembayaranGrosir) + bayarKePs;
              const statusBaru = hitungStatusBayar(Number(ps.total) || 0, totalDibayarBaru);
              await sb(`grosir_pesanan?id=eq.${ps.id}`, {
                method: "PATCH",
                body: JSON.stringify({ status_bayar: statusBaru }),
              });
              sisa -= bayarKePs;
            }

            if (metode === "Deposit" && bayarKeHutang > 0.0001) {
              await sb("grosir_deposit", {
                method: "POST",
                body: JSON.stringify({
                  nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                  created_at: data.waktuBayar,
                  pelanggan_id: p.id,
                  jumlah: -bayarKeHutang,
                  keterangan: "Dipakai bayar hutang",
                }),
              });
            } else if (kelebihan > 0.0001) {
              await sb("grosir_deposit", {
                method: "POST",
                body: JSON.stringify({
                  nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                  created_at: data.waktuBayar,
                  pelanggan_id: p.id,
                  jumlah: kelebihan,
                  keterangan: "Kelebihan bayar hutang",
                }),
              });
            }
          }, "Pembayaran hutang tercatat")
        }
      />
    );
  }

  // Penagihan Hutang Reseller — sama persis polanya dengan
  // "grosir-bayar-hutang-pelanggan" di atas (alokasi ke pesanan yang paling
  // lama dulu, dukung Cash/Transfer/Deposit, kelebihan bayar jadi deposit),
  // BEDANYA cuma satu: pesananHutang di sini difilter dulu ke
  // jenis_transaksi === "reseller" saja — supaya "Penagihan Hutang" di
  // Reseller Toko tidak ikut melunasi hutang pesanan Grosir biasa milik
  // pelanggan yang sama secara tidak sengaja. Kolom keterangan di Keuangan
  // juga dibedakan (format "{nama pelanggan} · {nomor invoice}", bukan
  // "Grosir · {nomor} — {nama}") supaya kelihatan asalnya waktu dicek di
  // Laporan Keuangan.
  if (modal.type === "reseller-bayar-hutang-pelanggan") {
    const p = modal.item; // p = pelanggan
    const pesananHutang = (pesananGrosir || [])
      .filter((ps) => ps.pelanggan_id === p.id && ps.status !== "Batal" && ps.jenis_transaksi === "reseller")
      .map((ps) => ({ ps, sisa: sisaHutangPesanan(ps, pembayaranGrosir) }))
      .filter((x) => x.sisa > 0.0001)
      .sort((a, b) => new Date(a.ps.created_at) - new Date(b.ps.created_at));
    const totalHutang = pesananHutang.reduce((a, x) => a + x.sisa, 0);
    const saldoDeposit = saldoDepositPelanggan(p.id, depositGrosir);
    const daftarPesananHutang = pesananHutang.map((x) => ({
      id: x.ps.id,
      nomor_pesanan: x.ps.nomor_pesanan,
      created_at: x.ps.created_at,
      sisa: x.sisa,
    }));

    return (
      <BayarHutangPelangganForm
        pelanggan={p}
        totalHutang={totalHutang}
        daftarPesanan={daftarPesananHutang}
        saldoDeposit={saldoDeposit}
        master={master}
        isReseller
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            const jumlahDiterima = Number(data.jumlah) || 0;
            if (jumlahDiterima <= 0) throw new Error("Jumlah pembayaran harus lebih dari 0");
            const metode = data.metodeBayar || "Cash";

            const bayarKeHutang = Math.min(jumlahDiterima, totalHutang);
            const kelebihan = metode === "Deposit" ? 0 : Math.max(0, jumlahDiterima - totalHutang);

            if (metode === "Deposit" && bayarKeHutang > saldoDeposit + 0.0001) {
              throw new Error(
                `Saldo deposit pelanggan (${fmtRp(saldoDeposit)}) tidak cukup untuk membayar ${fmtRp(bayarKeHutang)}`
              );
            }

            const nomorBayarBase = `BYR-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`;

            // Simulasikan dulu alokasi bayarKeHutang ke pesananHutang (tanpa
            // efek samping apa-apa) cuma buat tahu nomor invoice mana saja
            // yang bakal ikut kebayar di transaksi ini — dipakai buat
            // keterangan baris Keuangan ("{nama} · {nomor invoice}").
            // Alokasi SUNGGUHAN tetap di loop bawah, ini cuma pratinjau.
            let sisaPratinjau = bayarKeHutang;
            const nomorInvoiceTerbayar = [];
            for (const { ps, sisa: sisaPs } of pesananHutang) {
              if (sisaPratinjau <= 0.0001) break;
              const bayarKePsPratinjau = Math.min(sisaPratinjau, sisaPs);
              if (bayarKePsPratinjau > 0.0001) nomorInvoiceTerbayar.push(ps.nomor_pesanan);
              sisaPratinjau -= bayarKePsPratinjau;
            }

            // Sama seperti versi Grosir di atas: baris pemasukan Keuangan
            // dibuat DULU (kalau Cash/Transfer) supaya id-nya bisa ditautkan
            // ke tiap baris grosir_pembayaran lewat keuangan_transaksi_id —
            // supaya waktu satu pesanan reseller dihapus permanen, cuma
            // porsi pesanan itu yang dikurangi dari baris "{nama} · {nomor
            // invoice}" ini, bukan seluruh baris (yang bisa mencakup pesanan
            // reseller lain milik pelanggan yang sama).
            let keuanganTransaksiId = null;
            if (metode !== "Deposit" && data.rekening && data.kategoriKode) {
              const daftarInvoice =
                nomorInvoiceTerbayar.length > 0 ? nomorInvoiceTerbayar.join(", ") : "Bayar Hutang";
              // "nama pembeli · nomor pesanan (resi)" — nama duluan, TANPA
              // prefix "R.T" — sama pola dengan versi per-pesanan di atas.
              const buktiBayar = data.fotoList?.length ? await unggahBuktiBanyak(data.fotoList, `bayar-${p.id}`) : [];
              const [rowKeuangan] = await sb("keuangan_transaksi", {
                method: "POST",
                body: JSON.stringify({
                  tanggal: data.tanggalBayar,
                  ...(buktiBayar.length ? { bukti_urls: buktiBayar, bukti_url: buktiBayar[0] } : {}),
                  tipe: "masuk",
                  rekening: data.rekening,
                  kategori: data.kategoriKode,
                  jumlah: jumlahDiterima,
                  keterangan: `${p.nama} · ${daftarInvoice}`,
                }),
              });
              keuanganTransaksiId = rowKeuangan?.id ?? null;
            }

            let sisa = bayarKeHutang;
            let idx = 0;
            for (const { ps, sisa: sisaPs } of pesananHutang) {
              if (sisa <= 0.0001) break;
              const bayarKePs = Math.min(sisa, sisaPs);
              idx += 1;
              await sb("grosir_pembayaran", {
                method: "POST",
                body: JSON.stringify({
                  nomor_bayar: `${nomorBayarBase}-${idx}`,
                  pesanan_id: ps.id,
                  pelanggan_id: p.id,
                  jumlah: bayarKePs,
                  metode_bayar: metode,
                  catatan: data.catatan || null,
                  keuangan_transaksi_id: keuanganTransaksiId,
                  created_at: data.waktuBayar,
                }),
              });
              const totalDibayarBaru = totalDibayarPesanan(ps.id, pembayaranGrosir) + bayarKePs;
              const statusBaru = hitungStatusBayar(Number(ps.total) || 0, totalDibayarBaru);
              await sb(`grosir_pesanan?id=eq.${ps.id}`, {
                method: "PATCH",
                body: JSON.stringify({ status_bayar: statusBaru }),
              });
              sisa -= bayarKePs;
            }

            if (metode === "Deposit" && bayarKeHutang > 0.0001) {
              await sb("grosir_deposit", {
                method: "POST",
                body: JSON.stringify({
                  nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                  created_at: data.waktuBayar,
                  pelanggan_id: p.id,
                  jumlah: -bayarKeHutang,
                  keterangan: "Dipakai bayar hutang reseller",
                }),
              });
            } else if (kelebihan > 0.0001) {
              await sb("grosir_deposit", {
                method: "POST",
                body: JSON.stringify({
                  nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                  created_at: data.waktuBayar,
                  pelanggan_id: p.id,
                  jumlah: kelebihan,
                  keterangan: "Kelebihan bayar hutang reseller",
                }),
              });
            }
          }, "Pembayaran hutang reseller tercatat")
        }
      />
    );
  }

  if (modal.type === "grosir-cairkan-deposit") {
    const p = modal.item; // p = pelanggan (dikirim dari tombol di modal riwayat pelanggan)
    const saldoDeposit = saldoDepositPelanggan(p.id, depositGrosir);

    return (
      <CairkanDepositForm
        pelanggan={p}
        saldoDeposit={saldoDeposit}
        master={master}
        onClose={close}
        saving={saving}
        onSubmit={(data) =>
          run(async () => {
            const jumlah = Number(data.jumlah) || 0;
            if (jumlah <= 0) throw new Error("Jumlah yang dicairkan harus lebih dari 0");
            if (jumlah > saldoDeposit + 0.0001) {
              throw new Error(`Saldo deposit pelanggan (${fmtRp(saldoDeposit)}) tidak cukup untuk dicairkan sebesar ${fmtRp(jumlah)}`);
            }
            if (!data.rekening || !data.kategoriKode) {
              throw new Error('Pilih rekening & pastikan kategori "PENGEMBALIAN DEPOSIT" sudah ada di Keuangan');
            }

            // Bukti transfer (opsional) — diperkecil dulu (tetap tajam supaya
            // nominal/nama terbaca), lalu diupload. Kolom bukti_transfer_url
            // cuma ikut dikirim kalau ada fotonya.
            let buktiTransferUrl = null;
            if (data.fotoBukti) {
              const fotoKecil = await kompresFotoProduk(data.fotoBukti, { maxDim: 1600, quality: 0.88 });
              buktiTransferUrl = await sbUploadFoto(fotoKecil, `bukti-transfer-${Date.now()}-${p.id}.jpg`);
            }

            // Uang beneran keluar dari rekening Keuangan waktu deposit
            // dicairkan ke pelanggan — dicatat sebagai baris pengeluaran
            // DULU (biar konsisten dengan pola pemasukan di
            // BayarHutangForm/marketplace-pencairan), baru grosir_deposit
            // dikurangi. Berlaku sama persis untuk pelanggan Grosir,
            // Reseller Toko, maupun Reseller Cekout — depositnya boleh
            // asalnya beda-beda, tapi begitu dicairkan ke pelanggan uangnya
            // selalu dianggap keluar dari Keuangan (bukan dari saldo
            // Marketplace/Gudang).
            await sb("keuangan_transaksi", {
              method: "POST",
              body: JSON.stringify({
                tanggal: hariIniLokal(),
                tipe: "keluar",
                rekening: data.rekening,
                kategori: data.kategoriKode,
                jumlah,
                keterangan: `Pengembalian deposit — ${p.nama}${data.namaPenerima ? ` · Penerima: ${data.namaPenerima}` : ""}${data.catatan ? ` · ${data.catatan}` : ""}`,
              }),
            });

            await sb("grosir_deposit", {
              method: "POST",
              body: JSON.stringify({
                nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                pelanggan_id: p.id,
                jumlah: -jumlah,
                keterangan: `Dicairkan ke pelanggan (${data.metodeBayar})${data.namaPenerima ? ` · Penerima: ${data.namaPenerima}` : ""}${data.catatan ? ` · ${data.catatan}` : ""}`,
                ...(buktiTransferUrl ? { bukti_transfer_url: buktiTransferUrl } : {}),
              }),
            });
          }, "Deposit dicairkan ke pelanggan — tercatat juga di Keuangan")
        }
      />
    );
  }

  // Pencairan Reseller Cekout — dipicu dari tab "Pencairan" di menu Reseller
  // > Penagihan atau Pencairan (lihat PencairanResellerCekout di
  // pages/Reseller.jsx). Pola & efeknya SAMA PERSIS dengan
  // "grosir-cairkan-deposit" di atas (saldo deposit pelanggan berkurang,
  // uangnya dicatat sebagai pengeluaran DULU di Keuangan) — satu-satunya
  // beda: kategori pengeluarannya dipisah ("Reseller Checkout",
  // bukan "PENGEMBALIAN DEPOSIT") supaya kelihatan beda di Laporan
  // Keuangan, dan keterangannya dikasih prefix "R.CO" (sama pola dengan
  // "R.T" di reseller-bayar-hutang-pelanggan) supaya kelihatan asalnya.
  if (modal.type === "reseller-cekout-cairkan-deposit") {
    const p = modal.item; // p = pelanggan
    const saldoDeposit = saldoDepositPelanggan(p.id, depositGrosir);
    const daftarRincian = rincianDepositPelanggan(p.id, depositGrosir, pesananGrosir);

    return (
      <CairkanDepositForm
        pelanggan={p}
        saldoDeposit={saldoDeposit}
        daftarPesanan={daftarRincian}
        onHapusBaris={
          bisa(session?.role, "grosir.hapus_deposit")
            ? (row) =>
                run(
                  async () => {
                    await sb(`grosir_deposit?id=eq.${row.id}`, { method: "DELETE" });
                    return `Baris ${row.nomor_pesanan} dihapus — saldo deposit berkurang ${fmtRp(row.sisa)}`;
                  },
                  "Baris dihapus",
                  { keepOpen: true }
                )
            : undefined
        }
        master={master}
        onClose={close}
        saving={saving}
        kategoriLabel={LABEL_KATEGORI_PENCAIRAN_RESELLER_CEKOUT}
        title={`Pencairan — ${p.nama}`}
        description="Catat kalau uang ini benar-benar sudah dicairkan/dibayar ke pelanggan Reseller Cekout (cash atau transfer). Saldo deposit pelanggan akan berkurang sebesar jumlah yang dicairkan, dan uangnya tercatat sebagai pengeluaran di Keuangan."
        submitLabel="Cairkan"
        onSubmit={(data) =>
          run(async () => {
            const jumlah = Number(data.jumlah) || 0;
            if (jumlah <= 0) throw new Error("Jumlah yang dicairkan harus lebih dari 0");
            if (jumlah > saldoDeposit + 0.0001) {
              throw new Error(`Saldo deposit pelanggan (${fmtRp(saldoDeposit)}) tidak cukup untuk dicairkan sebesar ${fmtRp(jumlah)}`);
            }
            if (!data.rekening || !data.kategoriKode) {
              throw new Error(`Pilih rekening & pastikan kategori "${LABEL_KATEGORI_PENCAIRAN_RESELLER_CEKOUT}" sudah ada di Keuangan`);
            }

            // Bukti transfer (opsional) — diperkecil dulu (tetap tajam supaya
            // nominal/nama terbaca), lalu diupload. Kolom bukti_transfer_url
            // cuma ikut dikirim kalau ada fotonya.
            let buktiTransferUrl = null;
            if (data.fotoBukti) {
              const fotoKecil = await kompresFotoProduk(data.fotoBukti, { maxDim: 1600, quality: 0.88 });
              buktiTransferUrl = await sbUploadFoto(fotoKecil, `bukti-transfer-${Date.now()}-${p.id}.jpg`);
            }

            await sb("keuangan_transaksi", {
              method: "POST",
              body: JSON.stringify({
                tanggal: hariIniLokal(),
                tipe: "keluar",
                rekening: data.rekening,
                kategori: data.kategoriKode,
                jumlah,
                keterangan: `R.CO · Pencairan — ${p.nama}${data.namaPenerima ? ` · Penerima: ${data.namaPenerima}` : ""}${data.catatan ? ` · ${data.catatan}` : ""}`,
              }),
            });

            await sb("grosir_deposit", {
              method: "POST",
              body: JSON.stringify({
                nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                pelanggan_id: p.id,
                jumlah: -jumlah,
                keterangan: `Dicairkan ke pelanggan Reseller Cekout (${data.metodeBayar})${data.namaPenerima ? ` · Penerima: ${data.namaPenerima}` : ""}${data.catatan ? ` · ${data.catatan}` : ""}`,
                ...(buktiTransferUrl ? { bukti_transfer_url: buktiTransferUrl } : {}),
              }),
            });
          }, "Pencairan tercatat — tercatat juga di Keuangan")
        }
      />
    );
  }

  if (modal.type === "grosir-batalkan-pesanan") {
    const p = modal.item;
    const detailItems = (detailPesananGrosir || []).filter((d) => d.pesanan_id === p.id);
    const sudahDibayar = totalDibayarPesanan(p.id, pembayaranGrosir);
    return (
      <BatalkanPesananForm
        p={p}
        sudahDibayar={sudahDibayar}
        onClose={close}
        saving={saving}
        onSubmit={(alasanBatal) =>
          run(async () => {
                // Kembalikan stok untuk tiap item yang berasal dari Data Barang.
                for (const d of detailItems) {
                  if (d.sumber_produk !== "sku" || !d.sku) continue;
                  const s = skuMaster.find((x) => x.sku === d.sku);
                  const stokSaatIni = s ? s.stok : 0;
                  const stokBaru = stokSaatIni + Number(d.qty);
                  await sb(`sku_master?sku=eq.${encodeURIComponent(d.sku)}`, {
                    method: "PATCH",
                    body: JSON.stringify({ stok: stokBaru }),
                  });
                  await sb("stock_history", {
                    method: "POST",
                    body: JSON.stringify({
                      sku: d.sku,
                      type: "masuk",
                      qty_before: stokSaatIni,
                      qty_change: Number(d.qty),
                      qty_after: stokBaru,
                      note: `Pesanan grosir ${p.nomor_pesanan} dibatalkan`,
                    }),
                  });
                }
                // Khusus Reseller Cekout: lepas dulu uang yang sempat "cair" dari
                // pesanan ini dari saldo Gudang (marketplace_transaksi) — supaya
                // begitu sudahDibayar di bawah ini dijadikan deposit pelanggan,
                // uang yang sama tidak masih nangkring dobel di saldo Gudang
                // seolah-olah beneran diterima dari Shopee (lihat catatan di
                // lepasPemasukanCekoutDariGudang di atas).
                await lepasPemasukanCekoutDariGudang(p, { master, marketplaceTransaksi, keuanganTransaksi });

                // Uang yang sudah terlanjur dibayar untuk pesanan ini (kalau ada)
                // tidak hangus — otomatis dicatat sebagai saldo deposit pelanggan,
                // karena pesanan Batal tidak lagi dihitung sebagai hutang/lunas.
                if (sudahDibayar > 0.0001) {
                  await sb("grosir_deposit", {
                    method: "POST",
                    body: JSON.stringify({
                      nomor_deposit: `DEP-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
                      pelanggan_id: p.pelanggan_id,
                      jumlah: sudahDibayar,
                      keterangan: `Pesanan ${p.nomor_pesanan} dibatalkan, pembayaran dikembalikan sebagai deposit`,
                      pesanan_id_terkait: p.id,
                    }),
                  });
                }
                // Ongkir pesanan ini (Pengeluaran "Ongkir Grosir" di Keuangan) ikut dihapus.
                if (p.keuangan_ongkir_id) {
                  await hapusCatatanOngkirGrosir(p.keuangan_ongkir_id);
                }
                await sb(`grosir_pesanan?id=eq.${p.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    status: "Batal",
                    alasan_batal: alasanBatal,
                    ...(p.keuangan_ongkir_id ? { keuangan_ongkir_id: null } : {}),
                  }),
                });
              }, "Pesanan dibatalkan, stok dikembalikan")
            }
      />
    );
  }

  if (modal.type === "detail-sku") {
    const s = modal.item;
    const kodeRak = rakForSku(s.sku, penempatan);
    // Foto disimpan per-barang (items.foto_url), bukan di sku_master — jadi
    // ambil dari barang dengan SKU ini yang paling baru diberi foto (kalau ada).
    const fotoItem = (items || [])
      .filter((i) => i.sku === s.sku && i.foto_url)
      .sort((a, b) => new Date(b.tanggal || 0) - new Date(a.tanggal || 0))[0];
    const rows = [
      ["Bahan", labelFor(master, "bahan", s.bahan)],
      ["Peruntukan", labelFor(master, "peruntukan", s.peruntukan)],
      ["Kategori", labelFor(master, "kategori", s.kategori)],
      ["Subkategori", labelFor(master, "subkategori", s.subkategori)],
      ["Model", s.model || "—"],
      ["Warna", labelFor(master, "warna", s.warna)],
      ["Ukuran", labelFor(master, "ukuran", s.ukuran)],
      ["Barcode Supplier", s.barcode_supplier || "—"],
      ...(kodeRak ? [["Rak", kodeRak]] : []),
    ];
    return (
      <ModalShell title={`Detail SKU — ${s.sku}`} onClose={close}>
        {fotoItem?.foto_url && (
          <img
            src={fotoItem.foto_url}
            alt={s.sku}
            onClick={() => setModal({ type: "lihat-foto", item: fotoItem })}
            className="w-full max-h-56 object-contain rounded-lg border border-slate-800 bg-slate-950 mb-3 cursor-zoom-in hover:opacity-90"
          />
        )}
        <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-500">SKU</div>
            <div className="font-mono text-sm text-amber-400">{s.sku}</div>
          </div>
          {s.nonaktif && (
            <span className="text-[10px] font-semibold text-red-300 bg-red-500/15 border border-red-500/40 rounded-full px-2 py-0.5">
              Nonaktif
            </span>
          )}
        </div>
        {s.nonaktif && (
          <div className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs px-3 py-2.5 rounded-lg mb-3">
            <div className="flex-1">
              SKU ini nonaktif dan tidak muncul di katalog / tidak bisa dipilih di pesanan grosir baru. Nanti
              otomatis aktif lagi kalau stoknya ditambah, atau aktifkan manual sekarang.
            </div>
          </div>
        )}
        <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
          {rows.map(([label, val], i) => (
            <div
              key={label}
              className={`flex items-center justify-between px-3 py-2 text-sm ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
            >
              <span className="text-slate-500 text-xs">{label}</span>
              <span className="text-slate-200">{val}</span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs mb-3">
          <div className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
            <div className="text-slate-500">Stok</div>
            <div className="text-slate-200 font-semibold mt-0.5">{s.stok}</div>
          </div>
          <div className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
            <div className="text-slate-500">Harga Ecer</div>
            <div className="text-amber-400 font-semibold mt-0.5">{fmtRp(s.ecer)}</div>
          </div>
        </div>
        {s.nonaktif && (
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`sku_master?id=eq.${s.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ nonaktif: false }),
                });
              }, "SKU diaktifkan kembali")
            }
            className="w-full py-2.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-50"
          >
            {saving ? "Menyimpan…" : "Aktifkan Kembali"}
          </button>
        )}
      </ModalShell>
    );
  }

  if (modal.type === "lihat-foto") {
    const item = modal.item;
    return (
      <ModalShell title={`Foto — ${item.sku || "SKU belum ada"}`} onClose={close} maxWidth="max-w-2xl">
        <div className="mb-3">
          <ZoomableImage src={item.foto_url} alt={item.sku || "foto barang"} />
        </div>
        <div className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-400 space-y-1">
          <div>SKU: <span className="font-mono text-amber-400">{item.sku || "—"}</span></div>
          <div>Jumlah: {item.jumlah}x</div>
          {item.rak_code && <div>Rak: {item.rak_code}</div>}
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "detail-item") {
    return (
      <DetailItemModal
        item={modal.item}
        setModal={setModal}
        saving={saving}
        run={run}
        showToast={showToast}
        close={close}
        session={session}
        quickAdvance={quickAdvance}
      />
    );
  }

  if (modal.type === "ganti-sku") {
    const s = modal.item;
    if (!bisa(session?.role, "sku.kelola_master")) {
      return (
        <ModalShell title="Tidak Diizinkan" onClose={close}>
          <p className="text-xs text-slate-400">Mengganti nama SKU butuh izin \"Kelola Master Barang\".</p>
        </ModalShell>
      );
    }
    return (
      <GantiNamaSkuModal
        item={s}
        saving={saving}
        onClose={close}
        onConfirm={(skuBaru) =>
          run(async () => {
            await gantiNamaSku({ id: s.id, skuLama: s.sku, skuBaru });
          }, `SKU diganti jadi ${skuBaru}`)
        }
      />
    );
  }

  if (modal.type === "gabung-sku") {
    const s = modal.item;
    if (!bisa(session?.role, "sku.kelola_master")) {
      return (
        <ModalShell title="Tidak Diizinkan" onClose={close}>
          <p className="text-xs text-slate-400">Menggabungkan SKU butuh izin "Kelola Master Barang".</p>
        </ModalShell>
      );
    }
    return (
      <GabungSkuModal
        item={s}
        skuMaster={skuMaster}
        saving={saving}
        onClose={close}
        onConfirm={(benar) =>
          run(async () => {
            await jalankanGabungSku(s.sku, benar);
          }, `${s.sku} digabung ke ${benar}`)
        }
      />
    );
  }

  if (modal.type === "hapus-sku") {
    const s = modal.item;
    const jumlahBarang = (items || []).filter((i) => i.sku === s.sku).length;
    return (
      <ModalShell title="Hapus SKU" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            SKU <span className="font-mono">{s.sku}</span> akan dihapus permanen, beserta{" "}
            {jumlahBarang > 0 ? `${jumlahBarang} barang yang tercatat, ` : ""}
            penempatan raknya, dan riwayat stoknya. Tindakan ini tidak bisa dibatalkan.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                // Urutan hapus mengikuti relasi foreign key ke sku_master.sku:
                // items, stock_history, dan penempatan harus dibersihkan dulu
                // sebelum baris sku_master-nya sendiri bisa dihapus.
                await sb(`items?sku=eq.${encodeURIComponent(s.sku)}`, { method: "DELETE" });
                await sb(`stock_history?sku=eq.${encodeURIComponent(s.sku)}`, { method: "DELETE" });
                await sb(`penempatan?sku=eq.${encodeURIComponent(s.sku)}`, { method: "DELETE" });
                try {
                  await sb(`sku_master?id=eq.${s.id}`, { method: "DELETE" });
                } catch (e) {
                  // SKU-nya masih dipakai di tempat lain (mis. sudah pernah masuk
                  // pesanan grosir) — tidak bisa dihapus permanen tanpa merusak
                  // riwayat transaksi itu. Nonaktifkan saja supaya tidak muncul
                  // lagi di katalog, tapi datanya tetap ada buat riwayat.
                  if (e.pgCode === "23503") {
                    await sb(`sku_master?id=eq.${s.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ nonaktif: true }),
                    });
                    return "SKU masih dipakai di riwayat transaksi, jadi dinonaktifkan (bukan dihapus permanen)";
                  }
                  throw e;
                }
              }, "SKU dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "hapus-item") {
    const item = modal.item;
    const meta = STAGE_META[item.stage];
    // Stok baru masuk ke sku_master begitu tahap "sku" selesai (stage sudah lewat "sku").
    const stokSudahMasuk = !!item.sku && item.stage !== "sku";
    return (
      <ModalShell title="Hapus Barang" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Barang <span className="font-mono">{item.sku || `#${item.id.slice(0, 8)}`}</span> ({item.jumlah}x,
            tahap {meta?.label || item.stage}) akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.
            {stokSudahMasuk && (
              <div className="mt-1.5 text-red-200/90">
                Stok SKU ini sudah tercatat — stok akan otomatis dikurangi {item.jumlah}x dan dicatat di riwayat
                stok. Kalau ini barang terakhir untuk SKU <span className="font-mono">{item.sku}</span>, SKU-nya
                (di Master Barang), penempatan raknya, dan riwayat stoknya akan ikut dihapus otomatis supaya tidak
                ada data nyangkut.
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                if (stokSudahMasuk) {
                  const existing = skuMaster.find((s) => s.sku === item.sku);
                  if (existing) {
                    // Hapus dulu baris barangnya SEBELUM cek/hapus sku_master — selama baris
                    // barang ini masih ada, kolom items.sku masih mereferensikan sku_master.sku
                    // (foreign key), jadi sku_master tidak bisa dihapus lebih dulu.
                    await sb(`items?id=eq.${item.id}`, { method: "DELETE" });

                    // Cek apakah masih ada barang lain yang memakai SKU yang sama — kalau
                    // tidak ada, SKU ini "yatim" dan dibersihkan sekalian (SKU + penempatan
                    // rak + riwayat stok) supaya tidak ada data nyangkut di Master Barang / Stok /
                    // Rak walau barangnya sudah dihapus.
                    const barangLain = await sb(`items?select=id&sku=eq.${encodeURIComponent(item.sku)}`);
                    const skuMasihDipakai = (barangLain || []).length > 0;

                    if (skuMasihDipakai) {
                      // SKU masih dipakai barang lain — cukup catat pengurangan stoknya.
                      const stokBaru = Math.max(existing.stok - (item.jumlah || 0), 0);
                      await sb("stock_history", {
                        method: "POST",
                        body: JSON.stringify({
                          sku: item.sku,
                          type: "keluar",
                          qty_before: existing.stok,
                          qty_change: -(item.jumlah || 0),
                          qty_after: stokBaru,
                          note: "Barang dihapus dari sistem",
                        }),
                      });
                      await sb(`sku_master?id=eq.${existing.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({ stok: stokBaru }),
                      });
                    } else {
                      // Barang terakhir untuk SKU ini — SKU akan dihapus total, jadi tidak
                      // perlu dicatat ke riwayat stok (SKU-nya sendiri tidak akan tersisa).
                      // Barang sudah terhapus (langkah utama sudah sukses) — sisanya cuma
                      // beres-beres. Dibungkus try/catch supaya kalau ada kendala tak terduga
                      // di sini, tidak dilaporkan sebagai "gagal hapus barang" ke user.
                      try {
                        // stock_history & penempatan juga punya foreign key ke sku_master.sku,
                        // jadi keduanya harus dihapus dulu sebelum sku_master.
                        await sb(`stock_history?sku=eq.${encodeURIComponent(item.sku)}`, { method: "DELETE" });
                        await sb(`penempatan?sku=eq.${encodeURIComponent(item.sku)}`, { method: "DELETE" });
                        await sb(`sku_master?id=eq.${existing.id}`, { method: "DELETE" });
                      } catch (e) {
                        // Kalau gagalnya karena SKU masih dipakai di tempat lain (mis.
                        // riwayat pesanan grosir), nonaktifkan saja SKU-nya supaya tidak
                        // nyangkut sebagai SKU aktif tanpa barang.
                        if (e.pgCode === "23503") {
                          try {
                            await sb(`sku_master?id=eq.${existing.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ nonaktif: true }),
                            });
                          } catch (e2) {
                            console.error("Gagal menonaktifkan SKU yatim:", e2);
                          }
                        } else {
                          console.error("Gagal membersihkan SKU/penempatan yatim:", e);
                        }
                      }
                    }
                  } else {
                    await sb(`items?id=eq.${item.id}`, { method: "DELETE" });
                  }
                } else {
                  await sb(`items?id=eq.${item.id}`, { method: "DELETE" });
                }
              }, "Barang dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  // ------------------------------------------------------------------
  // Barang Datang — SATU LANGKAH: dicatat begitu barang fisik sudah di
  // tangan (tanggal, foto bon, supplier, jenis, per-model qty datang/qty
  // rusak+alasan/harga). Header transaksinya tetap disimpan di tabel
  // "pesanan_masuk" (nama tabel lama dipertahankan supaya tidak perlu
  // migrasi skema — cukup dipakai sebagai "riwayat barang datang"), tapi
  // TIDAK ADA lagi status menunggu/sebagian: begitu simpan, SEMUA jumlah
  // (qty datang + qty rusak) tiap model langsung jadi SATU baris "items"
  // (Barang Masuk, stage "sku") & masuk alur SKU seperti biasa — qty
  // rusaknya ikut terbawa di item itu sendiri (jumlah_rusak/alasan_rusak),
  // BELUM dipisah ke stok dulu karena SKU-nya belum ada. Begitu SKU dibuat
  // (lihat blok "buat-sku" di bawah), baru qty final (datang - rusak) yang
  // masuk stok/rak, dan qty rusaknya tercatat ke menu "Rusak".
  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  // PESAN BARANG — dicatat begitu order ke supplier DIBUAT (baru tahu toko
  // & harga kesepakatan). Disimpan sebagai pesanan_masuk "kosong"
  // (jumlah_pesan=0, jumlah_diterima=0, detail_model[0].datang=false) —
  // statusnya otomatis "Menunggu" (lihat statusPesananMasuk di lib/api).
  // Kode pakai prefix PSN- (beda dari BON- di alur langsung di bawah) supaya
  // gampang dibedakan riwayat mana yang lewat pra-order vs dicatat langsung.
  // ------------------------------------------------------------------
  if (modal.type === "pesan-barang") {
    // Dibuka dari tombol "Buat Pesan Barang" di pengajuan restock yang sudah
    // disetujui (menu sidebar "Persetujuan Restok") — modal.item berisi
    // { dariRestock: true, sku, catatanRestock }. Cari toko/supplier langganan
    // SKU ini dari riwayat barang datang terakhir (logika sama seperti di
    // "respon-pengajuan-restock" di bawah), supaya form-nya sudah terisi.
    const restock = modal.item?.dariRestock ? modal.item : null;
    let prefill = null;
    if (restock) {
      const itemTerbaru = (items || [])
        .filter((i) => i.sku === restock.sku && i.kode_pesanan)
        .sort((a, b) => new Date(b.tanggal || 0) - new Date(a.tanggal || 0))[0];
      const pesananTerkait = itemTerbaru
        ? (pesananMasuk || []).find((pm) => pm.kode_pesanan === itemTerbaru.kode_pesanan)
        : null;
      prefill = {
        dariRestock: true,
        sku: restock.sku,
        supplier: pesananTerkait?.supplier || "",
        catatan: [`Restock SKU ${restock.sku}`, restock.catatanRestock]
          .filter(Boolean)
          .join(" — "),
      };
    }
    return (
      <PesanBarangForm
        onClose={close}
        saving={saving}
        initial={prefill || undefined}
        suppliers={suppliers}
        onSubmit={({ tanggal, supplier, jenis, bonList, fotoList, kreditPakai }) =>
          run(async () => {
            await syncSupplierMaster(suppliers, supplier);
            // Kredit retur supplier yang dipakai memotong pembayaran: cek ulang saldo terbaru dulu.
            let sisaKredit = Math.max(Number(kreditPakai) || 0, 0);
            if (sisaKredit > 0) {
              const saldoTerbaru = await ambilSaldoKreditSupplier(supplier);
              if (sisaKredit > saldoTerbaru) {
                throw new Error(`Kredit retur ${supplier} tinggal ${fmtRp(saldoTerbaru)}, kurang dari yang dipakai`);
              }
            }
            let kreditTerpakaiTotal = 0;
            // Satu toko/supplier bisa sekaligus input beberapa bon (lihat
            // PesanBarangForm) — tiap bon jadi baris pesanan_masuk sendiri
            // dengan kode_pesanan PSN- sendiri-sendiri, tapi toko & tanggal
            // pesannya sama. Kode dibuat berurutan dalam satu loop (bukan
            // lewat nextKode(pesananMasuk, ...) tiap kali) karena state
            // pesananMasuk belum ke-refresh di tengah loop — kalau dipanggil
            // ulang tiap iterasi, semua bon bisa kebagian kode yang sama.
            let kodeTerakhir = nextKode(pesananMasuk, "kode_pesanan", "PSN-");
            const nomorAwal = parseInt(kodeTerakhir.slice("PSN-".length), 10);

            // Kategori & rekening pembayaran supplier SELALU tetap
            // (KATEGORI_PEMBAYARAN_SUPPLIER / REKENING_PEMBAYARAN_SUPPLIER)
            // — tidak ada pilihan lain di form "Buat Pesan Barang". Cari dulu
            // entri kategori_keluar/rekening yang labelnya sama persis (case-
            // insensitive) di master; kalau belum ada, baru dibuatkan sekali
            // di master_data — pola sama seperti KATEGORI_ONGKIR_BARANG_DATANG
            // di modal "toggle-konfirmasi-datang" di bawah.
            const cariAtauBuatMasterTetap = async (tipe, labelTetap) => {
              const daftar = master?.[tipe] || [];
              const ada = daftar.find((m) => (m.label || "").trim().toLowerCase() === labelTetap.toLowerCase());
              if (ada) return ada.kode;
              let kode = suggestKode(labelTetap);
              if (daftar.some((m) => m.kode === kode)) kode = `${kode}${daftar.length + 1}`;
              await sb("master_data", { method: "POST", body: JSON.stringify({ tipe, kode, label: labelTetap }) });
              return kode;
            };

            for (let i = 0; i < bonList.length; i++) {
              const { totalHarga, catatan } = bonList[i];
              const kodePesan = `PSN-${String(nomorAwal + i).padStart(4, "0")}`;
              // Bagian kredit retur untuk bon ini; sisanya baru uang yang benar-benar keluar.
              const kreditBon = Math.min(sisaKredit, totalHarga);
              sisaKredit -= kreditBon;
              kreditTerpakaiTotal += kreditBon;
              const bayarTunai = totalHarga - kreditBon;
              // Kategori & rekening pembayaran disiapkan SEBELUM pesanan disimpan, supaya kalau
              // gagal di sini tidak tersisa baris pesanan tanpa pencatatan keuangannya.
              let kategoriSupplier = null;
              let rekeningSupplier = null;
              if (bayarTunai > 0) {
                kategoriSupplier = await cariAtauBuatMasterTetap("kategori_keluar", KATEGORI_PEMBAYARAN_SUPPLIER);
                rekeningSupplier = await cariAtauBuatRekeningTetap(master, REKENING_PEMBAYARAN_SUPPLIER, suggestKode, "pembayaran_supplier");
              }
              // Bukti pembayaran (opsional) diunggah SEBELUM pesanan disimpan: kalau unggah gagal, belum ada baris
              // pesanan/keuangan yang tersimpan, jadi tidak ada data setengah jadi. Hanya untuk bon yang ada nominalnya.
              const buktiBayar = bayarTunai > 0 && fotoList?.length ? await unggahBuktiBanyak(fotoList, `pesan-${kodePesan}`) : [];
              const [pesananBaru] = await sb("pesanan_masuk", {
                method: "POST",
                body: JSON.stringify({
                  tanggal_pesan: tanggal,
                  supplier,
                  jenis,
                  // jumlah_pesan cuma placeholder (1) — DB tidak boleh 0 (check
                  // constraint), sedangkan qty aslinya memang belum ketahuan
                  // waktu pesan. Angka ini diganti dengan qty sebenarnya begitu
                  // "Konfirmasi Datang" disimpan (lihat handler di bawah).
                  // statusPesananMasuk tidak terpengaruh angka placeholder ini —
                  // status "Menunggu" ditentukan dari jumlah_diterima <= 0 saja.
                  jumlah_pesan: 1,
                  jumlah_diterima: 0,
                  dibatalkan: false,
                  catatan,
                  foto_bon_url: null,
                  kode_pesanan: kodePesan,
                  // harga_kesepakatan = TOTAL nilai kesepakatan bon ini (bukan
                  // per pcs — itu memang belum bisa dihitung karena qty/model
                  // per model belum ketahuan). Disimpan di kolom sendiri
                  // (bukan cuma di dalam detail_model) supaya tidak hilang
                  // begitu detail_model ditimpa isi sebenarnya waktu
                  // "Konfirmasi Datang" — dipakai untuk validasi selisih
                  // harga kesepakatan vs harga barang datang di form itu.
                  // Harga per pcs tiap model baru diisi nanti waktu
                  // "Konfirmasi Datang" (field "harga" di detail_model yang
                  // dipakai untuk nilaiModel/laporan tetap murni per pcs).
                  harga_kesepakatan: totalHarga || null,
                  detail_model: [
                    { nama: null, jumlah: 0, rusak: 0, alasan_rusak: null, harga: null, harga_total_pesan: totalHarga, datang: false },
                  ],
                }),
              });

              // Kredit retur yang dipakai dicatat dulu (terhubung ke pesanan lewat pesanan_id).
              // Gagal -> pesanan dibatalkan lagi supaya tidak setengah jadi.
              if (kreditBon > 0) {
                try {
                  await sb("supplier_kredit_pakai", {
                    method: "POST",
                    body: JSON.stringify({
                      tanggal, supplier, jumlah: kreditBon, pesanan_id: pesananBaru.id, kode_pesanan: kodePesan,
                      keterangan: `Dipakai di ${kodePesan}`, entitas: session?.entitas || null,
                    }),
                  });
                } catch (e) {
                  await sb(`pesanan_masuk?id=eq.${pesananBaru.id}`, { method: "DELETE" }).catch(() => {});
                  throw e;
                }
              }

              // Begitu bon dipesan (ada nominal kesepakatan), langsung catat
              // sebagai Pengeluaran di Keuangan — TIDAK menunggu barang
              // datang/dikonfirmasi, karena pembayaran ke supplier biasanya
              // sudah keluar duluan saat pesan. Yang dicatat cuma uang yang
              // benar-benar keluar (total dikurangi kredit retur yang dipakai).
              if (bayarTunai > 0) {
                let transaksiSupplier;
                try {
                  [transaksiSupplier] = await sb("keuangan_transaksi", {
                    method: "POST",
                    body: JSON.stringify({
                      tanggal,
                      ...(buktiBayar.length ? { bukti_urls: buktiBayar, bukti_url: buktiBayar[0] } : {}),
                      tipe: "keluar",
                      rekening: rekeningSupplier,
                      kategori: kategoriSupplier,
                      jumlah: bayarTunai,
                      keterangan: `Pesan Barang · ${kodePesan}${supplier ? ` — ${supplier}` : ""}${kreditBon > 0 ? ` (potong kredit retur ${fmtRp(kreditBon)})` : ""}`,
                    }),
                  });
                } catch (e) {
                  if (kreditBon > 0) await sb(`supplier_kredit_pakai?pesanan_id=eq.${pesananBaru.id}`, { method: "DELETE" }).catch(() => {});
                  await sb(`pesanan_masuk?id=eq.${pesananBaru.id}`, { method: "DELETE" }).catch(() => {});
                  throw e;
                }
                // Simpan id baris Keuangan ini di pesanan_masuk-nya
                // (`keuangan_transaksi_id`) supaya begitu No. Resi diisi
                // nanti di "Tandai Status Kedatangan", keterangannya bisa
                // ditimpa dari kode pesan (PSN-xxxx, belum berarti apa-apa
                // buat orang lain) jadi No. Resi yang sebenarnya — lihat
                // handler "toggle-konfirmasi-datang" di bawah.
                await sb(`pesanan_masuk?id=eq.${pesananBaru.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ keuangan_transaksi_id: transaksiSupplier.id }),
                });
              }
            }
            if (kreditTerpakaiTotal > 0) return `Pesanan dicatat — kredit retur ${fmtRp(kreditTerpakaiTotal)} dipakai, konfirmasi begitu barang datang`;
          }, bonList.length > 1 ? `${bonList.length} bon dicatat — konfirmasi tiap bon begitu barangnya datang` : "Pesanan dicatat — konfirmasi begitu barang datang")
        }
      />
    );
  }

  // KONFIRMASI DATANG — dibuka dari baris pesanan (status Menunggu/Sebagian
  // Datang/Draf) yang dibuat lewat "pesan-barang" di atas. PATCH baris
  // pesanan yang SAMA (bukan bikin baru) supaya kode/toko/riwayatnya tetap
  // nyambung dari pesan sampai barang di tangan. Sama seperti "Input Barang
  // Datang", sekarang bisa disimpan sebagai draf dulu (draft=true — cuma
  // PATCH rincian, BELUM bikin items/pesanan_penerimaan) atau langsung
  // difinalisasi (draft=false — lanjut ke alur SKU seperti biasa).
  if (modal.type === "konfirmasi-datang") {
    const p = modal.item;
    // rootId = id pesanan INDUK paling atas. `p` yang dibuka bisa jadi baris
    // induk (PSN-/BON- asli) ATAU salah satu invoice tambahannya sendiri
    // (p.induk_id sudah menunjuk ke induk) — kalau dari baris anak ini user
    // klik "Tambah Invoice" lagi, invoice barunya HARUS tetap nempel ke induk
    // paling atas (rootId), bukan ke p.id (anak yang sedang dibuka), supaya
    // tidak jadi "cucu" yang tidak ketemu di manapun saat ditampilkan (lihat
    // anakDari di BarangDatang.jsx yang cuma cari anak satu tingkat dari induk).
    const rootId = p.induk_id || p.id;
    return (
      <KonfirmasiDatangForm
        pesanan={p}
        pesananMasuk={pesananMasuk}
        onClose={close}
        saving={saving}
        suppliers={suppliers}
        master={master}
        onSubmit={async ({ draft, tanggal, noBox, noInvoice, hargaPembayaran, fotoBonFiles, existingFotoBonUrls, models, catatan, hargaKesepakatan, keteranganSelisih, bonTambahan, skipUtama, simpanSatu, tandaiSebagian, sisaQty, selesaikanUtama }) => {
          // skipUtama = bon utama (baris pesanan ini) sudah disimpan sendiri
          // sebelumnya, jadi tidak di-PATCH/dibuatkan item lagi — cuma bon
          // tambahan yang diproses. simpanSatu = tombol "Simpan Bon #N &
          // Lanjut ke Alur Barang" di form (satu bon saja, langsung final):
          // modal dibiarkan terbuka supaya bon lain masih bisa diisi/disimpan,
          // dan kode bon yang baru disimpan dikembalikan ke form.
          let kodeTersimpan = null;
          const jumlahBon = (skipUtama ? 0 : 1) + (bonTambahan ? bonTambahan.length : 0);
          // Total fisik bon utama (baik + rusak) — dipakai untuk menandai
          // pesanan "Selesai" begitu semua bon sudah masuk (lihat bawah).
          const totalKotorUtama = models.reduce((sum, m) => sum + (Number(m.jumlahDatang) || 0), 0);
          const ok = await run(async () => {
            await syncSupplierMaster(
              suppliers,
              p.supplier,
              models.map((m) => m.nama).concat((bonTambahan || []).flatMap((b) => b.models.map((m) => m.nama)))
            );

            if (!skipUtama) {
              const fotoBonUrlsBaru = [];
              for (const f of fotoBonFiles || []) {
                const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
                const path = `bon-${Date.now()}-${fotoBonUrlsBaru.length}.${ext}`;
                fotoBonUrlsBaru.push(await sbUploadFoto(f, path));
              }
              const fotoBonUrls = [...(existingFotoBonUrls || []), ...fotoBonUrlsBaru];
              const fotoBonUrl = fotoBonUrls[0] || null;

              // totalKotor = TOTAL fisik semua model (baik + rusak) — dipakai
              // buat jumlah_pesan & jumlah_diterima header di bawah (lihat
              // catatan panjang di situ soal kenapa rusak tidak dikurangi).
              const totalKotor = models.reduce((sum, m) => sum + (Number(m.jumlahDatang) || 0), 0);

              const patchPayload = {
                draft,
                catatan,
                no_box: noBox,
                no_invoice: noInvoice,
                // Catatan per invoice saja — sengaja TIDAK bikin baris
                // keuangan_transaksi (Keuangan cuma dicatat di "Pesan Barang").
                harga_pembayaran: hargaPembayaran,
                foto_bon_url: fotoBonUrl,
                foto_bon_urls: fotoBonUrls,
                // harga_kesepakatan dibawa apa adanya dari form (sudah dibaca
                // dari kolom ini waktu form dibuka) supaya tetap tersimpan di
                // kolomnya sendiri, tidak ikut hilang saat detail_model
                // ditimpa isi sebenarnya di bawah. keterangan_selisih dicatat
                // kalau total harga barang datang tidak sama dengan
                // kesepakatan (validasi wajib isi ada di form, hanya untuk
                // simpan final — draf tidak wajib).
                harga_kesepakatan: hargaKesepakatan,
                keterangan_selisih: keteranganSelisih,
                detail_model: models.map((m) => ({
                  nama: m.nama,
                  jumlah: Math.max(m.jumlahDatang - m.jumlahRusak, 0),
                  rusak: m.jumlahRusak,
                  alasan_rusak: m.alasanRusak,
                  harga: m.harga,
                  datang: true,
                })),
              };
              // jumlah_pesan/jumlah_diterima cuma diganti ke qty sebenarnya
              // begitu difinalisasi — selama masih draf, dibiarkan seperti
              // placeholder awal (DB tidak boleh 0 lewat check constraint).
              // jumlah_diterima SENGAJA disamakan dengan totalKotor (baik +
              // rusak) — BUKAN dikurangi rusak dulu seperti sebelumnya — sama
              // seperti pola di "Input Barang Datang" (BarangDatangForm) di
              // bawah. Barang rusak tetap dianggap "sudah diterima" secara
              // fisik (sudah dibayar ke supplier, cuma tidak masuk stok),
              // jadi tidak boleh bikin status jadi "Sebagian Datang" padahal
              // semua model sudah dikonfirmasi lengkap. Qty baik-saja (dikurangi
              // rusak) tetap dipakai apa adanya per model lewat `detail_model`
              // di atas & buat baris "items"/stok di bawah — cuma tidak lagi
              // dipakai untuk header jumlah_diterima ini.
              if (!draft) {
                // tandaiSebagian: bon utama disimpan duluan padahal masih ada
                // bon lain yang belum masuk -> jumlah_pesan dilebihkan supaya
                // status pesanan "Sebagian Datang", bukan "Selesai". Nanti
                // disamakan lagi lewat selesaikanUtama di bawah.
                patchPayload.jumlah_pesan =
                  Math.max(totalKotor, 1) + (tandaiSebagian ? Math.max(Number(sisaQty) || 0, 1) : 0);
                patchPayload.jumlah_diterima = totalKotor;
              }

              await sb(`pesanan_masuk?id=eq.${p.id}`, {
                method: "PATCH",
                body: JSON.stringify(patchPayload),
              });

              // Draf BELUM masuk Alur Barang/stok — "items" & "pesanan_penerimaan"
              // baru dibuat begitu disimpan sebagai FINAL, sama seperti "Input
              // Barang Datang".
              if (!draft) {
                for (const m of models) {
                  const totalQtyModel = m.jumlahDatang;
                  if (totalQtyModel <= 0) continue;
                  const [itemBaru] = await sb("items", {
                    method: "POST",
                    body: JSON.stringify({
                      tanggal,
                      gudang: p.jenis,
                      jumlah: totalQtyModel,
                      jumlah_rusak: m.jumlahRusak || 0,
                      alasan_rusak: m.alasanRusak || null,
                      harga: m.harga || null,
                      stage: "sku",
                      kode_pesanan: p.kode_pesanan,
                      // Nama model yang diketik di Barang Datang sebenarnya barcode/kode
                      // dari supplier — dibawa terus di sini supaya nanti ikut disalin
                      // ke sku_master.barcode_supplier saat SKU dibuat (lihat "buat-sku").
                      barcode_supplier: m.nama || null,
                    }),
                  });
                  await sb("pesanan_penerimaan", {
                    method: "POST",
                    body: JSON.stringify({
                      pesanan_id: p.id,
                      tanggal,
                      jumlah: totalQtyModel,
                      item_id: itemBaru?.id || null,
                      foto_bon_url: fotoBonUrl,
                      foto_bon_urls: fotoBonUrls,
                    }),
                  });
                }
              }
              kodeTersimpan = p.kode_pesanan || null;
            }

            // BON TAMBAHAN (opsional) — kalau barang untuk pesanan PSN ini
            // ternyata dibarengi lebih dari satu bon fisik (lihat "Tambah
            // Bon" di KonfirmasiDatangForm), tiap bon tambahan jadi baris
            // pesanan_masuk BARU sendiri (bukan nimpa/nambah ke baris p.id
            // di atas) dengan kode BON- otomatis — sama seperti pola bon di
            // "Input Barang Datang" (handler "barang-datang" di bawah).
            // Bon-bon ini tidak punya harga_kesepakatan sendiri karena
            // memang bukan bagian dari pesanan yang di-PO-kan.
            if (bonTambahan && bonTambahan.length > 0) {
              const kodeAwal = nextKode(pesananMasuk, "kode_pesanan", "BON-");
              let nomorAwal = parseInt(kodeAwal.slice("BON-".length), 10);
              // Simpan per bon bikin form ini bisa menyimpan berkali-kali
              // tanpa ditutup — ambil juga nomor BON- terakhir langsung dari
              // database supaya kode tidak pernah bentrok, sekalipun state
              // pesananMasuk belum sempat ke-refresh.
              try {
                const terakhir = await sb("pesanan_masuk?select=kode_pesanan&kode_pesanan=like.BON-*&order=kode_pesanan.desc&limit=1");
                const nomorDb = parseInt(String(terakhir?.[0]?.kode_pesanan || "").slice("BON-".length), 10);
                if (!isNaN(nomorDb) && nomorDb + 1 > nomorAwal) nomorAwal = nomorDb + 1;
              } catch (e) {
                console.error("Gagal cek nomor BON terakhir dari database:", e);
              }
              for (let i = 0; i < bonTambahan.length; i++) {
                const { noBox: noBoxBon, noInvoice: noInvoiceBon, hargaPembayaran: hargaPembayaranBon, fotoBonFiles: fotoFilesBon, existingFotoBonUrls: fotoUrlsLamaBon, models: modelsBon, catatan: catatanBon, existingId: existingIdBon } = bonTambahan[i];

                const fotoBonUrlsBaruBon = [];
                for (const f of fotoFilesBon || []) {
                  const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
                  const path = `bon-${Date.now()}-tambahan-${i}-${fotoBonUrlsBaruBon.length}.${ext}`;
                  fotoBonUrlsBaruBon.push(await sbUploadFoto(f, path));
                }
                const fotoBonUrlsBon = [...(fotoUrlsLamaBon || []), ...fotoBonUrlsBaruBon];
                const fotoBonUrlBon = fotoBonUrlsBon[0] || null;
                const totalKotorBon = modelsBon.reduce((sum, m) => sum + (Number(m.jumlahDatang) || 0), 0);
                const detailModelBon = modelsBon.map((m) => ({
                  nama: m.nama,
                  jumlah: Math.max(m.jumlahDatang - m.jumlahRusak, 0),
                  rusak: m.jumlahRusak,
                  alasan_rusak: m.alasanRusak,
                  harga: m.harga,
                  datang: true,
                }));

                let pesananBon;
                if (existingIdBon) {
                  // Bon ini di-RESUME dari baris pesanan_masuk anak yang
                  // sudah ada (dipilih ulang lewat "Ganti box" waktu masih
                  // draf/belum final — lihat bonBelumFinalByBox &
                  // bonTambahanBaru(n, existing) di forms.jsx). PATCH baris
                  // yang SAMA supaya tidak bikin kode BON- baru & data lama
                  // tidak dobel/hilang.
                  [pesananBon] = await sb(`pesanan_masuk?id=eq.${existingIdBon}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      tanggal_pesan: tanggal,
                      jumlah_pesan: Math.max(totalKotorBon, 1),
                      jumlah_diterima: totalKotorBon,
                      dibatalkan: false,
                      draft,
                      catatan: catatanBon,
                      no_box: noBoxBon,
                      no_invoice: noInvoiceBon,
                      harga_pembayaran: hargaPembayaranBon,
                      foto_bon_url: fotoBonUrlBon,
                      foto_bon_urls: fotoBonUrlsBon,
                      detail_model: detailModelBon,
                    }),
                  });
                } else {
                  const kodeBonBaru = `BON-${String(nomorAwal + i).padStart(4, "0")}`;
                  [pesananBon] = await sb("pesanan_masuk", {
                    method: "POST",
                    body: JSON.stringify({
                      tanggal_pesan: tanggal,
                      supplier: p.supplier,
                      jenis: p.jenis,
                      jumlah_pesan: Math.max(totalKotorBon, 1),
                      jumlah_diterima: totalKotorBon,
                      dibatalkan: false,
                      draft,
                      catatan: catatanBon,
                      no_box: noBoxBon,
                      no_invoice: noInvoiceBon,
                      harga_pembayaran: hargaPembayaranBon,
                      // induk_id nunjuk balik ke pesanan PSN-xxxx yang bon
                      // tambahan ini dibuat dari — dipakai rincianBongkarBox
                      // (lib/api.js) buat menjumlah box mana saja yang sudah
                      // dibongkar untuk SATU pesanan yang sama, walau bon-nya
                      // kepecah jadi beberapa baris pesanan_masuk. SENGAJA pakai
                      // rootId (bukan p.id) — kalau form ini dibuka dari baris
                      // invoice tambahan (p sendiri sudah anak), invoice baru
                      // harus tetap nempel ke induk paling atas, bukan ke p.
                      induk_id: rootId,
                      foto_bon_url: fotoBonUrlBon,
                      foto_bon_urls: fotoBonUrlsBon,
                      kode_pesanan: kodeBonBaru,
                      detail_model: detailModelBon,
                    }),
                  });
                }

                kodeTersimpan = pesananBon?.kode_pesanan || kodeTersimpan;

                if (!draft) {
                  for (const m of modelsBon) {
                    const totalQtyModelBon = m.jumlahDatang;
                    if (totalQtyModelBon <= 0) continue;
                    const [itemBaruBon] = await sb("items", {
                      method: "POST",
                      body: JSON.stringify({
                        tanggal,
                        gudang: p.jenis,
                        jumlah: totalQtyModelBon,
                        jumlah_rusak: m.jumlahRusak || 0,
                        alasan_rusak: m.alasanRusak || null,
                        harga: m.harga || null,
                        stage: "sku",
                        kode_pesanan: pesananBon?.kode_pesanan,
                        barcode_supplier: m.nama || null,
                      }),
                    });
                    await sb("pesanan_penerimaan", {
                      method: "POST",
                      body: JSON.stringify({
                        pesanan_id: pesananBon?.id || null,
                        tanggal,
                        jumlah: totalQtyModelBon,
                        item_id: itemBaruBon?.id || null,
                        foto_bon_url: fotoBonUrlBon,
                        foto_bon_urls: fotoBonUrlsBon,
                      }),
                    });
                  }
                }
              }
            }
            // Semua bon sudah masuk (atau user menandai selesai) -> pesanan yang
            // tadinya "Sebagian Datang" (lihat tandaiSebagian di atas) dilengkapi
            // jadi "Selesai": jumlah_pesan disamakan dengan jumlah_diterima.
            if (selesaikanUtama && !draft) {
              await sb(`pesanan_masuk?id=eq.${p.id}`, {
                method: "PATCH",
                body: JSON.stringify({
                  jumlah_pesan: Math.max(totalKotorUtama, 1),
                  jumlah_diterima: totalKotorUtama,
                }),
              });
            }

            if (simpanSatu) return `Bon ${kodeTersimpan || ""} dikonfirmasi — lanjut ke alur SKU`;
          }, draft
            ? (jumlahBon > 1 ? `Rincian barang datang (${jumlahBon} bon) disimpan sebagai draf` : "Rincian barang datang disimpan sebagai draf")
            : (jumlahBon > 1 ? `${jumlahBon} bon dikonfirmasi — lanjut ke alur SKU` : "Barang datang dikonfirmasi — lanjut ke alur SKU"),
          { keepOpen: !!simpanSatu }
          );
          return ok ? kodeTersimpan : null;
        }}
      />
    );
  }

  // EDIT RIWAYAT BARANG DATANG — perbaikan info yang aman diubah belakangan
  // (tanggal, supplier, jenis, catatan, foto bon, nama/harga-pcs/alasan
  // rusak per model). Qty SENGAJA tidak ikut di-PATCH di sini — lihat
  // penjelasan lengkap di komentar EditBarangDatangForm (components/forms.jsx)
  // kenapa qty tidak aman diubah lewat form ini.
  if (modal.type === "edit-barang-datang") {
    const p = modal.item;
    return (
      <EditBarangDatangForm
        pesanan={p}
        onClose={close}
        saving={saving}
        suppliers={suppliers}
        onSubmit={({ tanggal, fotoBon, supplier, jenis, models, catatan, resi, jumlahBox, ongkir }) =>
          run(async () => {
            await syncSupplierMaster(suppliers, supplier, models.map((m) => m.nama));
            let fotoBonUrl = p.foto_bon_url || null;
            if (fotoBon) {
              const ext = (fotoBon.name.split(".").pop() || "jpg").toLowerCase();
              const path = `bon-${Date.now()}.${ext}`;
              fotoBonUrl = await sbUploadFoto(fotoBon, path);
            }
            await sb(`pesanan_masuk?id=eq.${p.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                tanggal_pesan: tanggal,
                supplier,
                jenis,
                catatan,
                // Invoice tambahan (BON-) tidak menyimpan resi/jumlah_box —
                // itu milik pesanan induk. Jangan ditimpa/diisi dari sini.
                ...(p.induk_id ? {} : { resi, jumlah_box: jumlahBox }),
                foto_bon_url: fotoBonUrl,
                detail_model: models,
              }),
            });

            // SINKRON TANGGAL ke KEUANGAN. Baris Pengeluaran "Pesan Barang ·
            // ..." di keuangan_transaksi dibuat SEKALI waktu pesan dicatat
            // (tanggalnya disalin dari tanggal pesan saat itu) dan ditautkan
            // lewat pesanan_masuk.keuangan_transaksi_id. Tanpa sinkron ini,
            // tanggal pesanan yang diedit di sini tidak ikut berubah di
            // Keuangan. Tanggal pesanan = sumber kebenaran, jadi selalu
            // disamakan (cukup simpan ulang untuk membetulkan data lama yang
            // sudah telanjur beda). Invoice tambahan (BON-) tidak punya baris
            // Keuangan sendiri (keuangan_transaksi_id kosong), jadi dilewati.
            // Ongkir sengaja TIDAK disentuh: dicatat di tanggal DATANG.
            let keuanganDisinkron = false;
            let keuanganDitolak = false;
            if (p.keuangan_transaksi_id) {
              const rowKeuangan = (keuanganTransaksi || []).find((k) => k.id === p.keuangan_transaksi_id);
              if (!rowKeuangan || String(rowKeuangan.tanggal || "").slice(0, 10) !== tanggal) {
                const hasilKeuangan = await sb(`keuangan_transaksi?id=eq.${p.keuangan_transaksi_id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ tanggal }),
                });
                if (Array.isArray(hasilKeuangan) && hasilKeuangan.length === 0) {
                  // PATCH "berhasil" tapi 0 baris berubah (biasanya diblokir RLS/izin)
                  keuanganDitolak = true;
                } else {
                  keuanganDisinkron = true;
                }
              }
            }

            // ONGKIR — bisa diisi/diubah/dikosongkan dari form Edit ini (untuk
            // pesanan yang sudah ditandai datang, form "Tandai Status
            // Kedatangan" tidak muncul lagi). Dicatat sebagai Pengeluaran
            // terpisah di Keuangan (kategori & rekening tetap, pola sama
            // dengan "Tandai Status Kedatangan"), ditautkan lewat
            // keuangan_ongkir_id supaya diperbarui — bukan dibuat ganda.
            let ongkirPesan = "";
            const ongkirLama = Number(p.ongkir_jumlah) || 0;
            if (ongkir !== undefined && !p.induk_id && ongkir !== ongkirLama) {
              // Cek dulu kolomnya ada di database SEBELUM menyentuh Keuangan,
              // supaya tidak tercipta baris Keuangan yatim kalau migrasi
              // (kolom ongkir_jumlah / keuangan_ongkir_id) belum dijalankan.
              try {
                await sb(`pesanan_masuk?select=ongkir_jumlah,keuangan_ongkir_id&id=eq.${p.id}`);
              } catch (e) {
                throw new Error(
                  "Kolom ongkir belum ada di database (ongkir_jumlah / keuangan_ongkir_id). Jalankan migrasi SQL dulu di Supabase."
                );
              }
              if (ongkir > 0) {
                const cariAtauBuatMasterTetap = async (tipe, labelTetap) => {
                  const daftar = master?.[tipe] || [];
                  const ada = daftar.find((m) => (m.label || "").trim().toLowerCase() === labelTetap.toLowerCase());
                  if (ada) return ada.kode;
                  let kode = suggestKode(labelTetap);
                  if (daftar.some((m) => m.kode === kode)) kode = `${kode}${daftar.length + 1}`;
                  await sb("master_data", { method: "POST", body: JSON.stringify({ tipe, kode, label: labelTetap }) });
                  return kode;
                };
                const kategoriOngkir = await cariAtauBuatMasterTetap("kategori_keluar", KATEGORI_ONGKIR_BARANG_DATANG);
                const rekeningOngkir = await cariAtauBuatRekeningTetap(master, REKENING_ONGKIR_BARANG_DATANG, suggestKode, "ongkir_barang_datang");
                const hariIni = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
                const resiOngkir = (resi !== undefined ? resi : p.resi) || p.kode_pesanan || "";
                const bodyOngkir = {
                  // Tanggal ongkir = tanggal DATANG barang (fallback hari ini).
                  tanggal: String(p.tanggal_datang || "").slice(0, 10) || hariIni,
                  tipe: "keluar",
                  rekening: rekeningOngkir,
                  kategori: kategoriOngkir,
                  jumlah: ongkir,
                  keterangan: `Ongkir · ${resiOngkir}${supplier ? ` — ${supplier}` : ""}`.trim(),
                };
                let barisOngkir = null;
                if (p.keuangan_ongkir_id) {
                  const hasil = await sb(`keuangan_transaksi?id=eq.${p.keuangan_ongkir_id}`, {
                    method: "PATCH",
                    body: JSON.stringify(bodyOngkir),
                  });
                  if (Array.isArray(hasil) && hasil.length > 0) barisOngkir = hasil[0];
                }
                if (!barisOngkir) {
                  const hasil = await sb("keuangan_transaksi", { method: "POST", body: JSON.stringify(bodyOngkir) });
                  barisOngkir = Array.isArray(hasil) ? hasil[0] : hasil;
                }
                await sb(`pesanan_masuk?id=eq.${p.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ ongkir_jumlah: ongkir, keuangan_ongkir_id: barisOngkir?.id || null }),
                });
                ongkirPesan = " — ongkir dicatat";
              } else {
                // Dikosongkan → hapus catatan ongkirnya di Keuangan juga.
                if (p.keuangan_ongkir_id) {
                  await sb(`keuangan_transaksi?id=eq.${p.keuangan_ongkir_id}`, { method: "DELETE" });
                }
                await sb(`pesanan_masuk?id=eq.${p.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ ongkir_jumlah: null, keuangan_ongkir_id: null }),
                });
                ongkirPesan = " — ongkir dihapus";
              }
            }

            // SINKRON PERUBAHAN MODEL ke Alur Barang. Nama, harga/pcs, dan
            // alasan rusak di riwayat (detail_model) disalin ke baris
            // items SEKALI saat Konfirmasi Datang disimpan (barcode_supplier,
            // harga, alasan_rusak) — jadi kalau diedit di sini, baris items-nya
            // harus ikut di-PATCH. items tidak menyimpan "model ke-berapa",
            // jadi dicocokkan lewat pesanan_penerimaan (pesanan -> item_id)
            // + nama LAMA + qty (datang+rusak).
            // Urutan pencocokan: (1) nama lama + qty persis; (2) kalau belum
            // ketemu tepat 1, nama lama saja (qty bisa sudah berubah karena
            // sebagian dipecah/dikurangi). HANYA update kalau cocoknya tepat
            // 1 baris DAN barangnya masih di tahap "sku" (belum jadi SKU).
            // Selain itu dilewati — sku_master TIDAK disentuh.
            const norm = (s) => String(s ?? "").trim().toLowerCase();
            const detailLama = Array.isArray(p.detail_model) ? p.detail_model : [];
            const angkaHarga = (v) => Number(v) || 0;
            const perubahan = models
              .map((baru, idx) => ({ lama: detailLama[idx], baru }))
              .filter(({ lama, baru }) => lama && lama.datang !== false)
              .map(({ lama, baru }) => {
                const patchItem = {};
                if (norm(lama.nama) !== norm(baru.nama)) {
                  patchItem.barcode_supplier = String(baru.nama ?? "").trim() || null;
                }
                if (angkaHarga(lama.harga) !== angkaHarga(baru.harga)) {
                  patchItem.harga = angkaHarga(baru.harga) || null;
                }
                if (norm(lama.alasan_rusak) !== norm(baru.alasan_rusak)) {
                  patchItem.alasan_rusak = String(baru.alasan_rusak ?? "").trim() || null;
                }
                return { lama, patchItem };
              })
              .filter(({ patchItem }) => Object.keys(patchItem).length > 0);
            let itemDisinkron = 0;
            const alasanDilewati = [];
            const itemTerpakai = new Set();
            if (perubahan.length > 0) {
              try {
                const penerimaan = (await sb(`pesanan_penerimaan?select=item_id&pesanan_id=eq.${p.id}`)) || [];
                const itemIds = [...new Set(penerimaan.map((r) => r.item_id).filter(Boolean))];
                const itemRows = itemIds.length > 0
                  ? (await sb(`items?select=id,jumlah,barcode_supplier,stage&id=in.(${itemIds.join(",")})`)) || []
                  : [];
                for (const { lama, patchItem } of perubahan) {
                  const qtyModel = (Number(lama.jumlah) || 0) + (Number(lama.rusak) || 0);
                  if (qtyModel <= 0) continue; // model ini tidak pernah jadi item
                  const bebas = itemRows.filter(
                    (i) => !itemTerpakai.has(i.id) && norm(i.barcode_supplier) === norm(lama.nama)
                  );
                  let kandidat = bebas.filter((i) => Number(i.jumlah) === qtyModel);
                  if (kandidat.length !== 1) kandidat = bebas.length === 1 ? bebas : kandidat;
                  if (kandidat.length === 0) {
                    alasanDilewati.push(`"${lama.nama || "tanpa nama"}": barang tidak ditemukan di Alur Barang`);
                    continue;
                  }
                  if (kandidat.length > 1) {
                    alasanDilewati.push(`"${lama.nama || "tanpa nama"}": ada lebih dari 1 barang yang mirip`);
                    continue;
                  }
                  if (kandidat[0].stage !== "sku") {
                    alasanDilewati.push(`"${lama.nama || "tanpa nama"}": sudah lewat tahap SKU`);
                    continue;
                  }
                  const hasil = await sb(`items?id=eq.${kandidat[0].id}`, {
                    method: "PATCH",
                    body: JSON.stringify(patchItem),
                  });
                  if (Array.isArray(hasil) && hasil.length === 0) {
                    // PATCH "berhasil" tapi 0 baris berubah (biasanya diblokir RLS/izin)
                    alasanDilewati.push(`"${lama.nama || "tanpa nama"}": ditolak database (cek izin/RLS tabel items)`);
                    continue;
                  }
                  itemTerpakai.add(kandidat[0].id); // jangan dicocokkan lagi oleh model lain
                  itemDisinkron++;
                }
              } catch (e) {
                console.error("Gagal sinkron model ke Alur Barang:", e);
                alasanDilewati.push(`error: ${e.message || e}`);
              }
            }
            if (itemDisinkron > 0 || alasanDilewati.length > 0 || keuanganDisinkron || keuanganDitolak || ongkirPesan) {
              return (
                "Riwayat barang datang diperbarui" +
                ongkirPesan +
                (keuanganDisinkron ? " — tanggal di Keuangan ikut diperbarui" : "") +
                (keuanganDitolak ? " — TAPI tanggal di Keuangan gagal diubah (ditolak database, cek izin tabel keuangan_transaksi)" : "") +
                (itemDisinkron > 0 ? ` — ${itemDisinkron} model di Alur Barang ikut diperbarui` : "") +
                (alasanDilewati.length > 0
                  ? `; tidak diubah di Alur Barang → ${alasanDilewati.join("; ")}`
                  : "")
              );
            }
          }, "Riwayat barang datang diperbarui")
        }
      />
    );
  }

  // INPUT BARANG DATANG — sekarang bisa disimpan dua cara:
  // - "Simpan sebagai Draf" (draft=true): header transaksi disimpan supaya
  //   progresnya tidak hilang, TAPI belum bikin "items"/"pesanan_penerimaan"
  //   sama sekali — jadi belum masuk Alur Barang/stok. Draf ini muncul di
  //   daftar dengan status "Draf" dan dilanjutkan lewat modal ini lagi
  //   (modal.item terisi baris drafnya) sampai akhirnya difinalisasi.
  // - "Simpan & Lanjut ke Alur Barang" (draft=false): perilaku LAMA — begitu
  //   simpan, tiap model langsung jadi baris "items" (stage "sku") & lanjut
  //   alur SKU. Ini juga jalan yang dipakai waktu draf akhirnya difinalisasi.
  // modal.item (opsional) = baris draf yang sedang dilanjutkan — kalau ada,
  // header transaksi di-PATCH ke baris yang SAMA (bukan bikin baris baru),
  // supaya kode bonnya tetap satu dari draf sampai final.
  // Hapus satu baris Riwayat Barang Datang — SEKARANG cascade: barang yang
  // sudah tercatat lewat transaksi ini (via pesanan_penerimaan -> items),
  // beserta SKU/penempatan rak/riwayat stok yang jadi yatim karenanya, ikut
  // dihapus juga. Dipakai supaya tidak ada data barang yang "nyangkut" waktu
  // riwayat pesanannya sendiri sudah dihapus.
  if (modal.type === "hapus-pesanan-masuk") {
    const p = modal.item;
    const jumlahModel = detailModelPesanan(p).length;
    // Invoice tambahan ("Tambah Invoice" di Konfirmasi Datang) tersimpan
    // sebagai baris pesanan_masuk TERPISAH dengan induk_id menunjuk balik ke
    // p.id (lihat handler "konfirmasi-datang" di atas). Kalau baris-baris
    // anak ini masih ada saat p dihapus, DELETE ke pesanan_masuk akan
    // ditolak database (masih direferensikan lewat induk_id) — makanya
    // sebelumnya tombol "Hapus" terlihat seperti tidak berfungsi. Di sini
    // anak-anaknya dikumpulkan dulu supaya ikut dibersihkan & dihapus lebih
    // dulu daripada induknya (lihat urutan di tombol "Ya, Hapus" di bawah).
    const anakPesanan = (pesananMasuk || []).filter((row) => row.induk_id === p.id);
    // Baris Pengeluaran "Pesan Barang · ..." di Keuangan yang tertaut ke
    // pesanan ini (lewat keuangan_transaksi_id, dibuat waktu pesan dicatat)
    // — ikut dihapus supaya tidak nyangkut di Keuangan setelah pesanannya
    // hilang. Invoice tambahan (anak) biasanya tidak punya baris sendiri.
    const idKeuanganTerkait = [p, ...anakPesanan]
      .flatMap((row) => [row.keuangan_transaksi_id, row.keuangan_ongkir_id])
      .filter(Boolean);
    const rowKeuanganTerkait = idKeuanganTerkait
      .map((id) => (keuanganTransaksi || []).find((k) => k.id === id))
      .filter(Boolean);
    const nominalKeuanganTerkait = rowKeuanganTerkait.reduce((a, k) => a + (Number(k.jumlah) || 0), 0);
    return (
      <ModalShell title="Hapus Riwayat Barang Datang" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Riwayat barang datang {p.supplier ? <span className="font-medium">{p.supplier}</span> : "ini"} (
            {jumlahModel} model / {p.jumlah_pesan}x) akan dihapus permanen dan hilang dari daftar.
            <div className="mt-1.5 text-red-200/90">
              Semua barang yang tercatat dari transaksi ini (Barang Masuk, SKU, penempatan rak,
              riwayat stok) ikut dihapus. Tindakan ini tidak bisa dibatalkan.
            </div>
            {idKeuanganTerkait.length > 0 && (
              <div className="mt-1.5 text-red-200/90">
                Pengeluaran pesanan ini di Keuangan
                {p.keuangan_ongkir_id ? " (termasuk ongkir)" : ""}
                {rowKeuanganTerkait.length === idKeuanganTerkait.length && nominalKeuanganTerkait > 0
                  ? ` — total ${fmtRp(nominalKeuanganTerkait)}`
                  : ""}{" "}
                ikut dihapus.
              </div>
            )}
            {anakPesanan.length > 0 && (
              <div className="mt-1.5 text-red-200/90">
                Pesanan ini punya {anakPesanan.length} invoice tambahan ({anakPesanan.map((a) => a.kode_pesanan || a.no_invoice || "—").join(", ")}) — ikut dihapus semua.
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                // Bersihkan & hapus SATU baris pesanan_masuk (barang-barang,
                // SKU/rak/riwayat stok yatim, lalu pesanan_penerimaan & baris
                // pesanan_masuk itu sendiri). Dipakai untuk pesanan induk
                // MAUPUN tiap invoice tambahannya — logikanya identik per
                // baris, cuma id-nya beda.
                let keuanganDihapus = 0;
                let keuanganGagal = 0;
                const hapusSatuPesanan = async (pesananId, keuanganIds) => {
                  // 1) Ambil semua barang (items) yang lahir dari transaksi
                  //    pesanan ini lewat pesanan_penerimaan.
                  const penerimaanList =
                    (await sb(`pesanan_penerimaan?select=item_id&pesanan_id=eq.${pesananId}`)) || [];
                  const itemIds = [...new Set(penerimaanList.map((r) => r.item_id).filter(Boolean))];

                  // 2) Untuk tiap barang, hapus (dan bersihkan SKU/rak/riwayat
                  //    stok yang jadi yatim) — logikanya sama seperti "Hapus
                  //    Barang" satu-satu di menu SKU/Barang Masuk.
                  for (const itemId of itemIds) {
                    const item = (items || []).find((i) => i.id === itemId);
                    const stokSudahMasuk = !!item?.sku && item.stage !== "sku";

                    // Catatan "Rusak" (barang_rusak) ikut lahir dari item ini
                    // (lihat modal "buat-sku") lewat kolom item_id — dihapus
                    // DULU, SEBELUM baris items-nya sendiri dihapus di bawah,
                    // supaya (a) tidak ada FK constraint yang menahan DELETE
                    // items gara-gara masih direferensikan barang_rusak, dan
                    // (b) tidak ada catatan rusak yang "nyangkut" di menu Rusak
                    // setelah riwayat pesanannya sendiri dihapus.
                    await sb(`barang_rusak?item_id=eq.${itemId}`, { method: "DELETE" });

                    if (item && stokSudahMasuk) {
                      const existing = (skuMaster || []).find((s) => s.sku === item.sku);
                      await sb(`items?id=eq.${itemId}`, { method: "DELETE" });

                      if (existing) {
                        const barangLain =
                          (await sb(`items?select=id&sku=eq.${encodeURIComponent(item.sku)}`)) || [];
                        const skuMasihDipakai = barangLain.length > 0;

                        if (skuMasihDipakai) {
                          const stokBaru = Math.max(existing.stok - (item.jumlah || 0), 0);
                          await sb("stock_history", {
                            method: "POST",
                            body: JSON.stringify({
                              sku: item.sku,
                              type: "keluar",
                              qty_before: existing.stok,
                              qty_change: -(item.jumlah || 0),
                              qty_after: stokBaru,
                              note: "Riwayat pesanan dihapus",
                            }),
                          });
                          await sb(`sku_master?id=eq.${existing.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ stok: stokBaru }),
                          });
                        } else {
                          try {
                            await sb(`stock_history?sku=eq.${encodeURIComponent(item.sku)}`, { method: "DELETE" });
                            await sb(`penempatan?sku=eq.${encodeURIComponent(item.sku)}`, { method: "DELETE" });
                            await sb(`sku_master?id=eq.${existing.id}`, { method: "DELETE" });
                          } catch (e) {
                            if (e.pgCode === "23503") {
                              try {
                                await sb(`sku_master?id=eq.${existing.id}`, {
                                  method: "PATCH",
                                  body: JSON.stringify({ nonaktif: true }),
                                });
                              } catch (e2) {
                                console.error("Gagal menonaktifkan SKU yatim:", e2);
                              }
                            } else {
                              console.error("Gagal membersihkan SKU/penempatan yatim:", e);
                            }
                          }
                        }
                      }
                    } else {
                      // Barang belum sampai tahap SKU (masih di tahap "sku"/
                      // proses awal) — belum pernah masuk stok, jadi cukup
                      // hapus baris items-nya saja.
                      await sb(`items?id=eq.${itemId}`, { method: "DELETE" });
                    }
                  }

                  // 3) Baru hapus riwayat penerimaan & baris pesanan ini.
                  // Kredit retur supplier yang dipakai pesanan ini dikembalikan ke saldo (baris pemakaiannya dihapus).
                  await sb(`supplier_kredit_pakai?pesanan_id=eq.${pesananId}`, { method: "DELETE" }).catch(() => {});
                  await sb(`pesanan_penerimaan?pesanan_id=eq.${pesananId}`, { method: "DELETE" });
                  await sb(`pesanan_masuk?id=eq.${pesananId}`, { method: "DELETE" });

                  // 4) Terakhir, hapus baris Pengeluaran-nya di Keuangan.
                  //    Harus SETELAH pesanan_masuk terhapus: kolom
                  //    pesanan_masuk.keuangan_transaksi_id menunjuk ke baris
                  //    ini (foreign key), jadi kalau dihapus duluan bisa
                  //    ditolak database. Gagal di sini tidak membatalkan
                  //    penghapusan pesanan — cuma dilaporkan di pesan akhir.
                  for (const keuanganId of (keuanganIds || []).filter(Boolean)) {
                    try {
                      const hasil = await sb(`keuangan_transaksi?id=eq.${keuanganId}`, { method: "DELETE" });
                      if (Array.isArray(hasil) && hasil.length === 0) keuanganGagal += 1;
                      else keuanganDihapus += 1;
                    } catch (e) {
                      console.error("Gagal menghapus baris Keuangan pesanan:", e);
                      keuanganGagal += 1;
                    }
                  }
                };

                // Invoice tambahan (anakPesanan) HARUS dihapus duluan —
                // induk_id-nya menunjuk ke p.id, jadi kalau p dihapus lebih
                // dulu sementara anaknya masih ada, database menolak DELETE
                // (FK constraint) dan tombol ini terlihat seperti tidak
                // berfungsi. Setelah semua anak beres, baru induknya (p).
                for (const anak of anakPesanan) {
                  await hapusSatuPesanan(anak.id, [anak.keuangan_transaksi_id, anak.keuangan_ongkir_id]);
                }
                await hapusSatuPesanan(p.id, [p.keuangan_transaksi_id, p.keuangan_ongkir_id]);
                return (
                  "Riwayat pesanan & barang terkait dihapus" +
                  (keuanganDihapus > 0 ? " — pengeluarannya di Keuangan ikut dihapus" : "") +
                  (keuanganGagal > 0
                    ? " — TAPI baris di Keuangan gagal dihapus (ditolak database/sudah tidak ada), cek manual di Keuangan"
                    : "")
                );
              }, "Riwayat pesanan & barang terkait dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  // Toggle CEPAT "Konfirmasi Datang" — jawaban singkat "barang yang dipesan
  // sudah sampai fisik atau belum", TERPISAH dari form "Konfirmasi Datang"
  // yang detail (isi rincian model/qty/harga per pcs). Cuma toggle satu
  // kolom boolean, tidak menyentuh stok/SKU/jumlah_diterima sama sekali,
  // jadi aman & bisa dibolak-balik kapan saja. Ini gerbang yang harus "Ya"
  // dulu sebelum baris pesanan boleh ditandai dibongkar (lihat
  // statusBongkar/statusKonfirmasiDatang, lib/api.js).
  if (modal.type === "toggle-konfirmasi-datang") {
    const p = modal.item;
    const konfirmasiSaatIni = statusKonfirmasiDatang(p);
    const akanJadi = konfirmasiSaatIni === "sudah" ? "belum" : "sudah";
    return (
      <TandaiStatusKedatanganForm
        pesanan={p}
        akanJadi={akanJadi}
        master={master}
        onClose={close}
        saving={saving}
        onSubmit={({ ongkir, resi, jumlahBox, tanggalDatang }) =>
          run(async () => {
            // Field `dibongkar` (manual, lama) sudah tidak dipakai lagi —
            // status bongkar sekarang otomatis mengikuti progres rincian
            // model di "Konfirmasi Datang" (lihat statusBongkar di
            // lib/api.js), jadi cukup update konfirmasi_datang saja di sini.
            // `resi`/`jumlahBox` cuma dikirim (bukan undefined) waktu
            // ditandai SUDAH datang — dibiarkan begitu ditandai balik jadi
            // belum, supaya nomor resi & jumlah box yang sudah diisi
            // sebelumnya tidak ikut kehapus.
            // Begitu resi diisi waktu ditandai "sudah datang" DAN kode_pesanan
            // baris ini masih placeholder PSN-xxxx (dari "Pesan Barang", belum
            // pernah di-rename), kode_pesanan langsung di-rename jadi nomor
            // resi itu sendiri — supaya sejak saat ini kode_pesanan sudah jadi
            // identitas yang dikenal gudang/kurir (resi), bukan kode internal
            // PSN- yang tidak berarti buat orang lain. Kalau kode_pesanan
            // sudah bukan PSN- (mis. BON-, atau sudah pernah di-rename jadi
            // resi sebelumnya), dibiarkan apa adanya — tidak ditimpa lagi.
            const kodePesananBaru =
              resi && resi.trim() && p.kode_pesanan?.startsWith("PSN-") ? resi.trim() : undefined;

            await sb(`pesanan_masuk?id=eq.${p.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                konfirmasi_datang: akanJadi === "sudah",
                // Tanggal datang cuma dikirim waktu ditandai SUDAH datang;
                // saat ditandai balik jadi belum, dibiarkan (tidak dihapus)
                // dan tidak ditampilkan di tabel selama belum datang.
                ...(tanggalDatang !== undefined ? { tanggal_datang: tanggalDatang } : {}),
                ...(resi !== undefined ? { resi } : {}),
                ...(jumlahBox !== undefined ? { jumlah_box: jumlahBox } : {}),
                ...(kodePesananBaru ? { kode_pesanan: kodePesananBaru } : {}),
              }),
            });

            // Begitu No. Resi diisi, timpa keterangan transaksi "Pembayaran
            // Barang Supplier" yang sudah tercatat duluan waktu "Pesan
            // Barang" (masih pakai kode pesan PSN-xxxx karena resinya belum
            // ada) — supaya di Keuangan langsung kelihatan No. Resi-nya,
            // bukan kode internal yang tidak berarti buat orang lain. Lihat
            // `keuangan_transaksi_id` yang disimpan di modal "pesan-barang".
            // Ini hanya merapikan keterangan: kalau baris Keuangan-nya sudah tidak ada (mis. sudah dihapus
            // dari menu Keuangan), dilewati saja — status kedatangan & ongkir tetap harus tersimpan.
            const patchKeuanganAda = async (id, body) => {
              try {
                const h = await sb(`keuangan_transaksi?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(body) });
                return Array.isArray(h) && h.length > 0 ? h[0] : null;
              } catch (e) {
                if (/transaksi tidak ditemukan/i.test(e?.message || "")) return null;
                throw e;
              }
            };
            if (resi && p.keuangan_transaksi_id) {
              await patchKeuanganAda(p.keuangan_transaksi_id, {
                keterangan: `Pesan Barang · ${resi}${p.supplier ? ` — ${p.supplier}` : ""}`,
              });
            }

            // Ongkir (opsional) — dicatat sebagai Pengeluaran terpisah di
            // Keuangan, TIDAK ikut ditambahkan ke harga_kesepakatan/harga
            // barang. Kategori & sumber dana SELALU tetap
            // (KATEGORI_ONGKIR_BARANG_DATANG / REKENING_ONGKIR_BARANG_DATANG,
            // "Petty Cash") — tidak ada pilihan lain di form (lihat
            // TandaiStatusKedatanganForm). Cari dulu entri kategori_keluar/
            // rekening yang labelnya sama persis (case-insensitive) di
            // master; kalau belum ada, baru dibuatkan sekali di master_data —
            // pola sama persis seperti cariAtauBuatMasterTetap di modal
            // "pesan-barang" (KATEGORI_PEMBAYARAN_SUPPLIER /
            // REKENING_PEMBAYARAN_SUPPLIER).
            if (ongkir && ongkir.jumlah > 0) {
              const cariAtauBuatMasterTetap = async (tipe, labelTetap) => {
                const daftar = master?.[tipe] || [];
                const ada = daftar.find((m) => (m.label || "").trim().toLowerCase() === labelTetap.toLowerCase());
                if (ada) return ada.kode;
                let kode = suggestKode(labelTetap);
                if (daftar.some((m) => m.kode === kode)) kode = `${kode}${daftar.length + 1}`;
                await sb("master_data", { method: "POST", body: JSON.stringify({ tipe, kode, label: labelTetap }) });
                return kode;
              };

              const kategoriOngkir = await cariAtauBuatMasterTetap("kategori_keluar", KATEGORI_ONGKIR_BARANG_DATANG);
              const rekeningOngkir = await cariAtauBuatRekeningTetap(master, REKENING_ONGKIR_BARANG_DATANG, suggestKode, "ongkir_barang_datang");

              const resiOngkir = (resi !== undefined ? resi : p.resi) || p.kode_pesanan || "";
              const bodyOngkir = {
                // Ongkir dicatat pada TANGGAL DATANG barang (isian di form), bukan hari
                // saat tombol ditekan. Fallback ke hari ini (jam lokal) hanya
                // jaga-jaga kalau tanggalnya kosong.
                tanggal: tanggalDatang || (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })(),
                tipe: "keluar",
                rekening: rekeningOngkir,
                kategori: kategoriOngkir,
                jumlah: ongkir.jumlah,
                // Keterangan pakai No. Resi yang baru diinput di form ini
                // (bukan kode_pesanan internal) — resi lebih dikenali gudang/
                // finance buat nyocokin ke fisik paketnya. Fallback ke
                // resi lama pesanan (kalau field-nya dibiarkan kosong) lalu
                // kode_pesanan, cuma buat jaga-jaga kalau resi belum pernah
                // diisi sama sekali.
                keterangan: `Ongkir · ${resiOngkir}${p.supplier ? ` — ${p.supplier}` : ""}`.trim(),
              };
              // Ongkir pesanan ini sudah pernah dicatat (ditautkan lewat
              // keuangan_ongkir_id) → baris Keuangan yang SAMA diperbarui,
              // bukan dibuat ganda tiap kali status dibolak-balik. Kalau
              // belum pernah / barisnya sudah tidak ada, baru dibuat baru.
              let barisOngkir = null;
              if (p.keuangan_ongkir_id) {
                barisOngkir = await patchKeuanganAda(p.keuangan_ongkir_id, bodyOngkir);
              }
              if (!barisOngkir) {
                const hasil = await sb("keuangan_transaksi", { method: "POST", body: JSON.stringify(bodyOngkir) });
                barisOngkir = Array.isArray(hasil) ? hasil[0] : hasil;
              }
              // Simpan nominal & tautan ongkir di pesanannya supaya tampil di
              // Ringkasan Harga (Pesanan Barang) dan ikut terhapus bareng
              // pesanannya. Dipisah dari PATCH utama + try/catch: kalau kolom
              // ongkir_jumlah / keuangan_ongkir_id belum dibuat di database
              // (lihat migrasi_ongkir_pesanan.sql), status kedatangan &
              // Keuangan tetap tersimpan normal.
              try {
                await sb(`pesanan_masuk?id=eq.${p.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ ongkir_jumlah: ongkir.jumlah, keuangan_ongkir_id: barisOngkir?.id || null }),
                });
              } catch (e) {
                console.error("Gagal menyimpan ongkir di pesanan (kolom belum dibuat?):", e);
              }
            }
          }, `Ditandai ${KONFIRMASI_DATANG_META[akanJadi].label.toLowerCase()}`)
        }
      />
    );
  }

  // Status "bongkar" sekarang OTOMATIS mengikuti progres rincian model di
  // "Konfirmasi Datang" (lihat statusBongkar di lib/api.js) — modal toggle
  // manual "sudah/belum dibongkar" yang dulu ada di sini sudah tidak
  // diperlukan lagi, badge-nya di halaman Barang Datang sekarang read-only.

  if (modal.type === "barang-masuk") {
    return (
      <BarangMasukForm
        onClose={close}
        saving={saving}
        session={session}
        onSubmit={(vals) =>
          run(async () => {
            // vals bisa berupa satu object (mode satu-satu) atau array of
            // object (mode banyak sekaligus, khusus superadmin) — PostgREST
            // menerima keduanya lewat satu kali POST (bulk insert).
            await sb("items", { method: "POST", body: JSON.stringify(vals) });
          }, Array.isArray(vals) ? `${vals.length} barang masuk dicatat` : "Barang masuk dicatat")
        }
      />
    );
  }

  // Alur pembuatan SKU digabung jadi satu: user cari dulu apakah SKU-nya sudah
  // ada (onSubmitExisting → tambah stok ke SKU itu), kalau tidak ketemu baru
  // dibuat SKU baru (onSubmitNew).
  if (modal.type === "buat-sku") {
    return (
      <SkuEntryForm
        item={modal.item}
        master={master}
        settings={settings}
        skuMaster={skuMaster}
        reload={reload}
        onClose={close}
        saving={saving}
        session={session}
        onSubmitExisting={(selectedSku, hargaAsliBaru) =>
          run(async () => {
            // Qty rusak (kalau ada) sudah terbawa di item ini sejak Barang
            // Datang — yang masuk stok cuma qty final (total - rusak); qty
            // rusaknya sendiri dipisah ke tabel/menu "Rusak" di bawah, TIDAK
            // ikut stok.
            const jumlahRusak = modal.item.jumlah_rusak || 0;
            const jumlah = Math.max((modal.item.jumlah || 0) - jumlahRusak, 0) || 1;
            const stokBaru = selectedSku.stok + jumlah;
            // Stok ditambah = SKU dianggap dipakai lagi, jadi otomatis aktifkan
            // kembali kalau sebelumnya sempat dinonaktifkan (mis. bekas dihapus).
            const patchBody = { stok: stokBaru, nonaktif: false };
            // Kalau barang lama ini masuk dengan harga asli yang beda dari harga
            // yang tercatat sekarang, jangan langsung timpa harga_asli — simpan dulu
            // sebagai "harga baru" yang menunggu keputusan di Master Barang (pilih
            // mau pakai harga lama atau harga baru). Harga jual yang berlaku
            // sekarang tidak berubah sampai keputusan itu dibuat.
            if (hargaAsliBaru != null) patchBody.harga_asli_baru = hargaAsliBaru;
            // Sinkronkan barcode/nama model dari supplier ke SKU lama — bukan cuma
            // diisi kalau masih kosong, tapi juga DIPERBARUI kalau supplier kirim
            // kode/nama model yang berbeda dari yang tercatat sekarang (mis. supplier
            // ganti penamaan modelnya). Tidak menimpa kalau intake ini memang tidak
            // membawa barcode_supplier sama sekali.
            if (modal.item.barcode_supplier && modal.item.barcode_supplier !== selectedSku.barcode_supplier) {
              patchBody.barcode_supplier = modal.item.barcode_supplier;
            }
            await sb(`sku_master?id=eq.${selectedSku.id}`, {
              method: "PATCH",
              body: JSON.stringify(patchBody),
            });
            await sb(`items?id=eq.${modal.item.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                sku: selectedSku.sku,
                stage: "rak",
                jumlah,
                // Menentukan tahap sesudah rak (dibaca di "advance-rak"):
                // - ada perubahan harga (belum diputuskan) -> "menunggu-harga",
                //   BUKAN langsung Verifikasi Foto. Barang ditahan dulu supaya
                //   tidak masuk Pemotretan sebelum Master Barang benar-benar
                //   memutuskan mau pakai harga lama atau harga baru (lihat
                //   resolveHargaSku yang dipanggil dari modal "pilih-harga").
                // - tidak ada perubahan harga -> langsung Selesai, karena ini
                //   cuma tambah stok ke SKU yang sudah pernah difoto & dijual.
                stage_setelah_rak: hargaAsliBaru != null ? "menunggu-harga" : "selesai",
              }),
            });
            await sb("stock_history", {
              method: "POST",
              body: JSON.stringify({
                sku: selectedSku.sku,
                type: "masuk",
                qty_before: selectedSku.stok,
                qty_change: jumlah,
                qty_after: stokBaru,
                note: "Ditambahkan ke SKU yang sudah ada",
              }),
            });
            if (jumlahRusak > 0) {
              await sb("barang_rusak", {
                method: "POST",
                body: JSON.stringify({
                  sku: selectedSku.sku,
                  qty: jumlahRusak,
                  tanggal: hariIniLokal(),
                  catatan: modal.item.alasan_rusak || null,
                  item_id: modal.item.id,
                  kode_bon: modal.item.kode_pesanan || null,
                }),
              });
            }
          }, "Stok ditambahkan ke SKU")
        }
        onSubmitNew={(skuFields, hargaAsli, hargaManual) =>
          run(async () => {
            if (!settings) throw new Error("Pengaturan harga belum termuat");

            // Kode dari kolom combobox yang belum ada di Master Data (diketik manual)
            // dibuat otomatis di sini, sebelum SKU dibuat.
            const tipeFields = ["bahan", "peruntukan", "kategori", "subkategori", "warna", "ukuran"];
            for (const tipe of tipeFields) {
              const kode = skuFields[tipe];
              const sudahAda = (master[tipe] || []).some((m) => m.kode === kode);
              if (kode && !sudahAda) {
                await sb("master_data", {
                  method: "POST",
                  body: JSON.stringify({ tipe, kode, label: kode }),
                });
              }
            }

            // hargaManual hanya bisa terisi kalau role-nya superadmin (dijaga di
            // SkuEntryForm) — kalau ada, pakai itu apa adanya dan lewati rumus
            // calcHarga untuk grosir/tengah/ecer. hpp & harga_dasar tetap dihitung
            // dari harga asli seperti biasa supaya laporan lain tetap konsisten.
            const hargaOtomatis = calcHarga(hargaAsli, settings);
            const harga = hargaManual
              ? { ...hargaOtomatis, grosir: hargaManual.grosir, tengah: hargaManual.tengah, ecer: hargaManual.ecer }
              : hargaOtomatis;
            const sku = `${skuFields.bahan}${skuFields.peruntukan}${skuFields.kategori}-${skuFields.subkategori}-${skuFields.model}-${skuFields.warna}-${skuFields.ukuran}`;
            // Qty rusak (kalau ada) sudah terbawa di item ini sejak Barang
            // Datang — yang masuk stok cuma qty final (total - rusak); qty
            // rusaknya sendiri dipisah ke tabel/menu "Rusak" di bawah, TIDAK
            // ikut stok.
            const jumlahRusak = modal.item.jumlah_rusak || 0;
            const jumlah = Math.max((modal.item.jumlah || 0) - jumlahRusak, 0) || 1;
            const existing = skuMaster.find((s) => s.sku === sku);
            // Pembuatan SKU baru ditolak kalau SKU-nya ternyata sudah ada di daftar
            // (harusnya sudah dicegah di form, ini jaga-jaga terakhir). Untuk
            // menambah stok ke SKU yang sudah ada, pakai jalur "SKU yang sudah ada"
            // (onSubmitExisting), bukan "buat SKU baru".
            if (existing) {
              throw new Error(`SKU ${sku} sudah ada di daftar — pilih SKU ini di kolom "SKU yang sudah ada" untuk menambah stok.`);
            }
            const stokBaru = jumlah;
            await sb("sku_master", {
              method: "POST",
              body: JSON.stringify({
                sku,
                bahan: skuFields.bahan,
                peruntukan: skuFields.peruntukan,
                kategori: skuFields.kategori,
                subkategori: skuFields.subkategori,
                model: skuFields.model,
                warna: skuFields.warna,
                ukuran: skuFields.ukuran,
                harga_asli: hargaAsli,
                harga_dasar: harga.hargaDasar,
                hpp: harga.hpp,
                grosir: harga.grosir,
                tengah: harga.tengah,
                ecer: harga.ecer,
                stok: jumlah,
                // Barcode/kode dari supplier (diketik sebagai "Model" waktu Barang
                // Datang) ikut disalin ke Master Barang, terpisah dari kode Model
                // (nomor urut) di atas.
                barcode_supplier: modal.item.barcode_supplier || null,
              }),
            });
            await sb(`items?id=eq.${modal.item.id}`, {
              method: "PATCH",
              body: JSON.stringify({ sku, stage: "rak", jumlah, stage_setelah_rak: "verifikasi" }),
            });
            await sb("stock_history", {
              method: "POST",
              body: JSON.stringify({
                sku,
                type: "masuk",
                qty_before: 0,
                qty_change: jumlah,
                qty_after: stokBaru,
                note: "SKU baru dibuat",
              }),
            });
            if (jumlahRusak > 0) {
              await sb("barang_rusak", {
                method: "POST",
                body: JSON.stringify({
                  sku,
                  qty: jumlahRusak,
                  tanggal: hariIniLokal(),
                  catatan: modal.item.alasan_rusak || null,
                  item_id: modal.item.id,
                  kode_bon: modal.item.kode_pesanan || null,
                }),
              });
            }
          }, "SKU dibuat & stok tercatat")
        }
        // Barang pelengkap (box, kantong, dst): masuk Master Barang & alur yang
        // sama dengan barang utama, tapi SKU & harga diketik manual (tidak dari
        // Master Data / rumus calcHarga). Butuh kolom sku_master.nama &
        // sku_master.pelengkap (lihat pelengkap_master_barang.sql).
        onSubmitPelengkap={(info, hargaAsli, harga) =>
          run(async () => {
            if (!settings) throw new Error("Pengaturan harga belum termuat");
            const sku = String(info.sku || "").trim();
            if (!sku) throw new Error("SKU wajib diisi");
            if (skuMaster.some((s) => String(s.sku).trim().toLowerCase() === sku.toLowerCase())) {
              throw new Error(`SKU ${sku} sudah ada di daftar — pilih di kolom "SKU yang sudah ada" untuk menambah stok.`);
            }
            const jumlahRusak = modal.item.jumlah_rusak || 0;
            const jumlah = Math.max((modal.item.jumlah || 0) - jumlahRusak, 0) || 1;
            // hpp & harga_dasar tetap dihitung dari harga asli (sama seperti
            // jalur harga manual) supaya laporan lain tetap konsisten.
            const otomatis = calcHarga(hargaAsli, settings);
            await sb("sku_master", {
              method: "POST",
              body: JSON.stringify({
                sku,
                nama: info.nama,
                pelengkap: true,
                kategori: "PELENGKAP",
                harga_asli: hargaAsli,
                harga_dasar: otomatis.hargaDasar,
                hpp: otomatis.hpp,
                grosir: harga.grosir,
                tengah: harga.tengah,
                ecer: harga.ecer,
                stok: jumlah,
                barcode_supplier: modal.item.barcode_supplier || null,
              }),
            });
            await sb(`items?id=eq.${modal.item.id}`, {
              method: "PATCH",
              body: JSON.stringify({ sku, stage: "rak", jumlah, stage_setelah_rak: "verifikasi" }),
            });
            await sb("stock_history", {
              method: "POST",
              body: JSON.stringify({
                sku,
                type: "masuk",
                qty_before: 0,
                qty_change: jumlah,
                qty_after: jumlah,
                note: "SKU pelengkap baru dibuat (manual)",
              }),
            });
            if (jumlahRusak > 0) {
              await sb("barang_rusak", {
                method: "POST",
                body: JSON.stringify({
                  sku,
                  qty: jumlahRusak,
                  tanggal: hariIniLokal(),
                  catatan: modal.item.alasan_rusak || null,
                  item_id: modal.item.id,
                  kode_bon: modal.item.kode_pesanan || null,
                }),
              });
            }
          }, "Pelengkap dibuat & stok tercatat")
        }
        // Satu baris Alur Barang (1 model, qty gabungan) dipecah jadi beberapa
        // SKU sekaligus — satu per ukuran. Bahan/Peruntukan/Kategori/
        // Subkategori/Model/Warna/Harga sama untuk semua baris pecahan, cuma
        // Ukuran & Qty yang beda (lihat validasi "readyPecah" di SkuEntryForm:
        // totalnya sudah dijamin PAS sama qty item ini sebelum sampai sini).
        // Baris pertama menimpa item asal (id-nya dipertahankan), baris
        // sisanya jadi item baru terpisah — supaya tidak perlu hapus item
        // asal (menjaga referensi kode_pesanan/riwayat penerimaan tetap utuh).
        onSubmitSplit={(skuFieldsUmum, hargaAsli, hargaManual, rows) =>
          run(async () => {
            if (!settings) throw new Error("Pengaturan harga belum termuat");

            // Ambil dulu riwayat penerimaan asal item ini (kalau item ini lahir
            // dari Barang Datang/Konfirmasi Datang, ada baris pesanan_penerimaan
            // yang menaut item_id -> pesanan_id). Item TAMBAHAN hasil pecah
            // ukuran (baris ke-2 dst di bawah) perlu ikut ditaut ke pesanan yang
            // sama — kalau tidak, "Hapus Riwayat Barang Datang" cuma nemu &
            // hapus item baris pertama lewat pesanan_penerimaan, sisanya jadi
            // yatim (tetap muncul di Alur Barang walau pesanannya sudah dihapus).
            const penerimaanAsal = await sb(`pesanan_penerimaan?item_id=eq.${modal.item.id}&limit=1`);
            const penerimaanAsalRow = penerimaanAsal?.[0] || null;

            const tipeFields = ["bahan", "peruntukan", "kategori", "subkategori", "warna"];
            for (const tipe of tipeFields) {
              const kode = skuFieldsUmum[tipe];
              const sudahAda = (master[tipe] || []).some((m) => m.kode === kode);
              if (kode && !sudahAda) {
                await sb("master_data", { method: "POST", body: JSON.stringify({ tipe, kode, label: kode }) });
              }
            }
            for (const row of rows) {
              const sudahAda = (master.ukuran || []).some((m) => m.kode === row.ukuran);
              if (row.ukuran && !sudahAda) {
                await sb("master_data", {
                  method: "POST",
                  body: JSON.stringify({ tipe: "ukuran", kode: row.ukuran, label: row.ukuran }),
                });
              }
            }

            const hargaOtomatis = calcHarga(hargaAsli, settings);
            const harga = hargaManual
              ? { ...hargaOtomatis, grosir: hargaManual.grosir, tengah: hargaManual.tengah, ecer: hargaManual.ecer }
              : hargaOtomatis;

            for (let i = 0; i < rows.length; i++) {
              const row = rows[i];
              const sku = `${skuFieldsUmum.bahan}${skuFieldsUmum.peruntukan}${skuFieldsUmum.kategori}-${skuFieldsUmum.subkategori}-${skuFieldsUmum.model}-${skuFieldsUmum.warna}-${row.ukuran}`;
              const existing = skuMaster.find((s) => s.sku === sku);
              let stokBaru;
              if (existing) {
                stokBaru = existing.stok + row.jumlah;
                await sb(`sku_master?id=eq.${existing.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ stok: stokBaru, nonaktif: false }),
                });
              } else {
                stokBaru = row.jumlah;
                await sb("sku_master", {
                  method: "POST",
                  body: JSON.stringify({
                    sku,
                    bahan: skuFieldsUmum.bahan,
                    peruntukan: skuFieldsUmum.peruntukan,
                    kategori: skuFieldsUmum.kategori,
                    subkategori: skuFieldsUmum.subkategori,
                    model: skuFieldsUmum.model,
                    warna: skuFieldsUmum.warna,
                    ukuran: row.ukuran,
                    harga_asli: hargaAsli,
                    harga_dasar: harga.hargaDasar,
                    hpp: harga.hpp,
                    grosir: harga.grosir,
                    tengah: harga.tengah,
                    ecer: harga.ecer,
                    stok: row.jumlah,
                    barcode_supplier: modal.item.barcode_supplier || null,
                  }),
                });
              }
              await sb("stock_history", {
                method: "POST",
                body: JSON.stringify({
                  sku,
                  type: "masuk",
                  qty_before: existing ? existing.stok : 0,
                  qty_change: row.jumlah,
                  qty_after: stokBaru,
                  note: existing
                    ? "Ditambahkan ke SKU yang sudah ada (pecah ukuran dari 1 baris Alur Barang)"
                    : "SKU baru dibuat (pecah ukuran dari 1 baris Alur Barang)",
                }),
              });

              // Tujuan setelah rak: sama seperti alur SKU tunggal (non-pecah)
              // — SKU yang BENAR-BENAR baru dibuat belum pernah difoto/
              // diupload ke marketplace, jadi harus mampir ke "verifikasi"
              // dulu, bukan langsung "selesai". SKU yang sudah ada (cuma
              // ditambah stok) dianggap sudah pernah difoto, jadi aman
              // langsung "selesai".
              const stageSetelahRak = existing ? "selesai" : "verifikasi";

              if (i === 0) {
                await sb(`items?id=eq.${modal.item.id}`, {
                  method: "PATCH",
                  // jumlah_rusak dikosongkan: item ini sekarang hanya bagian ukuran pertama, sedangkan seluruh qty rusak
                  // asal dicatat di tabel barang_rusak (di bawah). Kalau tidak dikosongkan, rusak > jumlah dan ekspor
                  // Jubelio menghitung qty masuk 0 / kurang.
                  body: JSON.stringify({ sku, stage: "rak", jumlah: row.jumlah, jumlah_rusak: 0, stage_setelah_rak: stageSetelahRak }),
                });
                // Qty rusak (kalau ada) tidak dipecah per ukuran — dicatat
                // total sebagai satu baris ke menu "Rusak", ditautkan ke SKU
                // baris pertama ini saja.
                const jumlahRusakAsal = modal.item.jumlah_rusak || 0;
                if (jumlahRusakAsal > 0) {
                  await sb("barang_rusak", {
                    method: "POST",
                    body: JSON.stringify({
                      sku,
                      qty: jumlahRusakAsal,
                      tanggal: hariIniLokal(),
                      catatan: modal.item.alasan_rusak || null,
                      item_id: modal.item.id,
                      kode_bon: modal.item.kode_pesanan || null,
                    }),
                  });
                }
              } else {
                const [itemBaru] = await sb("items", {
                  method: "POST",
                  body: JSON.stringify({
                    tanggal: modal.item.tanggal,
                    gudang: modal.item.gudang,
                    jumlah: row.jumlah,
                    sku,
                    barcode_supplier: modal.item.barcode_supplier || null,
                    stage: "rak",
                    stage_setelah_rak: stageSetelahRak,
                  }),
                });
                // Tautkan item hasil pecahan ini ke pesanan Barang Datang yang
                // sama dengan item asal (kalau ada), supaya ikut kehapus juga
                // nanti kalau riwayat pesanan itu dihapus.
                if (penerimaanAsalRow && itemBaru?.id) {
                  await sb("pesanan_penerimaan", {
                    method: "POST",
                    body: JSON.stringify({
                      pesanan_id: penerimaanAsalRow.pesanan_id,
                      tanggal: modal.item.tanggal,
                      jumlah: row.jumlah,
                      item_id: itemBaru.id,
                      foto_bon_url: penerimaanAsalRow.foto_bon_url || null,
                    }),
                  });
                }
              }
            }
          }, `${rows.length} SKU dibuat/ditambah dari 1 baris (pecah ukuran)`)
        }
      />
    );
  }

  // BUAT SKU BARU — BANYAK SEKALIGUS. Beda dari "buat-sku" di atas: tidak
  // terikat ke satu `item` Barang Masuk, langsung bikin SKU dari nol untuk
  // banyak produk baru sekaligus. Tiap baris sudah bawa fotonya sendiri
  // (diupload di sini), jadi TIDAK perlu mampir ke tahap Verifikasi Foto /
  // Marketplace — item-nya langsung dibuat di stage "selesai" (permintaan
  // eksplisit user: karena foto sudah lengkap saat dibuat, kelengkapan datanya
  // sudah terpenuhi; Marketplace sendiri cuma soal listing manual terpisah
  // yang memang belum tentu sudah dilakukan, jadi sengaja dilewati juga
  // sesuai konfirmasi user, bukan tahap yang datanya kurang).
  if (modal.type === "buat-sku-banyak") {
    return (
      <BuatSkuBanyakForm
        master={master}
        settings={settings}
        skuMaster={skuMaster}
        rakList={rakList}
        penempatan={penempatan}
        reload={reload}
        onClose={close}
        saving={saving}
        session={session}
        onSubmit={(rows) =>
          run(async () => {
            if (!settings) throw new Error("Pengaturan harga belum termuat");

            // Kode master_data baru (bahan/peruntukan/dst yang diketik manual,
            // belum ada di daftar) di-dedupe dulu supaya kode yang sama tidak
            // diposting berkali-kali kalau dipakai di beberapa baris SKU sekaligus.
            const kodeSudahDibuat = new Set();
            const tipeFields = ["bahan", "peruntukan", "kategori", "subkategori", "warna", "ukuran"];
            for (const row of rows) {
              for (const tipe of tipeFields) {
                const kode = row[tipe];
                const key = `${tipe}:${kode}`;
                const sudahAda = (master[tipe] || []).some((m) => m.kode === kode);
                if (kode && !sudahAda && !kodeSudahDibuat.has(key)) {
                  kodeSudahDibuat.add(key);
                  await sb("master_data", { method: "POST", body: JSON.stringify({ tipe, kode, label: kode }) });
                }
              }
            }

            for (const row of rows) {
              const existing = skuMaster.find((s) => s.sku === row.sku);
              if (existing) {
                throw new Error(
                  `SKU ${row.sku} ternyata sudah ada di Master Barang — dibatalkan, tidak ada baris yang disimpan setelah ini.`
                );
              }

              const skuSafe = row.sku.replace(/[^a-zA-Z0-9-_]/g, "-");
              const fotoDikompres = await kompresFotoProduk(row.fotoFile);
              const extAkhir = (fotoDikompres.name.split(".").pop() || "jpg").toLowerCase();
              const fotoUrl = await sbUploadFoto(fotoDikompres, `${skuSafe}.${extAkhir}`);

              const hargaOtomatis = calcHarga(row.hargaAsli, settings);
              const harga = row.hargaManual
                ? { ...hargaOtomatis, grosir: row.hargaManual.grosir, tengah: row.hargaManual.tengah, ecer: row.hargaManual.ecer }
                : hargaOtomatis;

              await sb("sku_master", {
                method: "POST",
                body: JSON.stringify({
                  sku: row.sku,
                  bahan: row.bahan,
                  peruntukan: row.peruntukan,
                  kategori: row.kategori,
                  subkategori: row.subkategori,
                  model: row.model,
                  warna: row.warna,
                  ukuran: row.ukuran,
                  harga_asli: row.hargaAsli,
                  harga_dasar: harga.hargaDasar,
                  hpp: harga.hpp,
                  grosir: harga.grosir,
                  tengah: harga.tengah,
                  ecer: harga.ecer,
                  stok: row.jumlah,
                }),
              });
              await sb("stock_history", {
                method: "POST",
                body: JSON.stringify({
                  sku: row.sku,
                  type: "masuk",
                  qty_before: 0,
                  qty_change: row.jumlah,
                  qty_after: row.jumlah,
                  note: "SKU baru dibuat (input banyak sekaligus)",
                }),
              });
              // Item dibuat langsung di stage "selesai" — tidak lewat Barang
              // Masuk, Verifikasi Foto, atau Marketplace sama sekali (lihat
              // catatan di atas modal.type ini).
              await sb("items", {
                method: "POST",
                body: JSON.stringify({
                  tanggal: hariIniLokal(),
                  gudang: "Pembelian",
                  jumlah: row.jumlah,
                  sku: row.sku,
                  foto_url: fotoUrl,
                  rak_code: row.rakCode,
                  stage: "selesai",
                }),
              });
              await sb("penempatan", {
                method: "POST",
                body: JSON.stringify({ sku: row.sku, rak_code: row.rakCode, qty: row.jumlah }),
              });
            }
          }, `${rows.length} SKU baru dibuat, langsung Selesai`)
        }
      />
    );
  }

  // Hapus satu baris catatan di menu "Rusak". Ini cuma menghapus catatan
  // riwayatnya saja — TIDAK mengubah stok (qty rusak memang dari awal tidak
  // pernah ikut masuk stok, jadi tidak ada apa-apa yang perlu dikoreksi balik).
  // ===== Retur Barang Reject ke supplier: Menunggu -> Diajukan -> Diretur =====
  // Tahap 1 "retur-supplier": diajukan, hasil dari supplier belum diketahui.
  if (modal.type === "retur-supplier") {
    const itemsRetur = modal.items || [];
    return (
      <ReturSupplierForm
        mode="ajukan"
        items={itemsRetur}
        suppliers={suppliers}
        master={master}
        onClose={close}
        saving={saving}
        onSubmit={(d) =>
          run(async () => {
            // Satu retur per supplier (pilihan boleh campur supplier).
            const dibuat = [];
            try {
              for (const g of d.grup) {
                const kodeRetur = `RTS-${d.tanggal.replace(/-/g, "")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
                const [retur] = await sb("retur_supplier", {
                  method: "POST",
                  body: JSON.stringify({
                    kode_retur: kodeRetur, tanggal: d.tanggal, supplier: g.supplier,
                    penyelesaian: null, status: "diajukan", nilai: 0,
                    catatan: d.catatan || null, bukti_urls: [], entitas: session?.entitas || null,
                  }),
                });
                dibuat.push({ retur, items: g.items });
                const ids = g.items.map((r) => r.id).join(",");
                await sb(`barang_rusak?id=in.(${ids})`, {
                  method: "PATCH",
                  body: JSON.stringify({ status_retur: "diajukan", retur_id: retur.id }),
                });
              }
            } catch (e) {
              // Batalkan semua yang sudah terbuat supaya tidak setengah jadi.
              for (const x of dibuat) {
                await sb(`barang_rusak?retur_id=eq.${x.retur.id}`, { method: "PATCH", body: JSON.stringify({ status_retur: "menunggu", retur_id: null }) }).catch(() => {});
                await sb(`retur_supplier?id=eq.${x.retur.id}`, { method: "DELETE" }).catch(() => {});
              }
              throw e;
            }
            window.dispatchEvent(new Event("retur-berubah"));
            if (dibuat.length === 1) {
              // Satu supplier: langsung tampilkan surat retur-nya (cetak / kirim / salin).
              setModal({ type: "surat-retur", retur: dibuat[0].retur, items: dibuat[0].items });
              return `Retur ${dibuat[0].retur.kode_retur} diajukan — surat retur siap`;
            }
            // Beberapa supplier: tutup form, buka tab Retur ke Supplier (surat per supplier dibuka dari sana).
            close();
            window.dispatchEvent(new Event("retur-buka-tab"));
            return `${dibuat.length} retur diajukan (satu per supplier) — buka Surat Retur di masing-masing`;
          }, "Retur diajukan", { keepOpen: true })
        }
      />
    );
  }

  // Tahap 2 "selesaikan-retur": hasil dari supplier sudah diketahui.
  if (modal.type === "selesaikan-retur") {
    const rt = modal.retur;
    const itemsRetur = modal.items || [];
    return (
      <ReturSupplierForm
        mode="selesaikan"
        retur={rt}
        items={itemsRetur}
        suppliers={suppliers}
        master={master}
        onClose={close}
        saving={saving}
        onSubmit={(d) =>
          run(async () => {
            const buktiBaru = d.fotoList?.length ? await unggahBuktiBanyak(d.fotoList, "retur-supplier") : [];
            const buktiGabung = [...(Array.isArray(rt.bukti_urls) ? rt.bukti_urls : []), ...buktiBaru];
            const entitas = session?.entitas || null;

            let keuanganId = null;
            let pesananPenggantiId = null;
            let kodePesananPengganti = null;
            if (d.penyelesaian === "uang_kembali") {
              const kategori = await cariAtauBuatKategoriMaster(master, "kategori_masuk", "Retur Supplier");
              const [rowKeu] = await sb("keuangan_transaksi", {
                method: "POST",
                body: JSON.stringify({
                  tanggal: d.tanggal, tipe: "masuk", rekening: d.rekening, kategori, jumlah: d.nilai,
                  keterangan: `Retur ke supplier ${rt.supplier} · ${rt.kode_retur}`,
                  ...(buktiBaru.length ? { bukti_urls: buktiBaru, bukti_url: buktiBaru[0] } : {}),
                }),
              });
              keuanganId = rowKeu?.id ?? null;
            }

            try {
              // Ganti barang: langsung buatkan pesanan pengganti di Barang Dagang (jenis "Retur",
              // tanpa nilai tagihan -> tidak ada pengeluaran di Keuangan). Begitu kedatangannya
              // dikonfirmasi sampai "Selesai", retur ikut selesai otomatis (lihat Rusak.jsx).
              if (d.penyelesaian === "ganti_barang") {
                kodePesananPengganti = nextKode(pesananMasuk, "kode_pesanan", "PSN-");
                const ringkasBarang = itemsRetur.map((r) => `${r.sku} ${r.qty}x`).join(", ");
                const [pesananBaru] = await sb("pesanan_masuk", {
                  method: "POST",
                  body: JSON.stringify({
                    tanggal_pesan: d.tanggal,
                    supplier: rt.supplier,
                    jenis: "Retur",
                    jumlah_pesan: 1,
                    jumlah_diterima: 0,
                    dibatalkan: false,
                    catatan: `Pengganti retur ${rt.kode_retur}${ringkasBarang ? ` — ${ringkasBarang}` : ""}`,
                    foto_bon_url: null,
                    kode_pesanan: kodePesananPengganti,
                    harga_kesepakatan: null,
                    detail_model: [
                      { nama: null, jumlah: 0, rusak: 0, alasan_rusak: null, harga: null, harga_total_pesan: 0, datang: false },
                    ],
                  }),
                });
                pesananPenggantiId = pesananBaru?.id ?? null;
              }
              await sb(`retur_supplier?id=eq.${rt.id}`, {
                method: "PATCH",
                body: JSON.stringify({
                  penyelesaian: d.penyelesaian,
                  status: d.penyelesaian === "ganti_barang" ? "diproses" : "selesai",
                  nilai: d.nilai, rekening: d.rekening || null, keuangan_id: keuanganId,
                  tanggal_selesai: d.tanggal, bukti_urls: buktiGabung,
                  ...(pesananPenggantiId ? { pesanan_pengganti_id: pesananPenggantiId } : {}),
                }),
              });
              await sb(`barang_rusak?retur_id=eq.${rt.id}`, {
                method: "PATCH",
                body: JSON.stringify({ status_retur: "diretur" }),
              });
              if (d.penyelesaian === "potong_tagihan") {
                await sb("supplier_kredit", {
                  method: "POST",
                  body: JSON.stringify({
                    tanggal: d.tanggal, supplier: rt.supplier, jumlah: d.nilai,
                    retur_id: rt.id, keterangan: `Retur ${rt.kode_retur}`, entitas,
                  }),
                });
              }
            } catch (e) {
              // Kembalikan ke tahap "diajukan" supaya tidak setengah jadi.
              await sb(`supplier_kredit?retur_id=eq.${rt.id}`, { method: "DELETE" }).catch(() => {});
              if (keuanganId) await sb(`keuangan_transaksi?id=eq.${keuanganId}`, { method: "DELETE" }).catch(() => {});
              if (pesananPenggantiId) await sb(`pesanan_masuk?id=eq.${pesananPenggantiId}`, { method: "DELETE" }).catch(() => {});
              await sb(`retur_supplier?id=eq.${rt.id}`, {
                method: "PATCH",
                body: JSON.stringify({
                  penyelesaian: null, status: "diajukan", nilai: 0, rekening: null, keuangan_id: null, tanggal_selesai: null, bukti_urls: rt.bukti_urls || [],
                  ...(pesananPenggantiId ? { pesanan_pengganti_id: null } : {}),
                }),
              }).catch(() => {});
              await sb(`barang_rusak?retur_id=eq.${rt.id}`, { method: "PATCH", body: JSON.stringify({ status_retur: "diajukan" }) }).catch(() => {});
              throw e;
            }
            window.dispatchEvent(new Event("retur-berubah"));
            if (kodePesananPengganti) return `Retur ${rt.kode_retur} dicatat — pesanan pengganti ${kodePesananPengganti} dibuat di Barang Dagang`;
            return `Retur ${rt.kode_retur} diselesaikan`;
          }, "Retur diselesaikan")
        }
      />
    );
  }

  // Surat pengajuan retur ke supplier: unduh PDF, kirim lewat WhatsApp, atau salin teksnya.
  if (modal.type === "surat-retur") {
    const rt = modal.retur;
    const ent = entitasSesi();
    const sup = (suppliers || []).find((x) => x.nama === rt.supplier) || { nama: rt.supplier };
    const dataSurat = {
      namaUsaha: namaUsahaEntitas(master, ent),
      alamat: alamatEntitas(master, ent),
      telepon: teleponEntitas(master, ent),
      ambilLogo: async () => (await import("../lib/logoEntitas")).ambilLogoPdf(master, ent),
      retur: rt,
      supplier: { nama: sup.nama, alamat: sup.alamat || "", telepon: sup.telepon || "" },
      baris: (modal.items || []).map((b) => ({ sku: b.sku, model: b.model_supplier || "", qty: b.qty, bon: b.no_invoice || b.kode_bon || b.kode_pesanan || "", alasan: b.catatan || "" })),
    };
    return (
      <SuratReturModal
        data={dataSurat}
        onClose={close}
        showToast={showToast}
      />
    );
  }

  // Batalkan pengajuan (mis. supplier menolak) -> catatan reject kembali "Menunggu retur".
  if (modal.type === "batal-retur") {
    const rt = modal.retur;
    return (
      <ModalShell title="Batalkan Pengajuan Retur" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Pengajuan <span className="font-mono">{rt.kode_retur}</span> ke {rt.supplier} dibatalkan. Catatan rejectnya kembali
            ke status "Menunggu retur" dan bisa diajukan lagi.
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={close} disabled={saving} className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50">
            Kembali
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                if (rt.status !== "diajukan") throw new Error("Hanya pengajuan yang belum ada hasilnya yang bisa dibatalkan");
                await sb(`barang_rusak?retur_id=eq.${rt.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ status_retur: "menunggu", retur_id: null }),
                });
                await sb(`retur_supplier?id=eq.${rt.id}`, { method: "DELETE" });
                window.dispatchEvent(new Event("retur-berubah"));
              }, "Pengajuan retur dibatalkan")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Batalkan
          </button>
        </div>
      </ModalShell>
    );
  }

  // Batalkan HASIL dari supplier (retur "Diproses" / Ganti barang) -> kembali ke "Diajukan".
  // Pesanan pengganti di Barang Dagang ikut dihapus, tapi HANYA kalau belum ada barang yang
  // dikonfirmasi datang (status "Menunggu"); kalau sudah ada, tidak boleh dibatalkan dari sini.
  if (modal.type === "batal-hasil-retur") {
    const rt = modal.retur;
    const pp = modal.pesanan || null;
    return (
      <ModalShell title="Batalkan Hasil Retur" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Hasil retur <span className="font-mono">{rt.kode_retur}</span> ({rt.supplier}) dibatalkan dan kembali ke status
            "Diajukan — menunggu hasil".
            {pp ? (
              <>
                {" "}Pesanan pengganti <span className="font-mono">{pp.kode_pesanan}</span> di Barang Dagang ikut dihapus.
              </>
            ) : null}
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={close} disabled={saving} className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50">
            Kembali
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                if (rt.status !== "diproses") throw new Error("Hanya retur berstatus Diproses yang hasilnya bisa dibatalkan");
                if (rt.pesanan_pengganti_id) {
                  // Cek status TERBARU pesanan pengganti, bukan salinan di layar.
                  const [pesananTerbaru] = await sb(`pesanan_masuk?id=eq.${rt.pesanan_pengganti_id}&select=*`);
                  if (pesananTerbaru) {
                    if (statusPesananMasuk(pesananTerbaru) !== "menunggu") {
                      throw new Error(
                        `Pesanan pengganti ${pesananTerbaru.kode_pesanan} sudah ada barang yang dikonfirmasi datang, jadi tidak bisa dibatalkan dari sini`
                      );
                    }
                    await sb(`pesanan_masuk?id=eq.${pesananTerbaru.id}`, { method: "DELETE" });
                  }
                }
                await sb(`retur_supplier?id=eq.${rt.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    penyelesaian: null, status: "diajukan", nilai: 0, rekening: null, keuangan_id: null, tanggal_selesai: null,
                    ...(rt.pesanan_pengganti_id ? { pesanan_pengganti_id: null } : {}),
                  }),
                });
                await sb(`barang_rusak?retur_id=eq.${rt.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ status_retur: "diajukan" }),
                });
                window.dispatchEvent(new Event("retur-berubah"));
              }, "Hasil retur dibatalkan — kembali ke Diajukan")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Batalkan Hasil
          </button>
        </div>
      </ModalShell>
    );
  }

  // Ganti barang: barang pengganti sudah datang -> retur tuntas.
  if (modal.type === "retur-tuntas") {
    const rt = modal.retur;
    return (
      <ModalShell title="Tandai Retur Selesai" onClose={close}>
        <div className="text-sm text-slate-300 mb-4">
          Barang pengganti untuk retur <span className="font-mono">{rt.kode_retur}</span> ({rt.supplier}) sudah diterima?
          Pastikan kedatangannya sudah dicatat di Barang Datang.
        </div>
        <div className="flex gap-2">
          <button onClick={close} disabled={saving} className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50">
            Belum
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`retur_supplier?id=eq.${rt.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ status: "selesai", tanggal_selesai: hariIniLokal() }),
                });
                window.dispatchEvent(new Event("retur-berubah"));
              }, "Retur ditandai selesai")
            }
            className="flex-1 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50"
          >
            Ya, Selesai
          </button>
        </div>
      </ModalShell>
    );
  }

  // Hapus retur yang sudah SELESAI. Efeknya dibalikkan: uang kembali -> transaksi Keuangan ikut dihapus;
  // potong tagihan -> kredit supplier dicabut (ditolak kalau kreditnya sudah terpakai); ganti barang ->
  // pesanan pengganti di Barang Dagang TIDAK disentuh (barangnya sudah datang & masuk stok).
  // Catatan reject kembali "Menunggu retur" supaya bisa diajukan ulang.
  if (modal.type === "hapus-retur") {
    const rt = modal.retur;
    return (
      <ModalShell title="Hapus Retur Selesai" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <div>
              Retur <span className="font-mono">{rt.kode_retur}</span> ({rt.supplier}) dihapus permanen. Catatan rejectnya kembali ke
              "Menunggu retur".
            </div>
            {rt.penyelesaian === "uang_kembali" && <div>Transaksi uang kembali di Keuangan ikut dihapus.</div>}
            {rt.penyelesaian === "potong_tagihan" && <div>Kredit supplier dari retur ini dicabut (ditolak kalau kreditnya sudah terpakai).</div>}
            {rt.penyelesaian === "ganti_barang" && <div>Pesanan pengganti di Barang Dagang tidak ikut dihapus (barangnya sudah datang).</div>}
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={close} disabled={saving} className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50">
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                if (!bisa(session?.role, "retur.hapus")) throw new Error("Akun ini tidak punya izin menghapus retur");
                if (rt.status !== "selesai") throw new Error("Hanya retur berstatus Selesai yang bisa dihapus dari sini");
                if (rt.penyelesaian === "potong_tagihan") {
                  const kreditRetur = await sbAll(`supplier_kredit?retur_id=eq.${rt.id}&select=jumlah`).catch(() => []);
                  const nilaiKredit = (kreditRetur || []).reduce((s, k) => s + (Number(k.jumlah) || 0), 0);
                  const saldo = await ambilSaldoKreditSupplier(rt.supplier);
                  if (nilaiKredit > 0 && saldo < nilaiKredit) {
                    throw new Error(
                      `Kredit retur ini sudah terpakai di Pesan Barang (saldo ${rt.supplier} tinggal ${fmtRp(saldo)}, kredit retur ${fmtRp(nilaiKredit)}). Batalkan pemakaian kreditnya dulu.`
                    );
                  }
                  await sb(`supplier_kredit?retur_id=eq.${rt.id}`, { method: "DELETE" });
                }
                if (rt.keuangan_id) await sb(`keuangan_transaksi?id=eq.${rt.keuangan_id}`, { method: "DELETE" });
                await sb(`barang_rusak?retur_id=eq.${rt.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ status_retur: "menunggu", retur_id: null }),
                });
                await sb(`retur_supplier?id=eq.${rt.id}`, { method: "DELETE" });
                window.dispatchEvent(new Event("retur-berubah"));
              }, "Retur dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus Retur
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "hapus-barang-rusak") {
    const r = modal.item;
    return (
      <ModalShell title="Hapus Catatan Rusak" onClose={close}>
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            Catatan rusak SKU <span className="font-mono">{r.sku}</span> ({r.qty}x) akan dihapus permanen. Tindakan
            ini tidak mengubah stok — cuma menghapus riwayat catatannya.
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving}
            onClick={() =>
              run(async () => {
                await sb(`barang_rusak?id=eq.${r.id}`, { method: "DELETE" });
              }, "Catatan rusak dihapus")
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
          >
            <Trash2 size={14} /> Ya, Hapus
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "advance-rak") {
    return (
      <TempatkanRakForm
        item={modal.item}
        rakList={rakList}
        penempatan={penempatan}
        skuMaster={skuMaster}
        onClose={close}
        saving={saving}
        onSubmit={(rakCode, qty) =>
          run(async () => {
            await sb("penempatan", {
              method: "POST",
              body: JSON.stringify({ sku: modal.item.sku, rak_code: rakCode, qty }),
            });
            // stage_setelah_rak diset waktu Buat SKU / tambah stok ke SKU lama:
            // "selesai" -> tambah stok tanpa perubahan harga, tidak perlu difoto lagi.
            // "menunggu-harga" -> ada perubahan harga yang BELUM diputuskan di Master
            //   Barang — ditahan dulu, belum boleh masuk Pemotretan (lihat
            //   resolveHargaSku, dipanggil begitu keputusan harganya dibuat).
            // default/"verifikasi" -> SKU baru, masuk ke Foto Baru seperti biasa.
            const tujuan = modal.item.stage_setelah_rak || "verifikasi";
            const patchItem =
              tujuan === "selesai"
                ? { rak_code: rakCode, stage: "selesai" }
                : tujuan === "menunggu-harga"
                ? { rak_code: rakCode, stage: "menunggu-harga" }
                : { rak_code: rakCode, stage: "verifikasi" };
            await sb(`items?id=eq.${modal.item.id}`, {
              method: "PATCH",
              body: JSON.stringify(patchItem),
            });
          }, "Barang ditempatkan di rak")
        }
      />
    );
  }

  // TEMPATKAN BANYAK BARANG KE SATU RAK (dipilih di Rak > Tempatkan Barang). Sama seperti "advance-rak" untuk tiap barang:
  // satu baris penempatan per SKU + stage item lanjut sesuai stage_setelah_rak.
  if (modal.type === "advance-rak-banyak") {
    return (
      <TempatkanRakBanyakForm
        items={modal.items || []}
        rakList={rakList}
        penempatan={penempatan}
        skuMaster={skuMaster}
        onClose={close}
        saving={saving}
        onSubmit={(rakCode, rows) => {
          // Dibuka dari Alur Barang (cekRole): sama seperti tombol "Lanjut ke Tahap Berikutnya" — hanya role pemilik tahap Rak
          // (atau Owner/Superadmin) yang boleh. Dari halaman Rak > Tempatkan Barang tidak dicek lagi (menu itu sudah dijaga).
          if (modal.cekRole && !canAdvanceStage(session?.role, "rak")) {
            showToast(
              `Anda tidak bisa melanjutkan ke tahap selanjutnya. Hanya role ${roleLabel(STAGE_ROLE.rak)} (atau Owner/Superadmin) yang bisa melanjutkan.`,
              "err"
            );
            return;
          }
          return run(async () => {
            await sb("penempatan", {
              method: "POST",
              body: JSON.stringify(rows.map((r) => ({ sku: r.item.sku, rak_code: rakCode, qty: r.qty }))),
            });
            const perTahap = new Map(); // stage tujuan -> id item
            for (const { item } of rows) {
              const tujuan = item.stage_setelah_rak === "selesai" ? "selesai" : item.stage_setelah_rak === "menunggu-harga" ? "menunggu-harga" : "verifikasi";
              if (!perTahap.has(tujuan)) perTahap.set(tujuan, []);
              perTahap.get(tujuan).push(item.id);
            }
            for (const [stage, ids] of perTahap) {
              await sb(`items?id=in.(${ids.join(",")})`, {
                method: "PATCH",
                body: JSON.stringify({ rak_code: rakCode, stage }),
              });
            }
          }, `${rows.length} barang ditempatkan di rak ${rakCode}`);
        }}
      />
    );
  }

  if (modal.type === "advance-rak-ulang") {
    return (
      <TempatkanRakForm
        item={modal.item}
        rakList={rakList}
        penempatan={penempatan}
        skuMaster={skuMaster}
        onClose={close}
        saving={saving}
        onSubmit={(rakCode, qty) =>
          run(async () => {
            // SKU ini sudah pernah melewati tahap "rak" sebelumnya — rak lamanya
            // sudah ditimpa SKU lain. Cukup catat penempatan baru; stage item
            // tidak diubah karena barangnya sendiri sudah lanjut ke tahap berikutnya.
            await sb("penempatan", {
              method: "POST",
              body: JSON.stringify({ sku: modal.item.sku, rak_code: rakCode, qty }),
            });
          }, "Barang ditempatkan ulang di rak baru")
        }
      />
    );
  }

  if (modal.type === "pindah-rak") {
    return (
      <PindahRakForm
        item={modal.item}
        rakList={rakList}
        penempatan={penempatan}
        skuMaster={skuMaster}
        onClose={close}
        saving={saving}
        onSubmit={(rakBaru, qtyPindahRaw, aksi) =>
          run(async () => {
            // Boleh pindah/keluarkan SEBAGIAN qty saja (sisanya tetap di rak asal) —
            // dipakai saat rak asal masih dipakai barang lain atau memang cuma
            // sebagian yang mau diproses. Kalau qty yang diproses = seluruh qty
            // baris asal, perilakunya sama seperti sebelumnya (rak asal jadi kosong).
            const baris = (penempatan || []).find((p) => p.id === modal.item.penempatanId);
            const totalQty = Number(baris?.qty) || 0;
            const qtyPindah = Math.min(Math.max(Number(qtyPindahRaw) || 0, 1), totalQty);
            const sisaDiAsal = totalQty - qtyPindah;

            if (aksi === "keluar") {
              // Dikeluarkan dari rak — TIDAK dipindah ke rak lain manapun. Cukup
              // kurangi/hapus baris penempatan asal; tidak ada baris baru dibuat.
              // Stok SKU di sku_master tidak berubah, jadi selisihnya otomatis
              // muncul lagi sebagai "sisa di gudang" (lihat barangSisaDiGudang).
              if (sisaDiAsal <= 0) {
                await sb(`penempatan?id=eq.${modal.item.penempatanId}`, { method: "DELETE" });
                // Rak asalnya beneran kosong sekarang (bukan cuma dikurangi) —
                // catat biar Cek Marketplace bisa notif "Rak Jadi Kosong".
                await sb("rak_events", {
                  method: "POST",
                  body: JSON.stringify({ sku: modal.item.sku, jenis: "keluar", rak_dari: modal.item.rakLama, rak_baru: null }),
                });
              } else {
                await sb(`penempatan?id=eq.${modal.item.penempatanId}`, {
                  method: "PATCH",
                  body: JSON.stringify({ qty: sisaDiAsal }),
                });
              }
              return;
            }

            // Kalau rak tujuan sudah punya baris penempatan utk SKU yang SAMA PERSIS,
            // gabungkan qty yang dipindah ke baris itu (tambahkan), bukan bikin baris baru.
            const tujuanSama = (penempatan || []).find(
              (p) => p.rak_code === rakBaru && p.sku === modal.item.sku && p.id !== modal.item.penempatanId
            );

            if (sisaDiAsal <= 0) {
              // Pindah semua qty — rak asal jadi kosong.
              if (tujuanSama) {
                const qtyGabung = (Number(tujuanSama.qty) || 0) + qtyPindah;
                await sb(`penempatan?id=eq.${tujuanSama.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ qty: qtyGabung }),
                });
                await sb(`penempatan?id=eq.${modal.item.penempatanId}`, { method: "DELETE" });
              } else {
                await sb(`penempatan?id=eq.${modal.item.penempatanId}`, {
                  method: "PATCH",
                  body: JSON.stringify({ rak_code: rakBaru }),
                });
              }
              // Catat perpindahan (rak asal beneran kosong sekarang) biar Cek
              // Marketplace bisa notif "SKU Pindah Rak" & "Rak Jadi Kosong".
              await sb("rak_events", {
                method: "POST",
                body: JSON.stringify({ sku: modal.item.sku, jenis: "pindah", rak_dari: modal.item.rakLama, rak_baru: rakBaru }),
              });
            } else {
              // Pindah sebagian — kurangi qty di rak asal, tambahkan/buat baris di rak tujuan.
              await sb(`penempatan?id=eq.${modal.item.penempatanId}`, {
                method: "PATCH",
                body: JSON.stringify({ qty: sisaDiAsal }),
              });
              if (tujuanSama) {
                const qtyGabung = (Number(tujuanSama.qty) || 0) + qtyPindah;
                await sb(`penempatan?id=eq.${tujuanSama.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ qty: qtyGabung }),
                });
              } else {
                await sb("penempatan", {
                  method: "POST",
                  body: JSON.stringify({ sku: modal.item.sku, rak_code: rakBaru, qty: qtyPindah }),
                });
              }
            }
          }, aksi === "keluar" ? "SKU dikeluarkan dari rak, tercatat sebagai sisa di gudang" : "SKU dipindahkan ke rak baru")
        }
      />
    );
  }

  if (modal.type === "advance-verifikasi") {
    return (
      <VerifikasiForm
        item={modal.item}
        onClose={close}
        saving={saving}
        onSubmit={(file) =>
          run(async () => {
            // Nama file foto dibuat dari SKU barang (bukan id internal) supaya langsung
            // gampang dikenali di Storage. Kalau SKU-nya sama diupload ulang, filenya
            // akan menimpa foto lama (x-upsert sudah aktif di sbUploadFoto) — sengaja
            // dibolehkan supaya user bisa memperbaiki sendiri kalau salah upload foto.
            const skuSafe = (modal.item.sku || modal.item.id).replace(/[^a-zA-Z0-9-_]/g, "-");
            const fotoDikompres = await kompresFotoProduk(file);
            const extAkhir = (fotoDikompres.name.split(".").pop() || "jpg").toLowerCase();
            const path = `${skuSafe}.${extAkhir}`;
            const url = await sbUploadFoto(fotoDikompres, path);
            if (modal.item._virtualInduk) {
              // SKU Induk belum punya baris barang (tidak lewat alur barang masuk): buat satu baris (jumlah 0) sebagai
              // pembawa foto, langsung ke tahap Marketplace (lihat FotoProduk.jsx).
              await sb("items", {
                method: "POST",
                body: JSON.stringify({
                  tanggal: hariIniLokal(),
                  gudang: "Pembelian",
                  jumlah: 0,
                  sku: modal.item.sku,
                  foto_url: url,
                  stage: "marketplace",
                  perlu_foto_ulang: false,
                }),
              });
            } else {
              await sb(`items?id=eq.${modal.item.id}`, {
                method: "PATCH",
                body: JSON.stringify({ foto_url: url, stage: "marketplace", perlu_foto_ulang: false }),
              });
            }
          }, "Foto verifikasi tersimpan")
        }
      />
    );
  }

  // VERIFIKASI FOTO LEWAT SKU INDUK. Foto induk disimpan seperti "advance-verifikasi", lalu SKU isi (anak) yang dipilih
  // ikut memakai foto induk (salinan file sendiri supaya foto anak tidak ikut berubah kalau foto induk diganti nanti)
  // atau memakai foto sendiri kalau diberikan. Anak yang tidak dipilih tidak disentuh.
  if (modal.type === "advance-verifikasi-induk") {
    return (
      <VerifikasiIndukForm
        item={modal.item}
        anak={modal.anak || []}
        onClose={close}
        saving={saving}
        onSubmit={({ indukFile, anakPilihan }) =>
          run(async () => {
            const aman = (t) => String(t || "").replace(/[^a-zA-Z0-9-_]/g, "-");
            const fotoInduk = await kompresFotoProduk(indukFile);
            const ext = (fotoInduk.name.split(".").pop() || "jpg").toLowerCase();
            const urlInduk = await sbUploadFoto(fotoInduk, `${aman(modal.item.sku || modal.item.id)}.${ext}`);
            if (modal.item._virtualInduk) {
              await sb("items", {
                method: "POST",
                body: JSON.stringify({
                  tanggal: hariIniLokal(),
                  gudang: "Pembelian",
                  jumlah: 0,
                  sku: modal.item.sku,
                  foto_url: urlInduk,
                  stage: "marketplace",
                  perlu_foto_ulang: false,
                }),
              });
            } else {
              await sb(`items?id=eq.${modal.item.id}`, {
                method: "PATCH",
                body: JSON.stringify({ foto_url: urlInduk, stage: "marketplace", perlu_foto_ulang: false }),
              });
            }
            let urlBersama = null;
            for (const { item: a, file } of anakPilihan) {
              let url;
              if (file) {
                const kecil = await kompresFotoProduk(file);
                const e2 = (kecil.name.split(".").pop() || "jpg").toLowerCase();
                url = await sbUploadFoto(kecil, `${aman(a.sku || a.id)}.${e2}`);
              } else {
                if (!urlBersama) urlBersama = await sbUploadFoto(fotoInduk, `induk-${aman(modal.item.sku)}-${Date.now()}.${ext}`);
                url = urlBersama;
              }
              await sb(`items?id=eq.${a.id}`, {
                method: "PATCH",
                body: JSON.stringify({ foto_url: url, stage: "marketplace", perlu_foto_ulang: false }),
              });
            }
          }, anakPilihan.length ? `Foto induk tersimpan, ${anakPilihan.length} SKU isi ikut difoto` : "Foto induk tersimpan")
        }
      />
    );
  }

  // VERIFIKASI FOTO — BANYAK SKU SEKALIGUS. Dibuka dari halaman Pemotretan
  // waktu admin centang lebih dari satu SKU lalu upload SATU foto untuk
  // semuanya. Filenya diberi nama sendiri (bukan nama SKU seperti verifikasi
  // satuan di atas) karena satu file ini memang mewakili banyak SKU
  // sekaligus — lalu URL yang sama di-PATCH ke tiap item terpilih satu-satu.
  if (modal.type === "advance-verifikasi-banyak") {
    const itemsTerpilih = modal.items || [];
    return (
      <VerifikasiBanyakForm
        items={itemsTerpilih}
        onClose={close}
        saving={saving}
        onSubmit={(file) =>
          run(async () => {
            const fotoDikompres = await kompresFotoProduk(file);
            const extAkhir = (fotoDikompres.name.split(".").pop() || "jpg").toLowerCase();
            const path = `multi-${Date.now()}.${extAkhir}`;
            const url = await sbUploadFoto(fotoDikompres, path);
            for (const it of itemsTerpilih) {
              await sb(`items?id=eq.${it.id}`, {
                method: "PATCH",
                body: JSON.stringify({ foto_url: url, stage: "marketplace", perlu_foto_ulang: false }),
              });
            }
          }, `Foto verifikasi tersimpan untuk ${itemsTerpilih.length} SKU`)
        }
      />
    );
  }

  if (modal.type === "barang-keluar") {
    return (
      <BarangKeluarForm
        item={modal.item}
        onClose={close}
        saving={saving}
        onSubmit={(qty, note) =>
          run(async () => {
            const existing = skuMaster.find((s) => s.sku === modal.item.sku);
            const stokSaatIni = existing ? existing.stok : modal.item.stok;
            const stokBaru = Math.max(stokSaatIni - qty, 0);
            await sb(`sku_master?id=eq.${modal.item.id}`, {
              method: "PATCH",
              body: JSON.stringify({ stok: stokBaru }),
            });
            await sb("stock_history", {
              method: "POST",
              body: JSON.stringify({
                sku: modal.item.sku,
                type: "keluar",
                qty_before: stokSaatIni,
                qty_change: -qty,
                qty_after: stokBaru,
                note,
              }),
            });
            // Samakan qty di rak (FIFO: rak paling lama ditempatkan duluan
            // yang dikurangi) supaya Peta Rak tetap sinkron dengan stok baru.
            // Baris penempatan yang qty-nya habis TIDAK dihapus lagi — cuma
            // di-PATCH qty jadi 0, supaya rak itu tetap "menandai" SKU apa
            // yang biasa ada di situ (Peta Rak menampilkannya sebagai
            // "Habis", bukan langsung hilang seolah rak-nya kosong bebas).
            const rencana = rencanaKurangiRak(modal.item.sku, qty, penempatan);
            for (const r of rencana) {
              await sb(`penempatan?id=eq.${r.id}`, {
                method: "PATCH",
                body: JSON.stringify({ qty: Math.max(r.qtyBaru, 0) }),
              });
              if (r.qtyBaru <= 0) {
                const baris = (penempatan || []).find((p) => p.id === r.id);
                // Rak-nya habis — catat biar Cek Marketplace bisa notif
                // "Rak Jadi Kosong" (dipakai sebagai notifikasi restock juga).
                if (baris) {
                  await sb("rak_events", {
                    method: "POST",
                    body: JSON.stringify({ sku: modal.item.sku, jenis: "keluar", rak_dari: baris.rak_code, rak_baru: null }),
                  });
                }
              }
            }
          }, "Barang keluar dicatat, stok diperbarui")
        }
      />
    );
  }

  if (modal.type === "pilih-harga") {
    const s = modal.item;
    return (
      <PilihHargaModal
        item={s}
        settings={settings}
        saving={saving}
        onClose={close}
        onConfirm={(hargaTerpilih) => {
          // Berubah beneran cuma kalau yang dipilih itu Harga Baru — kalau yang
          // dipilih Harga Lama, harga_asli akhirnya sama persis dengan sebelumnya
          // (tidak ada perubahan), jadi tidak perlu foto ulang sama sekali.
          const hargaBerubah = hargaTerpilih !== s.harga_asli;
          return run(async () => {
            if (!settings) throw new Error("Pengaturan harga belum termuat");
            const harga = calcHarga(hargaTerpilih, settings);
            // Snapshot harga lama (s.harga_asli, sebelum diubah) & baru
            // (hargaTerpilih) langsung di barangnya sendiri — lihat
            // penjelasan lengkap di resolveHargaSku (lib/api.js) kenapa
            // tidak bisa mengandalkan sku_master.harga_asli_baru lagi.
            await resolveHargaSku(s.sku, hargaBerubah, s.harga_asli, hargaTerpilih);
            // Baru sekarang harga_asli_baru boleh di-null-kan — keputusan
            // sudah final & barang yang perlu tahu perbandingan harga sudah
            // ditandai perlu_foto_ulang di atas.
            await sb(`sku_master?id=eq.${s.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                harga_asli: hargaTerpilih,
                harga_dasar: harga.hargaDasar,
                hpp: harga.hpp,
                grosir: harga.grosir,
                tengah: harga.tengah,
                ecer: harga.ecer,
                harga_asli_baru: null,
              }),
            });
          }, hargaBerubah
            ? "Harga SKU diperbarui, barang yang sudah difoto ditarik balik ke Pemotretan"
            : "Harga lama tetap dipakai, barang yang tertahan langsung Selesai (tidak perlu difoto ulang)");
        }}
      />
    );
  }

  if (modal.type === "edit-harga") {
    const s = modal.item;
    // Lapis keamanan kedua di sisi UI — tombol pemicu di SkuHarga.jsx sudah
    // disembunyikan untuk role selain superadmin, tapi modal ini juga dijaga
    // sendiri kalau-kalau modal.type ini terpanggil dari jalur lain.
    if (!bisa(session?.role, "sku.edit_harga_langsung")) {
      return (
        <ModalShell title="Tidak Diizinkan" onClose={close}>
          <p className="text-xs text-slate-400">Edit harga langsung hanya bisa dilakukan oleh Super Admin.</p>
        </ModalShell>
      );
    }
    return (
      <EditHargaModal
        item={s}
        settings={settings}
        saving={saving}
        onClose={close}
        onConfirm={(patch) => {
          const hargaBerubah = patch.harga_asli !== s.harga_asli;
          return run(async () => {
            if (!settings) throw new Error("Pengaturan harga belum termuat");
            // Snapshot harga lama/baru di barangnya sendiri — lihat
            // resolveHargaSku (lib/api.js) untuk alasannya.
            await resolveHargaSku(s.sku, hargaBerubah, s.harga_asli, patch.harga_asli);
            await sb(`sku_master?id=eq.${s.id}`, {
              method: "PATCH",
              body: JSON.stringify({ ...patch, harga_asli_baru: null }),
            });
          }, hargaBerubah
            ? "Harga SKU diperbarui, barang yang sudah difoto ditarik balik ke Pemotretan"
            : "Harga SKU disimpan (nilainya sama), tidak ada barang yang perlu foto ulang");
        }}
      />
    );
  }

  if (modal.type === "stok-opname") {
    const s = modal.item;
    const qtyFisik = modal.qtyFisik;
    const stokSistem = s.stok || 0;
    const selisih = qtyFisik - stokSistem;
    const bolehOpname = bisa(session?.role, "stok.opname");
    return (
      <ModalShell title="Sesuaikan Stok — Stok Opname" onClose={close}>
        <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
          <div className="text-[11px] text-slate-500">SKU</div>
          <div className="font-mono text-sm text-amber-400">{s.sku}</div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-xs mb-4">
          <div className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
            <div className="text-slate-500">Stok Sistem</div>
            <div className="text-slate-200 font-semibold mt-0.5">{stokSistem}</div>
          </div>
          <div className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
            <div className="text-slate-500">Qty Fisik</div>
            <div className="text-slate-200 font-semibold mt-0.5">{qtyFisik}</div>
          </div>
          <div
            className={`rounded-lg border px-3 py-2 ${
              selisih === 0 ? "border-emerald-500/30 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5"
            }`}
          >
            <div className="text-slate-500">Selisih</div>
            <div className={`font-semibold mt-0.5 ${selisih === 0 ? "text-emerald-400" : "text-amber-400"}`}>
              {selisih > 0 ? `+${selisih}` : selisih}
            </div>
          </div>
        </div>
        <p className="text-xs text-slate-400 mb-4">
          Stok sistem SKU ini akan diubah jadi <span className="text-amber-400 font-medium">{qtyFisik}</span> sesuai
          hasil hitung fisik (stok opname), dan perubahannya dicatat otomatis di Riwayat Stok.
        </p>
        {!bolehOpname && (
          <p className="text-xs text-red-400 mb-3">Akun Anda tidak diizinkan mengubah stok. Laporkan hasil hitung ke owner atau superadmin.</p>
        )}
        <div className="flex gap-2">
          <button
            onClick={close}
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            disabled={saving || !bolehOpname}
            onClick={() =>
              run(async () => {
                await sb("stock_history", {
                  method: "POST",
                  body: JSON.stringify({
                    sku: s.sku,
                    type: "penyesuaian",
                    qty_before: stokSistem,
                    qty_change: selisih,
                    qty_after: qtyFisik,
                    note: "Stok opname",
                  }),
                });
                await sb(`sku_master?id=eq.${s.id}`, {
                  method: "PATCH",
                  // Kalau hasil hitung fisik ternyata masih ada stoknya, aktifkan
                  // lagi SKU-nya (jaga-jaga kalau sebelumnya sempat dinonaktifkan).
                  body: JSON.stringify({ stok: qtyFisik, ...(qtyFisik > 0 ? { nonaktif: false } : {}) }),
                });
                // Kalau hasil opname LEBIH KECIL dari stok sistem, samakan juga
                // qty di rak (FIFO) supaya Peta Rak tidak nunjukkin lebih banyak
                // dari stok yang sebenarnya. Kalau lebih besar (stok nambah),
                // kita TIDAK menebak-nebak taruh selisihnya di rak mana — biarkan
                // muncul di "Sisa di Gudang" supaya ditempatkan manual. Baris rak
                // yang qty-nya habis TIDAK dihapus lagi — cuma di-PATCH ke 0
                // (lihat catatan sama di "Barang Keluar") supaya Peta Rak tetap
                // menandai SKU apa yang biasa ada di rak itu, ditandai "Habis".
                if (selisih < 0) {
                  const rencana = rencanaKurangiRak(s.sku, -selisih, penempatan);
                  for (const r of rencana) {
                    await sb(`penempatan?id=eq.${r.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ qty: Math.max(r.qtyBaru, 0) }),
                    });
                    if (r.qtyBaru <= 0) {
                      const baris = (penempatan || []).find((p) => p.id === r.id);
                      // Rak itu jadi habis akibat penyesuaian stok opname —
                      // catat biar Cek Marketplace bisa notif "Rak Jadi Kosong".
                      if (baris) {
                        await sb("rak_events", {
                          method: "POST",
                          body: JSON.stringify({ sku: s.sku, jenis: "keluar", rak_dari: baris.rak_code, rak_baru: null }),
                        });
                      }
                    }
                  }
                }
              }, "Stok disesuaikan sesuai hasil opname")
            }
            className="flex-1 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50"
          >
            {saving ? "Menyimpan…" : "Sesuaikan Stok"}
          </button>
        </div>
      </ModalShell>
    );
  }

  if (modal.type === "tambah-rak") {
    return (
      <TambahRakForm
        onClose={close}
        saving={saving}
        onSubmit={(vals) =>
          run(async () => {
            await sb("rak", { method: "POST", body: JSON.stringify(vals) });
          }, "Rak ditambahkan")
        }
      />
    );
  }

  if (modal.type === "edit-rak") {
    const r = modal.item;
    return (
      <EditRakForm
        rak={r}
        onClose={close}
        saving={saving}
        onSubmit={(vals) =>
          run(async () => {
            await sb(`rak?id=eq.${r.id}`, { method: "PATCH", body: JSON.stringify(vals) });
            // Kode rak diganti -> samakan rak_code di penempatan & items yang masih
            // menunjuk ke kode lama, supaya tidak ada data yang jadi "anak hilang".
            if (vals.code && vals.code !== r.code) {
              await sb(`penempatan?rak_code=eq.${encodeURIComponent(r.code)}`, {
                method: "PATCH",
                body: JSON.stringify({ rak_code: vals.code }),
              });
              await sb(`items?rak_code=eq.${encodeURIComponent(r.code)}`, {
                method: "PATCH",
                body: JSON.stringify({ rak_code: vals.code }),
              });
            }
          }, "Rak diperbarui")
        }
      />
    );
  }

  if (modal.type === "atur-zona-meja") {
    return (
      <AturZonaForm
        rak={rakList}
        onClose={close}
        saving={saving}
        onSubmit={({ mejaTerpilih, zona }) =>
          run(async () => {
            // 1 request PATCH mencakup semua Meja terpilih sekaligus lewat
            // filter PostgREST "meja=in.(...)" — meja bertipe text, tiap
            // nilai di-encode supaya aman kalau ada spasi/karakter khusus.
            const filterMeja = mejaTerpilih.map((m) => encodeURIComponent(m)).join(",");
            await sb(`rak?meja=in.(${filterMeja})`, {
              method: "PATCH",
              body: JSON.stringify({ zona }),
            });
          }, zona ? "Zona rak diperbarui" : "Meja dikeluarkan dari zona")
        }
      />
    );
  }

  if (modal.type === "hapus-rak") {
    const r = modal.item;
    const pemenang = skuForRak(r.code, penempatan);
    const s = pemenang ? (skuMaster || []).find((x) => x.sku === pemenang) : null;
    const terisi = !!s && s.stok > 0;
    return (
      <ModalShell title={`Hapus Rak — ${r.code}`} onClose={close}>
        {terisi ? (
          <>
            <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
              <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
              <div>
                Rak ini masih berisi SKU <span className="font-mono">{pemenang}</span> ({s.stok}x). Pindahkan atau
                kosongkan dulu isinya sebelum rak ini bisa dihapus.
              </div>
            </div>
            <button
              onClick={close}
              className="w-full py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700"
            >
              Tutup
            </button>
          </>
        ) : (
          <>
            <p className="text-xs text-slate-400 mb-4">
              Rak <span className="font-mono text-slate-200">{r.code}</span> akan dihapus permanen. Tindakan ini
              tidak bisa dibatalkan.
            </p>
            <div className="flex gap-2">
              <button
                onClick={close}
                disabled={saving}
                className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                disabled={saving}
                onClick={() =>
                  run(async () => {
                    // Bersihkan sisa riwayat penempatan (kalau ada, mis. rak pernah
                    // dipakai lalu dikosongkan) sebelum menghapus master rak-nya.
                    await sb(`penempatan?rak_code=eq.${encodeURIComponent(r.code)}`, { method: "DELETE" });
                    await sb(`rak?id=eq.${r.id}`, { method: "DELETE" });
                  }, "Rak dihapus")
                }
                className="flex-1 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
              >
                {saving ? "Menghapus…" : "Ya, Hapus Rak"}
              </button>
            </div>
          </>
        )}
      </ModalShell>
    );
  }

  return null;
}
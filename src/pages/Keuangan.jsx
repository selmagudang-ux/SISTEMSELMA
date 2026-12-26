import { useState, useMemo, useEffect, Fragment } from "react";
import { downloadXlsx } from "../lib/exportData";
import PengaturanUangWeb from "./PengaturanUangWeb";
import { usePersediaanBarang } from "./kasir/persediaanToko";
import { usePersediaanHabisPakai, usePemakaianHabisPakai } from "../lib/persediaanHabisPakai";
import { useDataNeraca, useEkuitasNeraca, pengaturanNeraca } from "../lib/neracaData";
import { Plus, Search, Pencil, Trash2, Check, X, TrendingUp, TrendingDown, Wallet, ArrowRightLeft, Landmark, Download, MessageCircleMore, Copy, FileText, CalendarRange, BarChart3, Scale, RotateCcw, ChevronDown, ChevronRight, Receipt, RefreshCw, ShieldAlert, Paperclip } from "lucide-react";
import { PageHeader, StatCard, EmptyState, inputClass, Badge, InputTanggal, formatTanggalID, ModalShell, suggestKode } from "../components/ui";
import {
  fmtRp,
  ringkasanKeuangan,
  saldoPerRekening,
  petaKasRekening,
  petaLokasiRekening,
  lokasiDariRekening,
  lingkupEntitas,
  petaEntitasRekening,
  entitasDariRekening,
  ENTITAS_DEFAULT,
  kodeEntitasHolding,
  namaUsahaEntitas,
  LOKASI_TANPA,
  kasDariRekening,
  kasTerkait,
  ringkasanPerKas,
  saldoPerKas,
  LABEL_KAS,
  KAS_KECIL,
  KAS_BANK,
  URUTAN_KAS,
  saldoAwalBulan,
  kodeSaldoAwal,
  arusKasPerPeriode,
  breakdownPengeluaranKategori,
  breakdownPemasukanKategori,
  kelompokkanBreakdown,
  laporanBulananData,
  rekapTahunanData,
  laporanLabaRugi,
  setoranSebagaiPemasukan,
  gajiPusatSebagaiPengeluaran,
  saringLabaRugi,
  saranPendapatanLabaRugi,
  tujuanKategori,
  renameRekeningKode,
  renameKategoriKode,
  sb,
} from "../lib/api";
import { useHppPenjualan } from "../lib/hppPenjualan";
import { downloadCsv } from "../lib/api";
import { useKeuanganRentang } from "../lib/useKeuanganRentang";
import { DetailPesananKeuanganModal, petaPesananKeuangan } from "../components/DetailPesananKeuangan";
import { roleLabel, allowedSubMenus, SUB_KEUANGAN_LAMA, PERAN_REKENING, bisa, roleHanyaLihat } from "../lib/constants";
import { TransaksiKas, BukuKas, RekonsiliasiKas } from "./AlurKas";
import { daftarBukti } from "../lib/bukti";
import TombolGabungBukti from "../components/GabungBukti";
import { AntarEntitas, Konsolidasi, RingkasanGrup, KelolaPerusahaan } from "./Holding";
import PenarikanPemilik from "./PenarikanPemilik";
import { buatLaporanNarasi } from "../lib/laporanNarasi";
import { pulihkanTransaksiKeuangan, idTransaksiMasihAda } from "../lib/pulihkanKeuangan";
import { generateLaporanBulananPdf, generateLaporanTahunanPdf } from "../lib/LaporanKeuanganPdf";

// Bikin 1 sel CSV aman: kalau isinya mengandung pemisah (;), tanda kutip,
// atau baris baru, dibungkus tanda kutip dan tanda kutip di dalamnya di-escape.
function csvCell(val) {
  const s = String(val ?? "");
  if (/[;"\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// Susun & unduh laporan transaksi (yang sedang tampil di layar, sesuai
// filter aktif) sebagai file CSV — bisa langsung dibuka di Excel/Sheets.
// Dipisah pakai titik-koma (bukan koma) karena itu default Excel versi
// Indonesia, supaya kolomnya kebaca rapi tanpa perlu diatur manual dulu.
function downloadLaporanCsv({ rows, dari, sampai, ringkasan }) {
  const header = ["Tanggal", "Jenis", "Rekening", "Rekening Tujuan", "Kategori", "Keterangan", "Jumlah"];
  const lines = [header.map(csvCell).join(";")];

  rows.forEach((r) => {
    lines.push(
      [
        r.tanggal,
        r.jenisLabel,
        r.rekeningLabel,
        r.rekeningTujuanLabel || "",
        r.kategoriLabel || "",
        r.keterangan || "",
        r.jumlah,
      ]
        .map(csvCell)
        .join(";")
    );
  });

  lines.push("");
  lines.push([csvCell("Total Kas Masuk"), csvCell(ringkasan.masuk)].join(";"));
  lines.push([csvCell("Total Kas Keluar"), csvCell(ringkasan.keluar)].join(";"));
  lines.push([csvCell("Saldo (Masuk - Keluar)"), csvCell(ringkasan.saldo)].join(";"));

  // Prefix BOM supaya karakter (mis. "→") kebaca benar saat dibuka di Excel Windows.
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `laporan-keuangan_${dari || "awal"}_sd_${sampai || "sekarang"}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Bulan berjalan (YYYY-MM-01 s/d hari ini) sebagai rentang default saat
// halaman pertama dibuka — cukup relevan buat cek arus kas "bulan ini"
// tanpa perlu atur filter dulu, tapi tetap bisa diubah bebas.
function awalBulanIni() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function hariIniIso() {
  return new Date().toISOString().slice(0, 10);
}

// Cari label rekening/kategori dari kode-nya di master data. Kalau kode tidak
// ketemu di daftar (mis. sudah dihapus), tampilkan kode-nya saja sebagai fallback.
export function labelDari(list, kode) {
  if (!kode) return "";
  const found = (list || []).find((m) => m.kode === kode);
  return found ? found.label : kode;
}

// Tab di dalam satu menu (mis. Kas -> Akun Kas | Buku Kas | Rekonsiliasi).
function TabBar({ tabs, aktif, onPilih }) {
  return (
    <div className="flex flex-wrap gap-1.5 mb-4 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onPilih(t.key)}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${aktif === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export default function Keuangan({ sub: subProp, keuanganTransaksi = [], pesananMasuk = [], marketplaceTransaksi = [], master = {}, reload, showToast, setModal, session, mode = "ops", navigasi }) {
  // mode "ops"     = menu Keuangan SELMA, dikunci ke entitas OPS.
  // mode "holding" = menu Keuangan Holding (pembukuan Holding sendiri), dikunci ke entitas Holding.
  // mode "grup"    = menu Perusahaan Grup: Ringkasan/Konsolidasi, Keuangan Perusahaan
  //                  (lihat data perusahaan anak), dan Antar Entitas.
  const modeGrup = mode === "grup";
  const holding = mode === "holding" || modeGrup;

  // Pemegang Saham hanya boleh melihat Konsolidasi (menu lain tidak ada di sidebar,
  // ini pengaman kalau sub tersimpan lama di sessionStorage). Di menu Grup, Pemegang
  // Saham hanya mendapat tab Konsolidasi (lihat TAB_SUB di bawah).
  // Sub-menu Holding juga dibatasi per role (mis. Super Admin hanya Antar Entitas):
  // kalau sub yang diminta tidak diizinkan, jatuh ke sub pertama yang diizinkan.
  const subsBoleh = holding ? allowedSubMenus(session?.role, modeGrup ? "perusahaan" : "holding") : null;
  // Nama sub-menu lama (tersimpan di sessionStorage / tautan lama) dipetakan ke menu hasil penggabungan.
  const lama = SUB_KEUANGAN_LAMA[subProp];
  const subDiminta = lama ? lama.sub : subProp;
  const subValid = modeGrup ? ["grup", "detail", "antar-entitas", "kelola"] : ["transaksi", "kas", "laporan", "pengaturan", ...(holding ? ["penarikan"] : [])];
  const subPilih = session?.role === "pemegang_saham" ? "grup" : subsBoleh && !subsBoleh.includes(subDiminta) ? subsBoleh[0] : subDiminta;
  const sub = subValid.includes(subPilih) ? subPilih : subValid[0];
  // Tab di dalam tiap menu. Pilihan tab diingat per menu selama halaman terbuka.
  const [tabPilih, setTabPilih] = useState({});
  const TAB_SUB = {
    transaksi: [
      { key: "transaksi", label: "Transaksi" },
      { key: "transfer", label: "Transfer Antar Kas" },
    ],
    kas: [
      { key: "akun", label: "Akun Kas" },
      { key: "buku", label: "Buku Kas" },
      { key: "rekonsiliasi", label: "Rekonsiliasi" },
    ],
    pengaturan: [
      { key: "rekening", label: "Rekening & Kategori" },
      { key: "penggunaan", label: "Penggunaan Rekening" },
      { key: "log", label: "Log Keterangan" },
      ...(bisa(session?.role, "keuangan.riwayat_perubahan") ? [{ key: "riwayat", label: "Riwayat Perubahan" }] : []),
    ],
    grup:
      session?.role === "pemegang_saham"
        ? [{ key: "konsolidasi", label: "Konsolidasi" }]
        : [
            { key: "ringkasan", label: "Per Perusahaan" },
            { key: "konsolidasi", label: "Konsolidasi" },
          ],
    // Keuangan Perusahaan (hanya baca): satu perusahaan anak, beberapa tampilan.
    detail: [
      { key: "transaksi", label: "Transaksi" },
      { key: "akun", label: "Akun Kas" },
      { key: "buku", label: "Buku Kas" },
      { key: "laporan", label: "Laporan Keuangan" },
    ],
  };
  const daftarTab = TAB_SUB[sub] || null;
  const tabDiminta = tabPilih[sub] || (lama && lama.sub === sub ? lama.tab : null);
  const tab = daftarTab ? (daftarTab.some((t) => t.key === tabDiminta) ? tabDiminta : daftarTab[0].key) : null;
  const barTab =
    daftarTab && daftarTab.length > 1 ? <TabBar tabs={daftarTab} aktif={tab} onPilih={(k) => setTabPilih((p) => ({ ...p, [sub]: k }))} /> : null;

  // Entitas pembukuan DIKUNCI oleh menu (tidak ada tombol ganti lagi): Keuangan
  // SELMA selalu OPS, menu Holding selalu entitas Holding. Semua halaman hanya
  // menampilkan rekening & transaksi entitas itu. Antar Entitas & Konsolidasi
  // (yang memang butuh data semua entitas) hanya ada di mode Holding.
  const entitasList = master.entitas || [];
  const kodeHolding = kodeEntitasHolding(entitasList);
  // Di menu Holding, perusahaan yang dilihat bisa dipilih: Holding sendiri atau
  // perusahaan anak (mis. SELMA). Keuangan SELMA sendiri tetap selalu OPS.
  const [perusahaanPilih, setPerusahaanPilih] = useState(() => {
    try {
      return sessionStorage.getItem("selma-holding-perusahaan") || "";
    } catch {
      return "";
    }
  });
  // Menu Keuangan Holding selalu membukukan entitas Holding (termasuk Penarikan Pemilik).
  // Pilihan perusahaan hanya ada di Perusahaan Grup > Keuangan Perusahaan (daftar perusahaan anak).
  const perusahaanAnak = entitasList.filter((e) => e.kode !== kodeHolding);
  const kodeAktif = !holding
    ? session?.entitas || ENTITAS_DEFAULT // akun terikat ke 1 PT: Keuangan dikunci ke PT-nya
    : modeGrup && sub === "detail"
      ? perusahaanAnak.some((e) => e.kode === perusahaanPilih) ? perusahaanPilih : perusahaanAnak[0]?.kode || ""
      : kodeHolding;
  const gantiPerusahaan = (kode) => {
    setPerusahaanPilih(kode);
    try {
      sessionStorage.setItem("selma-holding-perusahaan", kode);
    } catch {}
  };
  // Akun Pemilik & Pemegang Saham hanya melihat (pagar sebenarnya ada di sb() di lib/api.js;
  // di sini cuma supaya tombol tambah/ubah tidak membuka form yang akan ditolak).
  // Pemilik: read-only di SELMA, tapi bisa membukukan entitas Holding (akun kas, transaksi).
  const bacaSaja = roleHanyaLihat(session?.role) && !(session?.role === "owner" && kodeAktif === kodeHolding);
  // Pengecualian: di Holding → Antar Entitas, Pemilik boleh mengubah/menghapus transfer
  // arah Holding → perusahaan (tombolnya sendiri disaring per arah di pages/Holding.jsx).
  const adaPengecualianOwner = modeGrup && sub === "antar-entitas" && session?.role === "owner";
  const setModalAman = bacaSaja && !adaPengecualianOwner ? () => showToast?.("Akun ini hanya bisa melihat data (read-only).", "err") : setModal;
  // Form transaksi (ModalRouter) membaca entitas aktif dari sini untuk membatasi
  // pilihan rekening & memetakan rekening baru ke entitas yang benar.
  useEffect(() => {
    try {
      sessionStorage.setItem("selma-entitas", kodeAktif);
    } catch {}
  }, [kodeAktif]);
  const lingkup = useMemo(
    () => lingkupEntitas(keuanganTransaksi, master, kodeAktif),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keuanganTransaksi, master.rekening, master.rekening_entitas, master.entitas, kodeAktif]
  );
  const bungkus = (node, bar = null) => (
    <div>
      {holding && bacaSaja && !adaPengecualianOwner && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-sky-300 bg-sky-500/5 border border-sky-500/20">
          Mode lihat saja — akun ini tidak bisa menambah atau mengubah data.
        </div>
      )}
      {modeGrup && sub === "detail" && perusahaanAnak.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-[11px] text-slate-500">Perusahaan:</span>
          <div className="flex flex-wrap gap-1.5 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
            {perusahaanAnak.map((e) => (
              <button
                key={e.kode}
                type="button"
                onClick={() => gantiPerusahaan(e.kode)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${kodeAktif === e.kode ? "bg-amber-500/15 text-amber-400" : "text-slate-400 hover:text-slate-200"}`}
              >
                {e.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {bar}
      {node}
    </div>
  );

  // Menu Holding tanpa entitas Holding = pembukuan Holding belum disiapkan.
  // Jangan jatuh ke data tanpa batas (itu akan menampilkan data OPS di Holding).
  if (holding && !kodeHolding) {
    return (
      <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 text-amber-400 text-xs px-4 py-3">
        Entitas Holding belum diatur. Jalankan <span className="font-mono">fase4_holding.sql</span> di database, lalu muat ulang halaman.
      </div>
    );
  }

  if (sub === "pengaturan") {
    if (tab === "riwayat") {
      return (
        <div>
          {barTab}
          <RiwayatPerubahan master={master} session={session} reload={reload} showToast={showToast} />
        </div>
      );
    }
    if (tab === "penggunaan") {
      return bungkus(<PenggunaanRekening master={lingkup.master} entitasKode={kodeAktif} kodeHolding={kodeHolding} reload={reload} showToast={showToast} tambahan={<PengaturanUangWeb kelasPilihan={inputClass} master={lingkup.master} entitasKode={kodeAktif} showToast={showToast} />} />, barTab);
    }
    if (tab === "log") {
      return bungkus(<LogKeterangan keuanganTransaksi={lingkup.transaksi} master={lingkup.master} reload={reload} showToast={showToast} />, barTab);
    }
    return bungkus(<RekeningKategori master={lingkup.master} entitasKode={kodeAktif} reload={reload} showToast={showToast} />, barTab);
  }
  if (sub === "kas") {
    if (tab === "buku") {
      return bungkus(<BukuKas keuanganTransaksi={lingkup.transaksi} master={lingkup.master} showToast={showToast} />, barTab);
    }
    if (tab === "rekonsiliasi") {
      return bungkus(<RekonsiliasiKas keuanganTransaksi={lingkup.transaksi} master={lingkup.master} reload={reload} showToast={showToast} session={session} />, barTab);
    }
    // entitas: [] = sembunyikan kolom pilih entitas (entitas sudah dikunci oleh menu).
    return bungkus(<AkunKas keuanganTransaksi={lingkup.transaksi} master={{ ...lingkup.master, entitas: [] }} reload={reload} showToast={showToast} />, barTab);
  }
  if (modeGrup && sub === "detail") {
    if (!kodeAktif) {
      return <div className="rounded-xl border border-slate-800 bg-slate-900 text-slate-400 text-xs px-4 py-3">Belum ada perusahaan anak yang terdaftar di grup.</div>;
    }
    if (tab === "akun") {
      return bungkus(<AkunKas keuanganTransaksi={lingkup.transaksi} master={{ ...lingkup.master, entitas: [] }} reload={reload} showToast={showToast} />, barTab);
    }
    if (tab === "buku") {
      return bungkus(<BukuKas keuanganTransaksi={lingkup.transaksi} master={lingkup.master} showToast={showToast} />, barTab);
    }
    if (tab === "laporan") {
      return bungkus(
        <LaporanKeuangan keuanganTransaksi={lingkup.transaksi} marketplaceTransaksi={marketplaceTransaksi} pesananMasuk={pesananMasuk} master={lingkup.master} entitasKode={kodeAktif} reload={reload} showToast={showToast} />,
        barTab
      );
    }
    return bungkus(<Transaksi keuanganTransaksi={lingkup.transaksi} pesananMasuk={pesananMasuk} master={lingkup.master} setModal={setModalAman} showToast={showToast} reload={reload} bolehGabungBukti={!bacaSaja || adaPengecualianOwner} namaUsaha={namaUsahaEntitas(lingkup.master, kodeAktif || ENTITAS_DEFAULT)} />, barTab);
  }
  if (modeGrup && sub === "grup") {
    return (
      <div>
        {barTab}
        {tab === "konsolidasi" ? (
          <Konsolidasi keuanganTransaksi={keuanganTransaksi} master={master} />
        ) : (
          <RingkasanGrup
            keuanganTransaksi={keuanganTransaksi}
            master={master}
            onBuka={(kode) => {
              if (kode === kodeHolding) navigasi?.("holding", "transaksi");
              else {
                gantiPerusahaan(kode);
                navigasi?.("perusahaan", "detail");
              }
            }}
          />
        )}
      </div>
    );
  }
  if (!modeGrup && holding && sub === "penarikan") {
    return <PenarikanPemilik keuanganTransaksi={keuanganTransaksi} master={master} reload={reload} showToast={showToast} setModal={setModalAman} role={session?.role} />;
  }
  if (modeGrup && sub === "kelola") {
    return <KelolaPerusahaan master={master} reload={reload} showToast={showToast} />;
  }
  if (modeGrup && sub === "antar-entitas") {
    return <AntarEntitas keuanganTransaksi={keuanganTransaksi} master={master} reload={reload} showToast={showToast} setModal={setModalAman} role={session?.role} entitasAkun={session?.entitas} session={session} />;
  }
  if (sub === "laporan") {
    return bungkus(
      <LaporanKeuangan
        keuanganTransaksi={lingkup.transaksi}
        marketplaceTransaksi={marketplaceTransaksi}
        pesananMasuk={pesananMasuk}
        master={lingkup.master}
        entitasKode={kodeAktif}
        reload={reload}
        showToast={showToast}
      />
    );
  }
  if (tab === "transfer") {
    return bungkus(<TransaksiKas keuanganTransaksi={lingkup.transaksi} master={lingkup.master} reload={reload} showToast={showToast} setModal={setModalAman} />, barTab);
  }
  return bungkus(
    <Transaksi keuanganTransaksi={lingkup.transaksi} pesananMasuk={pesananMasuk} master={lingkup.master} setModal={setModalAman} showToast={showToast} reload={reload} bolehGabungBukti={!bacaSaja || adaPengecualianOwner} namaUsaha={namaUsahaEntitas(lingkup.master, kodeAktif || ENTITAS_DEFAULT)} />,
    barTab
  );
}

// Modal "Laporan Sederhana" — menampilkan ringkasan keuangan sebagai narasi
// bahasa awam (bukan tabel angka), lengkap dengan tombol salin & kirim WhatsApp.
function LaporanNarasiModal({ teks, onClose, showToast }) {
  const [disalin, setDisalin] = useState(false);

  const salinTeks = async () => {
    try {
      await navigator.clipboard.writeText(teks);
      setDisalin(true);
      showToast?.("Teks laporan disalin");
      setTimeout(() => setDisalin(false), 2000);
    } catch {
      showToast?.("Gagal menyalin, coba salin manual", "err");
    }
  };

  const kirimWhatsapp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(teks)}`, "_blank");
  };

  return (
    <ModalShell title="Laporan Keuangan — Ringkasan Sederhana" onClose={onClose}>
      <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5 mb-3 max-h-[50vh] overflow-y-auto">
        <pre className="text-xs text-slate-300 whitespace-pre-wrap font-sans leading-relaxed">{teks}</pre>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={salinTeks}
          className="flex items-center justify-center gap-1.5 border border-slate-700 hover:border-slate-600 text-slate-200 text-xs font-semibold py-2.5 rounded-lg"
        >
          <Copy size={14} /> {disalin ? "Tersalin!" : "Salin Teks"}
        </button>
        <button
          onClick={kirimWhatsapp}
          className="flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold py-2.5 rounded-lg"
        >
          <MessageCircleMore size={14} /> Kirim via WhatsApp
        </button>
      </div>
    </ModalShell>
  );
}

// Grafik batang arus kas: dua batang (masuk & keluar) per kelompok tanggal.
// Skala sumbu-Y otomatis dibulatkan (1/2/5 × 10^n) supaya garis bantu rapi.
// Lebar SVG pakai viewBox tetap (responsif lewat CSS), dengan scroll horizontal
// kalau kelompoknya banyak supaya label tanggal tidak berdesakan.
export function GrafikArusKas({ mode, data }) {
  const [hover, setHover] = useState(null);

  if (!data || data.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 p-6 text-center text-slate-500 text-sm mb-5">
        Belum ada transaksi pada rentang ini untuk ditampilkan sebagai grafik.
      </div>
    );
  }

  const H = 220;
  const marginLeft = 46;
  const marginBottom = 30;
  const marginTop = 16;
  const marginRight = 12;
  const minGroupW = 46;
  const chartW = Math.max(560, data.length * minGroupW) - marginLeft - marginRight;
  const W = chartW + marginLeft + marginRight;
  const chartH = H - marginTop - marginBottom;

  const nilaiMax = Math.max(1, ...data.flatMap((d) => [d.masuk, d.keluar]));
  const niceMax = (() => {
    const pow = Math.pow(10, Math.floor(Math.log10(nilaiMax)));
    const norm = nilaiMax / pow;
    const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    return niceNorm * pow;
  })();

  const groupW = chartW / data.length;
  const barW = Math.min(18, groupW * 0.3);
  const gap = 4;
  const y = (v) => marginTop + chartH - (v / niceMax) * chartH;
  const skalaLabel = (v) =>
    v >= 1000000 ? `${v / 1000000}jt` : v >= 1000 ? `${Math.round(v / 1000)}rb` : `${Math.round(v)}`;
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => niceMax * f);
  const labelStep = Math.max(1, Math.ceil(data.length / 14));

  return (
    <div className="rounded-xl border border-slate-800 p-4 mb-5 bg-slate-900/30">
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <div className="text-xs text-slate-400">
          Arus Kas {mode === "harian" ? "per Hari" : "per Minggu"} — Masuk vs Keluar
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="flex items-center gap-1.5 text-emerald-400">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Masuk
          </span>
          <span className="flex items-center gap-1.5 text-red-400">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-500 inline-block" /> Keluar
          </span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: W, minWidth: "100%" }}>
          {gridLines.map((g, i) => (
            <g key={i}>
              <line x1={marginLeft} x2={W - marginRight} y1={y(g)} y2={y(g)} stroke="#1e293b" strokeWidth="1" />
              <text x={marginLeft - 6} y={y(g) + 3} textAnchor="end" fontSize="9" fill="#64748b">
                {skalaLabel(g)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = marginLeft + i * groupW + groupW / 2;
            const xMasuk = cx - gap / 2 - barW;
            const xKeluar = cx + gap / 2;
            const isHover = hover === i;
            return (
              <g
                key={d.key}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                style={{ cursor: "pointer" }}
              >
                <rect x={xMasuk} width={barW} y={y(d.masuk)} height={Math.max(0, y(0) - y(d.masuk))} rx="2" fill="#10b981" opacity={hover === null || isHover ? 1 : 0.35} />
                <rect x={xKeluar} width={barW} y={y(d.keluar)} height={Math.max(0, y(0) - y(d.keluar))} rx="2" fill="#ef4444" opacity={hover === null || isHover ? 1 : 0.35} />
                <text x={cx} y={H - marginBottom + 14} textAnchor="middle" fontSize="9" fill="#64748b">
                  {i % labelStep === 0 ? d.label : ""}
                </text>
                {isHover && (
                  <g>
                    <rect x={Math.min(Math.max(cx - 58, marginLeft), W - marginRight - 116)} y={marginTop} width="116" height="34" rx="4" fill="#0f172a" stroke="#334155" />
                    <text x={Math.min(Math.max(cx, marginLeft + 58), W - marginRight - 58)} y={marginTop + 13} textAnchor="middle" fontSize="9" fill="#34d399">
                      Masuk: {fmtRp(d.masuk)}
                    </text>
                    <text x={Math.min(Math.max(cx, marginLeft + 58), W - marginRight - 58)} y={marginTop + 25} textAnchor="middle" fontSize="9" fill="#f87171">
                      Keluar: {fmtRp(d.keluar)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

const WARNA_KATEGORI = ["#10b981", "#0ea5e9", "#f59e0b", "#8b5cf6", "#f43f5e", "#06b6d4", "#84cc16", "#f97316"];
const WARNA_LAINNYA = "#64748b";

function titikLingkaran(cx, cy, r, sudutDerajat) {
  const rad = ((sudutDerajat - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

// Path SVG untuk satu potongan donat, dari sudutAwal ke sudutAkhir (derajat, 0 = jam 12).
function potonganDonat(cx, cy, rLuar, rDalam, sudutAwal, sudutAkhir) {
  const besar = sudutAkhir - sudutAwal <= 180 ? 0 : 1;
  const aLuar = titikLingkaran(cx, cy, rLuar, sudutAkhir);
  const bLuar = titikLingkaran(cx, cy, rLuar, sudutAwal);
  const aDalam = titikLingkaran(cx, cy, rDalam, sudutAwal);
  const bDalam = titikLingkaran(cx, cy, rDalam, sudutAkhir);
  return [
    `M ${aLuar.x} ${aLuar.y}`,
    `A ${rLuar} ${rLuar} 0 ${besar} 0 ${bLuar.x} ${bLuar.y}`,
    `L ${aDalam.x} ${aDalam.y}`,
    `A ${rDalam} ${rDalam} 0 ${besar} 1 ${bDalam.x} ${bDalam.y}`,
    "Z",
  ].join(" ");
}

// Breakdown per kategori (dipakai untuk Pengeluaran maupun Pemasukan): donat +
// daftar persentase. Kategori di luar 6 besar digabung jadi "Lainnya" di donat
// (biar potongannya tidak terlalu tipis/rapat), tapi daftar di sisi kanan
// tetap menampilkan semua kategori.
export function BreakdownKategori({ total, data, judul, kosong, onKategoriClick, kelas = "mb-5", tanpaScroll = false }) {
  const [hover, setHover] = useState(null);

  if (total === 0 || data.length === 0) {
    return (
      <div className={`rounded-xl border border-slate-800 p-6 text-center text-slate-500 text-sm ${kelas}`}>
        {kosong || "Belum ada transaksi pada rentang ini untuk ditampilkan."}
      </div>
    );
  }

  const TOP_N = 6;
  const utama = data.slice(0, TOP_N);
  const sisa = data.slice(TOP_N);
  const jumlahLainnya = sisa.reduce((a, d) => a + d.jumlah, 0);
  const slices = jumlahLainnya > 0
    ? [...utama, { kode: "__lainnya__", label: `Lainnya (${sisa.length} kategori)`, jumlah: jumlahLainnya, persen: (jumlahLainnya / total) * 100 }]
    : utama;

  const cx = 60, cy = 60, rLuar = 58, rDalam = 34;
  let kumulatif = 0;
  const arcs = slices.map((s, i) => {
    const awal = (kumulatif / 100) * 360;
    kumulatif += s.persen;
    const akhir = (kumulatif / 100) * 360;
    const warna = s.kode === "__lainnya__" ? WARNA_LAINNYA : WARNA_KATEGORI[i % WARNA_KATEGORI.length];
    return { ...s, path: potonganDonat(cx, cy, rLuar, rDalam, awal, akhir), warna, idx: i };
  });

  const aktif = hover !== null ? arcs[hover] : null;

  return (
    <div className={`rounded-xl border border-slate-800 p-4 bg-slate-900/30 ${kelas}`}>
      <div className="text-xs text-slate-400 mb-3">{judul || "Per Kategori"}</div>
      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
        <div className="relative shrink-0">
          <svg viewBox="0 0 120 120" width="150" height="150">
            {arcs.map((a) => (
              <path
                key={a.kode || a.label}
                d={a.path}
                fill={a.warna}
                opacity={hover === null || hover === a.idx ? 1 : 0.35}
                onMouseEnter={() => setHover(a.idx)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onKategoriClick && a.kode !== "__lainnya__" && onKategoriClick(a)}
                style={{ cursor: onKategoriClick && a.kode !== "__lainnya__" ? "pointer" : "default" }}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-2 text-center">
            {aktif ? (
              <>
                <div className="text-[10px] text-slate-400 leading-tight truncate max-w-[70px]">{aktif.label}</div>
                <div className="text-xs font-semibold text-slate-100">{Math.round(aktif.persen)}%</div>
              </>
            ) : (
              <>
                <div className="text-[10px] text-slate-500">Total</div>
                <div className="text-xs font-semibold text-slate-100">{fmtRp(total)}</div>
              </>
            )}
          </div>
        </div>

        <div className={`w-full flex-1 space-y-2 pr-1 ${tanpaScroll ? "" : "max-h-52 overflow-y-auto"}`}>
          {data.map((d, i) => {
            const warna = i < TOP_N ? WARNA_KATEGORI[i % WARNA_KATEGORI.length] : WARNA_LAINNYA;
            const idxSlice = i < TOP_N ? i : arcs.length - 1;
            return (
              <div
                key={d.kode || d.label}
                className={onKategoriClick ? "cursor-pointer hover:bg-slate-800/40 rounded-md -mx-1 px-1 py-0.5" : ""}
                onMouseEnter={() => setHover(idxSlice)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onKategoriClick && onKategoriClick(d)}
              >
                <div className="flex items-center justify-between text-xs mb-0.5">
                  <span className="flex items-center gap-1.5 text-slate-300 truncate">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: warna }} />
                    <span className="truncate">{d.label}</span>
                    {d.isGrup && (
                      <span className="text-[10px] text-slate-500 shrink-0">{d.anak.length} kategori ›</span>
                    )}
                  </span>
                  <span className="text-slate-400 shrink-0 ml-2">{fmtRp(d.jumlah)} · {Math.round(d.persen)}%</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${d.persen}%`, backgroundColor: warna }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Wrapper khusus Pengeluaran (dipertahankan namanya supaya pemanggil lama —
// Dashboard.jsx dll — tidak perlu diubah).
export function BreakdownPengeluaran({ total, data, onKategoriClick }) {
  return (
    <BreakdownKategori
      total={total}
      data={data}
      judul="Pengeluaran per Kategori — mana yang paling boros"
      kosong="Belum ada pengeluaran pada rentang ini untuk ditampilkan."
      onKategoriClick={onKategoriClick}
    />
  );
}

// Wrapper khusus Pemasukan — pasangan dari BreakdownPengeluaran di atas,
// menampilkan dari kategori mana pemasukan paling banyak berasal.
export function BreakdownPemasukan({ total, data, onKategoriClick }) {
  return (
    <BreakdownKategori
      total={total}
      data={data}
      judul="Pemasukan per Kategori — sumber dana paling besar"
      kosong="Belum ada pemasukan pada rentang ini untuk ditampilkan."
      onKategoriClick={onKategoriClick}
    />
  );
}

// Modal rincian transaksi untuk satu kategori (dipicu klik pada donat/daftar
// BreakdownKategori) — daftar tiap transaksi kategori itu pada rentang yang
// sama dengan grafiknya, diurutkan terbaru dulu, ditutup total keseluruhan.
export function DetailTransaksiKategoriModal({ kategori, tipe, list, rekeningList, subtitle, onClose, onBack, labelKembali, pesananMasuk = [] }) {
  const [lihatPesanan, setLihatPesanan] = useState(null); // { transaksi, pesanan }
  const petaPesanan = useMemo(() => petaPesananKeuangan(pesananMasuk), [pesananMasuk]);
  if (lihatPesanan) {
    return (
      <DetailPesananKeuanganModal
        transaksi={lihatPesanan.transaksi}
        pesanan={lihatPesanan.pesanan}
        pesananMasuk={pesananMasuk}
        onClose={onClose}
        onBack={() => setLihatPesanan(null)}
        labelKembali={kategori.label}
      />
    );
  }
  const rows = (list || [])
    .filter((t) => t.tipe === tipe && (t.kategori || "") === (kategori.kode || ""))
    .sort((a, b) => (b.tanggal + (b.created_at || "")).localeCompare(a.tanggal + (a.created_at || "")));
  const total = rows.reduce((a, t) => a + (Number(t.jumlah) || 0), 0);

  return (
    <ModalShell title={kategori.label} onClose={onClose}>
      {onBack && (
        <button onClick={onBack} className="text-xs text-amber-400 hover:text-amber-300 mb-2">
          ← Kembali{labelKembali ? ` ke ${labelKembali}` : ""}
        </button>
      )}
      {subtitle && <div className="text-[11px] text-slate-500 -mt-2 mb-3">{subtitle}</div>}
      <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
        <div className="max-h-[45vh] overflow-y-auto">
          {rows.length === 0 ? (
            <div className="px-4 py-6 text-center text-slate-500 text-sm">
              Tidak ada transaksi kategori ini pada rentang tersebut.
            </div>
          ) : (
            rows.map((t, i) => (
              <div
                key={t.id || i}
                className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
              >
                <div className="min-w-0">
                  <div className="text-xs text-slate-200 truncate">{t.keterangan || "—"}</div>
                  <div className="text-[11px] text-slate-500">
                    {formatTanggalID(t.tanggal)} · {labelDari(rekeningList, t.rekening)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {petaPesanan.get(t.id) && (
                    <button
                      onClick={() => setLihatPesanan({ transaksi: t, pesanan: petaPesanan.get(t.id) })}
                      className="p-1.5 rounded-lg text-amber-400/80 hover:text-amber-300 hover:bg-slate-800"
                      title="Lihat detail pesanan barang"
                    >
                      <Receipt size={13} />
                    </button>
                  )}
                  <div className={`text-sm font-semibold ${tipe === "masuk" ? "text-emerald-400" : "text-red-400"}`}>
                    {fmtRp(t.jumlah)}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      <div className="flex items-center justify-between px-1">
        <span className="text-xs text-slate-400">Total ({rows.length} transaksi)</span>
        <span className="text-sm font-semibold text-slate-100">{fmtRp(total)}</span>
      </div>
    </ModalShell>
  );
}

// Modal untuk satu KELOMPOK kategori — bisa ditelusuri bertingkat:
//   Kategori (mis. "Biaya Operasional") -> Sub Kategori ("Biaya Tetap")
//   -> Rincian (kategori master: "Gaji Karyawan", "Listrik", ...)
//   -> daftar transaksi kategori itu (per pesanan/catatan).
// Tiap level menampilkan isi kelompok + total, klik salah satu untuk masuk
// lebih dalam; tombol "Kembali" naik satu level.
export function DetailKelompokModal({ kelompok, tipe, list, rekeningList, subtitle, onClose, pesananMasuk = [] }) {
  const [jejak, setJejak] = useState([]); // kelompok yang sudah dimasuki (di bawah akar)
  const [daun, setDaun] = useState(null); // kategori master yang sedang dilihat transaksinya

  const jalur = [kelompok, ...jejak];
  const sekarang = jalur[jalur.length - 1];
  const induk = jalur.length > 1 ? jalur[jalur.length - 2] : null;

  if (daun) {
    return (
      <DetailTransaksiKategoriModal
        kategori={daun}
        tipe={tipe}
        list={list}
        rekeningList={rekeningList}
        subtitle={subtitle}
        onClose={onClose}
        onBack={() => setDaun(null)}
        labelKembali={sekarang.label}
        pesananMasuk={pesananMasuk}
      />
    );
  }

  const anak = [...(sekarang.anak || [])].sort((a, b) => b.jumlah - a.jumlah);
  const total = anak.reduce((a, d) => a + d.jumlah, 0);
  // Nama induk sudah ada di judul jendela, jadi di tiap baris dibuang: "Setoran dari Cab. BDG — Pencairan" -> "Pencairan".
  const labelTanpaInduk = (l) => {
    const awal = `${sekarang.label} — `;
    return String(l).startsWith(awal) && String(l).length > awal.length ? String(l).slice(awal.length) : l;
  };

  return (
    <ModalShell title={jalur.map((n) => n.label).join(" › ")} onClose={onClose}>
      {induk || jejak.length > 0 ? (
        <button onClick={() => setJejak((j) => j.slice(0, -1))} className="text-xs text-amber-400 hover:text-amber-300 mb-2">
          ← Kembali ke {induk.label}
        </button>
      ) : null}
      {subtitle && <div className="text-[11px] text-slate-500 -mt-2 mb-3">{subtitle}</div>}
      <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
        {anak.map((d, i) => (
          <button
            key={d.kode || d.label}
            onClick={() => (d.isGrup ? setJejak((j) => [...j, d]) : setDaun({ kode: d.kode, label: d.label }))}
            className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 hover:bg-slate-800/60 ${
              i % 2 ? "bg-slate-950" : "bg-slate-900"
            }`}
          >
            <div className="min-w-0">
              <div className="text-sm text-slate-200 break-words">{labelTanpaInduk(d.label)}</div>
              <div className="text-[11px] text-slate-500">{d.isGrup ? "buka isinya" : "lihat transaksi"} ›</div>
            </div>
            <div className={`text-sm font-semibold shrink-0 ${tipe === "masuk" ? "text-emerald-400" : "text-red-400"}`}>
              {fmtRp(d.jumlah)}
            </div>
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between px-1">
        <span className="text-xs text-slate-400">Total ({anak.length} item)</span>
        <span className="text-sm font-semibold text-slate-100">{fmtRp(total)}</span>
      </div>
    </ModalShell>
  );
}

// Laporan Laba Rugi (Income Statement) — rincian tiap kategori Pendapatan &
// Beban untuk satu rentang tanggal, ditutup dengan Laba (Rugi) Bersih dan
// margin-nya. Dipakai bareng oleh halaman Laporan Keuangan (rentang bebas)
// dan Dashboard Keuangan (rentang bulan berjalan, menggantikan tabel
// Transaksi Terbaru supaya dashboard langsung menunjukkan untung/rugi).
// Satu baris (dan turunannya) di Laporan Laba Rugi. Kelompok (isGrup) bisa
// dibuka/ditutup — Kategori -> Sub Kategori -> Rincian; kategori biasa (daun)
// tampil sebagai baris polos.
function BarisLabaRugi({ d, depth, seksi, terbuka, toggle, onKategoriClick }) {
  const kunci = `${seksi}:${d.kode}`;
  const open = d.isGrup && terbuka.has(kunci);
  // Kalau onKategoriClick diberikan, baris kategori biasa (daun) bisa diklik
  // untuk membuka rincian transaksinya — sama seperti klik di grafik
  // Breakdown Pemasukan/Pengeluaran. Baris kelompok tetap buka/tutup.
  const bisaDiklik = !d.isGrup && !!onKategoriClick;
  const klik = () => onKategoriClick({ tipe: seksi, kode: d.kode, label: d.label, isGrup: false, anak: d.anak });
  return (
    <>
      <tr
        className={`border-b border-slate-800/40 last:border-0 ${bisaDiklik ? "cursor-pointer hover:bg-slate-800/40" : ""}`}
        onClick={bisaDiklik ? klik : undefined}
        title={bisaDiklik ? "Klik untuk lihat rincian transaksi" : undefined}
      >
        <td className="pr-4 py-1.5 text-slate-300" style={{ paddingLeft: 32 + depth * 20 }}>
          {d.isGrup ? (
            <button onClick={() => toggle(kunci)} className="flex items-center gap-1.5 text-left font-medium hover:text-slate-100">
              {open ? <ChevronDown size={13} className="text-slate-500" /> : <ChevronRight size={13} className="text-slate-500" />}
              {d.label}
              <span className="text-[10px] text-slate-500 font-normal">({d.anak.length})</span>
            </button>
          ) : (
            <span className={`inline-block pl-[19px] ${bisaDiklik ? "underline decoration-dotted decoration-slate-600 underline-offset-4" : ""}`}>{d.label}</span>
          )}
        </td>
        <td className={`px-4 py-1.5 text-right ${d.isGrup ? "text-slate-200 font-medium" : "text-slate-300"}`}>{fmtRp(d.jumlah)}</td>
      </tr>
      {open &&
        d.anak.map((c) => (
          <BarisLabaRugi key={c.kode || c.label} d={c} depth={depth + 1} seksi={seksi} terbuka={terbuka} toggle={toggle} onKategoriClick={onKategoriClick} />
        ))}
    </>
  );
}

function kunciSemuaKelompok(data, seksi) {
  return (data || []).flatMap((d) => (d.isGrup ? [`${seksi}:${d.kode}`, ...kunciSemuaKelompok(d.anak, seksi)] : []));
}

export function LaporanLabaRugi({ pendapatan, beban, labaRugi, marginPersen, subtitle, action, onKategoriClick, hpp = null, labaKotor = null, pemakaianHP = null }) {
  const untung = labaRugi >= 0;
  const bebanPemakaian = Number(pemakaianHP?.total) || 0;
  const [lihatMasalahHpp, setLihatMasalahHpp] = useState(false);
  const [terbuka, setTerbuka] = useState(() => new Set());
  const toggle = (k) =>
    setTerbuka((s) => {
      const next = new Set(s);
      next.has(k) ? next.delete(k) : next.add(k);
      return next;
    });
  const semuaKunci = [...kunciSemuaKelompok(pendapatan.data, "masuk"), ...kunciSemuaKelompok(beban.data, "keluar")];
  const adaKelompok = semuaKunci.length > 0;
  const semuaTerbuka = adaKelompok && semuaKunci.every((k) => terbuka.has(k));
  return (
    <div className="rounded-xl border border-slate-800 overflow-hidden mb-5">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2 flex-wrap justify-between">
        <div className="flex items-center gap-2">
          <Scale size={14} className="text-slate-400" />
          <div className="text-sm font-semibold">Laporan Laba Rugi</div>
          {subtitle && <div className="text-[11px] text-slate-500">{subtitle}</div>}
        </div>
        <div className="flex items-center gap-3">
          {adaKelompok && (
            <button
              onClick={() => setTerbuka(semuaTerbuka ? new Set() : new Set(semuaKunci))}
              className="text-[11px] font-medium text-slate-400 hover:text-slate-200"
            >
              {semuaTerbuka ? "Tutup semua" : "Buka semua"}
            </button>
          )}
          {action}
        </div>
      </div>
      <table className="w-full text-sm">
        <tbody>
          <tr>
            <td colSpan={2} className="px-4 py-2 font-semibold text-emerald-400 bg-emerald-500/5">PENDAPATAN</td>
          </tr>
          {pendapatan.data.length === 0 ? (
            <tr>
              <td colSpan={2} className="px-4 py-3 text-center text-slate-600 text-xs">Belum ada pendapatan pada rentang ini.</td>
            </tr>
          ) : (
            pendapatan.data.map((d) => (
              <BarisLabaRugi key={d.kode || d.label} d={d} depth={0} seksi="masuk" terbuka={terbuka} toggle={toggle} onKategoriClick={onKategoriClick} />
            ))
          )}
          <tr className="bg-slate-900/60">
            <td className="px-4 py-2 font-semibold text-slate-100">Total Pendapatan</td>
            <td className="px-4 py-2 text-right font-semibold text-emerald-400">{fmtRp(pendapatan.total)}</td>
          </tr>

          {hpp && (
            <>
              <tr>
                <td colSpan={2} className="px-4 py-2 font-semibold text-orange-400 bg-orange-500/5">HARGA POKOK PENJUALAN (HPP)</td>
              </tr>
              {[
                ["marketplace", "HPP Penjualan Marketplace"],
                ["grosir", "HPP Penjualan Grosir"],
                ["toko", "HPP Penjualan Toko"],
              ].map(([k, label]) => (
                <Fragment key={k}>
                  <tr>
                    <td className="px-4 py-1.5 pl-8 text-slate-300">
                      {label}
                      {hpp.galat?.[k] && <span className="ml-2 text-[11px] text-amber-400">(gagal dimuat: {hpp.galat[k]})</span>}
                      {hpp.catatan?.[k] && <span className="ml-2 text-[11px] text-amber-400">({hpp.catatan[k]})</span>}
                      {hpp.daftar?.[k]?.length > 0 && (
                        <button onClick={() => setLihatMasalahHpp((v) => !v)} className="ml-2 text-[11px] font-medium text-sky-400 hover:text-sky-300">
                          {lihatMasalahHpp ? "Sembunyikan daftar" : `Lihat daftar (${hpp.daftar[k].length} item)`}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-1.5 text-right text-slate-300">{fmtRp(hpp[k] || 0)}</td>
                  </tr>
                  {lihatMasalahHpp && hpp.daftar?.[k]?.length > 0 && (
                    <tr>
                      <td colSpan={2} className="px-4 py-2 bg-slate-900/40">
                        <div className="flex items-center justify-between mb-2 gap-3">
                          <div className="text-[11px] text-slate-400">Item yang HPP-nya belum bisa dihitung (urut dari qty terbanyak). Perbaiki di Master Barang atau di pesanannya.</div>
                          <button
                            onClick={() =>
                              downloadCsv(
                                `hpp-${k}-bermasalah.csv`,
                                [
                                  { key: "masalah", label: "Masalah" },
                                  { key: "nama", label: "Nama Item" },
                                  { key: "qty", label: "Total Qty" },
                                  { key: "jumlahBaris", label: "Jumlah Baris" },
                                  { key: "harga", label: "Harga di Pesanan" },
                                  { key: "pesananTeks", label: "Contoh Pesanan" },
                                  { key: "kandidat", label: "Kandidat SKU Master" },
                                ],
                                hpp.daftar[k].map((m) => ({ ...m, pesananTeks: m.pesanan.join(" ; ") }))
                              )
                            }
                            className="text-[11px] font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                          >
                            Unduh CSV
                          </button>
                        </div>
                        <div className="overflow-x-auto max-h-80 overflow-y-auto">
                          <table className="w-full text-[11px]">
                            <thead>
                              <tr className="text-left text-slate-500">
                                <th className="py-1 pr-3 font-medium">Item</th>
                                <th className="py-1 pr-3 font-medium">Masalah</th>
                                <th className="py-1 pr-3 font-medium text-right">Qty</th>
                                <th className="py-1 pr-3 font-medium text-right">Harga</th>
                                <th className="py-1 font-medium">Contoh pesanan</th>
                              </tr>
                            </thead>
                            <tbody>
                              {hpp.daftar[k].slice(0, 100).map((m) => (
                                <tr key={m.masalah + m.nama} className="border-t border-slate-800/60 align-top">
                                  <td className="py-1 pr-3 text-slate-200 font-mono">
                                    {m.nama}
                                    {m.kandidat && <div className="text-[10px] text-slate-500 font-sans">{m.kandidat}</div>}
                                  </td>
                                  <td className="py-1 pr-3 text-amber-400">{m.masalah}</td>
                                  <td className="py-1 pr-3 text-right text-slate-300">{m.qty}</td>
                                  <td className="py-1 pr-3 text-right text-slate-300">{fmtRp(m.harga)}</td>
                                  <td className="py-1 text-slate-400">{m.pesanan.join(", ")}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {hpp.daftar[k].length > 100 && <div className="pt-2 text-[11px] text-slate-500">Menampilkan 100 teratas dari {hpp.daftar[k].length}. Unduh CSV untuk daftar lengkap.</div>}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              <tr className="bg-slate-900/60">
                <td className="px-4 py-2 font-semibold text-slate-100">Total HPP</td>
                <td className="px-4 py-2 text-right font-semibold text-orange-400">{fmtRp(hpp.total)}</td>
              </tr>
              {hpp.tanpaHpp > 0 && (
                <tr>
                  <td colSpan={2} className="px-4 py-1.5 text-[11px] text-amber-400">
                    {hpp.tanpaHpp} baris/SKU terjual belum punya HPP, dihitung Rp 0. Lengkapi HPP-nya di Master Barang supaya laba tidak terlihat terlalu besar.
                  </td>
                </tr>
              )}
              <tr className="bg-slate-900/60">
                <td className="px-4 py-2 font-semibold text-slate-100">Laba Kotor</td>
                <td className="px-4 py-2 text-right font-semibold text-slate-100">
                  {(labaKotor ?? pendapatan.total - hpp.total) < 0
                    ? `(${fmtRp(Math.abs(labaKotor ?? pendapatan.total - hpp.total)).replace("Rp ", "")})`
                    : fmtRp(labaKotor ?? pendapatan.total - hpp.total)}
                </td>
              </tr>
            </>
          )}

          <tr>
            <td colSpan={2} className="px-4 py-2 font-semibold text-red-400 bg-red-500/5">BEBAN (PENGELUARAN)</td>
          </tr>
          {beban.data.length === 0 && bebanPemakaian <= 0 ? (
            <tr>
              <td colSpan={2} className="px-4 py-3 text-center text-slate-600 text-xs">Belum ada beban pada rentang ini.</td>
            </tr>
          ) : (
            beban.data.map((d) => (
              <BarisLabaRugi key={d.kode || d.label} d={d} depth={0} seksi="keluar" terbuka={terbuka} toggle={toggle} onKategoriClick={onKategoriClick} />
            ))
          )}
          {bebanPemakaian > 0 && (
            <>
              <tr>
                <td className="px-4 py-1.5 text-slate-200">
                  Pemakaian Barang Habis Pakai
                  <span className="ml-2 text-[11px] text-slate-500">(jumlah dipakai × harga beli)</span>
                </td>
                <td className="px-4 py-1.5 text-right text-slate-200">{fmtRp(bebanPemakaian)}</td>
              </tr>
              {(pemakaianHP?.daftar || []).slice(0, 10).map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-1 pl-8 text-xs text-slate-400">
                    {d.nama} · {(Number(d.qty) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })} {d.satuan}
                  </td>
                  <td className="px-4 py-1 text-right text-xs text-slate-400">{fmtRp(d.nilai)}</td>
                </tr>
              ))}
              {(pemakaianHP?.daftar || []).length > 10 && (
                <tr>
                  <td colSpan={2} className="px-4 py-1 pl-8 text-[11px] text-slate-500">dan {(pemakaianHP.daftar.length - 10)} barang lainnya</td>
                </tr>
              )}
              {pemakaianHP?.tanpaHarga > 0 && (
                <tr>
                  <td colSpan={2} className="px-4 py-1.5 text-[11px] text-amber-400">
                    {pemakaianHP.tanpaHarga} catatan pemakaian belum punya harga beli, dihitung Rp 0. Isi harga belinya (Belanja atau Stok Awal) supaya beban akurat.
                  </td>
                </tr>
              )}
            </>
          )}
          <tr className="bg-slate-900/60">
            <td className="px-4 py-2 font-semibold text-slate-100">Total Beban</td>
            <td className="px-4 py-2 text-right font-semibold text-red-400">{fmtRp(beban.total + bebanPemakaian)}</td>
          </tr>

          <tr className={untung ? "bg-emerald-500/10" : "bg-red-500/10"}>
            <td className={`px-4 py-3 font-bold text-base ${untung ? "text-emerald-400" : "text-red-400"}`}>
              LABA (RUGI) BERSIH
            </td>
            <td className={`px-4 py-3 text-right font-bold text-base ${untung ? "text-emerald-400" : "text-red-400"}`}>
              {labaRugi < 0 ? `(${fmtRp(Math.abs(labaRugi)).replace("Rp ", "")})` : fmtRp(labaRugi)}
            </td>
          </tr>
          <tr>
            <td className="px-4 py-1.5 text-xs text-slate-500">Margin Laba Bersih</td>
            <td className={`px-4 py-1.5 text-right text-xs font-medium ${untung ? "text-emerald-400" : "text-red-400"}`}>
              {(Math.round(marginPersen * 10) / 10).toLocaleString("id-ID")}%
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Transaksi({ keuanganTransaksi, pesananMasuk = [], master, setModal, showToast, reload, bolehGabungBukti = false, namaUsaha = "SELMA" }) {
  const [detailPesanan, setDetailPesanan] = useState(null); // { transaksi, pesanan }
  const petaPesanan = useMemo(() => petaPesananKeuangan(pesananMasuk), [pesananMasuk]);
  const [dari, setDari] = useState(awalBulanIni());
  const [sampai, setSampai] = useState(hariIniIso());
  const [tipeFilter, setTipeFilter] = useState("");
  const [q, setQ] = useState("");

  const rekeningList = master.rekening || [];
  const kategoriMasukList = master.kategori_masuk || [];
  const kategoriKeluarList = master.kategori_keluar || [];

  const { data: dataRentang, status: statusLama } = useKeuanganRentang(keuanganTransaksi, dari);
  const { list } = ringkasanKeuangan(dataRentang, dari || null, sampai || null);

  // Bank / Kas Kecil — lihat petaKasRekening() di lib/api.js.
  const [kasTab, setKasTab] = useState("semua");
  const petaKas = useMemo(() => petaKasRekening(master.kas_grup), [master.kas_grup]);
  const saldoKas = useMemo(
    () => saldoPerKas(saldoPerRekening(keuanganTransaksi, rekeningList, true), petaKas),
    [keuanganTransaksi, rekeningList, petaKas]
  );
  const ringkasKas = kasTab === "semua" ? null : ringkasanPerKas(list, petaKas, kasTab);

  const filtered = list
    .filter((t) => kasTab === "semua" || kasTerkait(t, petaKas).includes(kasTab))
    .filter((t) => !tipeFilter || t.tipe === tipeFilter)
    .filter((t) => {
      const s = q.trim().toLowerCase();
      if (!s) return true;
      const kategoriLabel = labelDari(t.tipe === "masuk" ? kategoriMasukList : kategoriKeluarList, t.kategori);
      const rekeningLabel = labelDari(rekeningList, t.rekening);
      return (
        kategoriLabel.toLowerCase().includes(s) ||
        rekeningLabel.toLowerCase().includes(s) ||
        (t.keterangan || "").toLowerCase().includes(s)
      );
    })
    .sort((a, b) => (b.tanggal + b.created_at).localeCompare(a.tanggal + a.created_at));

  // Unduh daftar yang sedang tampil di layar (ikut semua filter aktif:
  // Bank/Kas Kecil, rentang tanggal, jenis, dan kata pencarian).
  const barisUnduh = () =>
    filtered.map((t) => {
        const isTransfer = t.tipe === "transfer";
        const kasAsal = kasDariRekening(petaKas, t.rekening);
        const kasTujuan = isTransfer ? kasDariRekening(petaKas, t.rekening_tujuan) : null;
        return {
          tanggal: t.tanggal,
          tipe: t.tipe,
          jenis: t.tipe === "masuk" ? "Pemasukan" : t.tipe === "keluar" ? "Pengeluaran" : "Transfer",
          kas: isTransfer && kasAsal !== kasTujuan ? `${LABEL_KAS[kasAsal]} → ${LABEL_KAS[kasTujuan]}` : LABEL_KAS[kasAsal],
          rekening: labelDari(rekeningList, t.rekening),
          rekeningTujuan: isTransfer ? labelDari(rekeningList, t.rekening_tujuan) : "",
          kategori: isTransfer ? "" : labelDari(t.tipe === "masuk" ? kategoriMasukList : kategoriKeluarList, t.kategori),
          keterangan: t.keterangan || "",
          jumlah: Number(t.jumlah) || 0,
        };
    });

  const unduhExcel = async () => {
    try {
      const rows = barisUnduh();
      await downloadXlsx(`transaksi-keuangan_${dari || "awal"}_sd_${sampai || "sekarang"}.xlsx`, [
        {
          name: "Transaksi",
          columns: [
            { key: "tanggal", label: "Tanggal" },
            { key: "jenis", label: "Jenis" },
            { key: "kas", label: "Kas" },
            { key: "rekening", label: "Rekening" },
            { key: "rekeningTujuan", label: "Rekening Tujuan" },
            { key: "kategori", label: "Kategori" },
            { key: "keterangan", label: "Keterangan" },
            { key: "jumlah", label: "Jumlah" },
          ],
          rows,
        },
      ]);
    } catch (e) {
      showToast?.(e.message || "Gagal mengunduh", "err");
    }
  };

  const unduhPdf = async () => {
    try {
      const filterTeks = [
        kasTab !== "semua" ? `Kas: ${LABEL_KAS[kasTab]}` : "",
        tipeFilter ? `Jenis: ${tipeFilter === "masuk" ? "Pemasukan" : tipeFilter === "keluar" ? "Pengeluaran" : "Transfer Antar Rekening"}` : "",
        q.trim() ? `Pencarian: "${q.trim()}"` : "",
      ]
        .filter(Boolean)
        .join("  |  ");
      const { generateTransaksiKeuanganPdf } = await import("../lib/TransaksiKeuanganPdf");
      generateTransaksiKeuanganPdf({
        rows: barisUnduh().map((r) => ({
          tanggal: r.tanggal,
          tipe: r.tipe,
          rekening: r.rekening,
          rekeningTujuan: r.rekeningTujuan,
          kategori: r.kategori,
          keterangan: r.keterangan,
          jumlah: r.jumlah,
        })),
        dari,
        sampai,
        filterTeks,
        namaUsaha,
      });
    } catch (e) {
      showToast?.(e.message || "Gagal membuat PDF", "err");
    }
  };

  return (
    <div>
      {statusLama && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">{statusLama}</div>
      )}
      <PageHeader
        title="Transaksi Keuangan"
        description="Pencatatan kas masuk, kas keluar, dan transfer antar rekening. Untuk ringkasan, grafik, dan unduh laporan, buka menu Laporan Keuangan."
        sticky
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={unduhExcel}
              disabled={filtered.length === 0}
              title="Unduh daftar transaksi yang sedang tampil (sesuai tanggal, jenis, dan pencarian)"
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-semibold px-3 py-2 rounded-lg"
            >
              <Download size={14} /> Unduh Excel
            </button>
            <button
              onClick={unduhPdf}
              disabled={filtered.length === 0}
              title="Unduh PDF daftar transaksi yang sedang tampil (siap cetak)"
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-semibold px-3 py-2 rounded-lg"
            >
              <FileText size={14} /> Unduh PDF
            </button>
            <button
              onClick={() => setModal({ type: "keuangan-transaksi-form" })}
              className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg"
            >
              <Plus size={14} /> Transaksi
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-1.5 mb-3 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
        {[
          { key: "semua", label: "Semua" },
          { key: KAS_BANK, label: LABEL_KAS[KAS_BANK] },
          { key: KAS_KECIL, label: LABEL_KAS[KAS_KECIL] },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setKasTab(t.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              kasTab === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {kasTab === "semua" ? (
        <div className="grid grid-cols-2 gap-3 mb-4">
          {URUTAN_KAS.map((k) => (
            <div key={k} className="rounded-xl border border-slate-800 p-3 bg-slate-900/50">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
                <Landmark size={12} /> {LABEL_KAS[k]}
              </div>
              <div className={`text-base font-semibold ${saldoKas[k] >= 0 ? "text-slate-100" : "text-red-400"}`}>
                {fmtRp(saldoKas[k])}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
          <StatCard label="Saldo Saat Ini" value={fmtRp(saldoKas[kasTab])} accent={saldoKas[kasTab] >= 0 ? "text-slate-100" : "text-red-400"} icon={Landmark} iconColor="text-slate-400" />
          <StatCard label="Pemasukan" value={fmtRp(ringkasKas.masuk)} accent="text-emerald-400" icon={TrendingUp} iconColor="text-emerald-500" />
          <StatCard label="Pengeluaran" value={fmtRp(ringkasKas.keluar)} accent="text-red-400" icon={TrendingDown} iconColor="text-red-500" />
          <StatCard label="Transfer Masuk" value={fmtRp(ringkasKas.transferMasuk)} accent="text-sky-400" icon={ArrowRightLeft} iconColor="text-sky-500" />
          <StatCard label="Transfer Keluar" value={fmtRp(ringkasKas.transferKeluar)} accent="text-sky-400" icon={ArrowRightLeft} iconColor="text-sky-500" />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2">
          <InputTanggal className={`${inputClass} w-auto`} value={dari} onChange={setDari} />
          <span className="text-slate-500 text-xs">s/d</span>
          <InputTanggal className={`${inputClass} w-auto`} value={sampai} onChange={setSampai} />
        </div>
        <select value={tipeFilter} onChange={(e) => setTipeFilter(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Semua Jenis</option>
          <option value="masuk">Pemasukan</option>
          <option value="keluar">Pengeluaran</option>
          <option value="transfer">Transfer Antar Rekening</option>
        </select>
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[180px]">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari kategori, rekening, atau keterangan…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState label={q || tipeFilter ? "Tidak ada transaksi yang cocok." : "Belum ada transaksi di rentang ini."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {filtered.map((t, i) => {
            const isTransfer = t.tipe === "transfer";
            const kategoriLabel = labelDari(t.tipe === "masuk" ? kategoriMasukList : kategoriKeluarList, t.kategori);
            const rekeningLabel = labelDari(rekeningList, t.rekening);
            const rekeningTujuanLabel = labelDari(rekeningList, t.rekening_tujuan);
            const kasAsal = kasDariRekening(petaKas, t.rekening);
            const kasTujuan = isTransfer ? kasDariRekening(petaKas, t.rekening_tujuan) : null;
            const kasTeks = isTransfer && kasAsal !== kasTujuan ? `${LABEL_KAS[kasAsal]} → ${LABEL_KAS[kasTujuan]}` : LABEL_KAS[kasAsal];
            // Transfer yang salah satu rekeningnya milik entitas lain (modal, dividen, pinjaman).
            const antarEntitas =
              isTransfer && rekeningList.__batasi && !(rekeningList.some((r) => r.kode === t.rekening) && rekeningList.some((r) => r.kode === t.rekening_tujuan));
            // Arah uang untuk transfer Antar Entitas, dilihat dari entitas yang sedang dibuka:
            //   rekening asal milik sendiri, tujuan milik entitas lain → uang keluar (merah)
            //   rekening tujuan milik sendiri, asal milik entitas lain → uang masuk (hijau)
            //   transfer biasa antar rekening sendiri → biru
            let arahEntitas = null;
            if (antarEntitas) {
              const asalSendiri = rekeningList.some((r) => r.kode === t.rekening);
              const tujuanSendiri = rekeningList.some((r) => r.kode === t.rekening_tujuan);
              if (asalSendiri && !tujuanSendiri) arahEntitas = "keluar";
              else if (!asalSendiri && tujuanSendiri) arahEntitas = "masuk";
            }
            const warnaBadgeTransfer = arahEntitas === "keluar" ? "red" : arahEntitas === "masuk" ? "emerald" : "sky";
            const warnaJumlah =
              arahEntitas === "keluar"
                ? "text-red-400"
                : arahEntitas === "masuk"
                ? "text-emerald-400"
                : isTransfer
                ? "text-sky-400"
                : t.tipe === "masuk"
                ? "text-emerald-400"
                : "text-red-400";
            const tandaJumlah = arahEntitas === "keluar" ? "-" : arahEntitas === "masuk" ? "+" : isTransfer ? "" : t.tipe === "masuk" ? "+" : "-";
            return (
              <div
                key={t.id}
                className={`flex items-center justify-between gap-3 px-4 py-2.5 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
              >
                <button
                  onClick={() => setModal({ type: "keuangan-transaksi-form", item: t })}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    {isTransfer ? (
                      <Badge color={warnaBadgeTransfer}>Transfer</Badge>
                    ) : (
                      <Badge color={t.tipe === "masuk" ? "emerald" : "red"}>{kategoriLabel}</Badge>
                    )}
                    {antarEntitas && <Badge color="amber">Antar Entitas</Badge>}
                    <span className="text-[11px] text-slate-500 flex items-center gap-1">
                      {isTransfer ? (
                        <>
                          {rekeningLabel} <ArrowRightLeft size={10} /> {rekeningTujuanLabel}
                        </>
                      ) : (
                        rekeningLabel
                      )}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">{kasTeks}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {formatTanggalID(t.tanggal)}{t.keterangan ? ` · ${t.keterangan}` : ""}
                  </div>
                </button>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className={`text-sm font-semibold ${warnaJumlah}`}>
                    {tandaJumlah}{fmtRp(t.jumlah)}
                  </div>
                  {daftarBukti(t).map((u, i) => (
                    <a
                      key={u}
                      href={u}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 rounded-lg text-emerald-400/80 hover:text-emerald-300 hover:bg-slate-800"
                      title={`Lihat bukti transfer ${i + 1}`}
                    >
                      <Paperclip size={13} />
                    </a>
                  ))}
                  {bolehGabungBukti && <TombolGabungBukti t={t} reload={reload} showToast={showToast} />}
                  {petaPesanan.get(t.id) && (
                    <button
                      onClick={() => setDetailPesanan({ transaksi: t, pesanan: petaPesanan.get(t.id) })}
                      className="p-1.5 rounded-lg text-amber-400/80 hover:text-amber-300 hover:bg-slate-800"
                      title="Lihat detail pesanan barang"
                    >
                      <Receipt size={13} />
                    </button>
                  )}
                  <button
                    onClick={() => setModal({ type: "keuangan-transaksi-form", item: t })}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800"
                    title="Edit"
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    onClick={() => setModal({ type: "hapus-keuangan-transaksi", item: t })}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800"
                    title="Hapus"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detailPesanan && (
        <DetailPesananKeuanganModal
          transaksi={detailPesanan.transaksi}
          pesanan={detailPesanan.pesanan}
          pesananMasuk={pesananMasuk}
          onClose={() => setDetailPesanan(null)}
        />
      )}
    </div>
  );
}

// Halaman "Log Keterangan" — daftar semua keterangan transaksi yang pernah
// diketik, dikelompokkan per teks yang sama (tanpa peduli besar/kecil huruf),
// dihitung berapa kali dipakai, dan kapan terakhir dipakai. Ini sumber yang
// sama dipakai buat rekomendasi otomatis di field "Keterangan" pada form
// Tambah/Edit Transaksi — halaman ini cuma menampilkannya biar bisa dicek
// keterangan apa saja yang sudah pernah dicatat.
//
// "Hapus" di sini TIDAK menghapus transaksi aslinya (data keuangan tetap utuh,
// riwayat & laporan tidak berubah) — cuma menyembunyikan teks itu dari daftar
// log ini dan dari rekomendasi otomatis, buat keterangan typo/satu-kali-pakai
// yang tidak mau muncul lagi. Disimpan sebagai baris baru di master_data
// dengan tipe "keterangan_hidden" (pola yang sama dengan rekening/kategori).
function LogKeterangan({ keuanganTransaksi, master, reload, showToast }) {
  const [q, setQ] = useState("");
  const [tipeFilter, setTipeFilter] = useState("");
  const [hidingKey, setHidingKey] = useState(null);

  const rekeningList = master.rekening || [];
  const kategoriMasukList = master.kategori_masuk || [];
  const kategoriKeluarList = master.kategori_keluar || [];
  const hiddenList = master.keterangan_hidden || [];
  const hiddenSet = new Set(hiddenList.map((m) => m.label.toLowerCase()));

  // Kelompokkan per (tipe + keterangan) — keterangan yang sama tapi beda tipe
  // (mis. "Titip Sesama" di Pemasukan vs Pengeluaran) dihitung terpisah,
  // karena konteksnya beda meski teksnya kebetulan sama.
  const grouped = (() => {
    const map = new Map();
    for (const t of keuanganTransaksi || []) {
      const keterangan = (t.keterangan || "").trim();
      if (!keterangan || hiddenSet.has(keterangan.toLowerCase())) continue;
      const groupKey = `${t.tipe}::${keterangan.toLowerCase()}`;
      const existing = map.get(groupKey);
      if (existing) {
        existing.count += 1;
        existing.total += Number(t.jumlah) || 0;
        if (t.tanggal > existing.terakhir) existing.terakhir = t.tanggal;
      } else {
        map.set(groupKey, {
          keterangan,
          tipe: t.tipe,
          kategori: t.kategori,
          count: 1,
          total: Number(t.jumlah) || 0,
          terakhir: t.tanggal,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count || b.terakhir.localeCompare(a.terakhir));
  })();

  const filtered = grouped
    .filter((g) => !tipeFilter || g.tipe === tipeFilter)
    .filter((g) => !q.trim() || g.keterangan.toLowerCase().includes(q.trim().toLowerCase()));

  const tipeMeta = {
    masuk: { label: "Pemasukan", color: "emerald" },
    keluar: { label: "Pengeluaran", color: "red" },
    transfer: { label: "Transfer", color: "sky" },
  };

  const hapusDariLog = async (g) => {
    const key = `${g.tipe}::${g.keterangan.toLowerCase()}`;
    setHidingKey(key);
    try {
      await sb("master_data", {
        method: "POST",
        body: JSON.stringify({
          tipe: "keterangan_hidden",
          kode: `KH${Date.now()}`,
          label: g.keterangan,
        }),
      });
      await reload();
      showToast?.("Keterangan dihapus dari log & rekomendasi");
    } catch (e) {
      showToast?.(e.message || "Gagal menghapus", "err");
    } finally {
      setHidingKey(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Log Keterangan"
        description="Daftar keterangan yang pernah dicatat di Transaksi, dikelompokkan dan diurutkan dari yang paling sering dipakai. Teks ini juga yang jadi rekomendasi otomatis saat mengisi keterangan transaksi baru. Hapus di sini hanya menyembunyikan dari log & rekomendasi — transaksi aslinya tidak ikut terhapus."
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <select value={tipeFilter} onChange={(e) => setTipeFilter(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Semua Jenis</option>
          <option value="masuk">Pemasukan</option>
          <option value="keluar">Pengeluaran</option>
          <option value="transfer">Transfer Antar Rekening</option>
        </select>
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[180px]">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari keterangan…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState label={q || tipeFilter ? "Tidak ada keterangan yang cocok." : "Belum ada transaksi dengan keterangan."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {filtered.map((g, i) => {
            const kategoriLabel =
              g.tipe === "masuk"
                ? labelDari(kategoriMasukList, g.kategori)
                : g.tipe === "keluar"
                ? labelDari(kategoriKeluarList, g.kategori)
                : "";
            const meta = tipeMeta[g.tipe] || { label: g.tipe, color: "slate" };
            const key = `${g.tipe}::${g.keterangan.toLowerCase()}`;
            return (
              <div
                key={key}
                className={`flex items-center justify-between gap-3 px-4 py-2.5 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge color={meta.color}>{meta.label}</Badge>
                    {kategoriLabel && <span className="text-[11px] text-slate-500">{kategoriLabel}</span>}
                  </div>
                  <div className="text-sm text-slate-200 mt-0.5 truncate">{g.keterangan}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Dipakai {g.count}x · Terakhir {formatTanggalID(g.terakhir)}
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">Total</div>
                    <div className="text-sm font-semibold text-slate-200">{fmtRp(g.total)}</div>
                  </div>
                  <button
                    onClick={() => hapusDariLog(g)}
                    disabled={hidingKey === key}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800 disabled:opacity-40"
                    title="Hapus dari log & rekomendasi"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Halaman "Laporan Keuangan" — ringkasan, grafik arus kas, breakdown
const BULAN_LABEL_PANJANG = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

// Panel "Saldo Awal Bulan" — saldo awal per rekening utk bulan yang dipilih.
// Default OTOMATIS = nyambung dari akumulasi saldo transaksi sebelum bulan
// itu (jadi otomatis = saldo akhir bulan sebelumnya), tapi tiap rekening bisa
// dioverride manual sendiri-sendiri (mis. saat mulai pakai sistem di tengah
// tahun, atau ada koreksi/penyesuaian kas). Override tersimpan di master_data
// tipe "saldo_awal" — lihat saldoAwalBulan() di lib/api.js.
function SaldoAwalBulan({ keuanganTransaksi, rekeningList, saldoAwalList, reload, showToast }) {
  const now = new Date();
  const [tahun, setTahun] = useState(now.getFullYear());
  const [bulan, setBulan] = useState(now.getMonth() + 1);
  const [editKode, setEditKode] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);

  if (rekeningList.length === 0) return null;

  const data = saldoAwalBulan(keuanganTransaksi, rekeningList, saldoAwalList, tahun, bulan);

  const startEdit = (r) => {
    setEditKode(r.kode);
    setEditValue(String(r.jumlah));
  };
  const cancelEdit = () => {
    setEditKode(null);
    setEditValue("");
  };

  const simpanOverride = async (r) => {
    const nilai = Number(editValue);
    if (Number.isNaN(nilai)) {
      showToast("Jumlah tidak valid", "err");
      return;
    }
    setSaving(true);
    try {
      if (r.manual && r.id) {
        await sb(`master_data?id=eq.${r.id}`, {
          method: "PATCH",
          body: JSON.stringify({ label: String(nilai) }),
        });
      } else {
        await sb("master_data", {
          method: "POST",
          body: JSON.stringify({ tipe: "saldo_awal", kode: kodeSaldoAwal(tahun, bulan, r.kode), label: String(nilai) }),
        });
      }
      await reload();
      cancelEdit();
      showToast("Saldo awal disimpan");
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
    } finally {
      setSaving(false);
    }
  };

  const resetOtomatis = async (r) => {
    if (!r.id) return;
    setSaving(true);
    try {
      await sb(`master_data?id=eq.${r.id}`, { method: "DELETE" });
      await reload();
      showToast("Dikembalikan ke otomatis");
    } catch (e) {
      showToast(e.message || "Gagal menghapus", "err");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4 mb-5">
      <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-sm font-semibold text-slate-100">Saldo Awal Bulan</h3>
          <Badge color="slate">Per 1 {BULAN_LABEL_PANJANG[bulan - 1]} {tahun}</Badge>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={bulan}
            onChange={(e) => setBulan(Number(e.target.value))}
            className={`${inputClass} w-auto text-xs py-1`}
          >
            {BULAN_LABEL_PANJANG.map((l, i) => (
              <option key={l} value={i + 1}>{l}</option>
            ))}
          </select>
          <select
            value={tahun}
            onChange={(e) => setTahun(Number(e.target.value))}
            className={`${inputClass} w-auto text-xs py-1`}
          >
            {Array.from({ length: 6 }, (_, i) => now.getFullYear() - 4 + i).map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-[11px] text-slate-400 mb-3">
        Saldo tiap rekening pada tanggal 1 {BULAN_LABEL_PANJANG[bulan - 1]} {tahun}, sebelum ada transaksi bulan itu. Otomatis = saldo akhir bulan
        sebelumnya; bisa dikoreksi manual (lencana "Manual"). Mengedit di sini hanya mengubah angka saldo awal, tidak mengubah Saldo Saat Ini.
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {data.map((r) => (
          <div key={r.kode} className="rounded-xl border border-slate-800 p-3 bg-slate-900/50">
            <div className="flex items-center justify-between gap-1.5 mb-1.5">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
                <Landmark size={12} className="flex-shrink-0" /> <span className="truncate">{r.label}</span>
              </div>
              <Badge color={r.manual ? "amber" : "slate"}>{r.manual ? "Manual" : "Otomatis"}</Badge>
            </div>
            {editKode === r.kode ? (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  autoFocus
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  className={`${inputClass} text-sm py-1`}
                />
                <button onClick={() => simpanOverride(r)} disabled={saving} className="text-emerald-400 hover:text-emerald-300 p-1 flex-shrink-0">
                  <Check size={14} />
                </button>
                <button onClick={cancelEdit} className="text-slate-500 hover:text-slate-300 p-1 flex-shrink-0">
                  <X size={14} />
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1">
                <div>
                  <div className="text-[10px] text-slate-500">Saldo awal</div>
                  <div className="text-base font-semibold text-slate-100">{fmtRp(r.jumlah)}</div>
                </div>
                <div className="flex items-center gap-0.5 flex-shrink-0">
                  <button onClick={() => startEdit(r)} className="text-slate-500 hover:text-slate-300 p-1" title="Edit saldo awal">
                    <Pencil size={12} />
                  </button>
                  {r.manual && (
                    <button onClick={() => resetOtomatis(r)} className="text-slate-500 hover:text-slate-300 p-1" title="Pakai otomatis">
                      <RotateCcw size={12} />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

// pengeluaran per kategori, saldo per rekening, dan unduh laporan (CSV /
// narasi WhatsApp). Dipisah dari halaman Transaksi supaya Transaksi tetap
// ringkas (cuma daftar catatan), sementara semua "angka besar" ada di sini.
// Neraca (Aktiva = Pasiva). MASIH TEMPLATE: strukturnya sudah ada, angkanya
// belum terhubung ke data — diisi bertahap per pos. Cara mengisi pos: kirim
// peta { [kunci]: angka } lewat prop `nilai` (kunci = lihat NERACA_STRUKTUR).
// Pos bertanda `pengurang` mengurangi total kelompoknya (mis. prive, penyusutan).
const NERACA_STRUKTUR = {
  aktiva: [
    {
      kunci: "lancar",
      judul: "Aktiva Lancar",
      baris: [
        { kunci: "kas_kecil", label: "Kas Kecil" },
        { kunci: "bank", label: "Bank" },
        { kunci: "saldo_marketplace", label: "Saldo Marketplace" },
        { kunci: "piutang_grosir", label: "Piutang Grosir" },
        { kunci: "piutang_pemilik", label: "Piutang Pemilik" },
        { kunci: "piutang_antar_entitas", label: "Piutang Antar Entitas" },
        { kunci: "persediaan", label: "Persediaan Barang" },
        { kunci: "persediaan_hp", label: "Persediaan Barang Habis Pakai" },
        { kunci: "uang_muka", label: "Uang Muka" },
      ],
    },
    {
      kunci: "tetap",
      judul: "Aktiva Tetap",
      baris: [
        { kunci: "peralatan", label: "Peralatan & Perlengkapan" },
        { kunci: "kendaraan", label: "Kendaraan" },
        { kunci: "akum_penyusutan", label: "Akumulasi Penyusutan", pengurang: true },
        { kunci: "penyertaan_entitas", label: "Penyertaan Modal pada Entitas" },
      ],
    },
  ],
  pasiva: [
    {
      kunci: "kewajiban",
      judul: "Kewajiban (Utang)",
      baris: [
        { kunci: "titipan_deposit", label: "Titipan Deposit Reseller / Mitra" },
        { kunci: "utang_supplier", label: "Utang ke Supplier" },
        { kunci: "utang_pusat", label: "Utang Pusat" },
        { kunci: "utang_lain", label: "Utang Lain" },
      ],
    },
    {
      kunci: "modal",
      judul: "Modal (Ekuitas)",
      baris: [
        { kunci: "modal_disetor", label: "Modal Disetor Pemilik" },
        { kunci: "prive", label: "Prive / Dividen", pengurang: true },
        { kunci: "laba_ditahan", label: "Laba Ditahan" },
        { kunci: "laba_berjalan", label: "Laba (Rugi) Tahun Berjalan" },
      ],
    },
  ],
};

function NeracaLaporan({ nilai = {}, memuat = false, tanggalAwal = "", labaDitahanSaatIni = 0 }) {
  const angka = (kunci) => (nilai[kunci] === undefined || nilai[kunci] === null ? null : Number(nilai[kunci]) || 0);
  const totalKelompok = (g) => g.baris.reduce((a, b) => a + (b.pengurang ? -1 : 1) * (angka(b.kunci) || 0), 0);
  const totalSisi = (sisi) => NERACA_STRUKTUR[sisi].reduce((a, g) => a + totalKelompok(g), 0);
  const totalAktiva = totalSisi("aktiva");
  const totalPasiva = totalSisi("pasiva");
  const selisih = totalAktiva - totalPasiva;
  const adaIsi = Object.values(nilai).some((v) => v !== undefined && v !== null);

  const tampil = (v, pengurang) => (v === null ? "-" : pengurang ? `(${fmtRp(v)})` : fmtRp(v));

  const Sisi = ({ sisi, judul, warna, total }) => (
    <div className="rounded-xl border border-slate-800 overflow-hidden">
      <div className={`px-4 py-2.5 text-sm font-semibold border-b border-slate-800 ${warna}`}>{judul}</div>
      {NERACA_STRUKTUR[sisi].map((g) => (
        <div key={g.kunci}>
          <div className="px-4 py-1.5 text-[11px] uppercase tracking-wide text-slate-500 bg-slate-900/60 border-b border-slate-800/60">{g.judul}</div>
          {g.baris.map((b) => {
            const v = angka(b.kunci);
            return (
              <div key={b.kunci} className="flex items-center justify-between gap-3 px-4 py-1.5 text-xs border-b border-slate-800/40">
                <span className="text-slate-300">
                  {b.label}
                  {b.pengurang && <span className="text-slate-600"> (pengurang)</span>}
                </span>
                <span className={v === null ? "text-slate-600" : "text-slate-100"}>{tampil(v, b.pengurang)}</span>
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-3 px-4 py-1.5 text-xs font-medium bg-slate-900/40 border-b border-slate-800">
            <span className="text-slate-400">Total {g.judul}</span>
            <span className="text-slate-200">{adaIsi ? fmtRp(totalKelompok(g)) : "-"}</span>
          </div>
        </div>
      ))}
      <div className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm font-semibold ${warna}`}>
        <span>Total {judul}</span>
        <span>{adaIsi ? fmtRp(total) : "-"}</span>
      </div>
    </div>
  );

  return (
    <div>
      <div className="mb-3 text-[11px] text-slate-500">Posisi per {formatTanggalID(hariIniIso())}</div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <Sisi sisi="aktiva" judul="AKTIVA" warna="text-emerald-400 bg-emerald-500/5" total={totalAktiva} />
        <Sisi sisi="pasiva" judul="PASIVA" warna="text-sky-300 bg-sky-500/5" total={totalPasiva} />
      </div>
      <div
        className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
          !adaIsi
            ? "border-slate-800 bg-slate-900/50 text-slate-500"
            : Math.round(selisih) === 0
              ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-400"
              : "border-red-500/30 bg-red-500/5 text-red-400"
        }`}
      >
        <span>Aktiva = Pasiva</span>
        <span className="font-semibold">
          {!adaIsi ? "Belum diisi" : memuat ? "Memuat data…" : Math.round(selisih) === 0 ? "Seimbang" : `Belum seimbang — selisih ${fmtRp(Math.abs(selisih))}`}
        </span>
      </div>
      {adaIsi && !memuat && Math.round(selisih) !== 0 && (
        <div className="mt-2 text-[11px] text-slate-500">
          Saldo awal Laba Ditahan yang membuat Neraca seimbang hari ini: <span className="text-slate-300">{fmtRp(Math.round(labaDitahanSaatIni + selisih))}</span>. Isi sekali di
          Pengaturan &gt; Rekening &amp; Kategori &gt; Saldo Awal Neraca ({tanggalAwal ? `posisi per ${formatTanggalID(tanggalAwal)}` : "per hari sebelum tanggal awal"}).
          Setelah terisi, selisih yang muncul berarti ada transaksi yang salah catat atau belum tercatat.
        </div>
      )}
    </div>
  );
}

// Tab di halaman Laporan Keuangan.
const TAB_LAPORAN = [
  { key: "saldo-kas", label: "Saldo Kas" },
  { key: "arus-kas", label: "Laporan Arus Kas" },
  { key: "laba-rugi", label: "Laporan Laba Rugi" },
  { key: "neraca", label: "Neraca" },
];

function LaporanKeuangan({ keuanganTransaksi, pesananMasuk = [], marketplaceTransaksi = [], master, entitasKode, reload, showToast }) {
  const [dari, setDari] = useState(awalBulanIni());
  const [sampai, setSampai] = useState(hariIniIso());
  const [showLaporanNarasi, setShowLaporanNarasi] = useState(false);
  const [detailKategori, setDetailKategori] = useState(null);
  const [tabLaporan, setTabLaporan] = useState("saldo-kas");

  const rekeningList = master.rekening || [];
  const kategoriMasukList = master.kategori_masuk || [];
  const kategoriKeluarList = master.kategori_keluar || [];

  // Persediaan Barang di Neraca = stok Barang Toko x HPP + stok Master Barang (gudang) x HPP; dimuat hanya saat tab Neraca dibuka.
  const persediaanToko = usePersediaanBarang(tabLaporan === "neraca");
  // Persediaan Barang Habis Pakai (stok x harga beli rata-rata) + Uang Muka (belanja dibayar, barang belum diterima).
  const persediaanHP = usePersediaanHabisPakai(tabLaporan === "neraca");
  // Aktiva Tetap (aset), Piutang Grosir, Saldo Marketplace, Titipan Deposit — lihat lib/neracaData.js.
  const dataNeraca = useDataNeraca(tabLaporan === "neraca");
  // Modal, Prive, Piutang Pemilik, pinjaman antar entitas, Laba Berjalan (sejak tanggal awal) — lib/neracaData.js.
  const ekuitas = useEkuitasNeraca({ transaksi: keuanganTransaksi, master, entitasKode, aktif: tabLaporan === "neraca" });
  const { data: dataRentangAsli, status: statusLama } = useKeuanganRentang(keuanganTransaksi, dari);
  // Setoran Pemasukan dari cabang dihitung sebagai pemasukan Pusat di laporan (saldo kas tetap dari transaksi asli).
  const dataRentangSetoran = setoranSebagaiPemasukan(dataRentangAsli, master, entitasKode);
  // Sisi Pusat: gaji cabang yang dibayar Pusat tampil sebagai pengeluaran/beban "Gaji <cabang>" (klik = rincian per karyawan),
  // ikut Kas Keluar, Breakdown Pengeluaran, dan Laba Rugi.
  const gajiPusatBaris = gajiPusatSebagaiPengeluaran(dataRentangAsli, master, entitasKode);
  const dataRentang = gajiPusatBaris.length ? [...dataRentangSetoran, ...gajiPusatBaris] : dataRentangSetoran;
  const { masuk, keluar, saldo, list } = ringkasanKeuangan(dataRentang, dari || null, sampai || null);

  // Saldo per rekening SENGAJA pakai data yang dimuat saja + saldo dasar dari database
  // (bukan dataRentang), supaya transaksi lama tidak terhitung dua kali.
  const saldoRekening = saldoPerRekening(keuanganTransaksi, rekeningList, true);
  const petaKas = petaKasRekening(master.kas_grup);
  const saldoKas = saldoPerKas(saldoRekening, petaKas);
  const totalSemuaKas = URUTAN_KAS.reduce((a, kk) => a + (saldoKas[kk] || 0), 0);
  const arusKas = arusKasPerPeriode(list);
  const breakdownKeluar = breakdownPengeluaranKategori(list, kategoriKeluarList);
  const breakdownMasuk = breakdownPemasukanKategori(list, kategoriMasukList);
  // Kelompok kategori buatan user (Keuangan > Rekening & Kategori) — kategori
  // yang dipetakan ke kelompok yang sama digabung jadi satu baris di grafik.
  const dataMasukGrup = kelompokkanBreakdown(breakdownMasuk.data, master.kelompok_masuk, breakdownMasuk.total);
  const dataKeluarGrup = kelompokkanBreakdown(breakdownKeluar.data, master.kelompok_keluar, breakdownKeluar.total);
  // Laba Rugi: kategori yang tujuannya Neraca (Pengaturan > Rekening & Kategori > Masuk ke Laporan) tidak dihitung.
  const dataLabaRugi = saringLabaRugi(dataRentang, master);
  // HPP penjualan (marketplace + grosir + toko) untuk rentang yang dipilih, lihat lib/hppPenjualan.js.
  const { hpp: hppPenjualan } = useHppPenjualan(dari || null, sampai || null);
  // Pemakaian barang habis pakai pada rentang yang dipilih = beban Laba Rugi (lib/persediaanHabisPakai.js).
  const { data: pemakaianHP } = usePemakaianHabisPakai(dari || null, sampai || null);
  const labaRugi = laporanLabaRugi(
    dataLabaRugi,
    kategoriMasukList,
    kategoriKeluarList,
    dari || null,
    sampai || null,
    master.kelompok_masuk,
    master.kelompok_keluar,
    hppPenjualan?.total || 0,
    pemakaianHP?.total || 0
  );

  const sorted = [...list].sort((a, b) => (b.tanggal + b.created_at).localeCompare(a.tanggal + a.created_at));

  const teksLaporanNarasi = buatLaporanNarasi({
    dari,
    sampai,
    list,
    saldoRekening,
    kategoriKeluarList,
  });

  return (
    <div>
      {statusLama && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">{statusLama}</div>
      )}
      <PageHeader
        title="Laporan Keuangan"
        description="Pilih tab: Saldo Kas, Laporan Arus Kas, Laporan Laba Rugi, atau Neraca. Arus Kas dan Laba Rugi mengikuti rentang tanggal yang dipilih. Untuk mencatat transaksi, buka menu Transaksi."
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                downloadLaporanCsv({
                  rows: sorted.map((t) => ({
                    tanggal: t.tanggal,
                    jenisLabel: t.tipe === "masuk" ? "Pemasukan" : t.tipe === "keluar" ? "Pengeluaran" : "Transfer",
                    rekeningLabel: labelDari(rekeningList, t.rekening),
                    rekeningTujuanLabel: t.tipe === "transfer" ? labelDari(rekeningList, t.rekening_tujuan) : "",
                    kategoriLabel:
                      t.tipe === "masuk"
                        ? labelDari(kategoriMasukList, t.kategori)
                        : t.tipe === "keluar"
                        ? labelDari(kategoriKeluarList, t.kategori)
                        : "",
                    keterangan: t.keterangan,
                    jumlah: t.jumlah,
                  })),
                  dari,
                  sampai,
                  ringkasan: { masuk, keluar, saldo },
                })
              }
              disabled={sorted.length === 0}
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-semibold px-3 py-2 rounded-lg"
            >
              <Download size={14} /> Unduh CSV
            </button>
            <button
              onClick={() => setShowLaporanNarasi(true)}
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold px-3 py-2 rounded-lg"
            >
              <FileText size={14} /> Laporan Sederhana
            </button>
          </div>
        }
      />

      <TabBar tabs={TAB_LAPORAN} aktif={tabLaporan} onPilih={setTabLaporan} />

      {(tabLaporan === "arus-kas" || tabLaporan === "laba-rugi") && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="flex items-center gap-2">
            <InputTanggal className={`${inputClass} w-auto`} value={dari} onChange={setDari} />
            <span className="text-slate-500 text-xs">s/d</span>
            <InputTanggal className={`${inputClass} w-auto`} value={sampai} onChange={setSampai} />
          </div>
        </div>
      )}

      {tabLaporan === "saldo-kas" && (
        <>
          {rekeningList.length > 0 && (
            <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 mb-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <h3 className="text-sm font-semibold text-slate-100">Saldo Saat Ini</h3>
                <Badge color="amber">Posisi hari ini</Badge>
              </div>
              <p className="text-[11px] text-slate-400 mb-3">
                Uang yang ada di tiap rekening sekarang (akumulasi seluruh transaksi sejak awal dicatat). Berubah setiap ada transaksi baru dan tidak
                terpengaruh filter tanggal maupun saldo awal bulan di bawah.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
                {URUTAN_KAS.map((k) => (
                  <div key={k} className="rounded-xl border border-amber-500/20 p-3 bg-slate-900/40">
                    <div className="text-[11px] text-slate-400 mb-1">Total {LABEL_KAS[k]}</div>
                    <div className={`text-base font-semibold ${saldoKas[k] >= 0 ? "text-slate-100" : "text-red-400"}`}>{fmtRp(saldoKas[k])}</div>
                  </div>
                ))}
                <div className="rounded-xl border border-amber-500/40 p-3 bg-amber-500/10">
                  <div className="text-[11px] text-amber-400 font-medium mb-1">Total Semua Kas</div>
                  <div className={`text-base font-bold ${totalSemuaKas >= 0 ? "text-slate-100" : "text-red-400"}`}>{fmtRp(totalSemuaKas)}</div>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 mb-2">Saldo per rekening</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {saldoRekening.map((r) => (
                  <div key={r.kode} className="rounded-xl border border-slate-800 p-3 bg-slate-900/50">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1 flex-wrap">
                      <Landmark size={12} /> {r.label}
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">{LABEL_KAS[kasDariRekening(petaKas, r.kode)]}</span>
                    </div>
                    <div className={`text-base font-semibold ${r.saldo >= 0 ? "text-slate-100" : "text-red-400"}`}>{fmtRp(r.saldo)}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <SaldoAwalBulan
            keuanganTransaksi={keuanganTransaksi}
            rekeningList={rekeningList}
            saldoAwalList={master.saldo_awal || []}
            reload={reload}
            showToast={showToast}
          />

          {rekeningList.length === 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 text-slate-500 text-xs px-4 py-6 text-center">Belum ada rekening.</div>
          )}
        </>
      )}

      {tabLaporan === "arus-kas" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <StatCard label="Kas Masuk" value={fmtRp(masuk)} accent="text-emerald-400" icon={TrendingUp} iconColor="text-emerald-500" />
            <StatCard label="Kas Keluar" value={fmtRp(keluar)} accent="text-red-400" icon={TrendingDown} iconColor="text-red-500" />
            <StatCard
              label="Saldo (Masuk - Keluar)"
              value={fmtRp(saldo)}
              accent={saldo >= 0 ? "text-emerald-400" : "text-red-400"}
              icon={Wallet}
              iconColor={saldo >= 0 ? "text-emerald-500" : "text-red-500"}
            />
          </div>

          <GrafikArusKas mode={arusKas.mode} data={arusKas.data} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <BreakdownPemasukan
              total={breakdownMasuk.total}
              data={dataMasukGrup}
              onKategoriClick={(d) => setDetailKategori({ tipe: "masuk", kode: d.kode, label: d.label, isGrup: d.isGrup, anak: d.anak })}
            />
            <BreakdownPengeluaran
              total={breakdownKeluar.total}
              data={dataKeluarGrup}
              onKategoriClick={(d) => setDetailKategori({ tipe: "keluar", kode: d.kode, label: d.label, isGrup: d.isGrup, anak: d.anak })}
            />
          </div>
        </>
      )}

      {tabLaporan === "laba-rugi" && (
        <>
          <LaporanLabaRugi
            pendapatan={labaRugi.pendapatan}
            beban={labaRugi.beban}
            labaRugi={labaRugi.labaRugi}
            marginPersen={labaRugi.marginPersen}
            hpp={hppPenjualan}
            labaKotor={labaRugi.labaKotor}
            pemakaianHP={pemakaianHP}
            subtitle={dari && sampai ? `${formatTanggalID(dari)} – ${formatTanggalID(sampai)}` : ""}
            onKategoriClick={setDetailKategori}
          />

          <LaporanBulananTahunan keuanganTransaksi={keuanganTransaksi} master={master} entitasKode={entitasKode} />
        </>
      )}

      {tabLaporan === "neraca" && (
        <NeracaLaporan
          nilai={{
            // Sama persis dengan Total Kas Kecil / Total Kas Bank di tab Saldo Kas.
            kas_kecil: saldoKas.kecil,
            bank: saldoKas.bank,
            // Stok Barang Toko x HPP + stok Master Barang (gudang) x HPP.
            persediaan: persediaanToko.data ? persediaanToko.data.nilai : undefined,
            // Stok barang habis pakai x harga beli rata-rata (Pengadaan Barang > Barang Habis Pakai).
            persediaan_hp: persediaanHP.data ? persediaanHP.data.nilai : undefined,
            // Aset tetap (harga perolehan per kategori + akumulasi penyusutan), piutang grosir, saldo marketplace, titipan deposit.
            ...(dataNeraca.data ? dataNeraca.data.nilai : {}),
            ...ekuitas.nilai,
            // Uang Muka = belanja habis pakai (dibayar, belum diterima) + pesanan barang dibayar, belum datang.
            uang_muka:
              persediaanHP.data && dataNeraca.data && dataNeraca.data.nilai.uang_muka_barang !== undefined
                ? persediaanHP.data.uangMuka + dataNeraca.data.nilai.uang_muka_barang
                : undefined,
          }}
          memuat={ekuitas.memuat || (!dataNeraca.data && !dataNeraca.error) || (!persediaanHP.data && !persediaanHP.error) || (!persediaanToko.data && !persediaanToko.error)}
          tanggalAwal={ekuitas.pengaturan.tanggalAwal}
          labaDitahanSaatIni={ekuitas.pengaturan.labaDitahan}
        />
      )}
      {tabLaporan === "neraca" && ekuitas.status && (
        <div className="mt-3 text-[11px] text-amber-400">{ekuitas.status}</div>
      )}
      {tabLaporan === "neraca" && (
        <div className="mt-3 text-[11px] text-slate-500">
          Laba (Rugi) Tahun Berjalan dihitung dari {formatTanggalID(ekuitas.pengaturan.tanggalAwal)} sampai hari ini, memakai aturan Laporan Laba Rugi.
        </div>
      )}
      {tabLaporan === "neraca" && (dataNeraca.error || (dataNeraca.data && dataNeraca.data.galat.length > 0)) && (
        <div className="mt-3 text-[11px] text-amber-400">
          Sebagian pos gagal dimuat: {dataNeraca.error || dataNeraca.data.galat.join(" · ")}
        </div>
      )}
      {tabLaporan === "neraca" && persediaanHP.error && (
        <div className="mt-3 text-[11px] text-amber-400">Persediaan barang habis pakai gagal dimuat: {persediaanHP.error}</div>
      )}
      {tabLaporan === "neraca" && persediaanHP.data && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/40 px-4 py-3 text-xs text-slate-400 space-y-1">
          <div className="text-slate-300 font-medium">Rincian Barang Habis Pakai (stok × harga beli)</div>
          <div className="flex justify-between gap-3"><span>Persediaan: {persediaanHP.data.jenis} jenis barang ber-stok</span><span className="text-slate-200">{fmtRp(persediaanHP.data.nilai)}</span></div>
          <div className="flex justify-between gap-3"><span>Uang muka: {persediaanHP.data.belanjaBelumDiterima} belanja sudah dibayar, barang belum diterima</span><span className="text-slate-200">{fmtRp(persediaanHP.data.uangMuka)}</span></div>
          {persediaanHP.data.tanpaHarga > 0 && (
            <div className="text-amber-400">
              Barang ber-stok tanpa harga beli dihitung Rp 0: {persediaanHP.data.tanpaHarga} jenis. Isi harga belinya lewat Belanja atau Stok Awal supaya persediaan akurat.
            </div>
          )}
        </div>
      )}
      {tabLaporan === "neraca" && persediaanToko.error && (
        <div className="mt-3 text-[11px] text-amber-400">Persediaan gagal dimuat: {persediaanToko.error}</div>
      )}
      {tabLaporan === "neraca" && persediaanToko.data && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/40 px-4 py-3 text-xs text-slate-400 space-y-1">
          <div className="text-slate-300 font-medium">Rincian Persediaan Barang (stok × HPP)</div>
          <div className="flex justify-between gap-3"><span>Gudang (Master Barang): {persediaanToko.data.gudang.pcs} pcs, {persediaanToko.data.gudang.jenis} SKU</span><span className="text-slate-200">{fmtRp(persediaanToko.data.gudang.nilai)}</span></div>
          <div className="flex justify-between gap-3"><span>Toko (Barang Toko): {persediaanToko.data.toko.pcs} pcs, {persediaanToko.data.toko.jenis} jenis</span><span className="text-slate-200">{fmtRp(persediaanToko.data.toko.nilai)}</span></div>
          {persediaanToko.data.tiktok && persediaanToko.data.tiktok.pcs > 0 && (
            <div className="flex justify-between gap-3"><span>TikTok (Barang TikTok): {persediaanToko.data.tiktok.pcs} pcs, {persediaanToko.data.tiktok.jenis} jenis</span><span className="text-slate-200">{fmtRp(persediaanToko.data.tiktok.nilai)}</span></div>
          )}
          {(persediaanToko.data.gudang.tanpaHpp > 0 || persediaanToko.data.toko.tanpaHpp > 0 || (persediaanToko.data.tiktok?.tanpaHpp || 0) > 0) && (
            <div className="text-amber-400">
              Barang ber-stok tanpa HPP dihitung Rp 0: {persediaanToko.data.gudang.tanpaHpp} SKU gudang, {persediaanToko.data.toko.tanpaHpp} barang toko{(persediaanToko.data.tiktok?.tanpaHpp || 0) > 0 ? `, ${persediaanToko.data.tiktok.tanpaHpp} barang TikTok` : ""}. Isi HPP-nya supaya persediaan akurat.
            </div>
          )}
        </div>
      )}

      {detailKategori && detailKategori.isGrup && (
        <DetailKelompokModal
          kelompok={detailKategori}
          tipe={detailKategori.tipe}
          list={list}
          pesananMasuk={pesananMasuk}
          rekeningList={rekeningList}
          subtitle={dari && sampai ? `${formatTanggalID(dari)} – ${formatTanggalID(sampai)}` : ""}
          onClose={() => setDetailKategori(null)}
        />
      )}

      {detailKategori && !detailKategori.isGrup && (
        <DetailTransaksiKategoriModal
          kategori={detailKategori}
          tipe={detailKategori.tipe}
          list={list}
          pesananMasuk={pesananMasuk}
          rekeningList={rekeningList}
          subtitle={dari && sampai ? `${formatTanggalID(dari)} – ${formatTanggalID(sampai)}` : ""}
          onClose={() => setDetailKategori(null)}
        />
      )}

      {showLaporanNarasi && (
        <LaporanNarasiModal
          teks={teksLaporanNarasi}
          onClose={() => setShowLaporanNarasi(false)}
          showToast={showToast}
        />
      )}
    </div>
  );
}

// Tahun-tahun yang ada transaksinya (dari data), dipakai untuk isi pilihan
// tahun di dropdown Laporan Bulanan/Tahunan. Tahun berjalan selalu disertakan
// walau belum ada transaksinya, supaya dropdown tidak pernah kosong.
function daftarTahunTersedia(keuanganTransaksi) {
  const set = new Set((keuanganTransaksi || []).map((t) => Number((t.tanggal || "").slice(0, 4))).filter(Boolean));
  set.add(new Date().getFullYear());
  return Array.from(set).sort((a, b) => b - a);
}

// Satu baris angka pada tabel pratinjau Laporan Bulanan/Tahunan — dibuat
// jadi komponen kecil supaya tidak berulang-ulang menulis className yang sama.
function BarisAngka({ label, nilai, bold, tinted, tint = "text-slate-100", labelWidth = "min-w-[160px]" }) {
  const f = (v) => (Math.round(v) === 0 ? "-" : fmtRp(v));
  return (
    <tr className={tinted ? "bg-slate-900/60" : ""}>
      <td className={`px-3 py-1.5 ${labelWidth} sticky left-0 ${tinted ? "bg-slate-900/60" : "bg-slate-950"} ${bold ? "font-semibold text-slate-100" : "text-slate-400"}`}>
        {label}
      </td>
      {nilai.map((v, i) => (
        <td
          key={i}
          className={`px-3 py-1.5 text-right whitespace-nowrap ${bold ? `font-semibold ${tint}` : v < 0 ? "text-red-400" : "text-slate-300"}`}
        >
          {v < 0 ? `(${fmtRp(Math.abs(v)).replace("Rp ", "")})` : f(v)}
        </td>
      ))}
    </tr>
  );
}

// Halaman "Laporan Bulanan" & "Rekap Tahunan" — pratinjau tabel di layar
// (dikelompokkan per kategori pemasukan/pengeluaran, gaya sama seperti
// workbook Excel SELMA_FINANCE.xlsx), lengkap dengan tombol unduh PDF siap
// cetak untuk masing-masing.
// Satu baris (dan turunannya) di tabel Laporan Bulanan. Kelompok (isGrup) bisa
// dibuka/ditutup — Kategori -> Sub Kategori -> Rincian, sama seperti Laba Rugi.
function BarisBulananPohon({ d, depth, seksi, terbuka, toggle }) {
  const kunci = `${seksi}:${d.kode}`;
  const open = d.isGrup && terbuka.has(kunci);
  const f = (v) => (Math.round(v) === 0 ? "-" : fmtRp(v));
  const nilai = [...d.bulan, d.total];
  return (
    <>
      <tr className={d.isGrup ? "bg-slate-900/40" : ""}>
        <td
          className={`pr-3 py-1.5 min-w-[160px] sticky left-0 ${d.isGrup ? "bg-slate-900 font-medium text-slate-200" : "bg-slate-950 text-slate-400"}`}
          style={{ paddingLeft: 12 + depth * 16 }}
        >
          {d.isGrup ? (
            <button onClick={() => toggle(kunci)} className="flex items-center gap-1.5 text-left hover:text-slate-100">
              {open ? <ChevronDown size={13} className="text-slate-500" /> : <ChevronRight size={13} className="text-slate-500" />}
              {d.label}
              <span className="text-[10px] text-slate-500 font-normal">({d.anak.length})</span>
            </button>
          ) : (
            <span className="inline-block pl-[19px]">{d.label}</span>
          )}
        </td>
        {nilai.map((v, i) => (
          <td
            key={i}
            className={`px-3 py-1.5 text-right whitespace-nowrap ${
              d.isGrup ? "font-medium text-slate-200" : v < 0 ? "text-red-400" : "text-slate-300"
            } ${i === 12 ? "font-semibold" : ""}`}
          >
            {v < 0 ? `(${fmtRp(Math.abs(v)).replace("Rp ", "")})` : f(v)}
          </td>
        ))}
      </tr>
      {open &&
        d.anak.map((c) => (
          <BarisBulananPohon key={c.kode || c.label} d={c} depth={depth + 1} seksi={seksi} terbuka={terbuka} toggle={toggle} />
        ))}
    </>
  );
}

function LaporanBulananTahunan({ keuanganTransaksi: keuanganDimuat, master, entitasKode }) {
  // App.jsx hanya memuat bulan berjalan + 1 bulan sebelumnya; laporan
  // bulanan/tahunan butuh seluruh histori, jadi data lamanya ditarik sendiri.
  const { data: dataSemuaAsli, status: errLama } = useKeuanganRentang(keuanganDimuat, null);
  const keuanganTransaksi = saringLabaRugi(
    [...setoranSebagaiPemasukan(dataSemuaAsli, master, entitasKode), ...gajiPusatSebagaiPengeluaran(dataSemuaAsli, master, entitasKode)],
    master
  );
  const [mode, setMode] = useState("bulanan"); // "bulanan" | "tahunan"
  const [terbuka, setTerbuka] = useState(() => new Set());
  const toggle = (k) =>
    setTerbuka((s) => {
      const next = new Set(s);
      next.has(k) ? next.delete(k) : next.add(k);
      return next;
    });
  const tahunTersedia = daftarTahunTersedia(keuanganTransaksi);
  const [tahun, setTahun] = useState(tahunTersedia[0]);
  const [tahunMulai, setTahunMulai] = useState(tahunTersedia[tahunTersedia.length - 1]);

  const kategoriMasukList = master.kategori_masuk || [];
  const kategoriKeluarList = master.kategori_keluar || [];

  const dataBulanan = laporanBulananData(
    keuanganTransaksi,
    kategoriMasukList,
    kategoriKeluarList,
    tahun,
    master.kelompok_masuk,
    master.kelompok_keluar
  );
  const semuaKunciBulanan = [
    ...kunciSemuaKelompok(dataBulanan.pendapatanGrup, "masuk"),
    ...kunciSemuaKelompok(dataBulanan.pengeluaranGrup, "keluar"),
  ];
  const semuaTerbukaBulanan = semuaKunciBulanan.length > 0 && semuaKunciBulanan.every((k) => terbuka.has(k));
  const dataTahunan = rekapTahunanData(keuanganTransaksi, tahunMulai, 6);

  const namaUsaha = namaUsahaEntitas(master, entitasKode || ENTITAS_DEFAULT);
  const unduhBulanan = () => generateLaporanBulananPdf({ tahun, data: dataBulanan, namaUsaha });
  const unduhTahunan = () =>
    generateLaporanTahunanPdf({ tahunList: dataTahunan.tahunList, perTahun: dataTahunan.perTahun, namaUsaha });

  return (
    <div className="rounded-xl border border-slate-800 mb-5 overflow-hidden">
      {errLama && (
        <div className="px-4 py-2 text-xs text-amber-400 bg-amber-500/5 border-b border-slate-800">
          {errLama}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-slate-900/30">
        <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg p-1">
          <button
            onClick={() => setMode("bulanan")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
              mode === "bulanan" ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <CalendarRange size={13} /> Laporan Bulanan
          </button>
          <button
            onClick={() => setMode("tahunan")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
              mode === "tahunan" ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <BarChart3 size={13} /> Rekap Tahunan
          </button>
        </div>

        <div className="flex items-center gap-2">
          {mode === "bulanan" ? (
            <select value={tahun} onChange={(e) => setTahun(Number(e.target.value))} className={`${inputClass} w-auto`}>
              {tahunTersedia.map((th) => (
                <option key={th} value={th}>
                  Tahun {th}
                </option>
              ))}
            </select>
          ) : (
            <select value={tahunMulai} onChange={(e) => setTahunMulai(Number(e.target.value))} className={`${inputClass} w-auto`}>
              {tahunTersedia.map((th) => (
                <option key={th} value={th}>
                  Mulai {th}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={mode === "bulanan" ? unduhBulanan : unduhTahunan}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold px-3 py-2 rounded-lg"
          >
            <Download size={14} /> Unduh PDF
          </button>
        </div>
      </div>

      <div className="p-3 text-[11px] text-slate-500 flex items-center justify-between gap-3 flex-wrap">
        <span>
          {mode === "bulanan"
            ? "Rekap tiap kategori pemasukan & pengeluaran per bulan untuk satu tahun, lengkap dengan total & laba/rugi bersih — bisa diunduh sebagai PDF siap cetak."
            : "Perbandingan total pendapatan, pengeluaran, laba/rugi bersih, dan margin selama 6 tahun berurutan — bisa diunduh sebagai PDF siap cetak."}
        </span>
        {mode === "bulanan" && semuaKunciBulanan.length > 0 && (
          <button
            onClick={() => setTerbuka(semuaTerbukaBulanan ? new Set() : new Set(semuaKunciBulanan))}
            className="font-medium text-slate-400 hover:text-slate-200"
          >
            {semuaTerbukaBulanan ? "Tutup semua" : "Buka semua"}
          </button>
        )}
      </div>

      {mode === "bulanan" ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-800/70 text-slate-300">
                <th className="px-3 py-2 text-left min-w-[160px] sticky left-0 bg-slate-800/70">Kategori</th>
                {BULAN_LABEL_ID.map((b) => (
                  <th key={b} className="px-3 py-2 text-right whitespace-nowrap">{b}</th>
                ))}
                <th className="px-3 py-2 text-right whitespace-nowrap">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              <tr>
                <td colSpan={14} className="px-3 py-1.5 font-semibold text-emerald-400 bg-emerald-500/5 sticky left-0">
                  PENDAPATAN
                </td>
              </tr>
              {dataBulanan.pendapatan.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-3 py-3 text-center text-slate-600">Belum ada kategori pemasukan.</td>
                </tr>
              ) : (
                (dataBulanan.pendapatanGrup || dataBulanan.pendapatan).map((r) => (
                  <BarisBulananPohon key={r.kode || r.label} d={r} depth={0} seksi="masuk" terbuka={terbuka} toggle={toggle} />
                ))
              )}
              <BarisAngka label="Total Pendapatan" nilai={[...dataBulanan.totalPendapatan.bulan, dataBulanan.totalPendapatan.total]} bold tinted tint="text-emerald-400" />

              <tr>
                <td colSpan={14} className="px-3 py-1.5 font-semibold text-red-400 bg-red-500/5 sticky left-0">
                  PENGELUARAN
                </td>
              </tr>
              {dataBulanan.pengeluaran.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-3 py-3 text-center text-slate-600">Belum ada kategori pengeluaran.</td>
                </tr>
              ) : (
                (dataBulanan.pengeluaranGrup || dataBulanan.pengeluaran).map((r) => (
                  <BarisBulananPohon key={r.kode || r.label} d={r} depth={0} seksi="keluar" terbuka={terbuka} toggle={toggle} />
                ))
              )}
              <BarisAngka label="Total Pengeluaran" nilai={[...dataBulanan.totalPengeluaran.bulan, dataBulanan.totalPengeluaran.total]} bold tinted tint="text-red-400" />

              <BarisAngka
                label="LABA (RUGI) BERSIH"
                nilai={[...dataBulanan.labaRugi.bulan, dataBulanan.labaRugi.total]}
                bold
                tinted
                tint={dataBulanan.labaRugi.total >= 0 ? "text-emerald-400" : "text-red-400"}
              />
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-800/70 text-slate-300">
                <th className="px-3 py-2 text-left min-w-[160px] sticky left-0 bg-slate-800/70">Kategori</th>
                {dataTahunan.tahunList.map((th) => (
                  <th key={th} className="px-3 py-2 text-right whitespace-nowrap">{th}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              <BarisAngka label="Total Pendapatan" nilai={dataTahunan.perTahun.map((t) => t.pendapatan)} />
              <BarisAngka label="Total Pengeluaran" nilai={dataTahunan.perTahun.map((t) => t.pengeluaran)} />
              <BarisAngka
                label="LABA (RUGI) BERSIH"
                nilai={dataTahunan.perTahun.map((t) => t.laba)}
                bold
                tinted
                tint={dataTahunan.perTahun[0]?.laba >= 0 ? "text-emerald-400" : "text-red-400"}
              />
              <tr className="bg-slate-900/60">
                <td className="px-3 py-1.5 sticky left-0 bg-slate-900/60 font-semibold text-slate-100">Margin Laba Bersih</td>
                {dataTahunan.perTahun.map((t, i) => (
                  <td key={i} className="px-3 py-1.5 text-right whitespace-nowrap font-semibold text-slate-200">
                    {(Math.round(t.marginPersen * 10) / 10).toLocaleString("id-ID")}%
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const BULAN_LABEL_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

// Tab "Kategori & Sub Kategori": menyusun pohon laporan. Tiap baris = satu
// kategori master yang sudah ada (jadi "Rincian"); isi Kategori (level atas)
// dan Sub Kategori (opsional) untuknya. Contoh:
//   Gaji Karyawan | Biaya Operasional | Biaya Tetap
//   Listrik       | Biaya Operasional | Biaya Tetap
//   Grosir TF     | Grosir            | (kosong)
// Disimpan di master_data tipe "kelompok_masuk" / "kelompok_keluar"
// (kode = kode kategori master, label = "Kategori > Sub Kategori").
// Dipakai grafik per kategori di Laporan Keuangan (lihat kelompokkanBreakdown).
function pecahJalur(label) {
  const bagian = String(label || "").split(">").map((x) => x.trim()).filter(Boolean);
  return { kat: bagian[0] || "", sub: bagian.slice(1).join(" > ") };
}

function BarisPengelompokan({ m, kat, sub, berubah, onKat, onSub, saranKategori, saranSub }) {
  const kelas = `w-full bg-slate-950 border rounded-md px-2 py-1.5 text-xs outline-none focus:border-amber-500 ${
    berubah ? "border-amber-500/60" : "border-slate-800"
  }`;
  return (
    <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2 items-center px-4 py-2">
      <div className="min-w-0">
        <div className="text-sm text-slate-200 truncate">{m.label}</div>
        <div className="font-mono text-[10px] text-amber-400/80">{m.kode}</div>
      </div>
      <input list={saranKategori} value={kat} onChange={(e) => onKat(e.target.value)} placeholder="Kategori…" className={kelas} />
      <input list={saranSub} value={sub} onChange={(e) => onSub(e.target.value)} placeholder="Sub kategori…" className={kelas} />
    </div>
  );
}

// draft = { masuk: { [kodeKategori]: { kat, sub } }, keluar: {...} } — isian yang
// BELUM disimpan. Disimpan di induk (RekeningKategori) supaya tidak hilang saat
// pindah tab Rekening/Kategori. Semua perubahan disimpan sekaligus lewat tombol
// "Simpan Perubahan" (satu kali muat ulang data, bukan tiap kali ketik).
function PengelompokanKategori({ master, reload, showToast, draft, setDraft }) {
  const [tipe, setTipe] = useState("keluar");
  const [menyimpan, setMenyimpan] = useState(false);

  const infoTipe = {
    masuk: { kategori: "kategori_masuk", kelompok: "kelompok_masuk" },
    keluar: { kategori: "kategori_keluar", kelompok: "kelompok_keluar" },
  };
  const kategoriList = master[infoTipe[tipe].kategori] || [];
  const pemetaan = master[infoTipe[tipe].kelompok] || [];

  const jalurTersimpan = (t, kode) =>
    pecahJalur((master[infoTipe[t].kelompok] || []).find((x) => x.kode === kode)?.label);
  const nilaiSekarang = (t, kode) => draft[t]?.[kode] || jalurTersimpan(t, kode);
  const susunLabel = (v) => (v.kat.trim() ? (v.sub.trim() ? `${v.kat.trim()} > ${v.sub.trim()}` : v.kat.trim()) : "");

  const ubah = (t, kode, bagian, nilai) =>
    setDraft((d) => {
      const cur = d[t]?.[kode] || jalurTersimpan(t, kode);
      return { ...d, [t]: { ...(d[t] || {}), [kode]: { ...cur, [bagian]: nilai } } };
    });

  // Daftar perubahan nyata (draft yang beda dari yang tersimpan).
  const perubahan = [];
  ["masuk", "keluar"].forEach((t) => {
    Object.entries(draft[t] || {}).forEach(([kode, v]) => {
      const ada = (master[infoTipe[t].kelompok] || []).find((x) => x.kode === kode);
      const labelBaru = susunLabel(v);
      if ((ada?.label || "") !== labelBaru) perubahan.push({ t, kode, ada, labelBaru, v });
    });
  });
  const perubahanTipeIni = new Set(perubahan.filter((x) => x.t === tipe).map((x) => x.kode));

  const saranSemua = [...pemetaan.map((x) => pecahJalur(x.label)), ...Object.values(draft[tipe] || {})];
  const saranKategori = [...new Set(saranSemua.map((j) => j.kat.trim()).filter(Boolean))];
  const saranSub = [...new Set(saranSemua.map((j) => j.sub.trim()).filter(Boolean))];

  // Urutan berdasarkan data TERSIMPAN saja, supaya baris tidak loncat saat mengetik.
  const urut = [...kategoriList].sort((a, b) => {
    const ja = jalurTersimpan(tipe, a.kode);
    const jb = jalurTersimpan(tipe, b.kode);
    const ka = ja.kat ? `0|${ja.kat}|${ja.sub}|${a.label}` : `1|${a.label}`;
    const kb = jb.kat ? `0|${jb.kat}|${jb.sub}|${b.label}` : `1|${b.label}`;
    return ka.localeCompare(kb);
  });

  const simpanSemua = async () => {
    const salah = perubahan.find((x) => !x.v.kat.trim() && x.v.sub.trim());
    if (salah) {
      showToast("Ada baris yang Sub Kategori-nya terisi tapi Kategori-nya kosong", "err");
      return;
    }
    setMenyimpan(true);
    let gagal = 0;
    for (const x of perubahan) {
      try {
        if (!x.labelBaru) {
          await sb(`master_data?id=eq.${x.ada.id}`, { method: "DELETE" });
        } else if (x.ada) {
          await sb(`master_data?id=eq.${x.ada.id}`, { method: "PATCH", body: JSON.stringify({ label: x.labelBaru }) });
        } else {
          await sb("master_data", {
            method: "POST",
            body: JSON.stringify({ tipe: infoTipe[x.t].kelompok, kode: x.kode, label: x.labelBaru }),
          });
        }
      } catch (e) {
        gagal += 1;
      }
    }
    try {
      await reload();
    } catch (e) {
      /* abaikan — data akan ikut termuat saat refresh berikutnya */
    }
    setMenyimpan(false);
    if (gagal > 0) {
      showToast(`${gagal} perubahan gagal disimpan — coba simpan lagi`, "err");
    } else {
      setDraft({});
      showToast(`${perubahan.length} perubahan disimpan`);
    }
  };

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap gap-1.5 mb-3 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
        {[
          { key: "keluar", label: "Pengeluaran" },
          { key: "masuk", label: "Pemasukan" },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTipe(t.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              tipe === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="text-[11px] text-slate-500 mb-3">
        Tiap baris di bawah adalah kategori yang sudah ada (jadi <span className="text-slate-300">Rincian</span>).
        Isi <span className="text-slate-300">Kategori</span> dan (opsional) <span className="text-slate-300">Sub Kategori</span>{" "}
        supaya di Laporan Keuangan tampil bertingkat, mis. Biaya Operasional → Biaya Tetap → Gaji Karyawan. Nama yang sama
        otomatis digabung. Kosongkan kalau tidak ingin dikelompokkan. Ubah sebanyak yang Anda mau, lalu klik{" "}
        <span className="text-slate-300">Simpan Perubahan</span> sekali saja.
      </div>

      <datalist id="saran-kategori-kelompok">
        {saranKategori.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="saran-sub-kelompok">
        {saranSub.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2 px-4 py-2 text-[11px] uppercase text-slate-500 border-b border-slate-800">
          <div>Rincian</div>
          <div>Kategori</div>
          <div>Sub Kategori</div>
        </div>
        {urut.length === 0 ? (
          <div className="px-4 py-8 text-center text-slate-500 text-sm">Belum ada kategori.</div>
        ) : (
          urut.map((m, i) => {
            const v = nilaiSekarang(tipe, m.kode);
            return (
              <div key={`${tipe}-${m.id}`} className={i % 2 ? "bg-slate-950" : "bg-slate-900"}>
                <BarisPengelompokan
                  m={m}
                  kat={v.kat}
                  sub={v.sub}
                  berubah={perubahanTipeIni.has(m.kode)}
                  onKat={(n) => ubah(tipe, m.kode, "kat", n)}
                  onSub={(n) => ubah(tipe, m.kode, "sub", n)}
                  saranKategori="saran-kategori-kelompok"
                  saranSub="saran-sub-kelompok"
                />
              </div>
            );
          })
        )}
      </div>

      {perubahan.length > 0 && (
        <div className="sticky bottom-3 mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-slate-900 px-4 py-3 shadow-lg">
          <span className="text-xs text-amber-300">{perubahan.length} perubahan belum disimpan</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setDraft({})}
              disabled={menyimpan}
              className="text-xs text-slate-400 hover:text-slate-200 px-3 py-2 rounded-lg disabled:opacity-40"
            >
              Batalkan
            </button>
            <button
              onClick={simpanSemua}
              disabled={menyimpan}
              className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs px-4 py-2 rounded-lg"
            >
              {menyimpan ? "Menyimpan…" : "Simpan Perubahan"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Tab "Masuk ke Laporan": tiap kategori (pemasukan / pengeluaran) dipilih masuk
// ke Laporan Laba Rugi atau ke Neraca. Contoh: modal dari owner, titipan deposit,
// dan penggantian kontrakan BUKAN omzet -> Neraca; penjualan -> Laba Rugi.
// Disimpan di master_data tipe "laporan_masuk" / "laporan_keluar" (kode = kode
// kategori, label = "neraca"); kategori tanpa baris = Laba Rugi. Pola simpan
// sama seperti PengelompokanKategori: ubah banyak, lalu satu kali Simpan.
// draft = { masuk: { [kode]: "laba_rugi"|"neraca" }, keluar: {...} } (belum disimpan).
function TujuanLaporanKategori({ master, reload, showToast, draft, setDraft }) {
  const [tipe, setTipe] = useState("masuk");
  const [menyimpan, setMenyimpan] = useState(false);

  const info = {
    masuk: { kategori: "kategori_masuk", tujuan: "laporan_masuk", labelLR: "Pendapatan" },
    keluar: { kategori: "kategori_keluar", tujuan: "laporan_keluar", labelLR: "Beban" },
  };
  const kategoriList = master[info[tipe].kategori] || [];
  const sekarang = (t, kode) => draft[t]?.[kode] ?? tujuanKategori(master, t, kode);
  const pilih = (t, kode, nilai) => setDraft((d) => ({ ...d, [t]: { ...(d[t] || {}), [kode]: nilai } }));

  const perubahan = [];
  ["masuk", "keluar"].forEach((t) => {
    Object.entries(draft[t] || {}).forEach(([kode, nilai]) => {
      if (nilai !== tujuanKategori(master, t, kode)) perubahan.push({ t, kode, nilai });
    });
  });
  const berubahIni = new Set(perubahan.filter((x) => x.t === tipe).map((x) => x.kode));

  const jumlahNeraca = kategoriList.filter((m) => sekarang(tipe, m.kode) === "neraca").length;

  // Isi otomatis (hanya mengisi draft, belum disimpan): kode penjualan -> Laba Rugi, sisanya -> Neraca.
  const isiSaran = () =>
    setDraft((d) => ({
      ...d,
      masuk: {
        ...(d.masuk || {}),
        ...Object.fromEntries((master.kategori_masuk || []).map((m) => [m.kode, saranPendapatanLabaRugi(m.kode) ? "laba_rugi" : "neraca"])),
      },
    }));

  const simpanSemua = async () => {
    setMenyimpan(true);
    let gagal = 0;
    for (const x of perubahan) {
      try {
        const ada = (master[info[x.t].tujuan] || []).find((m) => m.kode === x.kode);
        if (x.nilai === "neraca") {
          if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: "neraca" }) });
          else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: info[x.t].tujuan, kode: x.kode, label: "neraca" }) });
        } else if (ada) {
          await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
        }
      } catch (e) {
        gagal += 1;
      }
    }
    try {
      await reload();
    } catch (e) {
      /* abaikan — data ikut termuat saat refresh berikutnya */
    }
    setMenyimpan(false);
    if (gagal > 0) showToast(`${gagal} perubahan gagal disimpan — coba simpan lagi`, "err");
    else {
      setDraft({});
      showToast(`${perubahan.length} perubahan disimpan`);
    }
  };

  const tombol = (aktif, warna) =>
    `px-3 py-1.5 rounded-md text-[11px] font-medium transition border ${
      aktif ? warna : "border-transparent text-slate-500 hover:text-slate-300"
    }`;

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap gap-1.5 mb-3 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
        {[
          { key: "masuk", label: "Pemasukan" },
          { key: "keluar", label: "Pengeluaran" },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTipe(t.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${tipe === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="text-[11px] text-slate-500 mb-3">
        Pilih tiap kategori masuk ke <span className="text-slate-300">Laba Rugi</span> ({info[tipe].labelLR.toLowerCase()} usaha) atau{" "}
        <span className="text-slate-300">Neraca</span> (modal, utang/titipan, piutang — bukan omzet atau biaya). Kategori yang dipilih Neraca tidak
        dihitung di Laporan Laba Rugi; saldo kas dan Laporan Arus Kas tidak berubah. Ubah sebanyak yang Anda mau, lalu klik{" "}
        <span className="text-slate-300">Simpan Perubahan</span> sekali saja.
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="text-[11px] text-slate-400">
          {kategoriList.length - jumlahNeraca} ke Laba Rugi · {jumlahNeraca} ke Neraca
        </div>
        {tipe === "masuk" && (
          <button
            onClick={isiSaran}
            className="text-[11px] font-medium text-amber-400 hover:text-amber-300 border border-amber-500/30 rounded-lg px-3 py-1.5"
            title="Kode penjualan (GROSIR, OFFLINE, CAIR, PLL, dst) ke Laba Rugi, kategori pemasukan lain ke Neraca. Belum tersimpan sebelum Anda klik Simpan Perubahan."
          >
            Isi otomatis dari daftar penjualan
          </button>
        )}
      </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <div className="grid grid-cols-[1.4fr_auto] gap-2 px-4 py-2 text-[11px] uppercase text-slate-500 border-b border-slate-800">
          <div>Kategori</div>
          <div>Masuk ke</div>
        </div>
        {kategoriList.length === 0 ? (
          <div className="px-4 py-8 text-center text-slate-500 text-sm">Belum ada kategori.</div>
        ) : (
          kategoriList.map((m, i) => {
            const v = sekarang(tipe, m.kode);
            return (
              <div
                key={`${tipe}-${m.id}`}
                className={`grid grid-cols-[1.4fr_auto] gap-2 items-center px-4 py-2 ${i % 2 ? "bg-slate-950" : "bg-slate-900"} ${berubahIni.has(m.kode) ? "ring-1 ring-inset ring-amber-500/40" : ""}`}
              >
                <div className="min-w-0">
                  <div className="text-sm text-slate-200 truncate">{m.label}</div>
                  <div className="font-mono text-[10px] text-amber-400/80">{m.kode}</div>
                </div>
                <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                  <button onClick={() => pilih(tipe, m.kode, "laba_rugi")} className={tombol(v === "laba_rugi", "bg-emerald-500/15 border-emerald-500/40 text-emerald-400")}>
                    Laba Rugi
                  </button>
                  <button onClick={() => pilih(tipe, m.kode, "neraca")} className={tombol(v === "neraca", "bg-sky-500/15 border-sky-500/40 text-sky-300")}>
                    Neraca
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {perubahan.length > 0 && (
        <div className="sticky bottom-3 mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-slate-900 px-4 py-3 shadow-lg">
          <span className="text-xs text-amber-300">{perubahan.length} perubahan belum disimpan</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setDraft({})} disabled={menyimpan} className="text-xs text-slate-400 hover:text-slate-200 px-3 py-2 rounded-lg disabled:opacity-40">
              Batalkan
            </button>
            <button
              onClick={simpanSemua}
              disabled={menyimpan}
              className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs px-4 py-2 rounded-lg"
            >
              {menyimpan ? "Menyimpan…" : "Simpan Perubahan"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Halaman kelola daftar Rekening & Kategori yang didaftarkan user sendiri.
// Disimpan di tabel master_data yang sama dipakai untuk kode SKU (bahan,
// warna, dst), tapi dengan tipe berbeda supaya tidak tercampur:
//   - "rekening"        -> daftar rekening/kas (mis. Kas Toko, BCA, dst)
//   - "kategori_masuk"  -> kategori pemasukan (dipakai saat tipe = Pemasukan)
//   - "kategori_keluar" -> kategori pengeluaran (dipakai saat tipe = Pengeluaran)
const TAB_KEUANGAN = [
  { key: "rekening", label: "Rekening", placeholderKode: "BCA", placeholderLabel: "Bank BCA - 12345" },
  // Daftar lokasi (mis. Pusat, Cabang). Lokasi tiap rekening dipilih di Keuangan > Akun Kas.
  { key: "lokasi", label: "Lokasi", placeholderKode: "BDG", placeholderLabel: "Pusat Bandung" },
  { key: "kategori_masuk", label: "Kategori Pemasukan", placeholderKode: "JUAL", placeholderLabel: "Penjualan Produk" },
  { key: "kategori_keluar", label: "Kategori Pengeluaran", placeholderKode: "GAJI", placeholderLabel: "Gaji Karyawan" },
  // Tab khusus (bukan daftar kode/nama biasa) — lihat PengelompokanKategori.
  { key: "pengelompokan", label: "Kategori & Sub Kategori" },
  // Tujuan laporan tiap kategori (Laba Rugi / Neraca) — lihat TujuanLaporanKategori.
  { key: "tujuan", label: "Masuk ke Laporan" },
  // Saldo awal Neraca (Laba Ditahan + tanggal mulai) — lihat SaldoAwalNeraca.
  { key: "saldo-awal-neraca", label: "Saldo Awal Neraca" },
];


// Halaman "Akun Kas": daftar rekening dengan jenis (Bank / Kas Kecil), lokasi, dan saldo terkini.
// Jenis disimpan di master_data tipe "kas_grup", lokasi di tipe "rekening_lokasi" (lihat lib/api.js).
// Daftar lokasi diatur di Rekening & Kategori > tab Lokasi.
function AkunKas({ keuanganTransaksi, master, reload, showToast }) {
  const rekeningList = master.rekening || [];
  const lokasiList = master.lokasi || [];
  const kasGrupList = master.kas_grup || [];
  const mapLokasiList = master.rekening_lokasi || [];
  const entitasList = master.entitas || [];
  const mapEntitasList = master.rekening_entitas || [];
  const petaEnt = useMemo(() => petaEntitasRekening(mapEntitasList), [mapEntitasList]);
  const petaKas = useMemo(() => petaKasRekening(kasGrupList), [kasGrupList]);
  const petaLok = useMemo(() => petaLokasiRekening(mapLokasiList), [mapLokasiList]);
  const saldoMap = useMemo(
    () => new Map(saldoPerRekening(keuanganTransaksi, rekeningList, true).map((r) => [r.kode, r.saldo])),
    [keuanganTransaksi, rekeningList]
  );
  const [jenisTab, setJenisTab] = useState("semua");
  const [lokasiFilter, setLokasiFilter] = useState("semua");
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(null);

  const semuaBaris = rekeningList.map((r) => ({
    ...r,
    kas: kasDariRekening(petaKas, r.kode),
    lokasi: lokasiDariRekening(petaLok, lokasiList, r.kode),
    entitas: entitasDariRekening(petaEnt, entitasList, r.kode),
    saldo: saldoMap.get(r.kode) || 0,
  }));
  const total = (kas) => semuaBaris.filter((r) => r.kas === kas).reduce((a, r) => a + r.saldo, 0);
  const baris = semuaBaris
    .filter((r) => jenisTab === "semua" || r.kas === jenisTab)
    .filter((r) => lokasiFilter === "semua" || r.lokasi === lokasiFilter)
    .filter((r) => {
      const s = q.trim().toLowerCase();
      return !s || `${r.kode} ${r.label}`.toLowerCase().includes(s);
    });

  const simpan = async (r, kerja) => {
    setSaving(r.id);
    try {
      await kerja();
      await reload();
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
    } finally {
      setSaving(null);
    }
  };
  const ubahJenis = (r, kas) =>
    simpan(r, async () => {
      const ada = kasGrupList.find((x) => x.kode === r.kode);
      if (kas === KAS_BANK) {
        if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: kas }) });
        else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "kas_grup", kode: r.kode, label: kas }) });
      } else if (ada) {
        await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
      }
      showToast(`${r.label} → ${LABEL_KAS[kas]}`);
    });
  const ubahLokasi = (r, kodeLokasi) =>
    simpan(r, async () => {
      const ada = mapLokasiList.find((x) => x.kode === r.kode);
      if (kodeLokasi) {
        if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: kodeLokasi }) });
        else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "rekening_lokasi", kode: r.kode, label: kodeLokasi }) });
      } else if (ada) {
        await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
      }
      showToast(`${r.label} → ${kodeLokasi ? labelDari(lokasiList, kodeLokasi) : "Tanpa lokasi"}`);
    });

  // Entitas pemilik rekening (master_data tipe "rekening_entitas"). Entitas default
  // (OPS) = tanpa penanda, jadi rekening lama tidak perlu dimigrasi.
  const ubahEntitas = (r, kodeEntitas) =>
    simpan(r, async () => {
      const ada = mapEntitasList.find((x) => x.kode === r.kode);
      if (kodeEntitas && kodeEntitas !== ENTITAS_DEFAULT) {
        if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: kodeEntitas }) });
        else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "rekening_entitas", kode: r.kode, label: kodeEntitas }) });
      } else if (ada) {
        await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
      }
      showToast(`${r.label} → ${labelDari(entitasList, kodeEntitas)}`);
    });

  const selectCls = "bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-slate-200 disabled:opacity-40";
  return (
    <div>
      <PageHeader
        title="Akun Kas"
        description="Daftar rekening beserta jenis (Saldo Bank, Uang Cash), lokasi, dan saldo terkini. Rekening baru dan daftar lokasi diatur di Pengaturan > Rekening & Kategori."
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        {URUTAN_KAS.map((k) => (
          <div key={k} className="rounded-xl border border-slate-800 p-3 bg-slate-900/50">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
              <Landmark size={12} /> Total {LABEL_KAS[k]}
            </div>
            <div className={`text-base font-semibold ${total(k) >= 0 ? "text-slate-100" : "text-red-400"}`}>{fmtRp(total(k))}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <div className="flex flex-wrap gap-1.5 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
          {[{ key: "semua", label: "Semua" }, ...URUTAN_KAS.map((k) => ({ key: k, label: LABEL_KAS[k] }))].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setJenisTab(t.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${jenisTab === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {lokasiList.length > 0 && (
          <select className={selectCls} value={lokasiFilter} onChange={(e) => setLokasiFilter(e.target.value)} aria-label="Filter lokasi">
            <option value="semua">Semua lokasi</option>
            {lokasiList.map((l) => (
              <option key={l.kode} value={l.kode}>{l.label}</option>
            ))}
            <option value={LOKASI_TANPA}>Tanpa lokasi</option>
          </select>
        )}
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input className={`${inputClass} !pl-8 !py-1.5 text-xs w-56`} placeholder="Cari kode atau nama akun" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {lokasiList.length === 0 && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">
          Belum ada lokasi. Tambahkan dulu di Pengaturan &gt; Rekening &amp; Kategori &gt; tab Lokasi, lalu pilih lokasi tiap akun di sini.
        </div>
      )}
      <div className="rounded-xl border border-slate-800 overflow-x-auto">
        {baris.length === 0 ? (
          <div className="p-6"><EmptyState label="Tidak ada akun yang cocok." /></div>
        ) : (
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800">
                <th className="px-4 py-2.5 font-medium">Kode</th>
                <th className="px-2 py-2.5 font-medium">Nama Akun</th>
                <th className="px-2 py-2.5 font-medium">Jenis</th>
                <th className="px-2 py-2.5 font-medium">Lokasi</th>
                {entitasList.length > 1 && <th className="px-2 py-2.5 font-medium">Entitas</th>}
                <th className="px-4 py-2.5 font-medium text-right">Saldo Terkini</th>
              </tr>
            </thead>
            <tbody>
              {baris.map((r) => (
                <tr key={r.id || r.kode} className="border-b border-slate-800/60 last:border-0">
                  <td className="px-4 py-2.5 font-mono text-xs text-amber-400 whitespace-nowrap">{r.kode}</td>
                  <td className="px-2 py-2.5 text-slate-200">{r.label}</td>
                  <td className="px-2 py-2.5">
                    <select className={selectCls} value={r.kas} disabled={saving === r.id} onChange={(e) => ubahJenis(r, e.target.value)} aria-label={`Jenis ${r.label}`}>
                      {URUTAN_KAS.map((k) => (
                        <option key={k} value={k}>{LABEL_KAS[k]}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2.5">
                    <select
                      className={selectCls}
                      value={r.lokasi === LOKASI_TANPA ? "" : r.lokasi}
                      disabled={saving === r.id || lokasiList.length === 0}
                      onChange={(e) => ubahLokasi(r, e.target.value)}
                      aria-label={`Lokasi ${r.label}`}
                    >
                      <option value="">Tanpa lokasi</option>
                      {lokasiList.map((l) => (
                        <option key={l.kode} value={l.kode}>{l.label}</option>
                      ))}
                    </select>
                  </td>
                  {entitasList.length > 1 && (
                    <td className="px-2 py-2.5">
                      <select className={selectCls} value={r.entitas} disabled={saving === r.id} onChange={(e) => ubahEntitas(r, e.target.value)} aria-label={`Entitas ${r.label}`}>
                        {entitasList.map((e) => (
                          <option key={e.kode} value={e.kode}>{e.label}</option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td className={`px-4 py-2.5 text-right whitespace-nowrap font-semibold ${r.saldo < 0 ? "text-red-400" : ""}`}>{fmtRp(r.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// Pengaturan "Penggunaan Rekening": rekening mana yang dipakai otomatis untuk tiap peran
// (pembayaran supplier, ongkir barang datang, Toko Offline). Per entitas/PT.
// Disimpan di master_data tipe "rekening_peran": kode = "<ENTITAS>:<peran>", label = kode rekening.
function PenggunaanRekening({ master, entitasKode, kodeHolding, reload, showToast, tambahan }) {
  const [saving, setSaving] = useState(null);
  const kodeEnt = entitasKode || ENTITAS_DEFAULT;
  const rekening = master.rekening || [];
  const barisPeran = master.rekening_peran || [];

  const simpan = async (peran, kodeRek) => {
    const kunci = `${kodeEnt}:${peran.key}`;
    const ada = barisPeran.find((x) => x.kode === kunci);
    setSaving(peran.key);
    try {
      if (!kodeRek) {
        if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
      } else if (ada) {
        await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: kodeRek }) });
      } else {
        await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "rekening_peran", kode: kunci, label: kodeRek }) });
      }
      await reload();
      showToast(kodeRek ? `${peran.label} → ${kodeRek}` : `${peran.label}: kembali otomatis`);
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Penggunaan Rekening"
        description="Pilih rekening yang dipakai otomatis oleh tiap fitur untuk perusahaan ini. Kalau dikosongkan, sistem mencari rekening milik perusahaan ini yang namanya sama dengan nama bawaan (dan membuat baru bila tidak ada)."
      />
      <div className="rounded-xl border border-slate-800 overflow-hidden max-w-2xl">
        {PERAN_REKENING.filter((p) => !p.untuk || (p.untuk === "pusat") === (!!kodeHolding && kodeEnt === kodeHolding)).map((p, i) => {
          const baris = barisPeran.find((x) => x.kode === `${kodeEnt}:${p.key}`);
          const nilai = baris?.label || "";
          const hilang = nilai && !rekening.some((r) => r.kode === nilai);
          return (
            <div key={p.key} className={`px-4 py-3 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm text-slate-200">{p.label}</div>
                  <div className="text-[11px] text-slate-500">{p.desc}</div>
                </div>
                <select
                  value={hilang ? "" : nilai}
                  disabled={saving === p.key}
                  onChange={(e) => simpan(p, e.target.value)}
                  className={`${inputClass} w-64 max-w-full disabled:opacity-50`}
                >
                  <option value="">{p.labelDefault ? `Otomatis (cari nama "${p.labelDefault}")` : "Belum diatur (dipilih manual saat transfer)"}</option>
                  {rekening
                    .filter((r) => !p.hanyaBank || kasDariRekening(petaKasRekening(master.kas_grup), r.kode) === KAS_BANK)
                    // Peran sekelompok (rekening penerima 1 & 2) tidak boleh memakai rekening yang sama.
                    .filter((r) => !p.grup || !PERAN_REKENING.some((o) => o.grup === p.grup && o.key !== p.key && barisPeran.find((x) => x.kode === `${kodeEnt}:${o.key}`)?.label === r.kode))
                    .map((r) => (
                    <option key={r.kode} value={r.kode}>
                      {r.label} ({r.kode})
                    </option>
                  ))}
                </select>
              </div>
              {hilang && (
                <div className="text-[11px] text-amber-400 mt-1.5">
                  Rekening "{nilai}" yang dipilih sebelumnya sudah tidak ada. Pilih ulang, atau biarkan Otomatis.
                </div>
              )}
            </div>
          );
        })}
        {tambahan}
      </div>
    </div>
  );
}

// Tab "Saldo Awal Neraca": dua angka yang diisi sekali.
//   - Tanggal awal pencatatan: Laba (Rugi) Tahun Berjalan di Neraca dihitung mulai tanggal ini (bawaan 14 Nov 2026).
//   - Saldo awal Laba Ditahan: diisi supaya Neraca seimbang pada hari sebelum tanggal awal. Setelah itu selisih
//     Aktiva - Pasiva di Neraca = ada transaksi yang salah catat / belum tercatat.
// Disimpan di master_data tipe "neraca_awal", kode "<tanggal_awal|laba_ditahan>:<kode entitas>", label = nilainya.
function SaldoAwalNeraca({ master, entitasKode, reload, showToast }) {
  const peng = pengaturanNeraca(master, entitasKode);
  const [tanggal, setTanggal] = useState(peng.tanggalAwal);
  const [laba, setLaba] = useState(peng.labaDitahan);
  const [menyimpan, setMenyimpan] = useState(false);
  const berubah = tanggal !== peng.tanggalAwal || Number(laba) !== peng.labaDitahan;

  const simpanBaris = async (ada, kunci, nilai) => {
    if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: String(nilai) }) });
    else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "neraca_awal", kode: `${kunci}:${peng.entitas}`, label: String(nilai) }) });
  };

  const simpan = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal || "")) return showToast("Tanggal awal wajib diisi", "err");
    setMenyimpan(true);
    try {
      await simpanBaris(peng.barisTanggal, "tanggal_awal", tanggal);
      await simpanBaris(peng.barisLaba, "laba_ditahan", Math.round(Number(laba) || 0));
      await reload();
      showToast("Saldo awal Neraca disimpan");
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
    }
    setMenyimpan(false);
  };

  return (
    <div className="max-w-xl">
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-4">
        <div>
          <div className="text-xs text-slate-300 mb-1">Tanggal awal pencatatan</div>
          <InputTanggal value={tanggal} onChange={setTanggal} />
          <div className="text-[11px] text-slate-500 mt-1">Laba (Rugi) Tahun Berjalan di Neraca dihitung dari tanggal ini sampai hari ini.</div>
        </div>
        <div>
          <div className="text-xs text-slate-300 mb-1">Saldo awal Laba Ditahan</div>
          <input
            type="text"
            inputMode="numeric"
            value={laba === 0 ? "" : Number(laba).toLocaleString("id-ID")}
            onChange={(e) => {
              // Titik pemisah ribuan otomatis; tanda minus di depan boleh (kalau saldo awal Laba Ditahan negatif / rugi).
              const teks = e.target.value.trim();
              const minus = teks.startsWith("-");
              const digit = teks.replace(/\D/g, "");
              setLaba(digit === "" ? 0 : (minus ? -1 : 1) * Number(digit));
            }}
            placeholder="0"
            className={inputClass}
          />
          <div className="text-[11px] text-slate-500 mt-1">
            Isi sekali supaya Neraca seimbang pada hari sebelum tanggal awal. Angka yang pas ditampilkan di bawah Neraca (&quot;Saldo awal Laba Ditahan yang membuat Neraca seimbang&quot;). Setelah terisi, selisih
            Aktiva dan Pasiva yang muncul berarti ada transaksi yang salah catat atau belum tercatat.
          </div>
        </div>
        <div className="flex justify-end">
          <button
            onClick={simpan}
            disabled={menyimpan || !berubah}
            className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs px-4 py-2 rounded-lg"
          >
            {menyimpan ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      </div>
    </div>
  );
}

function RekeningKategori({ master, reload, showToast, entitasKode = "" }) {
  const [activeTab, setActiveTab] = useState("rekening");
  // Isian tab "Kategori & Sub Kategori" yang belum disimpan (lihat PengelompokanKategori).
  const [draftKelompok, setDraftKelompok] = useState({});
  // Isian tab "Masuk ke Laporan" yang belum disimpan (lihat TujuanLaporanKategori).
  const [draftTujuan, setDraftTujuan] = useState({});
  const [kode, setKode] = useState("");
  const [label, setLabel] = useState("");
  const [kodeTouched, setKodeTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  // Edit inline: id baris yang sedang diedit + nilai kode/nama sementara.
  // null = tidak ada baris yang sedang diedit.
  const [editingId, setEditingId] = useState(null);
  const [editKode, setEditKode] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const tabInfo = TAB_KEUANGAN.find((t) => t.key === activeTab) || TAB_KEUANGAN[0];
  const list = master[activeTab] || [];

  // Penanda Bank/Kas Kecil per rekening (master_data tipe "kas_grup").
  // Tanpa penanda = Kas Kecil, jadi rekening lama otomatis Kas Kecil.
  const kasGrupList = master.kas_grup || [];
  const petaKas = petaKasRekening(kasGrupList);
  const [kasSaving, setKasSaving] = useState(null);

  const setKas = async (m, kas) => {
    const ada = kasGrupList.find((x) => x.kode === m.kode);
    setKasSaving(m.id);
    try {
      if (kas === KAS_BANK) {
        if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: kas }) });
        else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "kas_grup", kode: m.kode, label: kas }) });
      } else if (ada) {
        await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
      }
      await reload();
      showToast(`${m.label} → ${LABEL_KAS[kas]}`);
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
    } finally {
      setKasSaving(null);
    }
  };

  const startEdit = (m) => {
    setEditingId(m.id);
    setEditKode(m.kode);
    setEditLabel(m.label);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditKode("");
    setEditLabel("");
  };

  const saveEdit = async (m) => {
    const kodeBaru = editKode.trim().toUpperCase();
    const labelBaru = editLabel.trim();
    if (!kodeBaru || !labelBaru) return;
    if (kodeBaru === m.kode && labelBaru === m.label) {
      cancelEdit();
      return;
    }
    if (kodeBaru !== m.kode && list.some((x) => x.id !== m.id && x.kode === kodeBaru)) {
      showToast(`Kode "${kodeBaru}" sudah dipakai`, "err");
      return;
    }
    const kodeBerubah = kodeBaru !== m.kode;
    const rambat = kodeBerubah && (activeTab === "rekening" || activeTab === "kategori_masuk" || activeTab === "kategori_keluar");
    if (
      rambat &&
      !confirm(
        `Kode "${m.kode}" akan diganti ke "${kodeBaru}". Semua transaksi, rekonsiliasi, saldo awal, dan pengaturan yang memakai kode lama ikut diganti ke kode baru. Lanjutkan?`
      )
    ) {
      return;
    }
    setEditSaving(true);
    try {
      let jumlahTransaksi = 0;
      if (rambat) {
        // Kode dipakai transaksi lama -> semuanya ikut diganti (lihat lib/api.js).
        const hasil =
          activeTab === "rekening"
            ? await renameRekeningKode({ masterDataId: m.id, oldKode: m.kode, newKode: kodeBaru, newLabel: labelBaru })
            : await renameKategoriKode({ masterDataId: m.id, tipe: activeTab, oldKode: m.kode, newKode: kodeBaru, newLabel: labelBaru });
        jumlahTransaksi = hasil.jumlahTransaksi;
      } else {
        await sb(`master_data?id=eq.${m.id}`, {
          method: "PATCH",
          body: JSON.stringify({ kode: kodeBaru, label: labelBaru }),
        });
      }
      // Kode lokasi diganti -> semua rekening di lokasi itu ikut menunjuk ke kode baru.
      if (activeTab === "lokasi" && kodeBaru !== m.kode) {
        for (const lk of (master.rekening_lokasi || []).filter((x) => x.label === m.kode)) {
          await sb(`master_data?id=eq.${lk.id}`, { method: "PATCH", body: JSON.stringify({ label: kodeBaru }) });
        }
      }
      await reload();
      cancelEdit();
      showToast(rambat && jumlahTransaksi > 0 ? `Kode diganti — ${jumlahTransaksi} transaksi ikut diperbarui` : "Perubahan disimpan");
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
    } finally {
      setEditSaving(false);
    }
  };

  const addEntry = async () => {
    if (!kode.trim() || !label.trim()) return;
    setSaving(true);
    try {
      await sb("master_data", {
        method: "POST",
        body: JSON.stringify({ tipe: activeTab, kode: kode.trim().toUpperCase(), label: label.trim() }),
      });
      // Rekening baru ikut entitas menu yang sedang dibuka (OPS = tanpa penanda).
      if (activeTab === "rekening" && entitasKode && entitasKode !== ENTITAS_DEFAULT) {
        await sb("master_data", {
          method: "POST",
          body: JSON.stringify({ tipe: "rekening_entitas", kode: kode.trim().toUpperCase(), label: entitasKode }),
        });
      }
      setKode("");
      setLabel("");
      setKodeTouched(false);
      await reload();
      showToast("Ditambahkan");
    } catch (e) {
      showToast(e.message || "Gagal menambah", "err");
    } finally {
      setSaving(false);
    }
  };

  const deleteEntry = async (id, kodeRek) => {
    try {
      await sb(`master_data?id=eq.${id}`, { method: "DELETE" });
      if (activeTab === "rekening" && kodeRek) {
        const g = kasGrupList.find((x) => x.kode === kodeRek);
        if (g) await sb(`master_data?id=eq.${g.id}`, { method: "DELETE" });
        const lk = (master.rekening_lokasi || []).find((x) => x.kode === kodeRek);
        if (lk) await sb(`master_data?id=eq.${lk.id}`, { method: "DELETE" });
        // penanda entitas & pengaturan Penggunaan Rekening yang menunjuk rekening ini ikut dibersihkan
        const en = (master.rekening_entitas || []).find((x) => x.kode === kodeRek);
        if (en) await sb(`master_data?id=eq.${en.id}`, { method: "DELETE" });
        for (const pr of (master.rekening_peran || []).filter((x) => x.label === kodeRek)) {
          await sb(`master_data?id=eq.${pr.id}`, { method: "DELETE" });
        }
      }
      // Lokasi dihapus -> rekening di dalamnya kembali "Tanpa lokasi".
      if (activeTab === "lokasi" && kodeRek) {
        for (const lk of (master.rekening_lokasi || []).filter((x) => x.label === kodeRek)) {
          await sb(`master_data?id=eq.${lk.id}`, { method: "DELETE" });
        }
      }
      await reload();
      showToast("Dihapus");
    } catch (e) {
      showToast(e.message || "Gagal menghapus", "err");
    }
  };

  const tabBar = (
    <div className="flex flex-wrap gap-1.5 mb-4 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
        {TAB_KEUANGAN.map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setActiveTab(t.key);
              cancelEdit();
              setKode("");
              setLabel("");
              setKodeTouched(false);
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              activeTab === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
  );

  if (activeTab === "tujuan") {
    return (
      <div>
        <PageHeader
          title="Rekening & Kategori"
          description="Tentukan tiap kategori masuk ke Laporan Laba Rugi atau ke Neraca."
        />
        {tabBar}
        <TujuanLaporanKategori master={master} reload={reload} showToast={showToast} draft={draftTujuan} setDraft={setDraftTujuan} />
      </div>
    );
  }

  if (activeTab === "saldo-awal-neraca") {
    return (
      <div>
        <PageHeader
          title="Rekening & Kategori"
          description="Saldo awal Neraca: tanggal mulai pencatatan dan saldo awal Laba Ditahan."
        />
        {tabBar}
        <SaldoAwalNeraca key={entitasKode || "ops"} master={master} entitasKode={entitasKode} reload={reload} showToast={showToast} />
      </div>
    );
  }

  if (activeTab === "pengelompokan") {
    return (
      <div>
        <PageHeader
          title="Rekening & Kategori"
          description="Susun kategori bertingkat untuk laporan: Kategori → Sub Kategori → Rincian."
        />
        {tabBar}
        <PengelompokanKategori master={master} reload={reload} showToast={showToast} draft={draftKelompok} setDraft={setDraftKelompok} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Rekening & Kategori"
        description="Daftar rekening (sumber dana) dan kategori pemasukan/pengeluaran yang muncul di form Transaksi Keuangan. Kelola sendiri sesuai kebutuhan bisnis Anda."
      />

      {tabBar}

      {activeTab === "rekening" && (
        <div className="text-[11px] text-slate-500 mb-3 max-w-lg">
          Tandai tiap rekening sebagai Saldo Bank atau Uang Cash. Rekening yang belum ditandai otomatis masuk Uang Cash.
        </div>
      )}

      <div className="flex items-end gap-2 mb-4 max-w-lg">
        <div className="flex-1">
          <div className="text-xs text-slate-400 mb-1">Kode</div>
          <input
            value={kode}
            onChange={(e) => {
              setKode(e.target.value);
              setKodeTouched(true);
            }}
            placeholder={`Cth: ${tabInfo.placeholderKode}`}
            className={inputClass}
          />
        </div>
        <div className="flex-[2]">
          <div className="text-xs text-slate-400 mb-1">Nama</div>
          <input
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              if (!kodeTouched) setKode(suggestKode(e.target.value));
            }}
            placeholder={`Cth: ${tabInfo.placeholderLabel}`}
            className={inputClass}
            onKeyDown={(e) => e.key === "Enter" && addEntry()}
          />
        </div>
        <button
          disabled={!kode.trim() || !label.trim() || saving}
          onClick={addEntry}
          className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs px-3 py-2 rounded-lg h-[38px]"
        >
          <Plus size={14} /> Tambah
        </button>
      </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden max-w-lg">
        {list.length === 0 ? (
          <div className="px-4 py-8 text-center text-slate-500 text-sm">
            Belum ada data untuk {tabInfo.label}.
          </div>
        ) : (
          list.map((m, i) => {
            const isEditing = editingId === m.id;
            return (
              <div
                key={m.id}
                className={`px-4 py-2.5 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
              >
                {isEditing ? (
                  <div>
                    <div className="flex items-center gap-2">
                      <input
                        value={editKode}
                        onChange={(e) => setEditKode(e.target.value)}
                        className="w-20 bg-slate-950 border border-slate-800 rounded-md px-2 py-1.5 text-xs font-mono uppercase outline-none focus:border-amber-500"
                      />
                      <input
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        className="flex-1 bg-slate-950 border border-slate-800 rounded-md px-2 py-1.5 text-sm outline-none focus:border-amber-500"
                        onKeyDown={(e) => e.key === "Enter" && saveEdit(m)}
                        autoFocus
                      />
                      <button
                        onClick={() => saveEdit(m)}
                        disabled={!editKode.trim() || !editLabel.trim() || editSaving}
                        className="p-1.5 rounded-lg text-emerald-400 hover:bg-slate-800 disabled:opacity-40 flex-shrink-0"
                        title="Simpan"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        onClick={cancelEdit}
                        disabled={editSaving}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-800 flex-shrink-0"
                        title="Batal"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {editKode.trim().toUpperCase() !== m.kode && (
                      <div className="text-[10px] text-amber-500/80 mt-1">
                        {activeTab === "lokasi"
                          ? `Kode diganti — semua rekening di lokasi "${m.kode}" ikut menunjuk ke kode baru.`
                          : `Kode diganti — semua transaksi & pengaturan yang memakai kode "${m.kode}" akan ikut diganti ke kode baru.`}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs text-amber-400 w-14">{m.kode}</span>
                      <span className="text-sm text-slate-200">{m.label}</span>
                      {activeTab === "rekening" && (
                        <div className="flex rounded-md border border-slate-800 overflow-hidden ml-1">
                          {URUTAN_KAS.map((k) => (
                            <button
                              key={k}
                              disabled={kasSaving === m.id}
                              onClick={() => kasDariRekening(petaKas, m.kode) !== k && setKas(m, k)}
                              className={`px-2 py-0.5 text-[10px] font-medium disabled:opacity-40 ${
                                kasDariRekening(petaKas, m.kode) === k ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {LABEL_KAS[k]}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => startEdit(m)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-amber-400 hover:bg-slate-800"
                        title="Edit"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => deleteEntry(m.id, m.kode)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800"
                        title="Hapus"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// =========================================================
// RIWAYAT PERUBAHAN TRANSAKSI — khusus role "superappa".
// Membaca tabel keuangan_audit_log yang diisi otomatis oleh trigger database
// (supabase/migrations/20261001_keuangan_audit_log.sql): siapa, kapan, dan
// apa yang ditambah / diubah (nilai lama -> baru) / dihapus di transaksi
// keuangan. Perubahan yang terjadi DI LUAR aplikasi (Supabase Dashboard,
// SQL Editor, atau panggilan API langsung) ditandai terpisah.
// =========================================================
const LABEL_KOLOM = {
  tanggal: "Tanggal",
  tipe: "Jenis",
  rekening: "Rekening",
  rekening_tujuan: "Rekening Tujuan",
  kategori: "Kategori",
  jumlah: "Jumlah",
  keterangan: "Keterangan",
};
const KOLOM_ABAIKAN = new Set(["id", "created_at", "updated_at"]);

function waktuWib(iso) {
  try {
    return new Date(iso).toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

function nilaiTampil(kolom, v, master) {
  if (v === null || v === undefined || v === "") return "(kosong)";
  if (kolom === "jumlah") return fmtRp(v);
  if (kolom === "tanggal") return formatTanggalID(v);
  if (kolom === "tipe") return { masuk: "Pemasukan", keluar: "Pengeluaran", transfer: "Transfer" }[v] || String(v);
  if (kolom === "rekening" || kolom === "rekening_tujuan") return labelDari(master.rekening, v);
  if (kolom === "kategori") return labelDari([...(master.kategori_masuk || []), ...(master.kategori_keluar || [])], v);
  return String(v);
}

function namaPelaku(r) {
  if (r.sumber === "luar-aplikasi") return null;
  return r.nama || r.username || "User tidak dikenal";
}

// Perlu dicek lebih teliti: transaksi dihapus, jumlah diubah, atau perubahan
// yang terjadi di luar aplikasi.
function perluDicek(r) {
  return (
    r.aksi === "DELETE" ||
    r.sumber === "luar-aplikasi" ||
    (r.aksi === "UPDATE" && (r.kolom_berubah || []).includes("jumlah"))
  );
}

function RiwayatPerubahan({ master = {}, session, reload, showToast }) {
  const [dari, setDari] = useState(awalBulanIni());
  const [sampai, setSampai] = useState(hariIniIso());
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [aksi, setAksi] = useState("");
  const [pengguna, setPengguna] = useState("");
  const [q, setQ] = useState("");
  const [hanyaDicek, setHanyaDicek] = useState(false);
  // Pemulihan transaksi terhapus
  const [idAda, setIdAda] = useState(new Set()); // id transaksi (dari catatan hapus) yang sekarang sudah ada lagi
  const [targetPulih, setTargetPulih] = useState(null);
  const [memulihkan, setMemulihkan] = useState(false);

  const bolehLihat = bisa(session?.role, "keuangan.riwayat_perubahan");
  const bolehPulih = bisa(session?.role, "keuangan.pulihkan_transaksi");

  const muat = async () => {
    if (!bolehLihat) return;
    setLoading(true);
    setError("");
    try {
      const dariTs = encodeURIComponent(`${dari}T00:00:00+07:00`);
      const sampaiTs = encodeURIComponent(`${sampai}T23:59:59.999+07:00`);
      const data = await sb(
        `keuangan_audit_log?select=*&waktu=gte.${dariTs}&waktu=lte.${sampaiTs}&order=waktu.desc&limit=1000`
      );
      setRows(data || []);
      if (bolehPulih) {
        const idHapus = (data || []).filter((r) => r.aksi === "DELETE").map((r) => r.transaksi_id);
        setIdAda(idHapus.length ? await idTransaksiMasihAda(idHapus) : new Set());
      }
    } catch (e) {
      const pesan = String(e?.message || e);
      setError(
        /keuangan_audit_log|PGRST205|does not exist|404/i.test(pesan)
          ? "Tabel riwayat belum dibuat di database. Jalankan file supabase/migrations/20261001_keuangan_audit_log.sql di Supabase > SQL Editor, lalu klik Muat ulang."
          : pesan
      );
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    muat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dari, sampai]);

  const daftarPengguna = useMemo(() => {
    const set = new Set();
    rows.forEach((r) => set.add(namaPelaku(r) || "__luar__"));
    return [...set];
  }, [rows]);

  const filtered = useMemo(() => {
    const kata = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (aksi && r.aksi !== aksi) return false;
      if (pengguna && (namaPelaku(r) || "__luar__") !== pengguna) return false;
      if (hanyaDicek && !perluDicek(r)) return false;
      if (kata) {
        const d = r.data_baru || r.data_lama || {};
        const hay = [r.transaksi_id, r.username, r.nama, d.keterangan, d.kategori, d.rekening]
          .map((x) => String(x ?? "").toLowerCase())
          .join(" ");
        if (!hay.includes(kata)) return false;
      }
      return true;
    });
  }, [rows, aksi, pengguna, hanyaDicek, q]);

  if (!bolehLihat) {
    return <EmptyState label="Halaman ini khusus untuk role superappa." />;
  }

  // Catatan TERBARU per transaksi (rows sudah urut waktu menurun). Tombol Pulihkan hanya muncul di
  // catatan hapus yang masih jadi catatan terakhir transaksinya — kalau sudah pernah dipulihkan
  // (ada catatan "Ditambah" sesudahnya) atau barisnya ada lagi, tombolnya diganti penanda.
  const catatanTerbaru = new Map();
  rows.forEach((r) => {
    const k = String(r.transaksi_id);
    if (!catatanTerbaru.has(k)) catatanTerbaru.set(k, r.id);
  });
  const bisaDipulihkan = (r) =>
    bolehPulih &&
    r.aksi === "DELETE" &&
    !!r.data_lama &&
    catatanTerbaru.get(String(r.transaksi_id)) === r.id &&
    !idAda.has(String(r.transaksi_id));
  const sudahKembali = (r) =>
    r.aksi === "DELETE" && (idAda.has(String(r.transaksi_id)) || catatanTerbaru.get(String(r.transaksi_id)) !== r.id);

  const jalankanPulih = async () => {
    if (!targetPulih) return;
    setMemulihkan(true);
    try {
      await pulihkanTransaksiKeuangan(targetPulih);
      showToast?.("Transaksi dipulihkan");
      setTargetPulih(null);
      await reload?.();
      await muat();
    } catch (e) {
      showToast?.(e?.message || "Gagal memulihkan transaksi", "err");
    } finally {
      setMemulihkan(false);
    }
  };

  const jmlDicek = rows.filter(perluDicek).length;
  const aksiMeta = {
    INSERT: { label: "Ditambah", color: "emerald" },
    UPDATE: { label: "Diubah", color: "amber" },
    DELETE: { label: "Dihapus", color: "red" },
  };

  return (
    <div>
      <PageHeader
        title="Riwayat Perubahan Transaksi"
        description="Jejak siapa yang menambah, mengubah, dan menghapus transaksi keuangan. Dicatat otomatis oleh database, tidak bisa diedit dari aplikasi."
        action={
          <button
            onClick={muat}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Muat ulang
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex items-center gap-2">
          <InputTanggal className={`${inputClass} w-auto`} value={dari} onChange={setDari} />
          <span className="text-slate-500 text-xs">s/d</span>
          <InputTanggal className={`${inputClass} w-auto`} value={sampai} onChange={setSampai} />
        </div>
        <select value={aksi} onChange={(e) => setAksi(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Semua Aksi</option>
          <option value="INSERT">Ditambah</option>
          <option value="UPDATE">Diubah</option>
          <option value="DELETE">Dihapus</option>
        </select>
        <select value={pengguna} onChange={(e) => setPengguna(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Semua Pengguna</option>
          {daftarPengguna.map((p) => (
            <option key={p} value={p}>
              {p === "__luar__" ? "Di luar aplikasi" : p}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[180px]">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari keterangan, kategori, atau ID transaksi…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-xs text-slate-300 mb-4 cursor-pointer select-none">
        <input type="checkbox" checked={hanyaDicek} onChange={(e) => setHanyaDicek(e.target.checked)} />
        <ShieldAlert size={14} className="text-amber-400" />
        Hanya yang perlu dicek (dihapus, jumlah diubah, atau di luar aplikasi) — {jmlDicek} dari {rows.length}
      </label>

      {error && (
        <div className="mb-4 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {!error && rows.length >= 1000 && (
        <div className="mb-4 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs px-4 py-2.5 rounded-lg">
          Menampilkan 1.000 catatan terbaru di rentang ini. Persempit rentang tanggal untuk melihat yang lebih lama.
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="text-sm text-slate-500 py-10 text-center">Memuat riwayat…</div>
      ) : filtered.length === 0 ? (
        <EmptyState label={rows.length ? "Tidak ada catatan yang cocok dengan filter." : "Belum ada perubahan tercatat di rentang ini."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {filtered.map((r, i) => {
            const meta = aksiMeta[r.aksi] || { label: r.aksi, color: "slate" };
            const d = r.data_baru || r.data_lama || {};
            const pelaku = namaPelaku(r);
            const dicek = perluDicek(r);
            const kolom = (r.kolom_berubah || []).filter((k) => !KOLOM_ABAIKAN.has(k));
            return (
              <div
                key={r.id}
                className={`px-4 py-3 ${i % 2 ? "bg-slate-950" : "bg-slate-900"} ${dicek ? "border-l-2 border-amber-500/60" : ""}`}
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <Badge color={meta.color}>{meta.label}</Badge>
                    {pelaku ? (
                      <span className="text-sm text-slate-200 font-medium">
                        {pelaku}
                        {r.role ? <span className="text-[11px] text-slate-500 font-normal"> · {roleLabel(r.role)}</span> : null}
                      </span>
                    ) : (
                      <Badge color="amber">Di luar aplikasi ({r.db_role || "database"})</Badge>
                    )}
                    {r.aksi === "UPDATE" && kolom.includes("jumlah") && <Badge color="pink">Jumlah diubah</Badge>}
                  </div>
                  <div className="text-[11px] text-slate-500 flex-shrink-0">{waktuWib(r.waktu)} WIB</div>
                </div>

                <div className="text-[11px] text-slate-500 mt-1.5">
                  Transaksi #{r.transaksi_id} · {nilaiTampil("tipe", d.tipe, master)} · {nilaiTampil("kategori", d.kategori, master)} ·{" "}
                  {nilaiTampil("rekening", d.rekening, master)}
                  {d.rekening_tujuan ? ` → ${nilaiTampil("rekening_tujuan", d.rekening_tujuan, master)}` : ""} ·{" "}
                  {nilaiTampil("tanggal", d.tanggal, master)}
                  {d.keterangan ? ` · ${d.keterangan}` : ""}
                </div>

                {r.aksi === "UPDATE" && kolom.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {kolom.map((k) => (
                      <div key={k} className="text-xs flex items-center gap-2 flex-wrap">
                        <span className="text-slate-500 min-w-[110px]">{LABEL_KOLOM[k] || k}</span>
                        <span className="text-red-300/90 line-through">{nilaiTampil(k, r.data_lama?.[k], master)}</span>
                        <span className="text-slate-600">→</span>
                        <span className="text-emerald-300 font-medium">{nilaiTampil(k, r.data_baru?.[k], master)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {r.aksi !== "UPDATE" && (
                  <div className={`mt-1.5 text-sm font-semibold ${r.aksi === "DELETE" ? "text-red-300" : "text-emerald-300"}`}>
                    {r.aksi === "DELETE" ? "Dihapus: " : "Nilai: "}
                    {fmtRp(d.jumlah)}
                  </div>
                )}

                {r.aksi === "DELETE" && bolehPulih && (
                  <div className="mt-2">
                    {bisaDipulihkan(r) ? (
                      <button
                        onClick={() => setTargetPulih(r)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
                      >
                        <RotateCcw size={13} /> Pulihkan
                      </button>
                    ) : sudahKembali(r) ? (
                      <Badge color="emerald">Sudah dipulihkan / ada kembali di Keuangan</Badge>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {targetPulih && (() => {
        const dp = targetPulih.data_lama || {};
        return (
          <ModalShell title="Pulihkan Transaksi" onClose={() => (memulihkan ? null : setTargetPulih(null))}>
            <div className="text-sm text-slate-300 mb-3">
              Transaksi yang dihapus oleh <span className="font-semibold">{namaPelaku(targetPulih) || "pengguna"}</span> pada{" "}
              {waktuWib(targetPulih.waktu)} WIB akan dimasukkan lagi ke Keuangan:
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950 px-4 py-3 text-xs text-slate-300 mb-3 space-y-1">
              <div>
                <span className="text-slate-500">Jenis / Kategori: </span>
                {nilaiTampil("tipe", dp.tipe, master)} · {nilaiTampil("kategori", dp.kategori, master)}
              </div>
              <div>
                <span className="text-slate-500">Rekening: </span>
                {nilaiTampil("rekening", dp.rekening, master)}
                {dp.rekening_tujuan ? ` → ${nilaiTampil("rekening_tujuan", dp.rekening_tujuan, master)}` : ""}
              </div>
              <div>
                <span className="text-slate-500">Tanggal: </span>
                {nilaiTampil("tanggal", dp.tanggal, master)}
              </div>
              {dp.keterangan ? (
                <div>
                  <span className="text-slate-500">Keterangan: </span>
                  {dp.keterangan}
                </div>
              ) : null}
              <div className="text-sm font-semibold text-emerald-300 pt-1">{fmtRp(dp.jumlah)}</div>
            </div>
            <div className="text-[11px] text-slate-500 mb-4">
              Saldo rekening dan laporan akan kembali ikut menghitung transaksi ini. Kalau transaksi ini dulu tertaut ke Marketplace
              (pencairan / top-up iklan), tautannya tidak dipasang ulang otomatis. Pemulihan ini akan tercatat di Riwayat Perubahan
              sebagai "Ditambah" atas nama Anda.
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setTargetPulih(null)}
                disabled={memulihkan}
                className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={jalankanPulih}
                disabled={memulihkan}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-50"
              >
                <RotateCcw size={14} className={memulihkan ? "animate-spin" : ""} /> {memulihkan ? "Memulihkan…" : "Ya, Pulihkan"}
              </button>
            </div>
          </ModalShell>
        );
      })()}
    </div>
  );
}
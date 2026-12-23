import { useState, useMemo, useEffect, Fragment } from "react";
import {
  Camera, MapPin, Tag, Boxes, PackageCheck, ClipboardList,
  ShoppingCart, Wallet, TrendingUp, TrendingDown, Package, Warehouse, Store,
  Landmark, ArrowRight, Clock, UserCheck, CalendarRange, BarChart3, Trash2,
  Truck, ShoppingBag, DollarSign, LayoutGrid, Search, Megaphone, Banknote, Users,
  ChevronDown, Scale, AlertTriangle,
} from "lucide-react";
import { STAGE_ORDER, STAGE_META, COLOR, TAHAP_PESANAN_META, BONGKAR_META, KONFIRMASI_DATANG_META } from "../lib/constants";
import {
  fmtRp,
  sisaHutangPesanan,
  ringkasanKeuangan,
  saldoPerRekening,
  petaKasRekening,
  kasDariRekening,
  kasTerkait,
  ringkasanPerKas,
  saldoPerKas,
  LABEL_KAS,
  KAS_KECIL,
  KAS_BANK,
  URUTAN_KAS,
  LOKASI_TANPA,
  petaLokasiRekening,
  lokasiDariRekening,
  saldoPerLokasi,
  breakdownPengeluaranKategori,
  breakdownPemasukanKategori,
  laporanLabaRugi,
  saringLabaRugi,
  arusKasPerPeriode,
  kelompokkanBreakdown,
  ringkasanGrosir,
  statusPesananMasuk,
  tahapPesanan,
  statusKonfirmasiDatang,
  statusBongkar,
  rincianBongkarBox,
  detailModelPesanan,
  labelFor,
  daftarTokoMarketplace,
  lingkupEntitas,
  lingkupGabunganPT,
  gajiPusatSebagaiPengeluaran,
  ENTITAS_DEFAULT,
  kodeHoldingPasti, namaUsahaEntitas, namaStoreEntitas,
} from "../lib/api";
import { totalBarangPesanan } from "../lib/ongkirGrosir";
import { useHppPenjualan } from "../lib/hppPenjualan";
import { usePemakaianHabisPakai } from "../lib/persediaanHabisPakai";
import { rekapHarianAbsensi, rekapMingguanAbsensi, rekapBulananAbsensi, NAMA_HARI } from "../lib/absensi";
import { StatCard, PageHeader, EmptyState, Badge, inputClass, formatTanggalID } from "../components/ui";
import { BreakdownPengeluaran, BreakdownPemasukan, DetailTransaksiKategoriModal, DetailKelompokModal, GrafikArusKas, LaporanLabaRugi } from "./Keuangan";
import { isEntriTokoOffline } from "./TokoOffline";
import { useRekapKasir, useTanggalMulaiKasir, hariIniWib, tambahHari, barangTerlaris } from "./kasir/kasirLaporan";
import { getSession } from "../lib/auth";
import { RingkasanGrup } from "./Holding";
import KartuOperasionalEntitas, { urutEntitasPusat, KODE_GABUNGAN } from "./DashboardEntitas";
import { useKeuanganRentang } from "../lib/useKeuanganRentang";
import { PLATFORM_LABEL, PLATFORM_COLOR } from "./Penjualanmarketplace";
import PanelBarangHabisPakai from "../components/PanelBarangHabisPakai";
import { panggil as panggilPesananWeb } from "../lib/pesananWebApi";
import { entitasBacaSaatIni } from "../lib/api";
import { tanggalWib } from "./kasir/kasirApi";

// Tab kecil di atas Dashboard — pisahkan ringkasan Gudang vs Penjualan vs
// Keuangan vs Absensi supaya masing-masing tetap fokus (angka gudang tidak
// nyampur sama angka penjualan/keuangan/absensi), tapi tetap satu halaman
// "Dashboard" (pola sama seperti halaman Laporan), bukan menu terpisah di
// sidebar. Menu "dashboard" sendiri HANYA bisa diakses role owner &
// superadmin (lihat ROLE_MENUS di lib/constants.js). Tab "Stok Menipis"
// (ajukan restock) sudah dipindah jadi sub-menu di dalam Gudang → Stok,
// supaya gudang mengajukan restock dari halaman kerjanya sendiri tanpa perlu
// akses dashboard. Tab "Menunggu Persetujuan" (sisi approve dari alur yang
// sama) juga sudah dipindah keluar dari sini — sekarang jadi menu sidebar
// tersendiri, halaman "Persetujuan Restok" (lihat pages/PersetujuanRestock.jsx),
// supaya tidak perlu masuk Dashboard dulu buat menindaklanjuti pengajuan.
//
// Tab "Dashboard Penjualan" (key "penjualan") dulu bernama "Dashboard Grosir"
// dan cuma menghitung pesanan Grosir. Sekarang diperluas jadi ringkasan
// SEMUA channel penjualan: Grosir, Reseller (Toko + Cekout), Marketplace
// (Shopee/TikTok/Lazada — dari marketplace_transaksi tipe "pemasukan"), dan
// Toko Offline (dari keuangan_transaksi yang ditandai isEntriTokoOffline —
// lihat pages/TokoOffline.jsx). Lihat fungsi DashboardPenjualan di bawah.
const TABS = [
  { key: "gudang", label: "Dashboard Operasional", icon: Warehouse, color: "sky" },
  { key: "penjualan", label: "Dashboard Penjualan", icon: Store, color: "emerald" },
  { key: "absensi", label: "Dashboard Absensi", icon: Clock, color: "violet" },
  { key: "keuangan", label: "Dashboard Keuangan", icon: Wallet, color: "amber" },
];

function awalBulanIni() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function hariIniIso() {
  return new Date().toISOString().slice(0, 10);
}

// Nama bulan panjang berbahasa Indonesia, dipakai untuk label & dropdown
// filter periode Dashboard (mengikuti pola yang sama seperti di Keuangan.jsx).
const BULAN_LABEL_PANJANG = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function pad2(n) {
  return String(n).padStart(2, "0");
}
// Tanggal pertama & terakhir dari bulan+tahun tertentu, format "YYYY-MM-DD" —
// dipakai sebagai rentang "dari"/"sampai" untuk semua ringkasan yang mengikuti
// filter Bulan & Tahun di atas Dashboard.
function awalBulanPeriode(tahun, bulan) {
  return `${tahun}-${pad2(bulan)}-01`;
}
function akhirBulanPeriode(tahun, bulan) {
  const lastDay = new Date(tahun, bulan, 0).getDate();
  return `${tahun}-${pad2(bulan)}-${pad2(lastDay)}`;
}

// Dropdown filter "Bulan" yang tampil di kanan atas Dashboard (semua tab) —
// dipakai untuk menggeser rentang ringkasan bulanan (Keuangan, Grosir,
// Monitoring, Absensi) antara bulan berjalan & bulan sebelumnya.
// SENGAJA dibatasi cuma 2 pilihan (dulu bebas 6 tahun x 12 bulan) — data
// keuangan_transaksi/marketplace_transaksi/pengajuan_restock sekarang cuma
// ditarik untuk bulan berjalan + 1 bulan sebelumnya (lihat
// awalRentangEgressDefault di App.jsx, demi hemat PostgREST egress,
// dikonfirmasi user Okt 2026) — dropdown bebas 6 tahun sebelumnya cuma akan
// nampilin data kosong/salah kalau dipilih di luar rentang itu, jadi
// pilihannya disamakan dengan data yang benar-benar tersedia.
function FilterBulanTahun({ bulan, tahun, onChangeBulan, onChangeTahun }) {
  const now = new Date();
  const bulanLalu = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const opsi = [
    { bulan: now.getMonth() + 1, tahun: now.getFullYear(), label: `${BULAN_LABEL_PANJANG[now.getMonth()]} ${now.getFullYear()} (bulan ini)` },
    { bulan: bulanLalu.getMonth() + 1, tahun: bulanLalu.getFullYear(), label: `${BULAN_LABEL_PANJANG[bulanLalu.getMonth()]} ${bulanLalu.getFullYear()}` },
  ];
  const nilaiTerpilih = `${tahun}-${bulan}`;
  return (
    <select
      value={nilaiTerpilih}
      onChange={(e) => {
        const o = opsi.find((x) => `${x.tahun}-${x.bulan}` === e.target.value);
        if (o) {
          onChangeBulan(o.bulan);
          onChangeTahun(o.tahun);
        }
      }}
      className={`${inputClass} w-auto text-xs py-1.5`}
    >
      {opsi.map((o) => (
        <option key={`${o.tahun}-${o.bulan}`} value={`${o.tahun}-${o.bulan}`}>{o.label}</option>
      ))}
    </select>
  );
}

// Filter rentang tanggal untuk Dashboard (Operasional, Penjualan, Keuangan). "Ikut filter
// bulan" = perilaku lama (bulan & tahun di dropdown sebelahnya). Pilihan lain menggantikan
// bulan itu. Tab Absensi tidak memakainya (rekapnya per bulan).
const PRESET_RENTANG_PENJUALAN = [
  { key: "bulan", label: "Ikut filter bulan" },
  { key: "hariini", label: "Hari ini" },
  { key: "7hari", label: "7 hari terakhir" },
  { key: "30hari", label: "30 hari terakhir" },
  { key: "kustom", label: "Pilih tanggal…" },
];

function hitungRentangPenjualan(rentang, periodeDari, periodeSampai, periodeLabel) {
  const h = hariIniWib();
  const asli = { dari: periodeDari, sampai: periodeSampai, label: periodeLabel, kustom: false };
  switch (rentang.preset) {
    case "hariini":
      return { dari: h, sampai: h, label: `Hari ini (${formatTanggalID(h)})`, kustom: true };
    case "7hari": {
      const d = tambahHari(h, -6);
      return { dari: d, sampai: h, label: `7 hari terakhir (${formatTanggalID(d)} – ${formatTanggalID(h)})`, kustom: true };
    }
    case "30hari": {
      const d = tambahHari(h, -29);
      return { dari: d, sampai: h, label: `30 hari terakhir (${formatTanggalID(d)} – ${formatTanggalID(h)})`, kustom: true };
    }
    case "kustom": {
      if (!rentang.dari || !rentang.sampai) return asli;
      const d = rentang.dari <= rentang.sampai ? rentang.dari : rentang.sampai;
      const e = rentang.dari <= rentang.sampai ? rentang.sampai : rentang.dari;
      return { dari: d, sampai: e, label: d === e ? formatTanggalID(d) : `${formatTanggalID(d)} – ${formatTanggalID(e)}`, kustom: true };
    }
    default:
      return asli;
  }
}

function FilterRentangPenjualan({ rentang, onChange }) {
  return (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      <select
        value={rentang.preset}
        onChange={(e) => {
          const preset = e.target.value;
          if (preset === "kustom") {
            const h = hariIniWib();
            onChange({ preset, dari: rentang.dari || `${h.slice(0, 8)}01`, sampai: rentang.sampai || h });
          } else {
            onChange({ ...rentang, preset });
          }
        }}
        className={`${inputClass} w-auto text-xs py-1.5`}
        aria-label="Rentang tanggal"
      >
        {PRESET_RENTANG_PENJUALAN.map((o) => (
          <option key={o.key} value={o.key}>{o.label}</option>
        ))}
      </select>
      {rentang.preset === "kustom" && (
        <>
          <input
            type="date"
            value={rentang.dari}
            max={rentang.sampai || undefined}
            onChange={(e) => onChange({ ...rentang, dari: e.target.value })}
            className={`${inputClass} w-auto text-xs py-1.5`}
            aria-label="Dari tanggal"
          />
          <span className="text-xs text-slate-500">s/d</span>
          <input
            type="date"
            value={rentang.sampai}
            min={rentang.dari || undefined}
            onChange={(e) => onChange({ ...rentang, sampai: e.target.value })}
            className={`${inputClass} w-auto text-xs py-1.5`}
            aria-label="Sampai tanggal"
          />
        </>
      )}
    </div>
  );
}

function isToday(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

// Jumlah baris per halaman untuk tabel "Total Barang — Rincian Pesanan yang
// Sudah Selesai" di Dashboard Gudang, supaya listnya tidak terlalu panjang.
const BARIS_PER_HALAMAN_BARANG_DATANG = 10;
const BARIS_PER_HALAMAN_RESELLER = 5;

export default function Dashboard({
  stageCounts,
  skuCount,
  totalStok,
  rakCount,
  rakKosong,
  items,
  onNavigate,
  setModal,
  pesananMasuk = [],
  penempatan = [],
  pesananGrosir = [],
  pembayaranGrosir = [],
  depositGrosir = [],
  pelangganGrosir = [],
  keuanganTransaksi: keuanganDimuat = [],
  marketplaceTransaksi = [],
  master = {},
  absensiRows = [],
  karyawanList = [],
  pengajuanRestock = [],
  skuMaster = [],
  entitas = ENTITAS_DEFAULT, // PT akun yang login (session.entitas); OPS = SELMA
  bolehPilihPT = false, // Pemilik / Super Appa (akun Holding): boleh pilih PT atau Gabungan
  ptLihat = null, // null = PT akun sendiri; kode entitas; atau "GABUNGAN"
  onGantiPT = () => {},
}) {
  const [tabPilih, setTab] = useState("gudang");
  // Akun pusat: klik tab Operasional -> kartu per perusahaan dulu; pilih satu -> isi dashboard PT itu.
  // Berlaku untuk tab Operasional, Penjualan & Absensi (kartu per perusahaan dulu).
  const [kartuTerbuka, setKartuTerbuka] = useState({ gudang: true, penjualan: true, absensi: true });
  const aturKartu = (kunci, nilai) => setKartuTerbuka((s) => ({ ...s, [kunci]: nilai }));
  const gabungan = bolehPilihPT && ptLihat === "GABUNGAN";
  const entAktif = bolehPilihPT && ptLihat && !gabungan ? ptLihat : entitas;
  // PT selain SELMA: data gudang, penjualan (grosir/reseller/marketplace, kolom entitas),
  // keuangan (lewat rekening) dan absensi (kolom entitas di tabel absensi & karyawan) sudah
  // dipisah per PT.
  // Tab Absensi: App.jsx (loadAbsensi) memuat absensi PT yang sedang dilihat — PT akun sendiri,
  // atau PT pilihan akun Holding di dropdown — jadi tab ini tampil untuk PT mana pun yang dipilih.
  // Gabungan semua PT: Operasional (kartu per PT, klik -> dashboard PT itu) dan Keuangan (data
  // penjualan/absensi tiap PT tidak dijumlahkan).
  const bukanOps = gabungan || entAktif !== ENTITAS_DEFAULT;
  const absensiBolehTampil = !gabungan;
  const tabsTersedia = gabungan
    ? TABS
    : bukanOps
    ? TABS.filter(
        (t) =>
          t.key === "gudang" || t.key === "penjualan" || t.key === "keuangan" || (t.key === "absensi" && absensiBolehTampil)
      )
    : TABS;
  const tab = tabsTersedia.some((t) => t.key === tabPilih) ? tabPilih : tabsTersedia[0].key;
  const namaPerusahaan = gabungan ? "Gabungan semua PT" : namaUsahaEntitas(master, entAktif);
  const kodeHoldingDash = kodeHoldingPasti(master.entitas, master.entitas_set);
  const daftarPT = (master.entitas || []).filter((e) => e.kode !== kodeHoldingDash);
  // Akun pusat memilih/melihat SEMUA entitas, termasuk Holding (daftarPT di atas tanpa Holding).
  const daftarSemuaEntitas = urutEntitasPusat(master.entitas || [], kodeHoldingDash);
  // Nama kartu/grup toko di Dashboard Penjualan: "Store Selma" untuk SELMA, "Store <nama PT>"
  // (tanpa awalan PT/CV) untuk PT lain — sama dengan judul grup di sidebar.
  const namaStore = namaStoreEntitas(master, entAktif);

  // Filter periode global "Bulan & Tahun" — dipakai oleh ringkasan yang
  // sifatnya berbasis periode (Keuangan, Grosir, Monitoring, Absensi). Default
  // ke bulan & tahun berjalan supaya perilaku dashboard tetap sama seperti
  // sebelumnya kalau belum diubah.
  const now = new Date();
  const [bulan, setBulan] = useState(now.getMonth() + 1);
  const [tahun, setTahun] = useState(now.getFullYear());
  const periodeDari = awalBulanPeriode(tahun, bulan);
  const periodeSampai = akhirBulanPeriode(tahun, bulan);
  const periodeLabel = `${BULAN_LABEL_PANJANG[bulan - 1]} ${tahun}`;
  // App.jsx hanya memuat keuangan bulan ini; kalau periode yang dipilih lebih
  // lama, data lamanya ditarik & digabung di sini (lib/useKeuanganRentang.js).
  // Rentang tanggal untuk tab Operasional, Penjualan & Keuangan (default "Ikut filter bulan" = sama seperti
  // sebelumnya). Tab Absensi tetap memakai filter bulan karena rekapnya memang per bulan.
  const [rentangPj, setRentangPj] = useState({ preset: "bulan", dari: "", sampai: "" });
  const rentangAktif = hitungRentangPenjualan(rentangPj, periodeDari, periodeSampai, periodeLabel);
  // Kalau rentang Penjualan mulai lebih awal dari bulan yang dipilih, transaksi keuangan lamanya ikut ditarik.
  const dariKeuangan =
    (tab === "penjualan" || tab === "keuangan") && rentangAktif.kustom && rentangAktif.dari < periodeDari ? rentangAktif.dari : periodeDari;
  // Histori pengajuan restock yang sudah direspon hanya dimuat sejak awal bulan lalu (lihat App.jsx).
  const awalDataRestock = (() => {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
  })();
  const { data: keuanganSemuaEntitas, status: statusKeuanganLama } = useKeuanganRentang(keuanganDimuat, dariKeuangan);
  // Dashboard ini khusus SATU perusahaan (PT akun yang login): rekening & transaksi
  // perusahaan lain / Holding tidak boleh ikut terhitung (kas, pemasukan, laba).
  // Dashboard Holding ada di menu Holding.
  const lingkupOps = useMemo(
    () => (gabungan ? lingkupGabunganPT(keuanganSemuaEntitas, master) : lingkupEntitas(keuanganSemuaEntitas, master, entAktif)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keuanganSemuaEntitas, master.rekening, master.rekening_entitas, master.entitas, entAktif, gabungan]
  );
  const keuanganDimuatOps = useMemo(
    () => (gabungan ? lingkupGabunganPT(keuanganDimuat, master) : lingkupEntitas(keuanganDimuat, master, entAktif)).transaksi,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keuanganDimuat, master.rekening, master.rekening_entitas, master.entitas, entAktif, gabungan]
  );
  const keuanganTransaksi = lingkupOps.transaksi;
  const masterOps = lingkupOps.master;

  const pusatBisaPilih = bolehPilihPT && daftarSemuaEntitas.length > 1;
  // Kartu entitas (akun pusat). Operasional/Penjualan/Absensi: isi baru tampil setelah satu kartu dipilih
  // (klik kartu yang sedang dibuka = tutup isinya). Keuangan: selalu ada isi — "Gabungan" atau satu PT.
  const kartuTerpilih =
    tab === "keuangan" ? (gabungan ? KODE_GABUNGAN : ptLihat || entitas) : gabungan || kartuTerbuka[tab] ? null : ptLihat || entitas;
  const adaIsi = !pusatBisaPilih || tab === "keuangan" || (!gabungan && !kartuTerbuka[tab]);
  const bukaKartu = (kode) => {
    if (tab === "keuangan") {
      if (kode !== kartuTerpilih) onGantiPT(kode);
      return;
    }
    if (kode === kartuTerpilih) {
      aturKartu(tab, true);
      return;
    }
    aturKartu(tab, false);
    onGantiPT(kode);
  };

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={
          tab === "penjualan"
            ? "Ringkasan penjualan dari semua channel — Grosir, Reseller, Marketplace, dan Toko Offline — plus piutang & deposit pelanggan grosir."
            : tab === "keuangan"
            ? gabungan
            ? "Keuangan seluruh perusahaan dalam grup: kas, pemasukan, pengeluaran, dan laba (rugi) per perusahaan serta gabungannya."
            : "Ringkasan kas masuk, kas keluar, saldo rekening, dan arus kas terkini."
            : tab === "absensi"
            ? "Ringkasan kehadiran karyawan hari ini, rekap mingguan, dan rekap bulanan."
            : gabungan
            ? "Ringkasan operasional tiap perusahaan — pilih salah satu untuk melihat dashboard operasionalnya."
            : `Ringkasan alur barang, stok, dan SKU di ${namaPerusahaan}.`
        }
        action={
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {bolehPilihPT && daftarSemuaEntitas.length > 0 && (
              <select
                value={ptLihat || entitas}
                onChange={(e) => onGantiPT(e.target.value)}
                className={`${inputClass} w-auto text-xs py-1.5`}
                aria-label="Pilih perusahaan"
              >
                {daftarSemuaEntitas.map((e) => (
                  <option key={e.kode} value={e.kode}>{e.label || e.kode}</option>
                ))}
                {daftarSemuaEntitas.length > 1 && <option value="GABUNGAN">Gabungan semua PT</option>}
              </select>
            )}
            {!gabungan && tab !== "absensi" && (
              <FilterRentangPenjualan rentang={rentangPj} onChange={setRentangPj} />
            )}
            {!gabungan && (tab === "absensi" || rentangPj.preset === "bulan") && (
              <FilterBulanTahun
                bulan={bulan}
                tahun={tahun}
                onChangeBulan={setBulan}
                onChangeTahun={setTahun}
              />
            )}
          </div>
        }
      />

      <div className={`grid grid-cols-2 ${tabsTersedia.length >= 4 ? "sm:grid-cols-4" : "sm:grid-cols-2"} gap-3 mb-5`}>
        {tabsTersedia.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          const c = COLOR[t.color] || COLOR.slate;
          return (
            <button
              key={t.key}
              onClick={() => {
                setTab(t.key);
                if (t.key !== "keuangan") aturKartu(t.key, true);
              }}
              className={`flex items-center gap-2.5 text-left px-3.5 py-3 rounded-xl border transition ${
                active
                  ? `${c.bg} border-current ${c.text}`
                  : "bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900/70"
              }`}
            >
              <span className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center ${active ? "bg-slate-950/30" : c.bg}`}>
                <Icon size={15} className={active ? c.text : c.text} />
              </span>
              <span className={`text-xs font-semibold leading-tight ${active ? c.text : "text-slate-200"}`}>{t.label}</span>
            </button>
          );
        })}
      </div>

      {statusKeuanganLama && !gabungan && (tab === "keuangan" || tab === "penjualan") && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">{statusKeuanganLama}</div>
      )}

      {tab === "gudang" && !gabungan && rentangAktif.kustom && rentangAktif.dari < awalDataRestock && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">
          Histori pengajuan restock yang sudah direspon hanya dimuat sejak {formatTanggalID(awalDataRestock)}, jadi angka restock sebelum tanggal itu bisa kurang lengkap.
        </div>
      )}

      {pusatBisaPilih && (
        <KartuOperasionalEntitas master={master} denganGabungan={tab === "keuangan"} terpilih={kartuTerpilih} onBuka={bukaKartu} />
      )}

      {adaIsi &&
        (tab === "gudang" ? (
          <DashboardGudang
            onNavigate={onNavigate}
            setModal={setModal}
            pengajuanRestock={pengajuanRestock}
            items={items}
            pesananMasuk={pesananMasuk}
            skuMaster={skuMaster}
            master={master}
            periodeDari={rentangAktif.dari}
            periodeSampai={rentangAktif.sampai}
            periodeLabel={rentangAktif.label}
          />
        ) : tab === "penjualan" ? (
          <DashboardPenjualan
            namaStore={namaStore}
            pesananGrosir={pesananGrosir}
            pembayaranGrosir={pembayaranGrosir}
            depositGrosir={depositGrosir}
            pelangganGrosir={pelangganGrosir}
            keuanganTransaksi={keuanganTransaksi}
            marketplaceTransaksi={marketplaceTransaksi}
            master={masterOps}
            onNavigate={onNavigate}
            setModal={setModal}
            tahun={tahun}
            periodeDari={rentangAktif.dari}
            periodeSampai={rentangAktif.sampai}
            periodeLabel={rentangAktif.label}
          />
        ) : tab === "keuangan" && gabungan ? (
          // Mode Gabungan: tampilan sama dengan Keuangan > Ringkasan Grup (kartu gabungan + per perusahaan
          // + laba rugi 6 bulan). Data semua entitas (belum dibatasi), tombol kartu membuka dashboard PT itu.
          <RingkasanGrup keuanganTransaksi={keuanganDimuat} master={master} onBuka={onGantiPT} tanpaHeader labelBuka="Lihat dashboard" />
        ) : tab === "keuangan" ? (
          <DashboardKeuangan
            keuanganTransaksi={keuanganTransaksi}
            keuanganDimuat={keuanganDimuatOps}
            pesananMasuk={pesananMasuk}
            marketplaceTransaksi={bukanOps ? [] : marketplaceTransaksi}
            master={masterOps}
            onNavigate={onNavigate}
            periodeDari={rentangAktif.dari}
            periodeSampai={rentangAktif.sampai}
            periodeLabel={rentangAktif.label}
            gabungan={gabungan}
            entAktif={entAktif}
          />
        ) : (
          <DashboardAbsensi
            absensiRows={absensiRows}
            karyawanList={karyawanList}
            onNavigate={onNavigate}
            bulan={bulan}
            tahun={tahun}
            periodeLabel={periodeLabel}
          />
        ))}
    </div>
  );
}

function DashboardKeuangan({ keuanganTransaksi: keuanganSemua, keuanganDimuat, pesananMasuk = [], marketplaceTransaksi = [], master, onNavigate, periodeDari, periodeSampai, periodeLabel, gabungan = false, entAktif = ENTITAS_DEFAULT }) {
  const [detailKategori, setDetailKategori] = useState(null);
  // Kartu toggle (pola sama seperti Dashboard Penjualan/Absensi): klik untuk
  // buka panelnya di bawah, klik lagi untuk menutup. Satu panel dalam satu waktu.
  const [panelAktif, setPanelAktif] = useState("ringkasan");
  const dari = periodeDari || awalBulanIni();
  const sampai = periodeSampai || hariIniIso();

  // Bank / Kas Kecil — lihat petaKasRekening() di lib/api.js.
  // "semua" = gabungan keduanya (perilaku lama). Pilihan kas menyaring SEMUA
  // panel di bawah (ringkasan, laba rugi, arus kas, breakdown, saldo rekening).
  const [kasTab, setKasTab] = useState("semua");
  const petaKas = useMemo(() => petaKasRekening(master.kas_grup), [master.kas_grup]);
  // Lokasi (master_data "lokasi" + "rekening_lokasi") — filter tambahan di atas filter kas.
  const lokasiList = master.lokasi || [];
  const petaLok = useMemo(() => petaLokasiRekening(master.rekening_lokasi), [master.rekening_lokasi]);
  const [lokasiPilih, setLokasiPilih] = useState("semua");
  const lokasiAktif = lokasiPilih === "semua" || lokasiPilih === LOKASI_TANPA || lokasiList.some((l) => l.kode === lokasiPilih) ? lokasiPilih : "semua";
  const rekeningDiLokasi = (kodeRek) => lokasiAktif === "semua" || lokasiDariRekening(petaLok, lokasiList, kodeRek) === lokasiAktif;
  const keuanganTransaksi = useMemo(
    () =>
      (keuanganSemua || [])
        .filter((t) => kasTab === "semua" || kasTerkait(t, petaKas).includes(kasTab))
        .filter((t) => lokasiAktif === "semua" || rekeningDiLokasi(t.rekening) || (t.tipe === "transfer" && rekeningDiLokasi(t.rekening_tujuan))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keuanganSemua, kasTab, petaKas, lokasiAktif, petaLok, lokasiList]
  );

  const ringkasanBulanIni = ringkasanKeuangan(keuanganTransaksi, dari, sampai);
  // Sisi Pusat: gaji cabang yang dibayar Pusat = pengeluaran kas "Gaji <cabang>" (klik = rincian per karyawan).
  // Ikut Kas Keluar, grafik arus kas, breakdown pengeluaran, dan Laba (Rugi).
  const gajiPusatBaris = gabungan ? [] : ringkasanKeuangan(gajiPusatSebagaiPengeluaran(keuanganTransaksi, master, entAktif), dari, sampai).list;
  const totalGajiPusat = gajiPusatBaris.reduce((a, t) => a + (Number(t.jumlah) || 0), 0);
  const ringkasanKas = gajiPusatBaris.length
    ? { ...ringkasanBulanIni, list: [...ringkasanBulanIni.list, ...gajiPusatBaris], keluar: ringkasanBulanIni.keluar + totalGajiPusat, saldo: ringkasanBulanIni.saldo - totalGajiPusat }
    : ringkasanBulanIni;
  const saldoRekeningAsli = saldoPerRekening(keuanganDimuat || keuanganSemua, master.rekening || [], true);
  const saldoRekeningSemua = saldoRekeningAsli.filter((r) => rekeningDiLokasi(r.kode));
  const saldoKas = saldoPerKas(saldoRekeningSemua, petaKas);
  const saldoPerLokasiRows = saldoPerLokasi(saldoRekeningAsli, petaKas, petaLok, lokasiList);
  const saldoRekening =
    kasTab === "semua" ? saldoRekeningSemua : saldoRekeningSemua.filter((r) => kasDariRekening(petaKas, r.kode) === kasTab);
  const totalSaldoKas = saldoRekening.reduce((a, r) => a + r.saldo, 0);
  const transferKas = kasTab === "semua" ? null : ringkasanPerKas(ringkasanBulanIni.list, petaKas, kasTab);

  // Arus kas mengikuti bulan & tahun yang dipilih di filter atas Dashboard
  // (bukan lagi selalu 60 hari terakhir), supaya grafiknya konsisten dengan
  // kartu ringkasan "Kas Masuk/Keluar (bulan terpilih)" di bawahnya.
  const arusKas = arusKasPerPeriode(ringkasanKas.list);

  // Panel "Riwayat Transaksi Terakhir" & "Pengisian Kas Kecil" (tab Ringkasan) — dari data yang sama, tanpa query baru.
  const labelRek = (kode) => (master.rekening || []).find((r) => r.kode === kode)?.label || kode || "—";
  const urutTerbaru = (a, b) => ((b.tanggal || "") + (b.created_at || "")).localeCompare((a.tanggal || "") + (a.created_at || ""));
  const riwayatTerakhir = [...(ringkasanBulanIni.list || [])].sort(urutTerbaru).slice(0, 6);
  // Pengisian kas kecil = transfer dari Bank ke rekening Kas Kecil. Bukan pemasukan/pengeluaran.
  const pengisianKasKecil = (ringkasanBulanIni.list || [])
    .filter((t) => t.tipe === "transfer" && kasDariRekening(petaKas, t.rekening) !== KAS_KECIL && kasDariRekening(petaKas, t.rekening_tujuan) === KAS_KECIL)
    .sort(urutTerbaru);
  const totalPengisianKasKecil = pengisianKasKecil.reduce((a, t) => a + (Number(t.jumlah) || 0), 0);

  const breakdown = breakdownPengeluaranKategori(ringkasanKas.list, master.kategori_keluar || []);
  const breakdownMasuk = breakdownPemasukanKategori(ringkasanBulanIni.list, master.kategori_masuk || []);
  // Sama seperti di Laporan Keuangan: kategori yang dipetakan ke kelompok yang
  // sama (Keuangan > Rekening & Kategori) digabung jadi satu baris di grafik.
  const dataMasukGrup = kelompokkanBreakdown(breakdownMasuk.data, master.kelompok_masuk, breakdownMasuk.total);
  const dataKeluarGrup = kelompokkanBreakdown(breakdown.data, master.kelompok_keluar, breakdown.total);

  const { hpp: hppPenjualan } = useHppPenjualan(dari, sampai);
  // Pemakaian barang habis pakai periode ini = beban Laba Rugi (lib/persediaanHabisPakai.js).
  const { data: pemakaianHP } = usePemakaianHabisPakai(dari, sampai);
  const labaRugiBulanIni = laporanLabaRugi(
    saringLabaRugi(gajiPusatBaris.length ? [...keuanganTransaksi, ...gajiPusatBaris] : keuanganTransaksi, master),
    master.kategori_masuk || [],
    master.kategori_keluar || [],
    dari,
    sampai,
    master.kelompok_masuk,
    master.kelompok_keluar,
    hppPenjualan?.total || 0,
    pemakaianHP?.total || 0
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
      <div className="flex flex-wrap gap-1.5 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
        {[
          { key: "semua", label: "Semua Kas" },
          { key: KAS_BANK, label: LABEL_KAS[KAS_BANK] },
          { key: KAS_KECIL, label: LABEL_KAS[KAS_KECIL] },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setKasTab(t.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              kasTab === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {lokasiList.length > 0 && (
        <select
          value={lokasiAktif}
          onChange={(e) => setLokasiPilih(e.target.value)}
          aria-label="Filter lokasi"
          className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200"
        >
          <option value="semua">Semua lokasi</option>
          {lokasiList.map((l) => (
            <option key={l.kode} value={l.kode}>{l.label}</option>
          ))}
          <option value={LOKASI_TANPA}>Tanpa lokasi</option>
        </select>
      )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-4">
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "ringkasan" ? null : "ringkasan"))}
          className={`rounded-xl border p-5 text-left transition min-h-[150px] flex flex-col ${
            panelAktif === "ringkasan" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <Landmark size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Ringkasan</div>
          <div className="text-[11px] mt-1 text-slate-500">{`${kasTab === "semua" ? "Saldo kas" : LABEL_KAS[kasTab]} ${fmtRp(totalSaldoKas)}`}</div>
        </button>
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "labarugi" ? null : "labarugi"))}
          className={`rounded-xl border p-5 text-left transition min-h-[150px] flex flex-col ${
            panelAktif === "labarugi" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <Scale size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Laba Rugi</div>
          <div className="text-[11px] mt-1 text-slate-500">{`${labaRugiBulanIni.labaRugi >= 0 ? "Laba" : "Rugi"} ${fmtRp(Math.abs(labaRugiBulanIni.labaRugi))}`}</div>
        </button>
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "aruskas" ? null : "aruskas"))}
          className={`rounded-xl border p-5 text-left transition min-h-[150px] flex flex-col ${
            panelAktif === "aruskas" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <BarChart3 size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Arus Kas</div>
          <div className="text-[11px] mt-1 text-slate-500">{periodeLabel}</div>
        </button>
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "breakdown" ? null : "breakdown"))}
          className={`rounded-xl border p-5 text-left transition min-h-[150px] flex flex-col ${
            panelAktif === "breakdown" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <LayoutGrid size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Pemasukan & Pengeluaran</div>
          <div className="text-[11px] mt-1 text-slate-500">{`Masuk ${fmtRp(breakdownMasuk.total)} · Keluar ${fmtRp(breakdown.total)}`}</div>
        </button>
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "rekening" ? null : "rekening"))}
          className={`rounded-xl border p-5 text-left transition min-h-[150px] flex flex-col ${
            panelAktif === "rekening" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <Wallet size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Saldo per Rekening</div>
          <div className="text-[11px] mt-1 text-slate-500">{`${saldoRekening.length} rekening`}</div>
        </button>
      </div>

      {panelAktif === "ringkasan" && (
      <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatCard label={kasTab === "semua" ? "Saldo Kas Saat Ini" : `${LABEL_KAS[kasTab]} Saat Ini`} value={fmtRp(totalSaldoKas)} icon={Landmark} accent="text-amber-400" iconColor="text-amber-500" />
        <StatCard label={`Kas Masuk (${periodeLabel})`} value={fmtRp(ringkasanBulanIni.masuk)} accent="text-emerald-400" icon={TrendingUp} iconColor="text-emerald-500" />
        <StatCard label={`Kas Keluar (${periodeLabel})`} value={fmtRp(ringkasanKas.keluar)} accent="text-red-400" icon={TrendingDown} iconColor="text-red-500" />
        <StatCard
          label={`Laba (Rugi) ${periodeLabel}`}
          value={fmtRp(ringkasanKas.saldo)}
          accent={ringkasanKas.saldo >= 0 ? "text-emerald-400" : "text-red-400"}
          icon={Wallet}
          iconColor={ringkasanKas.saldo >= 0 ? "text-emerald-500" : "text-red-500"}
        />
        {kasTab === "semua" ? (
          <>
            <StatCard label="Saldo Bank" value={fmtRp(saldoKas[KAS_BANK])} icon={Landmark} accent={saldoKas[KAS_BANK] >= 0 ? "text-slate-100" : "text-red-400"} iconColor="text-slate-400" />
            <StatCard label="Uang Cash" value={fmtRp(saldoKas[KAS_KECIL])} icon={Landmark} accent={saldoKas[KAS_KECIL] >= 0 ? "text-slate-100" : "text-red-400"} iconColor="text-slate-400" />
          </>
        ) : (
          <>
            <StatCard label={`Transfer Masuk (${periodeLabel})`} value={fmtRp(transferKas.transferMasuk)} icon={TrendingUp} accent="text-sky-400" iconColor="text-sky-500" />
            <StatCard label={`Transfer Keluar (${periodeLabel})`} value={fmtRp(transferKas.transferKeluar)} icon={TrendingDown} accent="text-sky-400" iconColor="text-sky-500" />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-6">
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">Riwayat Transaksi Terakhir</div>
          {riwayatTerakhir.length === 0 ? (
            <div className="p-6"><EmptyState label="Belum ada transaksi di periode ini." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800/60">
                    <th className="px-4 py-2 font-medium">Tanggal</th>
                    <th className="px-2 py-2 font-medium">Jenis</th>
                    <th className="px-2 py-2 font-medium">Keterangan</th>
                    <th className="px-4 py-2 font-medium text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody>
                  {riwayatTerakhir.map((t, i) => {
                    const jenis = t.tipe === "masuk" ? { teks: "Pemasukan", cls: "bg-emerald-500/15 text-emerald-400", nominal: "text-emerald-400", tanda: "+ " }
                      : t.tipe === "keluar" ? { teks: "Pengeluaran", cls: "bg-red-500/15 text-red-400", nominal: "text-red-400", tanda: "− " }
                      : { teks: "Transfer", cls: "bg-sky-500/15 text-sky-400", nominal: "text-sky-400", tanda: "" };
                    return (
                      <tr key={t.id || i} className="border-b border-slate-800/60 last:border-0">
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-300">{formatTanggalID(t.tanggal)}</td>
                        <td className="px-2 py-2.5"><span className={`px-2 py-0.5 rounded text-[10px] font-medium ${jenis.cls}`}>{jenis.teks}</span></td>
                        <td className="px-2 py-2.5 text-slate-300">
                          <div className="line-clamp-1">{t.keterangan || "—"}</div>
                          <div className="text-[11px] text-slate-500">{t.tipe === "transfer" ? `${labelRek(t.rekening)} → ${labelRek(t.rekening_tujuan)}` : labelRek(t.rekening)}</div>
                        </td>
                        <td className={`px-4 py-2.5 text-right whitespace-nowrap font-semibold ${jenis.nominal}`}>{jenis.tanda}{fmtRp(Number(t.jumlah) || 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {onNavigate && (
            <button type="button" onClick={() => onNavigate("keuangan")} className="w-full px-4 py-2.5 text-xs text-sky-400 hover:bg-slate-900/60 border-t border-slate-800 text-left">
              Lihat semua transaksi
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold">Pengisian Uang Cash, {periodeLabel}</span>
            <span className="text-xs text-slate-400">Total <b className="text-slate-100">{fmtRp(totalPengisianKasKecil)}</b></span>
          </div>
          {pengisianKasKecil.length === 0 ? (
            <div className="p-6"><EmptyState label="Belum ada pengisian kas kecil di periode ini." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800/60">
                    <th className="px-4 py-2 font-medium">Tanggal</th>
                    <th className="px-2 py-2 font-medium">Dari → Ke</th>
                    <th className="px-4 py-2 font-medium text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody>
                  {pengisianKasKecil.slice(0, 8).map((t, i) => (
                    <tr key={t.id || i} className="border-b border-slate-800/60 last:border-0">
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-300">{formatTanggalID(t.tanggal)}</td>
                      <td className="px-2 py-2.5 text-slate-300">
                        <div>{labelRek(t.rekening)} → {labelRek(t.rekening_tujuan)}</div>
                        {t.keterangan ? <div className="text-[11px] text-slate-500 line-clamp-1">{t.keterangan}</div> : null}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap font-semibold text-sky-400">{fmtRp(Number(t.jumlah) || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="px-4 py-2 text-[11px] text-slate-500 border-t border-slate-800">Perpindahan kas, bukan pemasukan atau pengeluaran, jadi tidak mengubah laba rugi.</div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden mb-6">
        <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">Saldo Kas per Lokasi</div>
        {lokasiList.length === 0 ? (
          <div className="px-4 py-4 text-xs text-slate-500">Belum ada lokasi. Tambahkan di Keuangan &gt; Rekening &amp; Kategori &gt; tab Lokasi, lalu pilih lokasi tiap akun di Keuangan &gt; Akun Kas.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800/60">
                  <th className="px-4 py-2 font-medium">Lokasi</th>
                  <th className="px-2 py-2 font-medium text-right">Saldo Bank</th>
                  <th className="px-2 py-2 font-medium text-right">Uang Cash</th>
                  <th className="px-4 py-2 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {saldoPerLokasiRows.map((b) => (
                  <tr key={b.kode} className="border-b border-slate-800/60">
                    <td className="px-4 py-2.5 text-slate-200">{b.label}</td>
                    {[b.bank, b.kecil].map((v, i) => (
                      <td key={i} className={`px-2 py-2.5 text-right whitespace-nowrap ${v < 0 ? "text-red-400" : "text-slate-300"}`}>{fmtRp(v)}</td>
                    ))}
                    <td className={`px-4 py-2.5 text-right whitespace-nowrap font-semibold ${b.total < 0 ? "text-red-400" : ""}`}>{fmtRp(b.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900/70 font-semibold">
                  <td className="px-4 py-2.5">Total Perusahaan</td>
                  {["bank", "kecil", "total"].map((k, i) => {
                    const v = saldoPerLokasiRows.reduce((a, b) => a + b[k], 0);
                    return <td key={k} className={`${i === 2 ? "px-4" : "px-2"} py-2.5 text-right whitespace-nowrap ${v < 0 ? "text-red-400" : ""}`}>{fmtRp(v)}</td>;
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      </>
      )}

      {panelAktif === "labarugi" && (
      <LaporanLabaRugi
        pendapatan={labaRugiBulanIni.pendapatan}
        beban={labaRugiBulanIni.beban}
        labaRugi={labaRugiBulanIni.labaRugi}
        marginPersen={labaRugiBulanIni.marginPersen}
        hpp={hppPenjualan}
        labaKotor={labaRugiBulanIni.labaKotor}
        pemakaianHP={pemakaianHP}
        subtitle={periodeLabel}
        onKategoriClick={setDetailKategori}
        action={
          <button
            onClick={() => onNavigate && onNavigate("keuangan", "laporan")}
            className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
          >
            Lihat Laporan Lengkap <ArrowRight size={12} />
          </button>
        }
      />
      )}

      {panelAktif === "aruskas" && (
      <GrafikArusKas mode={arusKas.mode} data={arusKas.data} />
      )}

      {panelAktif === "breakdown" && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <BreakdownPemasukan
          total={breakdownMasuk.total}
          data={dataMasukGrup}
          onKategoriClick={(d) => setDetailKategori({ tipe: "masuk", kode: d.kode, label: d.label, isGrup: d.isGrup, anak: d.anak })}
        />
        <BreakdownPengeluaran
          total={breakdown.total}
          data={dataKeluarGrup}
          onKategoriClick={(d) => setDetailKategori({ tipe: "keluar", kode: d.kode, label: d.label, isGrup: d.isGrup, anak: d.anak })}
        />
      </div>
      )}

      {detailKategori && detailKategori.isGrup && (
        <DetailKelompokModal
          kelompok={detailKategori}
          tipe={detailKategori.tipe}
          list={ringkasanKas.list}
          pesananMasuk={pesananMasuk}
          rekeningList={master.rekening || []}
          subtitle={periodeLabel}
          onClose={() => setDetailKategori(null)}
        />
      )}

      {detailKategori && !detailKategori.isGrup && (
        <DetailTransaksiKategoriModal
          kategori={detailKategori}
          tipe={detailKategori.tipe}
          list={ringkasanKas.list}
          pesananMasuk={pesananMasuk}
          rekeningList={master.rekening || []}
          subtitle={periodeLabel}
          onClose={() => setDetailKategori(null)}
        />
      )}

      {panelAktif === "rekening" && (
      <div className="rounded-xl border border-slate-800 overflow-hidden mb-6">
        <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">Saldo per Rekening</div>
        {saldoRekening.length === 0 ? (
          <div className="p-6"><EmptyState label="Belum ada rekening terdaftar." /></div>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {URUTAN_KAS.map((k) => {
                const baris = saldoRekening.filter((r) => kasDariRekening(petaKas, r.kode) === k);
                if (baris.length === 0) return null;
                const subtotal = baris.reduce((a, r) => a + r.saldo, 0);
                return (
                  <Fragment key={k}>
                    <tr className="bg-slate-900/70 border-b border-slate-800/60">
                      <td className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-amber-400">{LABEL_KAS[k]}</td>
                      <td className={`px-4 py-2 text-right text-xs font-semibold ${subtotal < 0 ? "text-red-400" : "text-slate-200"}`}>
                        {fmtRp(subtotal)}
                      </td>
                    </tr>
                    {baris.map((r) => (
                      <tr key={r.kode} className="border-b border-slate-800/60 last:border-0">
                        <td className="px-4 py-2.5 pl-7 text-slate-300">{r.label}</td>
                        <td className={`px-4 py-2.5 text-right font-semibold ${r.saldo < 0 ? "text-red-400" : ""}`}>
                          {fmtRp(r.saldo)}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      )}
    </div>
  );
}

function DashboardGudang({
  onNavigate,
  setModal,
  pengajuanRestock = [],
  items = [],
  pesananMasuk = [],
  skuMaster = [],
  master = {},
  periodeDari,
  periodeSampai,
  periodeLabel,
}) {
  const [tabAlur, setTabAlur] = useState(null); // null = panel tertutup
  const [panelTerbuka, setPanelTerbuka] = useState(null); // null | "restok" | "model-baru" | "menunggu" — cuma satu yang boleh terbuka sekaligus
  const showRestokDisetujui = panelTerbuka === "restok";
  const showModelBaru = panelTerbuka === "model-baru";
  const showMenunggu = panelTerbuka === "menunggu";
  const [subTabDatang, setSubTabDatang] = useState(null); // null | "restok" | "model-baru" — null = semua panel tertutup by default, cuma satu yang boleh terbuka sekaligus
  const [showTotalBarangDatang, setShowTotalBarangDatang] = useState(false);
  const [expandedSupplierBarangDatang, setExpandedSupplierBarangDatang] = useState(() => new Set()); // panel "Total Pesanan" (tab Barang yang Sudah Datang) — dikelompokkan per supplier, polanya sama seperti LaporanGrosirPerPelanggan di Grosir.jsx
  const [expandedPesananBarangDatang, setExpandedPesananBarangDatang] = useState(() => new Set()); // baris pesanan yang rincian modelnya (nama, qty, harga) sedang dibuka di panel "Total Pesanan"
  const [halamanModelLama, setHalamanModelLama] = useState(1);
  const [halamanModelBaru, setHalamanModelBaru] = useState(1);
  const [filterSupplier, setFilterSupplier] = useState(""); // "" = semua supplier
  const [stageTerbuka, setStageTerbuka] = useState(null); // null | salah satu key STAGE_ORDER — tahap yang listnya sedang ditampilkan di tab "Tahapan Barang"
  const [showHabisPakai, setShowHabisPakai] = useState(false); // panel "Barang Habis Pakai" (data dimuat sendiri oleh PanelBarangHabisPakai saat dibuka)
  const [showDataBarang, setShowDataBarang] = useState(false); // panel "Data Barang" (sumber: skuMaster, sama seperti Master Barang di menu SKU & Harga)
  const [qDataBarang, setQDataBarang] = useState("");
  const [kategoriDataBarang, setKategoriDataBarang] = useState("");

  // Semua perhitungan di bawah ini (restok disetujui/menunggu, pesanan yang
  // sedang datang, rincian Model Lama & Model Baru) berasal HANYA dari
  // pesananMasuk, pengajuanRestock, items, skuMaster, dan filter
  // periodeDari/periodeSampai — sama sekali tidak tersentuh oleh state lokal
  // panel lain di komponen ini (buka/tutup panel, ganti halaman, ketik di
  // pencarian Data Barang di bawah). SEBELUMNYA seluruh blok ini (termasuk
  // cariSupplier yang menelusuri array items utk tiap baris, dan loop
  // Model Lama/Baru yang jalan per pesanan x per model) dihitung ulang
  // setiap kali komponen ini render — jadi kerasa lag setiap klik/ketik di
  // halaman ini. Sekarang dibungkus useMemo supaya cuma dihitung ulang saat
  // salah satu tabel sumbernya benar-benar berubah — isi & urutan
  // perhitungan PERSIS SAMA seperti sebelumnya.
  const derivedGudang = useMemo(() => {
    // Terapkan filter Bulan & Tahun (dari header Dashboard) ke data yang
    // sifatnya berbasis tanggal kejadian — pesanan/kedatangan barang
    // (pesananMasuk, per tanggal PO) & pengajuan restock (per tanggal
    // diajukan). Kalau periodeDari/periodeSampai belum diisi (mis. dipanggil
    // dari tempat lain tanpa filter), semua data tetap ditampilkan seperti
    // sebelumnya.
    const dalamPeriode = (tanggal) => {
      if (!periodeDari || !periodeSampai || !tanggal) return true;
      const t = String(tanggal).slice(0, 10);
      return t >= periodeDari && t <= periodeSampai;
    };

    const pesananMasukPeriode = (pesananMasuk || []).filter((p) => dalamPeriode(p.tanggal_pesan));
    const pengajuanRestockPeriode = (pengajuanRestock || []).filter((p) => dalamPeriode(p.created_at));

    // Box/invoice tambahan (dari "Tambah Invoice" di Konfirmasi Datang)
    // disimpan sebagai baris pesanan_masuk TERPISAH dengan induk_id
    // menunjuk balik ke pesanan induknya — tapi itu TETAP 1 pesanan yang
    // sama secara fisik/bisnis, cuma barangnya datang bertahap per box,
    // BUKAN pesanan baru. pesananIndukPeriode cuma baris TOP-LEVEL (bukan
    // anak box) — dipakai buat hitungan "berapa pesanan" (StatCard "Total
    // Pesanan" & tabel per-supplier di bawah) supaya box tambahan tidak
    // ke-hitung sebagai pesanan sendiri-sendiri. Pola sama persis seperti
    // top/anakDari di BarangDatang.jsx. Kalau induknya kebetulan tidak ada
    // di periode ini (mis. dipesan bulan lalu, box terakhir baru datang
    // bulan ini), anak box itu fallback dihitung sebagai baris sendiri
    // supaya datanya tidak "hilang" dari hitungan.
    const pesananMasukPeriodeIds = new Set(pesananMasukPeriode.map((p) => p.id));
    const pesananIndukPeriode = pesananMasukPeriode.filter(
      (p) => !p.induk_id || !pesananMasukPeriodeIds.has(p.induk_id)
    );

    const semuaPengajuan = pengajuanRestockPeriode;

    // Nama toko/supplier untuk sebuah SKU ditelusuri dari barang masuk
    // TERBARU dengan SKU tsb (items.kode_pesanan -> pesanan_masuk.kode_pesanan ->
    // pesanan_masuk.supplier) — pola yang sama dipakai di modal "Tinjau
    // Pengajuan Restock" (lihat ModalRouter.jsx).
    const cariSupplier = (sku) => {
      const itemTerbaru = items
        .filter((i) => i.sku === sku && i.kode_pesanan)
        .sort((a, b) => new Date(b.tanggal || 0) - new Date(a.tanggal || 0))[0];
      if (!itemTerbaru) return null;
      const pesanan = pesananMasuk.find((pm) => pm.kode_pesanan === itemTerbaru.kode_pesanan);
      return pesanan?.supplier || null;
    };

    // Daftar barang restok (jenis SKU, bukan zona) yang statusnya sudah
    // disetujui — ditampilkan saat kartu "Total Restok (SKU)" diklik, supaya
    // owner/superadmin bisa langsung lihat SKU mana saja yang disetujui tanpa
    // pindah halaman, dan buka detail SKU-nya langsung dari sini. Tiap baris
    // dilengkapi nama supplier supaya bisa difilter per toko/supplier.
    const restokDisetujuiSemua = semuaPengajuan
      .filter((p) => p.jenis !== "zona" && p.status === "disetujui")
      .map((p) => ({ ...p, _supplier: cariSupplier(p.sku) }))
      .sort((a, b) => new Date(b.direspon_pada || b.created_at) - new Date(a.direspon_pada || a.created_at));

    const daftarSupplier = [...new Set(restokDisetujuiSemua.map((p) => p._supplier).filter(Boolean))].sort();

    // Kartu ringkasan di atas tab "Barang Diajukan" — "Total Restok (SKU)"
    // dihitung dari restokDisetujuiSemua (bukan hasil filter supplier) supaya
    // angkanya tetap mewakili total keseluruhan, sama dengan jumlah baris
    // yang tampil saat kartu ini diklik sebelum difilter (cuma yang sudah
    // disetujui, bukan gabungan menunggu + ditolak). Model baru dihitung dari
    // total rak kosong yang diajukan lewat pengajuan zona (semua status,
    // jumlah_rak_kosong dijumlah — satu pengajuan zona bisa berisi beberapa
    // rak kosong).
    const totalRestokSku = restokDisetujuiSemua.length;
    const pengajuanZonaSemua = semuaPengajuan
      .filter((p) => p.jenis === "zona")
      .sort((a, b) => new Date(b.direspon_pada || b.created_at) - new Date(a.direspon_pada || a.created_at));
    const totalModelBaru = pengajuanZonaSemua.reduce((sum, p) => sum + (Number(p.jumlah_rak_kosong) || 0), 0);
    const totalMenunggu = semuaPengajuan.filter((p) => p.status === "menunggu").length;
    const pengajuanMenungguSemua = semuaPengajuan
      .filter((p) => p.status === "menunggu")
      .map((p) => (p.jenis === "zona" ? p : { ...p, _supplier: cariSupplier(p.sku) }))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    const sedangDipesan = pesananMasukPeriode
      .filter((p) => {
        const st = statusPesananMasuk(p);
        return st === "menunggu" || st === "sebagian";
      })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    // Pesanan yang sudah selesai (semua model sudah datang penuh) — dipakai
    // untuk kartu "Total Barang" di tab "Barang yang Sudah Datang".
    const barangSelesai = pesananMasukPeriode
      .filter((p) => statusPesananMasuk(p) === "selesai")
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    // Rincian per-model (bukan per-PO) dari semua pesanan yang sudah selesai —
    // dipakai saat kartu "Total Barang" diklik, supaya langsung kelihatan
    // supplier, nama model, dan qty tiap barang tanpa perlu buka satu-satu PO.
    const rincianBarangDipesan = barangSelesai.flatMap((p) => {
      const detail = detailModelPesanan(p);
      return detail.map((m, i) => ({
        key: `${p.id}-${i}`,
        supplier: p.supplier || "—",
        nama: m.nama || "—",
        jumlah: Number(m.jumlah) || 0,
        harga: Number(m.harga) || 0,
        datang: m.datang,
        tanggal: p.tanggal_pesan,
      }));
    });

    // Total MODEL (jumlah baris/model, bukan qty) dari pesanan yang sudah
    // selesai — ditampilkan sebagai kartu "Total Pesanan".
    const totalBarangDipesan = rincianBarangDipesan.length;

    // "Model Lama" = model yang, PAS DATANG/DIKONFIRMASI DITERIMA, ternyata
    // supplier-nya sudah pernah dipakai bikin SKU kita sebelumnya (restock ke
    // SKU lama) — bukan dari tabel items, tapi langsung dari data pesanan
    // (detail_model per pesanan), disinkronkan ke sku_master.barcode_supplier
    // (trim + lowercase), sama seperti pola auto-hubung SKU lama di
    // SkuEntryForm (components/forms.jsx). Satu baris hasil = SATU SKU,
    // gabungan qty dari semua kali model itu datang (bukan satu baris per
    // kedatangan).
    //
    // Pesanan yang PERTAMA KALI membawa suatu kode model (yang jadi alasan SKU
    // itu dibuat) DIKECUALIKAN dari hitungan restock — soalnya kode modelnya
    // otomatis "cocok" dengan barcode_supplier SKU yang baru dibuat dari
    // pesanan itu sendiri, padahal itu bukan restock. Origin (pesanan
    // pertama) ditentukan dari tabel items, diurutkan kronologis per kode
    // model (created_at, lalu tanggal, lalu id sebagai tie-break terakhir).
    const kodeModelKeOriginKodeBon = {};
    [...(items || [])]
      .filter((i) => i.barcode_supplier && i.kode_pesanan)
      .sort((a, b) => {
        const byCreated = new Date(a.created_at || 0) - new Date(b.created_at || 0);
        if (byCreated !== 0) return byCreated;
        const byTanggal = new Date(a.tanggal || 0) - new Date(b.tanggal || 0);
        if (byTanggal !== 0) return byTanggal;
        return String(a.id).localeCompare(String(b.id));
      })
      .forEach((i) => {
        const kode = (i.barcode_supplier || "").trim().toLowerCase();
        if (kode && !(kode in kodeModelKeOriginKodeBon)) {
          kodeModelKeOriginKodeBon[kode] = i.kode_pesanan;
        }
      });

    const skuMasterByKode = new Map();
    (skuMaster || []).forEach((s) => {
      const kode = (s.barcode_supplier || "").trim().toLowerCase();
      if (kode && !skuMasterByKode.has(kode)) skuMasterByKode.set(kode, s);
    });

    const modelLamaMap = new Map(); // sku id -> baris gabungan
    pesananMasukPeriode.forEach((p) => {
      if (p.dibatalkan) return;
      detailModelPesanan(p)
        .filter((m) => m.datang && m.nama)
        .forEach((m) => {
          const kode = m.nama.trim().toLowerCase();
          if (!kode) return;
          const skuRow = skuMasterByKode.get(kode);
          if (!skuRow) return; // belum ada SKU yang cocok -> bukan "Model Lama"
          if (kodeModelKeOriginKodeBon[kode] === p.kode_pesanan) return; // origin, bukan restock

          const jumlah = Number(m.jumlah) || 0;
          const existing = modelLamaMap.get(skuRow.id);
          if (existing) {
            existing.jumlah += jumlah;
            existing.kaliDatang += 1;
            if (p.supplier) existing.supplierSet.add(p.supplier);
            if (new Date(p.tanggal_pesan || 0) > new Date(existing.tanggalTerakhir || 0)) {
              existing.tanggalTerakhir = p.tanggal_pesan;
            }
          } else {
            modelLamaMap.set(skuRow.id, {
              key: skuRow.id,
              sku: skuRow.sku,
              nama: m.nama,
              jumlah,
              kaliDatang: 1,
              supplierSet: new Set(p.supplier ? [p.supplier] : []),
              tanggalTerakhir: p.tanggal_pesan,
            });
          }
        });
    });

    const rincianModelLama = Array.from(modelLamaMap.values())
      .map((r) => ({
        ...r,
        supplier: r.supplierSet.size > 0 ? Array.from(r.supplierSet).join(", ") : "—",
      }))
      .sort((a, b) => new Date(b.tanggalTerakhir || 0) - new Date(a.tanggalTerakhir || 0));

    const totalModelLama = rincianModelLama.length;

    // "Model Baru" = KEBALIKAN dari "Model Lama" — model yang datang tapi
    // BUKAN restock ke SKU yang sudah ada. Ini mencakup dua kasus: (1) model
    // yang kodenya belum cocok ke sku_master manapun sama sekali (belum
    // pernah dibuatkan SKU), dan (2) pesanan origin/pencipta SKU itu sendiri
    // (kedatangan pertama yang bikin SKU-nya dibuat, dikecualikan dari "Model
    // Lama" — lihat kodeModelKeOriginKodeBon di atas). Digabung per KODE MODEL
    // (bukan per SKU, karena kasus (1) belum tentu punya SKU), satu baris =
    // satu kode model, qty dijumlah dari semua kali datang.
    const modelBaruDatangMap = new Map(); // kode model (barcode_supplier dinormalisasi) -> baris gabungan
    pesananMasukPeriode.forEach((p) => {
      if (p.dibatalkan) return;
      detailModelPesanan(p)
        .filter((m) => m.datang && m.nama)
        .forEach((m) => {
          const kode = m.nama.trim().toLowerCase();
          if (!kode) return;
          const skuRow = skuMasterByKode.get(kode);
          const sudahRestock = skuRow && kodeModelKeOriginKodeBon[kode] !== p.kode_pesanan;
          if (sudahRestock) return; // sudah dihitung sebagai "Model Lama"

          const jumlah = Number(m.jumlah) || 0;
          const existing = modelBaruDatangMap.get(kode);
          if (existing) {
            existing.jumlah += jumlah;
            existing.kaliDatang += 1;
            if (p.supplier) existing.supplierSet.add(p.supplier);
            if (new Date(p.tanggal_pesan || 0) > new Date(existing.tanggalTerakhir || 0)) {
              existing.tanggalTerakhir = p.tanggal_pesan;
            }
            if (!existing.sku && skuRow) existing.sku = skuRow.sku;
          } else {
            modelBaruDatangMap.set(kode, {
              key: kode,
              sku: skuRow ? skuRow.sku : null,
              nama: m.nama,
              jumlah,
              kaliDatang: 1,
              supplierSet: new Set(p.supplier ? [p.supplier] : []),
              tanggalTerakhir: p.tanggal_pesan,
            });
          }
        });
    });

    const rincianModelBaruDatang = Array.from(modelBaruDatangMap.values())
      .map((r) => ({
        ...r,
        supplier: r.supplierSet.size > 0 ? Array.from(r.supplierSet).join(", ") : "—",
      }))
      .sort((a, b) => new Date(b.tanggalTerakhir || 0) - new Date(a.tanggalTerakhir || 0));

    const totalModelBaruDatang = rincianModelBaruDatang.length;

    return {
      pesananMasukPeriode,
      pesananIndukPeriode,
      restokDisetujuiSemua,
      daftarSupplier,
      totalRestokSku,
      pengajuanZonaSemua,
      totalModelBaru,
      totalMenunggu,
      pengajuanMenungguSemua,
      sedangDipesan,
      barangSelesai,
      rincianBarangDipesan,
      totalBarangDipesan,
      rincianModelLama,
      totalModelLama,
      rincianModelBaruDatang,
      totalModelBaruDatang,
    };
  }, [pesananMasuk, pengajuanRestock, items, skuMaster, periodeDari, periodeSampai]);

  const {
    pesananMasukPeriode,
    pesananIndukPeriode,
    restokDisetujuiSemua,
    daftarSupplier,
    totalRestokSku,
    pengajuanZonaSemua,
    totalModelBaru,
    totalMenunggu,
    pengajuanMenungguSemua,
    sedangDipesan,
    barangSelesai,
    rincianBarangDipesan,
    totalBarangDipesan,
    rincianModelLama,
    totalModelLama,
    rincianModelBaruDatang,
    totalModelBaruDatang,
  } = derivedGudang;

  // Cuma memfilter array yang sudah dihitung di atas berdasarkan pilihan
  // dropdown supplier (state lokal) — murah, tidak perlu useMemo.
  const restokDisetujui = filterSupplier
    ? restokDisetujuiSemua.filter((p) => p._supplier === filterSupplier)
    : restokDisetujuiSemua;

  // Kelompokkan SEMUA pesanan masuk pada periode ini (bukan cuma yang sudah
  // selesai) per supplier — tiap baris supplier menampilkan ringkasan (jumlah
  // pesanan & total nilai dari supplier itu), diklik untuk membuka/menutup
  // rincian tiap pesanannya (lengkap dengan status: menunggu/sebagian/selesai/
  // batal). Pola sama persis seperti LaporanGrosirPerPelanggan di Grosir.jsx.
  // anakBoxDari didefinisikan ULANG di sini (bukan dari dalam useMemo) karena
  // fungsi lokal di dalam useMemo tidak ikut ke-return/destructure — dipakai
  // buat gabungin nilai box tambahan ke pesanan induknya, lihat komentar di
  // pesananIndukPeriode (derivedGudang) di atas.
  const anakBoxDari = (id) => pesananMasukPeriode.filter((p) => p.induk_id === id);

  const perSupplierBarangDatangMap = new Map();
  pesananIndukPeriode.forEach((p) => {
    const key = p.supplier || "—";
    // Nilai pesanan ini = nilai baris induk + nilai SEMUA box/invoice
    // tambahannya (anakBoxDari) digabung jadi satu angka — supaya total
    // per-supplier tetap benar walau barangnya datang lewat beberapa box
    // terpisah, tanpa box tambahan itu munculnya sebagai baris "pesanan"
    // sendiri.
    const anakBox = anakBoxDari(p.id);
    const jumlahBox = anakBox.length + 1;
    const nilai = [p, ...anakBox].reduce(
      (sum, row) =>
        sum +
        detailModelPesanan(row).reduce((s, m) => s + ((Number(m.jumlah) || 0) + (Number(m.rusak) || 0)) * (Number(m.harga) || 0), 0),
      0
    );
    if (!perSupplierBarangDatangMap.has(key)) {
      perSupplierBarangDatangMap.set(key, { supplier: key, items: [], totalModel: 0, totalNilai: 0, totalPembayaran: 0, totalRusak: 0 });
    }
    const grup = perSupplierBarangDatangMap.get(key);
    // Rincian model per pesanan (nama, qty, harga, sudah datang atau belum) —
    // dikelompokkan per invoice/box supaya pesanan yang datang lewat beberapa
    // invoice tetap jelas mana modelnya. Pesanan versi_struktur 2 ambil dari
    // rincian_invoice, versi lama dari detail_model (lewat detailModelPesanan).
    const grupModel = [];
    [p, ...anakBox].forEach((row, idxRow) => {
      if (row?.versi_struktur === 2) {
        const rincian = Array.isArray(row.rincian_invoice) ? row.rincian_invoice : [];
        rincian.forEach((inv, idxInv) => {
          const models = (Array.isArray(inv.models) ? inv.models : []).map((m) => ({
            nama: m.nama || "—",
            jumlah: (Number(m.jumlah) || 0) + (Number(m.rusak) || 0),
            rusak: Number(m.rusak) || 0,
            harga: Number(m.harga) || 0,
            datang: inv.status === "final",
          }));
          if (models.length === 0) return;
          grupModel.push({
            key: `${row.id}-inv-${idxInv}`,
            label: inv.no_invoice || inv.kode_pesanan || `Invoice ${grupModel.length + 1}`,
            models,
          });
        });
      } else {
        const models = detailModelPesanan(row).map((m) => ({
          nama: m.nama || "—",
          jumlah: (Number(m.jumlah) || 0) + (Number(m.rusak) || 0),
          rusak: Number(m.rusak) || 0,
          harga: Number(m.harga) || 0,
          datang: !!m.datang,
        }));
        if (models.length === 0) return;
        grupModel.push({
          key: `${row.id}-row-${idxRow}`,
          label: row.no_invoice || row.kode_pesanan || `Box ${idxRow + 1}`,
          models,
        });
      }
    });
    const rusakPesanan = grupModel.reduce((sum, g) => sum + g.models.reduce((x, m) => x + m.rusak, 0), 0);
    grup.totalRusak += rusakPesanan;
    grup.items.push({ ...p, _rusak: rusakPesanan, _nilai: nilai, _jumlahBox: jumlahBox, _pembayaran: Number(p.harga_kesepakatan) || 0, _grupModel: grupModel });
    grup.totalModel += 1;
    grup.totalNilai += nilai;
    grup.totalPembayaran += Number(p.harga_kesepakatan) || 0;
  });
  // Urutkan dari total nilai terbesar supaya supplier paling kontributif
  // langsung kelihatan di atas.
  const perSupplierBarangDatang = [...perSupplierBarangDatangMap.values()].sort(
    (a, b) => b.totalNilai - a.totalNilai
  );

  const toggleSupplierBarangDatang = (supplier) =>
    setExpandedSupplierBarangDatang((prev) => {
      const next = new Set(prev);
      if (next.has(supplier)) next.delete(supplier);
      else next.add(supplier);
      return next;
    });

  const togglePesananBarangDatang = (id) =>
    setExpandedPesananBarangDatang((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const STATUS_MODEL_BARU_META = {
    disetujui: { label: "Disetujui", color: "emerald" },
    ditolak: { label: "Ditolak", color: "red" },
  };

  // Buka modal detail pengajuan restock (read-only karena statusnya sudah
  // disetujui) — komponen yang sama dipakai untuk "Tinjau" di halaman
  // Persetujuan Restok, cuma tanpa tombol Setujui/Tolak.
  const bukaDetailPengajuan = (p) => {
    setModal && setModal({ type: "respon-pengajuan-restock", item: p });
  };

  const byStage = (stage) => items.filter((i) => i.stage === stage);
  const TAHAP_ALUR = STAGE_ORDER; // semua tahap — rincian dari halaman "Alur Barang" di sidebar (DataBarang.jsx)

  const ALUR_TABS = [
    { key: "diajukan", label: "Barang yang di Pesan", icon: ClipboardList },
    { key: "datang", label: "Barang yang Sudah Datang", icon: Truck },
    { key: "alur", label: "Tahapan Barang", icon: Boxes },
  ];

  // Panel "Data Barang" — sumber datanya SAMA PERSIS dengan Master Barang di
  // menu SKU & Harga (tabel sku_master via prop skuMaster), bukan data
  // terpisah. Ringkasan & pencarian di sini cuma jendela cepat dari
  // Dashboard; daftar lengkap dengan semua filter/fitur (download CSV/foto,
  // katalog PDF, dll) tetap di halaman SKU & Harga (lihat tombol "Buka
  // Halaman Lengkap" di bawah).
  const kategoriLabelDataBarang = (kode) => labelFor(master || {}, "kategori", kode);
  // Dipisah dari skuMaster sendiri (bukan cuma alias) supaya ini hanya
  // dihitung ulang kalau skuMaster benar-benar berubah — bukan tiap kali
  // qDataBarang berubah (user mengetik di kotak pencarian di bawah).
  const { skuAktif, totalStokSemua, nilaiStokBeli, jumlahPerubahanHargaSemua, kategoriOptionsDataBarang } = useMemo(() => {
    const skuAktif = skuMaster.filter((s) => !s.nonaktif);
    const totalStokSemua = skuAktif.reduce((sum, s) => sum + (Number(s.stok) || 0), 0);
    // Nilai stok (harga beli) = stok x Harga Asli tiap SKU aktif. Stok minus
    // dihitung 0 supaya tidak mengurangi total. Harga Asli = harga beli di
    // Master Barang (untuk barang pelengkap = harga beli yang diisi manual).
    const nilaiStokBeli = skuAktif.reduce(
      (sum, s) => sum + Math.max(Number(s.stok) || 0, 0) * (Number(s.harga_asli) || 0),
      0
    );
    const jumlahPerubahanHargaSemua = skuAktif.filter(
      (s) => s.harga_asli_baru != null && s.harga_asli_baru !== s.harga_asli
    ).length;
    const kategoriOptionsDataBarang = Array.from(
      new Set(skuAktif.map((s) => s.kategori).filter(Boolean))
    ).sort();
    return { skuAktif, totalStokSemua, nilaiStokBeli, jumlahPerubahanHargaSemua, kategoriOptionsDataBarang };
  }, [skuMaster]);

  const MAX_TAMPIL_DATA_BARANG = 12;
  // Ini yang berubah tiap ketikan di kotak pencarian — dipisah dari memo di
  // atas supaya cuma bagian filter murah ini yang jalan ulang, bukan seluruh
  // skuAktif/totalStokSemua/dst yang dihitung dari SEMUA sku_master.
  const { filteredDataBarangSemua, filteredDataBarang, lebihDataBarang } = useMemo(() => {
    const filteredDataBarangSemua = skuAktif.filter((s) => {
      const ql = qDataBarang.trim().toLowerCase();
      const cocokQ =
        !ql ||
        (s.sku || "").toLowerCase().includes(ql) ||
        (s.barcode_supplier || "").toLowerCase().includes(ql);
      if (!cocokQ) return false;
      if (kategoriDataBarang && s.kategori !== kategoriDataBarang) return false;
      return true;
    });
    const filteredDataBarang = filteredDataBarangSemua.slice(0, MAX_TAMPIL_DATA_BARANG);
    const lebihDataBarang = filteredDataBarangSemua.length - filteredDataBarang.length;
    return { filteredDataBarangSemua, filteredDataBarang, lebihDataBarang };
  }, [skuAktif, qDataBarang, kategoriDataBarang]);

  return (
    <div>
      <div className="grid sm:grid-cols-3 gap-4 mb-4">
        <button
          type="button"
          onClick={() => {
            setShowHabisPakai((v) => !v);
            setTabAlur(null);
            setShowDataBarang(false);
          }}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            showHabisPakai ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <ShoppingCart size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Barang Habis Pakai</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTabAlur((v) => (v ? null : "diajukan"));
            setShowDataBarang(false);
            setShowHabisPakai(false);
          }}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            tabAlur ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <Truck size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Alur Barang</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setShowDataBarang((v) => !v);
            setTabAlur(null);
            setShowHabisPakai(false);
          }}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            showDataBarang ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <Boxes size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Data Barang</div>
        </button>
      </div>

      {showHabisPakai && (
        <PanelBarangHabisPakai
          onNavigate={onNavigate}
          periodeDari={periodeDari}
          periodeSampai={periodeSampai}
          periodeLabel={periodeLabel}
        />
      )}

      {showDataBarang && (
        <div className="rounded-xl border border-slate-800 overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="text-sm font-semibold">Data Barang</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Sumber data sama dengan Master Barang di menu SKU & Harga.
              </div>
            </div>
            <button
              onClick={() => onNavigate && onNavigate("sku-harga", "master-barang")}
              className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
            >
              Buka Halaman Lengkap <ArrowRight size={12} />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 p-4 border-b border-slate-800">
            <StatCard label="Total SKU Aktif" value={skuAktif.length} icon={Boxes} accent="text-amber-400" iconColor="text-amber-500" />
            <StatCard label="Total Stok" value={totalStokSemua} icon={Package} accent="text-sky-400" iconColor="text-sky-500" />
            <StatCard label="Nilai Stok (harga beli)" value={fmtRp(nilaiStokBeli)} icon={Wallet} accent="text-emerald-400" iconColor="text-emerald-500" />
            <StatCard label="Ada Perubahan Harga" value={jumlahPerubahanHargaSemua} icon={DollarSign} accent="text-red-400" iconColor="text-red-500" />
            <StatCard label="Kategori" value={kategoriOptionsDataBarang.length} icon={Tag} accent="text-teal-400" iconColor="text-teal-500" />
          </div>

          <div className="flex flex-wrap items-center gap-2 p-4 border-b border-slate-800">
            <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[180px]">
              <Search size={14} className="text-slate-500" />
              <input
                value={qDataBarang}
                onChange={(e) => setQDataBarang(e.target.value)}
                placeholder="Cari SKU atau barcode supplier…"
                className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
              />
            </div>
            <select
              value={kategoriDataBarang}
              onChange={(e) => setKategoriDataBarang(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-300 outline-none"
            >
              <option value="">Semua Kategori</option>
              {kategoriOptionsDataBarang.map((k) => (
                <option key={k} value={k}>{kategoriLabelDataBarang(k)}</option>
              ))}
            </select>
          </div>

          {filteredDataBarang.length === 0 ? (
            <EmptyState label="Tidak ada barang yang cocok." />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
                {filteredDataBarang.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setModal && setModal({ type: "detail-sku", item: s })}
                    className="text-left rounded-xl border border-slate-800 hover:border-amber-500/40 bg-slate-900/50 p-3 transition"
                  >
                    <div className="font-mono text-xs font-semibold text-slate-100 truncate">{s.sku}</div>
                    <div className="text-[11px] text-slate-500 mt-1 truncate">{kategoriLabelDataBarang(s.kategori) || "—"}</div>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-[11px] text-slate-400">Stok {s.stok || 0}</span>
                      <span className="text-[11px] font-medium text-slate-300">{fmtRp(s.harga_asli)}</span>
                    </div>
                  </button>
                ))}
              </div>
              {lebihDataBarang > 0 && (
                <div className="px-4 pb-4 text-[11px] text-slate-500">
                  +{lebihDataBarang} barang lainnya — buka halaman lengkap untuk lihat semua.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tabAlur && (
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {ALUR_TABS.map((t) => {
              const Icon = t.icon;
              const active = tabAlur === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => setTabAlur(t.key)}
                  className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border transition whitespace-nowrap ${
                    active
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                      : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  <Icon size={13} /> {t.label}
                </button>
              );
            })}
          </div>

          {tabAlur === "diajukan" ? (
            <div>
              {periodeLabel && (
                <div className="text-[11px] text-slate-500 mb-2">Periode: {periodeLabel}</div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <StatCard
                  label="Total Restok (SKU)"
                  value={totalRestokSku}
                  accent="text-amber-400"
                  icon={Boxes}
                  iconColor="text-amber-500"
                  onClick={() => setPanelTerbuka((v) => (v === "restok" ? null : "restok"))}
                />
                <StatCard
                  label="Total Model Baru (Rak Kosong)"
                  value={totalModelBaru}
                  accent="text-amber-400"
                  icon={LayoutGrid}
                  iconColor="text-amber-500"
                  onClick={() => setPanelTerbuka((v) => (v === "model-baru" ? null : "model-baru"))}
                />
                <StatCard
                  label="Menunggu Persetujuan Owner"
                  value={totalMenunggu}
                  accent="text-amber-400"
                  icon={PackageCheck}
                  iconColor="text-amber-500"
                  onClick={() => setPanelTerbuka((v) => (v === "menunggu" ? null : "menunggu"))}
                />
              </div>

              {showRestokDisetujui && (
                <div className="mt-4 rounded-xl border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-sm font-semibold">Restok (SKU) — Disetujui</div>
                    <div className="flex items-center gap-2">
                      {daftarSupplier.length > 0 && (
                        <select
                          value={filterSupplier}
                          onChange={(e) => setFilterSupplier(e.target.value)}
                          className="text-[11px] bg-slate-950 border border-slate-800 rounded-md px-2 py-1.5 text-slate-300"
                        >
                          <option value="">Semua Supplier</option>
                          {daftarSupplier.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      )}
                      <button
                        onClick={() => onNavigate && onNavigate("persetujuan-restock", "sku")}
                        className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
                      >
                        Buka Halaman Lengkap <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                  {restokDisetujui.length === 0 ? (
                    <EmptyState
                      label={
                        filterSupplier
                          ? `Tidak ada pengajuan restock SKU disetujui dari supplier "${filterSupplier}".`
                          : "Belum ada pengajuan restock SKU yang disetujui."
                      }
                    />
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {restokDisetujui.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => bukaDetailPengajuan(p)}
                          className="w-full text-left px-4 py-3 hover:bg-slate-900/70 transition flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 flex items-center justify-center shrink-0">
                              <Boxes size={14} className="text-emerald-500" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-semibold text-slate-100 truncate">{p.sku}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {p.dibuat_oleh_nama || "—"} · stok saat itu {p.stok_saat_ajuan}
                                {p._supplier ? ` · ${p._supplier}` : ""}
                                {p.direspon_pada ? ` · disetujui ${p.direspon_pada.slice(0, 10)}` : ""}
                              </div>
                            </div>
                          </div>
                          <Badge color="emerald">Disetujui</Badge>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {showModelBaru && (
                <div className="mt-4 rounded-xl border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-sm font-semibold">Model Baru (Rak Kosong) — per Zona</div>
                    <button
                      onClick={() => onNavigate && onNavigate("persetujuan-restock", "zona")}
                      className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
                    >
                      Buka Halaman Lengkap <ArrowRight size={12} />
                    </button>
                  </div>
                  {pengajuanZonaSemua.length === 0 ? (
                    <EmptyState label="Belum ada pengajuan model baru (zona) yang diajukan." />
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {pengajuanZonaSemua.map((p) => {
                        const meta = STATUS_MODEL_BARU_META[p.status];
                        return (
                          <button
                            key={p.id}
                            onClick={() => bukaDetailPengajuan(p)}
                            className="w-full text-left px-4 py-3 hover:bg-slate-900/70 transition flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex items-center gap-2.5">
                              <div className="w-7 h-7 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0">
                                <LayoutGrid size={14} className="text-amber-500" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-100 truncate">Zona: {p.zona}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {p.jumlah_rak_kosong} rak kosong · {p.dibuat_oleh_nama || "—"}
                                  {p.direspon_pada ? ` · direspon ${p.direspon_pada.slice(0, 10)}` : ""}
                                </div>
                              </div>
                            </div>
                            <Badge color={meta?.color || "amber"}>{meta?.label || "Menunggu"}</Badge>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {showMenunggu && (
                <div className="mt-4 rounded-xl border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-sm font-semibold">Menunggu Persetujuan Owner</div>
                    <button
                      onClick={() => onNavigate && onNavigate("persetujuan-restock")}
                      className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
                    >
                      Buka Halaman Lengkap <ArrowRight size={12} />
                    </button>
                  </div>
                  {pengajuanMenungguSemua.length === 0 ? (
                    <EmptyState label="Tidak ada pengajuan yang sedang menunggu persetujuan owner." />
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {pengajuanMenungguSemua.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => bukaDetailPengajuan(p)}
                          className="w-full text-left px-4 py-3 hover:bg-slate-900/70 transition flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0">
                              {p.jenis === "zona" ? (
                                <LayoutGrid size={14} className="text-amber-500" />
                              ) : (
                                <Boxes size={14} className="text-amber-500" />
                              )}
                            </div>
                            <div className="min-w-0">
                              {p.jenis === "zona" ? (
                                <>
                                  <div className="text-xs font-semibold text-slate-100 truncate">Zona: {p.zona}</div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {p.jumlah_rak_kosong} rak kosong · {p.dibuat_oleh_nama || "—"}
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div className="font-mono text-xs font-semibold text-slate-100 truncate">{p.sku}</div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {p.dibuat_oleh_nama || "—"} · stok saat itu {p.stok_saat_ajuan}
                                    {p._supplier ? ` · ${p._supplier}` : ""}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                          <Badge color="amber">Menunggu</Badge>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : tabAlur === "datang" ? (
            <div>
              {periodeLabel && (
                <div className="text-[11px] text-slate-500 mb-2">Periode: {periodeLabel}</div>
              )}
              <div className="grid grid-cols-3 gap-3 mb-4">
                <StatCard
                  label="Total Pesanan"
                  value={pesananIndukPeriode.length}
                  accent="text-amber-400"
                  icon={Boxes}
                  iconColor="text-amber-500"
                  onClick={() => {
                    setShowTotalBarangDatang((v) => !v);
                    setSubTabDatang(null);
                  }}
                />
                <StatCard
                  label="Total Model Lama"
                  value={totalModelLama}
                  accent="text-amber-400"
                  icon={Truck}
                  iconColor="text-amber-500"
                  onClick={() => {
                    setSubTabDatang((v) => (v === "restok" ? null : "restok"));
                    setShowTotalBarangDatang(false);
                    setHalamanModelLama(1);
                  }}
                />
                <StatCard
                  label="Total Model Baru"
                  value={totalModelBaruDatang}
                  accent="text-amber-400"
                  icon={LayoutGrid}
                  iconColor="text-amber-500"
                  onClick={() => {
                    setSubTabDatang((v) => (v === "model-baru" ? null : "model-baru"));
                    setShowTotalBarangDatang(false);
                    setHalamanModelBaru(1);
                  }}
                />
              </div>

              {showTotalBarangDatang && (
                <div className="mb-4 rounded-xl border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">
                    Total Pesanan — per Supplier ({perSupplierBarangDatang.length} supplier, {pesananIndukPeriode.length} pesanan)
                  </div>
                  {perSupplierBarangDatang.length === 0 ? (
                    <div className="p-6"><EmptyState label="Belum ada pesanan pada periode ini." /></div>
                  ) : (
                    <div className="max-h-[420px] overflow-y-auto">
                      <table className="w-full text-sm">
                        <tbody>
                          {perSupplierBarangDatang.map((grup) => {
                            const isOpen = expandedSupplierBarangDatang.has(grup.supplier);
                            return (
                              <Fragment key={grup.supplier}>
                                <tr
                                  onClick={() => toggleSupplierBarangDatang(grup.supplier)}
                                  className="border-b border-slate-800/60 last:border-0 cursor-pointer hover:bg-slate-800/40"
                                >
                                  <td className="px-4 py-2.5">
                                    <ChevronDown
                                      size={14}
                                      className={`inline-block mr-1.5 -mt-0.5 text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`}
                                    />
                                    <span className="text-slate-200 font-medium">{grup.supplier}</span>
                                  </td>
                                  <td className="px-4 py-2.5 text-slate-400 text-xs whitespace-nowrap">
                                    {grup.totalModel} pesanan
                                    {grup.totalRusak > 0 && (
                                      <span
                                        className="inline-flex items-center gap-1 text-red-400 text-[11px] ml-2 align-middle"
                                        title="Total barang rusak/cacat dari supplier ini"
                                      >
                                        <AlertTriangle size={11} /> {grup.totalRusak.toLocaleString("id-ID")}x rusak
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 text-right text-xs whitespace-nowrap">
                                    <div className="flex justify-between gap-4 text-slate-500">
                                      <span>Pembayaran</span>
                                      <span className="text-slate-300 font-medium">
                                        {grup.totalPembayaran > 0 ? fmtRp(grup.totalPembayaran) : "—"}
                                      </span>
                                    </div>
                                    <div className="flex justify-between gap-4 text-slate-500">
                                      <span>Harga barang</span>
                                      <span className="text-sm text-slate-100 font-semibold">{fmtRp(grup.totalNilai)}</span>
                                    </div>
                                  </td>
                                </tr>
                                {isOpen && (
                                  <tr className="bg-slate-900/40">
                                    <td colSpan={3} className="px-4 pb-3 pt-0">
                                      <div className="overflow-x-auto">
                                      <table className="w-full text-sm">
                                        <thead className="text-slate-500 text-[11px]">
                                          <tr>
                                            <th className="text-left py-1.5 pr-3 font-medium">Tanggal</th>
                                            <th className="text-left py-1.5 pr-3 font-medium">Kode Pesanan</th>
                                            <th className="text-left py-1.5 pr-3 font-medium">Kedatangan Barang</th>
                                            <th className="text-left py-1.5 pr-3 font-medium">Bongkar</th>
                                            <th className="text-left py-1.5 pr-3 font-medium">Status</th>
                                            <th className="text-right py-1.5 font-medium">Nilai</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {[...grup.items]
                                            .sort((a, b) => (b.tanggal_pesan || "").localeCompare(a.tanggal_pesan || ""))
                                            .map((p) => {
                                              const pesananTerbuka = expandedPesananBarangDatang.has(p.id);
                                              const grupModelPesanan = p._grupModel || [];
                                              const totalQtyPesanan = grupModelPesanan.reduce(
                                                (sum, g) => sum + g.models.reduce((s, m) => s + m.jumlah, 0),
                                                0
                                              );
                                              const totalNilaiPesanan = grupModelPesanan.reduce(
                                                (sum, g) => sum + g.models.reduce((s, m) => s + m.jumlah * m.harga, 0),
                                                0
                                              );
                                              // Status = tahap yang SAMA dengan kolom Status di
                                              // halaman Pesanan Barang (tahapPesanan), bukan
                                              // statusPesananMasuk, supaya labelnya selalu sinkron.
                                              const tahap = tahapPesanan(p);
                                              const meta = TAHAP_PESANAN_META[tahap] || TAHAP_PESANAN_META.menunggu;
                                              const kedatangan = statusKonfirmasiDatang(p);
                                              const bongkar = statusBongkar(p);
                                              const rincianBox = rincianBongkarBox(p, pesananMasuk);
                                              const pembayaran = p._pembayaran || 0;
                                              const hargaBarang = p._nilai || 0;
                                              const adaSelisih = pembayaran > 0 && hargaBarang > 0;
                                              const selisih = adaSelisih ? hargaBarang - pembayaran : 0;
                                              // Sama persis dengan halaman Pesanan Barang: harga barang LEBIH BESAR
                                              // dari pembayaran = diskon (persen dari harga barang); kalau lebih
                                              // kecil = "Kurang dari pembayaran" (persen dari pembayaran).
                                              const diskon = adaSelisih && selisih > 0 ? { rp: selisih, persen: (selisih / hargaBarang) * 100 } : null;
                                              const persenKurang = adaSelisih && selisih < 0 ? (Math.abs(selisih) / pembayaran) * 100 : 0;
                                              return (
                                                <Fragment key={p.id}>
                                                <tr
                                                  onClick={() => togglePesananBarangDatang(p.id)}
                                                  className="border-b border-slate-800/40 last:border-0 align-top cursor-pointer hover:bg-slate-800/30"
                                                >
                                                  <td className="py-2 pr-3 text-slate-400 text-xs whitespace-nowrap">
                                                    <ChevronDown
                                                      size={12}
                                                      className={`inline-block mr-1 -mt-0.5 text-slate-500 transition-transform ${pesananTerbuka ? "rotate-180" : ""}`}
                                                    />
                                                    {p.tanggal_pesan}
                                                  </td>
                                                  <td className="py-2 pr-3 font-mono text-xs text-amber-400 whitespace-nowrap">
                                                    {p.kode_pesanan || "—"}
                                                    {p._rusak > 0 && (
                                                      <span
                                                        className="inline-flex items-center gap-1 font-sans text-[10px] text-red-400 bg-red-500/10 px-1.5 py-0.5 rounded-full ml-1.5"
                                                        title="Jumlah barang rusak/cacat pada pesanan ini"
                                                      >
                                                        <AlertTriangle size={10} /> {p._rusak}x rusak
                                                      </span>
                                                    )}
                                                    {p._jumlahBox > 1 && (
                                                      <span
                                                        className="ml-1.5 font-sans text-[10px] text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded-full"
                                                        title="Pesanan ini datang lewat beberapa box/invoice terpisah"
                                                      >
                                                        {p._jumlahBox} box
                                                      </span>
                                                    )}
                                                  </td>
                                                  <td className="py-2 pr-3 whitespace-nowrap">
                                                    {kedatangan ? (
                                                      <Badge color={KONFIRMASI_DATANG_META[kedatangan].color}>
                                                        {KONFIRMASI_DATANG_META[kedatangan].label}
                                                      </Badge>
                                                    ) : (
                                                      <span className="text-slate-700">—</span>
                                                    )}
                                                  </td>
                                                  <td className="py-2 pr-3 whitespace-nowrap">
                                                    {rincianBox ? (
                                                      <span
                                                        title="Jumlah box yang sudah dibongkar dari total box fisik pesanan ini"
                                                        className={
                                                          rincianBox.selesai >= rincianBox.total
                                                            ? "text-emerald-400 font-semibold text-xs"
                                                            : rincianBox.selesai > 0
                                                            ? "text-amber-400 font-semibold text-xs"
                                                            : "text-slate-500 font-semibold text-xs"
                                                        }
                                                      >
                                                        {rincianBox.selesai}/{rincianBox.total} box
                                                      </span>
                                                    ) : bongkar ? (
                                                      <Badge color={BONGKAR_META[bongkar].color}>{BONGKAR_META[bongkar].label}</Badge>
                                                    ) : (
                                                      <span className="text-slate-700">—</span>
                                                    )}
                                                  </td>
                                                  <td className="py-2 pr-3">
                                                    <Badge color={meta.color}>{meta.label}</Badge>
                                                  </td>
                                                  <td className="py-2 text-right text-xs whitespace-nowrap">
                                                    <div className="flex justify-between gap-4 text-slate-500">
                                                      <span>Pembayaran</span>
                                                      <span className="text-slate-300 font-medium">{pembayaran > 0 ? fmtRp(pembayaran) : "—"}</span>
                                                    </div>
                                                    <div className="flex justify-between gap-4 text-slate-500">
                                                      <span>Harga barang</span>
                                                      <span className="text-slate-200 font-medium">{hargaBarang > 0 ? fmtRp(hargaBarang) : "—"}</span>
                                                    </div>
                                                    {adaSelisih && (
                                                      <div
                                                        className={`flex justify-between gap-4 font-semibold pt-0.5 mt-0.5 border-t border-slate-800/60 ${
                                                          diskon ? "text-emerald-400" : selisih < 0 ? "text-amber-400" : "text-emerald-400"
                                                        }`}
                                                      >
                                                        <span>{diskon ? "Diskon dari harga barang" : selisih < 0 ? "Kurang dari pembayaran" : "Sesuai"}</span>
                                                        <span>
                                                          {diskon
                                                            ? `${fmtRp(diskon.rp)} (${diskon.persen.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%)`
                                                            : selisih < 0
                                                            ? `${fmtRp(Math.abs(selisih))} (${persenKurang.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%)`
                                                            : fmtRp(0)}
                                                        </span>
                                                      </div>
                                                    )}
                                                  </td>
                                                </tr>
                                                {pesananTerbuka && (
                                                  <tr className="bg-slate-950/40">
                                                    <td colSpan={6} className="px-3 pb-3 pt-1">
                                                      {grupModelPesanan.length === 0 ? (
                                                        <div className="text-[11px] text-slate-500 py-2">Belum ada rincian model pada pesanan ini.</div>
                                                      ) : (
                                                        <div className="overflow-x-auto">
                                                          <table className="w-full text-xs">
                                                            <thead className="text-slate-500 text-[11px]">
                                                              <tr>
                                                                <th className="text-left py-1 pr-3 font-medium">Model</th>
                                                                <th className="text-right py-1 pr-3 font-medium">Qty</th>
                                                                <th className="text-right py-1 pr-3 font-medium">Harga</th>
                                                                <th className="text-right py-1 pr-3 font-medium">Subtotal</th>
                                                                <th className="text-left py-1 font-medium">Datang</th>
                                                              </tr>
                                                            </thead>
                                                            <tbody>
                                                              {grupModelPesanan.map((g) => (
                                                                <Fragment key={g.key}>
                                                                  {grupModelPesanan.length > 1 && (
                                                                    <tr>
                                                                      <td colSpan={5} className="pt-2 pb-1 text-[11px] font-semibold text-sky-400">
                                                                        {g.label}
                                                                      </td>
                                                                    </tr>
                                                                  )}
                                                                  {g.models.map((m, idx) => (
                                                                    <tr key={`${g.key}-${idx}`} className="border-b border-slate-800/40 last:border-0">
                                                                      <td className="py-1.5 pr-3 text-slate-200 font-mono">{m.nama}</td>
                                                                      <td className="py-1.5 pr-3 text-right text-slate-300">{m.jumlah.toLocaleString("id-ID")}
                                                                        {m.rusak > 0 && (
                                                                          <span className="inline-flex items-center gap-0.5 text-red-400 text-[11px] ml-1.5" title="Qty rusak">
                                                                            <AlertTriangle size={10} /> {m.rusak}x
                                                                          </span>
                                                                        )}
                                                                      </td>
                                                                      <td className="py-1.5 pr-3 text-right text-slate-400">{m.harga > 0 ? fmtRp(m.harga) : "—"}</td>
                                                                      <td className="py-1.5 pr-3 text-right text-slate-200">
                                                                        {m.harga > 0 ? fmtRp(m.jumlah * m.harga) : "—"}
                                                                      </td>
                                                                      <td className="py-1.5">
                                                                        {m.datang ? (
                                                                          <Badge color="emerald">Sudah</Badge>
                                                                        ) : (
                                                                          <Badge color="amber">Belum</Badge>
                                                                        )}
                                                                      </td>
                                                                    </tr>
                                                                  ))}
                                                                </Fragment>
                                                              ))}
                                                              <tr className="border-t border-slate-700 font-semibold">
                                                                <td className="py-1.5 pr-3 text-slate-400">Total</td>
                                                                <td className="py-1.5 pr-3 text-right text-slate-200">{totalQtyPesanan.toLocaleString("id-ID")}</td>
                                                                <td />
                                                                <td className="py-1.5 pr-3 text-right text-slate-100">
                                                                  {totalNilaiPesanan > 0 ? fmtRp(totalNilaiPesanan) : "—"}
                                                                </td>
                                                                <td />
                                                              </tr>
                                                            </tbody>
                                                          </table>
                                                        </div>
                                                      )}
                                                    </td>
                                                  </tr>
                                                )}
                                                </Fragment>
                                              );
                                            })}
                                        </tbody>
                                      </table>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {subTabDatang === "restok" && (
                <div className="mb-4 rounded-xl border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">
                    Total Model Lama — Model yang Supplier-nya Sudah Punya SKU Kita
                  </div>
                  {rincianModelLama.length === 0 ? (
                    <EmptyState label="Belum ada model lama yang datang." />
                  ) : (
                    <>
                      <table className="w-full text-sm">
                        <thead className="bg-slate-900/70 text-slate-400 text-xs">
                          <tr>
                            <th className="text-left px-4 py-2.5 font-medium">SKU</th>
                            <th className="text-left px-4 py-2.5 font-medium">Model</th>
                            <th className="text-left px-4 py-2.5 font-medium">Supplier</th>
                            <th className="text-right px-4 py-2.5 font-medium">Total Qty</th>
                            <th className="text-right px-4 py-2.5 font-medium">Kali Datang</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rincianModelLama
                            .slice(
                              (halamanModelLama - 1) * BARIS_PER_HALAMAN_BARANG_DATANG,
                              halamanModelLama * BARIS_PER_HALAMAN_BARANG_DATANG
                            )
                            .map((r) => (
                              <tr key={r.key} className="border-t border-slate-800/70">
                                <td className="px-4 py-2.5 font-mono text-slate-100">{r.sku}</td>
                                <td className="px-4 py-2.5 text-slate-300">{r.nama}</td>
                                <td className="px-4 py-2.5 text-slate-300">{r.supplier}</td>
                                <td className="px-4 py-2.5 text-right font-semibold">{r.jumlah}</td>
                                <td className="px-4 py-2.5 text-right text-slate-400">{r.kaliDatang}x</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                      {rincianModelLama.length > BARIS_PER_HALAMAN_BARANG_DATANG && (
                        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-800/70 text-xs text-slate-400">
                          <span>
                            Halaman {halamanModelLama} dari{" "}
                            {Math.ceil(rincianModelLama.length / BARIS_PER_HALAMAN_BARANG_DATANG)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setHalamanModelLama((h) => Math.max(1, h - 1))}
                              disabled={halamanModelLama <= 1}
                              className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                            >
                              Sebelumnya
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setHalamanModelLama((h) =>
                                  Math.min(Math.ceil(rincianModelLama.length / BARIS_PER_HALAMAN_BARANG_DATANG), h + 1)
                                )
                              }
                              disabled={halamanModelLama >= Math.ceil(rincianModelLama.length / BARIS_PER_HALAMAN_BARANG_DATANG)}
                              className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                            >
                              Berikutnya
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {subTabDatang === "model-baru" && (
                <div className="mb-4 rounded-xl border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">
                    Total Model Baru — Model yang Belum Punya SKU Kita
                  </div>
                  {rincianModelBaruDatang.length === 0 ? (
                    <EmptyState label="Belum ada model baru yang datang." />
                  ) : (
                    <>
                      <table className="w-full text-sm">
                        <thead className="bg-slate-900/70 text-slate-400 text-xs">
                          <tr>
                            <th className="text-left px-4 py-2.5 font-medium">Model</th>
                            <th className="text-left px-4 py-2.5 font-medium">Supplier</th>
                            <th className="text-right px-4 py-2.5 font-medium">Total Qty</th>
                            <th className="text-right px-4 py-2.5 font-medium">Kali Datang</th>
                            <th className="text-left px-4 py-2.5 font-medium">Status SKU</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rincianModelBaruDatang
                            .slice(
                              (halamanModelBaru - 1) * BARIS_PER_HALAMAN_BARANG_DATANG,
                              halamanModelBaru * BARIS_PER_HALAMAN_BARANG_DATANG
                            )
                            .map((r) => (
                              <tr key={r.key} className="border-t border-slate-800/70">
                                <td className="px-4 py-2.5 text-slate-300">{r.nama}</td>
                                <td className="px-4 py-2.5 text-slate-300">{r.supplier}</td>
                                <td className="px-4 py-2.5 text-right font-semibold">{r.jumlah}</td>
                                <td className="px-4 py-2.5 text-right text-slate-400">{r.kaliDatang}x</td>
                                <td className="px-4 py-2.5">
                                  {r.sku ? (
                                    <Badge color="emerald">SKU dibuat: {r.sku}</Badge>
                                  ) : (
                                    <Badge color="amber">Belum dibuat SKU</Badge>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                      {rincianModelBaruDatang.length > BARIS_PER_HALAMAN_BARANG_DATANG && (
                        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-800/70 text-xs text-slate-400">
                          <span>
                            Halaman {halamanModelBaru} dari{" "}
                            {Math.ceil(rincianModelBaruDatang.length / BARIS_PER_HALAMAN_BARANG_DATANG)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setHalamanModelBaru((h) => Math.max(1, h - 1))}
                              disabled={halamanModelBaru <= 1}
                              className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                            >
                              Sebelumnya
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setHalamanModelBaru((h) =>
                                  Math.min(Math.ceil(rincianModelBaruDatang.length / BARIS_PER_HALAMAN_BARANG_DATANG), h + 1)
                                )
                              }
                              disabled={halamanModelBaru >= Math.ceil(rincianModelBaruDatang.length / BARIS_PER_HALAMAN_BARANG_DATANG)}
                              className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                            >
                              Berikutnya
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="text-sm font-semibold">Tahapan Barang — rincian dari Alur Barang</div>
                <button
                  onClick={() => onNavigate && onNavigate("data-barang")}
                  className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
                >
                  Buka Halaman <ArrowRight size={12} />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 p-4">
                {TAHAP_ALUR.map((s) => {
                  const meta = STAGE_META[s];
                  const c = COLOR[meta.color];
                  const Icon = meta.icon;
                  const aktif = stageTerbuka === s;
                  return (
                    <button
                      key={s}
                      onClick={() => setStageTerbuka((v) => (v === s ? null : s))}
                      className={`rounded-xl border p-3 text-left ${c.bg} hover:brightness-110 transition ${
                        aktif ? "border-amber-500/70" : "border-slate-800"
                      }`}
                    >
                      <Icon size={16} className={c.text} />
                      <div className="text-xl font-bold mt-2">{byStage(s).length}</div>
                      <div className="text-[11px] text-slate-400">{meta.label}</div>
                    </button>
                  );
                })}
              </div>

              {stageTerbuka && (
                <div className="border-t border-slate-800">
                  <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-xs font-semibold text-slate-300">
                      {STAGE_META[stageTerbuka]?.label} — {byStage(stageTerbuka).length} barang
                    </div>
                    <button
                      onClick={() => onNavigate && onNavigate("data-barang")}
                      className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
                    >
                      Buka Halaman Lengkap <ArrowRight size={12} />
                    </button>
                  </div>
                  {byStage(stageTerbuka).length === 0 ? (
                    <EmptyState label="Belum ada barang di tahap ini." />
                  ) : (
                    <div className="divide-y divide-slate-800/70 max-h-96 overflow-y-auto">
                      {byStage(stageTerbuka).map((i) => (
                        <button
                          key={i.id}
                          onClick={() => setModal && setModal({ type: "detail-item", item: i })}
                          className="w-full text-left px-4 py-3 hover:bg-slate-900/70 transition flex items-center gap-3"
                        >
                          {i.foto_url ? (
                            <img
                              src={i.foto_url}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="w-8 h-8 object-cover rounded-md border border-slate-800 shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-md border border-dashed border-slate-800 flex items-center justify-center text-slate-700 shrink-0">
                              <Boxes size={12} />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="font-mono text-xs font-semibold text-slate-100 truncate">
                              {i.sku || i.barcode_supplier || "—"}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {i.jumlah || 0}x{i.tanggal ? ` · ${i.tanggal}` : ""}
                              {i.gudang ? ` · ${i.gudang}` : ""}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Jumlah nominal marketplace_transaksi/keuangan_transaksi bertipe tertentu
// yang tanggalnya jatuh di rentang [dari, sampai] (format "YYYY-MM-DD",
// inklusif) — dipakai untuk menghitung omset channel Marketplace & Toko
// Offline, pola sama seperti ringkasanGrosir() di lib/api.js.
function jumlahDalamRentang(list, dari, sampai, predikat) {
  return (list || []).reduce((a, t) => {
    if (predikat && !predikat(t)) return a;
    if (dari && t.tanggal < dari) return a;
    if (sampai && t.tanggal > sampai) return a;
    return a + (Number(t.jumlah) || 0);
  }, 0);
}

// Ringkasan omset & jumlah entri Toko Offline (dari keuangan_transaksi yang
// ditandai isEntriTokoOffline — lihat pages/TokoOffline.jsx), untuk rentang
// [dari, sampai] tertentu — pola sama seperti ringkasanGrosir() di lib/api.js
// supaya kartu "Laporan Toko Offline" bisa dibaca sejajar dengan "Laporan
// Grosir" (sama-sama omset + jumlah pesanan/entri).
// Kasir ikut menulis baris Keuangan "Toko Offline · … — Kasir Shift N · nama". Omzetnya sudah dihitung dari
// data kasir, jadi baris itu dilewati di sini supaya tidak dobel. Yang tersisa hanya input manual.
function isInputManualOffline(t) {
  return isEntriTokoOffline(t) && !/—\s*Kasir\b/.test(t.keterangan);
}

function ringkasanTokoOffline(keuanganTransaksi, dari, sampai) {
  const list = (keuanganTransaksi || []).filter((t) => {
    if (!isInputManualOffline(t)) return false;
    if (dari && t.tanggal < dari) return false;
    if (sampai && t.tanggal > sampai) return false;
    return true;
  });
  const omset = list.reduce((a, t) => a + (Number(t.jumlah) || 0), 0);
  return { omset, jumlahEntri: list.length };
}

// Asal angka omzet toko offline: kasir (eceran) dan input harian manual. Grosir ada di Laporan Grosir.
function RincianSumber({ rinci }) {
  if (!rinci) return null;
  return (
    <div className="mt-2 pt-2 border-t border-slate-800 space-y-0.5 text-[11px]">
      {[
        ["Kasir", rinci.kasir, rinci.trxKasir],
        ["Input manual", rinci.manual, null],
      ].map(([label, nilai, trx]) => (
        <div key={label} className="flex justify-between gap-2">
          <span className="text-slate-500">
            {label}
            {trx != null ? ` · ${trx} trx` : ""}
          </span>
          <span className="text-slate-300">{fmtRp(nilai)}</span>
        </div>
      ))}
    </div>
  );
}

// Kartu ringkas "Hari Ini / Periode / Tahun" yang dipakai berulang di dalam
// kartu Store Selma (Laporan Grosir & Laporan Toko Offline) — satu komponen
// kecil supaya kedua laporan itu selalu tampil sejajar & konsisten.
function MiniLaporanPeriode({ hariIniStr, periodeLabel, tahunTerpilih, harian, bulanan, tahunan, satuanLabel = "pesanan" }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-800 border border-slate-800 rounded-lg overflow-hidden">
      <div className="p-3">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
          <Clock size={11} /> Hari Ini ({hariIniStr.slice(8, 10)}/{hariIniStr.slice(5, 7)})
        </div>
        <div className="text-base font-bold text-amber-400">{fmtRp(harian.omset)}</div>
        {satuanLabel && (
          <div className="text-[11px] text-slate-500 mt-0.5">{harian.jumlahPesanan ?? harian.jumlahEntri} {satuanLabel}</div>
        )}
        <RincianSumber rinci={harian.rinci} />
      </div>
      <div className="p-3">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
          <CalendarRange size={11} /> {periodeLabel}
        </div>
        <div className="text-base font-bold text-amber-400">{fmtRp(bulanan.omset)}</div>
        {satuanLabel && (
          <div className="text-[11px] text-slate-500 mt-0.5">{bulanan.jumlahPesanan ?? bulanan.jumlahEntri} {satuanLabel}</div>
        )}
        <RincianSumber rinci={bulanan.rinci} />
      </div>
      <div className="p-3">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
          <BarChart3 size={11} /> Tahun {tahunTerpilih}
        </div>
        <div className="text-base font-bold text-amber-400">{fmtRp(tahunan.omset)}</div>
        {satuanLabel && (
          <div className="text-[11px] text-slate-500 mt-0.5">{tahunan.jumlahPesanan ?? tahunan.jumlahEntri} {satuanLabel}</div>
        )}
        <RincianSumber rinci={tahunan.rinci} />
      </div>
    </div>
  );
}

// Laporan Pesanan Web (web jualan publik, tabel pesanan_web). Omzet = nilai barang (ongkir tidak ikut) dari
// pesanan yang sudah Dikonfirmasi / Dikirim / Selesai. "Menunggu konfirmasi" dan Batal tidak dihitung.
const STATUS_WEB = { baru: "Menunggu konfirmasi", dikonfirmasi: "Dikonfirmasi", dikirim: "Dikirim", selesai: "Selesai", batal: "Batal" };
const BAYAR_WEB = { belum: "Belum bayar", menunggu_cek: "Bukti perlu dicek", lunas: "Lunas" };

function LaporanPesananWeb({ periodeDari, periodeSampai, periodeLabel, tahunTerpilih, hariIniStr, onNavigate }) {
  const [data, setData] = useState(null);
  const [galat, setGalat] = useState("");
  const ent = entitasBacaSaatIni();
  const awalTahun = `${tahunTerpilih}-01-01`;
  const sejak = periodeDari && periodeDari < awalTahun ? periodeDari : awalTahun;

  useEffect(() => {
    let batal = false;
    setData(null);
    setGalat("");
    (async () => {
      const semua = [];
      const filter = `${ent ? `&entitas=eq.${encodeURIComponent(ent)}` : ""}&dibuat=gte.${encodeURIComponent(`${sejak}T00:00:00+07:00`)}`;
      for (let offset = 0; ; offset += 1000) {
        const rows = await panggilPesananWeb(`pesanan_web?select=id,nomor,nama,dibuat,status,bayar,total${filter}&order=dibuat.desc&limit=1000&offset=${offset}`);
        semua.push(...rows);
        if (rows.length < 1000) break;
      }
      if (!batal) setData(semua.map((p) => ({ ...p, tanggal: tanggalWib(p.dibuat) })));
    })().catch((e) => !batal && setGalat(e.message));
    return () => {
      batal = true;
    };
  }, [ent, sejak]);

  const ringkas = (dari, sampai) => {
    const list = (data || []).filter(
      (p) => ["dikonfirmasi", "dikirim", "selesai"].includes(p.status) && (!dari || p.tanggal >= dari) && (!sampai || p.tanggal <= sampai)
    );
    return { omset: list.reduce((a, p) => a + (Number(p.total) || 0), 0), jumlahPesanan: list.length };
  };
  const menunggu = (data || []).filter((p) => p.status === "baru").length;

  return (
    <div className="rounded-xl border border-slate-800 overflow-hidden mb-8">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold flex items-center gap-2">
          <ShoppingBag size={14} className="text-amber-400" /> Laporan Pesanan Web
        </div>
        <button
          onClick={() => onNavigate && onNavigate("pesanan-web", "pesanan")}
          className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
        >
          Buka Pesanan Web <ArrowRight size={11} />
        </button>
      </div>
      {galat ? (
        <div className="p-4 text-xs text-red-300">{galat}</div>
      ) : !data ? (
        <div className="p-4 text-xs text-slate-500">Memuat…</div>
      ) : (
        <>
          <div className="p-4">
            <MiniLaporanPeriode
              hariIniStr={hariIniStr}
              periodeLabel={periodeLabel}
              tahunTerpilih={tahunTerpilih}
              harian={ringkas(hariIniStr, hariIniStr)}
              bulanan={ringkas(periodeDari, periodeSampai)}
              tahunan={ringkas(awalTahun, `${tahunTerpilih}-12-31`)}
            />
            <div className="mt-3 text-[11px] text-slate-500">
              Nilai barang tanpa ongkir, dari pesanan yang sudah dikonfirmasi, dikirim, atau selesai.
              {menunggu > 0 && <span className="text-amber-400"> {menunggu} pesanan menunggu konfirmasi.</span>}
            </div>
          </div>
          {data.length === 0 ? (
            <div className="p-6 border-t border-slate-800">
              <EmptyState label="Belum ada pesanan web." />
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-800">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
                    {["Tanggal", "Nomor", "Pembeli", "Status", "Pembayaran"].map((h) => (
                      <th key={h} className="px-4 py-2.5 font-medium">{h}</th>
                    ))}
                    <th className="px-4 py-2.5 font-medium text-right">Nilai Barang</th>
                  </tr>
                </thead>
                <tbody>
                  {data.slice(0, 10).map((p) => (
                    <tr key={p.id} className="border-b border-slate-800/60 last:border-0">
                      <td className="px-4 py-2.5 whitespace-nowrap">{formatTanggalID(p.tanggal)}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{p.nomor}</td>
                      <td className="px-4 py-2.5">{p.nama}</td>
                      <td className="px-4 py-2.5 text-slate-400">{STATUS_WEB[p.status] || p.status}</td>
                      <td className="px-4 py-2.5 text-slate-400">{BAYAR_WEB[p.bayar] || p.bayar}</td>
                      <td className="px-4 py-2.5 text-right font-medium text-amber-400">{fmtRp(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Uraikan lagi jenis (Cash/Cashless) dari keterangan entri Toko Offline —
// re-export pola yang sama seperti uraiKeterangan() di pages/TokoOffline.jsx,
// dipakai buat pecah Cash vs Cashless per hari di Riwayat Harian bawah ini.
const PENANDA_TOKO_OFFLINE = "Toko Offline ·";
function jenisEntriTokoOffline(keterangan) {
  const sisa = (keterangan || "").slice(PENANDA_TOKO_OFFLINE.length).trim();
  return sisa.split(" — ")[0]?.trim() || "";
}

// Riwayat Harian Toko Offline — rekap per tanggal (Cash, Cashless, Total),
// dipakai di kartu "Laporan Toko Offline" pada Dashboard Penjualan supaya
// sejajar dengan "Pesanan Grosir Hari Ini" di tab Grosir. Detail per baris
// transaksi tetap di halaman Toko Offline (tombol "Buka Toko Offline").
// "Cashless" mencakup entri lama yang masih berlabel "Transfer" (sebelum
// rename dari Transfer ke Cashless) — dihitung sebagai "bukan Cash", sama
// seperti jumlahByJenis() di pages/TokoOffline.jsx, supaya data lama & baru
// tetap terjumlah sejajar.
function riwayatHarianTokoOffline(keuanganTransaksi, limit = 10) {
  const map = new Map();
  (keuanganTransaksi || []).filter(isInputManualOffline).forEach((t) => {
    const row = map.get(t.tanggal) || { tanggal: t.tanggal, cash: 0, cashless: 0, jumlahEntri: 0 };
    const jenis = jenisEntriTokoOffline(t.keterangan);
    if (jenis === "Cash") row.cash += Number(t.jumlah) || 0;
    else row.cashless += Number(t.jumlah) || 0;
    row.jumlahEntri += 1;
    map.set(t.tanggal, row);
  });
  return Array.from(map.values())
    .sort((a, b) => (a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : 0))
    .slice(0, limit);
}

// Daftar transaksi mentah satu toko marketplace (platform+kode), opsional
// difilter tipe & rentang tanggal — dipakai buat panel "rincian" saat salah
// satu dari 4 kartu (Saldo/Pemasukan/Iklan/Dicairkan) di kartu Marketplace
// diklik. Tanpa tipe & rentang = riwayat lengkap toko itu (dipakai buat
// rincian Saldo, karena saldo itu akumulasi dari awal, bukan per periode).
function daftarEntriMarketplaceToko(marketplaceTransaksi, platform, tokoKode, tipe, dari, sampai) {
  return (marketplaceTransaksi || [])
    .filter((t) => {
      if (t.platform !== platform) return false;
      if ((t.toko || null) !== (tokoKode || null)) return false;
      if (tipe && t.tipe !== tipe) return false;
      if (dari && t.tanggal < dari) return false;
      if (sampai && t.tanggal > sampai) return false;
      return true;
    })
    .sort((a, b) => (a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : (b.created_at || "").localeCompare(a.created_at || "")));
}

// Total satu tipe transaksi ("pemasukan" / "iklan" / "pencairan") untuk satu
// toko marketplace (platform+kode) dalam rentang [dari, sampai] — dipakai
// buat rincian Pemasukan/Iklan/Dicairkan di kartu Marketplace, pola sama
// seperti jumlahByTipe() di Penjualanmarketplace.jsx (DetailToko).
function jumlahMarketplaceByTipe(marketplaceTransaksi, platform, tokoKode, tipe, dari, sampai) {
  return (marketplaceTransaksi || []).reduce((a, t) => {
    if (t.platform !== platform) return a;
    if ((t.toko || null) !== (tokoKode || null)) return a;
    if (t.tipe !== tipe) return a;
    if (dari && t.tanggal < dari) return a;
    if (sampai && t.tanggal > sampai) return a;
    return a + (Number(t.jumlah) || 0);
  }, 0);
}

// Panel rincian transaksi saat salah satu dari 4 kartu (Saldo/Pemasukan/
// Iklan/Dicairkan) di kartu Marketplace diklik — tabel Tanggal/Keterangan/
// Jumlah, sumbernya SAMA PERSIS dengan tabel Riwayat di DetailToko
// (Penjualanmarketplace.jsx). "Saldo" tidak difilter tanggal (akumulasi dari
// awal), yang lain (Pemasukan/Iklan/Dicairkan) ikut filter periode Dashboard.
function RincianMarketplaceToko({ platformAktif, rincianAktif, marketplaceTransaksi, periodeDari, periodeSampai, periodeLabel }) {
  const KONFIG = {
    saldo: { title: "Rincian Saldo (semua transaksi)", tipe: null, dari: null, sampai: null },
    pemasukan: { title: `Rincian Pemasukan ${periodeLabel}`, tipe: "pemasukan", dari: periodeDari, sampai: periodeSampai },
    iklan: { title: `Rincian Iklan ${periodeLabel}`, tipe: "iklan", dari: periodeDari, sampai: periodeSampai },
    dicairkan: { title: `Rincian Dicairkan ${periodeLabel}`, tipe: "pencairan", dari: periodeDari, sampai: periodeSampai },
  }[rincianAktif];

  const list = daftarEntriMarketplaceToko(
    marketplaceTransaksi, platformAktif.platform, platformAktif.kode, KONFIG.tipe, KONFIG.dari, KONFIG.sampai
  );

  return (
    <div className="rounded-lg border border-slate-800 overflow-hidden mt-3">
      <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-semibold text-slate-300">{KONFIG.title}</div>
      {list.length === 0 ? (
        <div className="p-5">
          <EmptyState label="Belum ada transaksi." />
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800">
              <th className="px-4 py-2 font-medium">Tanggal</th>
              <th className="px-4 py-2 font-medium">Tipe</th>
              <th className="px-4 py-2 font-medium">Keterangan</th>
              <th className="px-4 py-2 font-medium text-right">Jumlah</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 15).map((t) => (
              <tr key={t.id} className="border-b border-slate-800/60 last:border-0">
                <td className="px-4 py-2 whitespace-nowrap">{formatTanggalID(t.tanggal)}</td>
                <td className="px-4 py-2">
                  <Badge color={TIPE_BADGE_MARKETPLACE[t.tipe] || "slate"}>{TIPE_LABEL_MARKETPLACE[t.tipe] || t.tipe}</Badge>
                </td>
                <td className="px-4 py-2 text-slate-400">{t.keterangan || "—"}</td>
                <td className={`px-4 py-2 text-right font-medium ${t.tipe === "pemasukan" ? "text-emerald-400" : "text-slate-300"}`}>
                  {t.tipe === "pemasukan" ? "+" : "-"}{fmtRp(t.jumlah)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.length > 15 && (
        <div className="px-4 py-2 text-[11px] text-slate-500 border-t border-slate-800">
          Menampilkan 15 dari {list.length} transaksi — lihat semua di halaman Penjualan Marketplace.
        </div>
      )}
    </div>
  );
}
const TIPE_LABEL_MARKETPLACE = { pemasukan: "Pemasukan", iklan: "Iklan", pencairan: "Pencairan" };
const TIPE_BADGE_MARKETPLACE = { pemasukan: "emerald", iklan: "amber", pencairan: "sky" };

// Set baru dengan `id` dibuka/ditutup — dipakai state "pelanggan yang lagi
// terbuka rincian pesanannya" di tabel Data Pelanggan.
function toggleSet(prev, id) {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

// Satu baris tabel "Data Pelanggan" yang bisa diklik: buka/tutup rincian
// semua pesanan pelanggan itu; klik salah satu pesanan membuka modal detail
// pesanan (sama dengan di Semua Pesanan). `d.pesanan` = daftar pesanannya.
function BarisPelangganRinci({ d, terbuka, onToggle, setModal }) {
  return (
    <Fragment>
      <tr
        onClick={onToggle}
        className="border-b border-slate-800/60 last:border-0 cursor-pointer hover:bg-slate-800/40"
      >
        <td className="px-4 py-2.5 text-slate-300">
          <ChevronDown
            size={14}
            className={`inline-block mr-1.5 -mt-0.5 text-slate-500 transition-transform ${terbuka ? "rotate-180" : ""}`}
          />
          {d.nama}
        </td>
        <td className="px-4 py-2.5 text-right text-slate-400">{d.jumlahPesanan}</td>
        <td className="px-4 py-2.5 text-right text-slate-300">{fmtRp(d.omset)}</td>
        <td className={`px-4 py-2.5 text-right ${d.sisaHutang > 0 ? "text-amber-400" : "text-slate-500"}`}>{fmtRp(d.sisaHutang)}</td>
      </tr>
      {terbuka && (
        <tr className="bg-slate-900/40 border-b border-slate-800/60 last:border-0">
          <td colSpan={4} className="px-4 pb-3 pt-1">
            <table className="w-full text-sm">
              <tbody>
                {[...d.pesanan]
                  .sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""))
                  .map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => setModal && setModal({ type: "grosir-detail-pesanan", item: p })}
                      className="border-b border-slate-800/40 last:border-0 cursor-pointer hover:bg-slate-800/50"
                      title="Klik untuk lihat rincian item"
                    >
                      <td className="py-2 pr-3 text-slate-400 text-xs whitespace-nowrap">{formatTanggalID(p.tanggal)}</td>
                      <td className="py-2 pr-3 font-mono text-xs text-amber-400 whitespace-nowrap">{p.nomor_pesanan}</td>
                      <td className="py-2 pr-3">
                        <Badge color={p.status_bayar === "Lunas" ? "emerald" : p.status_bayar === "Sebagian" ? "sky" : "amber"}>
                          {p.status_bayar}
                        </Badge>
                      </td>
                      <td className="py-2 text-right font-medium text-slate-300">{fmtRp(p.total)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function DashboardPenjualan({ namaStore = "Store Selma", pesananGrosir, pembayaranGrosir, depositGrosir, pelangganGrosir, keuanganTransaksi, marketplaceTransaksi, master, onNavigate, setModal, tahun, periodeDari, periodeSampai, periodeLabel }) {
  // Cuma pesanan Grosir asli — Reseller Toko/Cekout belum ditampilkan di
  // kartu Dashboard Penjualan ini (kartu "Reseller" masih "Segera Hadir"),
  // riwayat & angkanya sendiri tetap ada di menu Reseller.
  const pesananGrosir_ = (pesananGrosir || []).filter(
    (p) => !p.jenis_transaksi || p.jenis_transaksi === "grosir"
  );

  const pesananAktif = pesananGrosir_.filter((p) => p.status !== "Batal");

  // Channel yang lagi "dibuka" panelnya di bawah kartu toggle (pola sama
  // seperti tabAlur/showDataBarang di DashboardGudang) — null = semua
  // tertutup, cuma satu channel yang bisa terbuka dalam satu waktu.
  const [channelAktif, setChannelAktif] = useState(null);
  // Halaman aktif untuk tabel "Belum Bayar / Hutang" & "Riwayat Pesanan" di
  // panel Reseller Toko — pola sama seperti halamanBarangDatang dkk di
  // DashboardGudang, 5 baris per halaman.
  // Pelanggan yang barisnya lagi dibuka (rincian pesanan) di tabel Data Pelanggan Grosir.
  const [pelangganTerbukaGrosir, setPelangganTerbukaGrosir] = useState(() => new Set());
  // Pelanggan Reseller Toko yang barisnya lagi dibuka (rincian pesanan).
  const [pelangganTerbukaReseller, setPelangganTerbukaReseller] = useState(() => new Set());
  const [halamanBelumLunasCekout, setHalamanBelumLunasCekout] = useState(1);
  const [halamanDicairkanCekout, setHalamanDicairkanCekout] = useState(1);
  const [halamanRiwayatCekout, setHalamanRiwayatCekout] = useState(1);

  // Tab aktif di dalam kartu "Store Selma" — pola pill-tab sama persis
  // seperti ALUR_TABS di DashboardGudang ("Barang yang di Pesan" dkk):
  // cuma satu laporan yang tampil dalam satu waktu, ganti dengan klik tab.
  const [tabStoreSelma, setTabStoreSelma] = useState("grosir");
  const STORE_SELMA_TABS = [
    { key: "grosir", label: "Laporan Grosir", icon: Store },
    { key: "toko-offline", label: "Laporan Toko Offline", icon: LayoutGrid },
    { key: "pesanan-web", label: "Laporan Pesanan Web", icon: ShoppingBag },
  ];

  // Tab toko yang aktif di kartu Marketplace — pola pill-tab sama persis
  // seperti STORE_SELMA_TABS di atas (nama toko sebagai tab, bukan daftar
  // tombol bertumpuk).
  const [tokoAktifKey, setTokoAktifKey] = useState(null);
  // Platform yang dipilih di dalam satu grup nama toko (kalau nama tokonya
  // sama di beberapa platform) — dipakai buat nentuin laporan mana yang
  // ditampilkan di bawah badge platform.
  const [platformAktifKey, setPlatformAktifKey] = useState(null);
  // Kartu rincian yang lagi dibuka di kartu Marketplace: "saldo" | "pemasukan"
  // | "iklan" | "dicairkan" | null (semua kartu tertutup).
  const [rincianAktif, setRincianAktif] = useState(null);

  // Submenu yang aktif di dalam kartu "Reseller": null | "toko" | "cekout" —
  // keduanya ditampilkan LANGSUNG di sini (tidak pindah halaman, lihat
  // panel masing-masing di bawah).
  const [subReseller, setSubReseller] = useState(null);

  const totalPiutang = pesananAktif.reduce((a, p) => a + sisaHutangPesanan(p, pembayaranGrosir), 0);
  const totalDeposit = depositGrosir.reduce((a, d) => a + (Number(d.jumlah) || 0), 0);

  const namaPelanggan = (id) => pelangganGrosir.find((c) => c.id === id)?.nama || "—";

  // Riwayat Pesanan & Data Pelanggan Grosir — pola sama persis dengan panel
  // Reseller Toko (dataPelangganReseller) di bawah.
  const dataPelangganGrosir = (() => {
    const map = new Map();
    for (const p of pesananAktif) {
      const key = p.pelanggan_id || "-";
      const entri = map.get(key) || { id: key, nama: namaPelanggan(p.pelanggan_id), jumlahPesanan: 0, omset: 0, sisaHutang: 0, pesanan: [] };
      entri.pesanan.push(p);
      entri.jumlahPesanan += 1;
      entri.omset += totalBarangPesanan(p); // omset = barang saja, ongkir tidak ikut
      entri.sisaHutang += sisaHutangPesanan(p, pembayaranGrosir);
      map.set(key, entri);
    }
    return Array.from(map.values()).sort((a, b) => b.sisaHutang - a.sisaHutang);
  })();

  // Laporan cepat harian/bulanan/tahunan (khusus Grosir) — angka lengkapnya
  // (grafik, tabel per bulan/tahun, unduh CSV) ada di menu Grosir > Laporan
  // Grosir; di sini cuma ringkasan sekilas supaya tidak perlu pindah halaman
  // untuk cek omset. "Hari Ini" tetap hari berjalan (status langsung),
  // sedangkan "Bulanan" & "Tahunan" mengikuti filter Bulan & Tahun di atas
  // Dashboard.
  const hariIniStr = hariIniIso();
  const tahunTerpilih = tahun || new Date().getFullYear();
  const awalTahunTerpilih = `${tahunTerpilih}-01-01`;
  const akhirTahunTerpilih = `${tahunTerpilih}-12-31`;
  const laporanHarian = ringkasanGrosir(pesananGrosir_, hariIniStr, hariIniStr);
  const laporanBulanan = ringkasanGrosir(pesananGrosir_, periodeDari, periodeSampai);
  const laporanTahunan = ringkasanGrosir(pesananGrosir_, awalTahunTerpilih, akhirTahunTerpilih);

  // Laporan Toko Offline — sejajar polanya dengan Laporan Grosir di atas
  // (omset + jumlah entri Hari Ini / periode terpilih / Tahun terpilih),
  // dari keuangan_transaksi yang ditandai isEntriTokoOffline (lihat
  // pages/TokoOffline.jsx).
  //
  // Sejak Fase 6 omzet toko offline = input harian manual (baris keuangan "Toko Offline ·", semua tanggal)
  // + omzet bersih KASIR (tabel kasir_transaksi/kasir_item/kasir_pembayaran) mulai hari pertama kasir dipakai.
  // CATATAN: kasir menulis baris Keuangannya sendiri lewat fungsi database; kalau keterangan baris itu juga
  // diawali "Toko Offline ·" maka akan terhitung dobel di sini (lihat isEntriTokoOffline).
  // Data kasir ditarik hanya saat tab "Laporan Toko Offline" dibuka (hemat egress):
  //  - rekapTahun   : omzet per hari setahun (kolom ringan, tanpa barang/pembayaran) -> kartu Bulan & Tahun
  //  - rekapRiwayat : 14 hari terakhir + pembayaran -> kartu Hari Ini & Riwayat Harian (Cash/Cashless)
  //  - rekapBulan   : bulan terpilih + barang -> Barang Terlaris & Per Kasir
  const hariWib = hariIniWib();
  const aktifTO = tabStoreSelma === "toko-offline";
  const sesiKasir = getSession();
  const mulaiKasir = useTanggalMulaiKasir(aktifTO);
  const tanggalMulai = mulaiKasir.tanggal; // null = kasir belum pernah dipakai
  const aktifKasir = aktifTO && mulaiKasir.siap && !!tanggalMulai;
  const rekapTahun = useRekapKasir({ session: sesiKasir, dari: periodeDari && periodeDari < awalTahunTerpilih ? periodeDari : awalTahunTerpilih, sampai: periodeSampai && periodeSampai > akhirTahunTerpilih ? periodeSampai : akhirTahunTerpilih, denganItem: false, denganBayar: false, ringan: true, tanpaGrosir: true }, aktifKasir);
  const rekapRiwayat = useRekapKasir({ session: sesiKasir, dari: tambahHari(hariWib, -13), sampai: hariWib, denganItem: false, denganBayar: true, tanpaGrosir: true }, aktifKasir);
  const rekapBulan = useRekapKasir({ session: sesiKasir, dari: periodeDari, sampai: periodeSampai, denganItem: true, denganBayar: false, tanpaGrosir: true }, aktifKasir);
  const memuatKasir = aktifKasir && (rekapTahun.memuat || rekapRiwayat.memuat || rekapBulan.memuat);
  const errorKasir = rekapTahun.error || rekapRiwayat.error || rekapBulan.error;

  // Omzet toko offline untuk rentang [dari, sampai] = input manual + omzet bersih kasir.
  const ringkasanTO = (rekap, dari, sampai) => {
    const lama = ringkasanTokoOffline(keuanganTransaksi, dari, sampai);
    const dariKasir = tanggalMulai && dari < tanggalMulai ? tanggalMulai : dari;
    const hari = tanggalMulai && dariKasir <= sampai ? (rekap.data?.harian || []).filter((h) => h.tanggal >= dariKasir && h.tanggal <= sampai) : [];
    const jumlah = (kunci) => hari.reduce((a, h) => a + (h[kunci] || 0), 0);
    return {
      omset: lama.omset + jumlah("bersih"),
      jumlahEntri: jumlah("jumlah"),
      rinci: {
        kasir: jumlah("bersih"),
        trxKasir: jumlah("jumlah"),
        manual: lama.omset,
      },
    };
  };
  const laporanTokoOfflineHarian = ringkasanTO(rekapRiwayat, hariWib, hariWib);
  const laporanTokoOfflineBulanan = ringkasanTO(rekapTahun, periodeDari, periodeSampai);
  const laporanTokoOfflineTahunan = ringkasanTO(rekapTahun, awalTahunTerpilih, akhirTahunTerpilih);

  // Riwayat harian: input manual + kasir digabung per tanggal (kalau satu hari ada keduanya, dijumlahkan).
  const riwayatHarianTO = (() => {
    const peta = new Map();
    const ambil = (tanggal) => {
      if (!peta.has(tanggal)) peta.set(tanggal, { tanggal, cash: 0, cashless: 0, retur: 0, total: 0, jumlahTrx: null, kasir: 0, manual: 0 });
      return peta.get(tanggal);
    };
    for (const r of riwayatHarianTokoOffline(keuanganTransaksi, 400)) {
      const x = ambil(r.tanggal);
      x.cash += r.cash;
      x.cashless += r.cashless;
      x.total += r.cash + r.cashless;
      x.manual += r.cash + r.cashless;
    }
    for (const h of rekapRiwayat.data?.harian || []) {
      if (!tanggalMulai || h.tanggal < tanggalMulai) continue;
      const x = ambil(h.tanggal);
      x.cash += h.cash;
      x.cashless += h.cashless;
      x.retur += h.retur;
      x.total += h.bersih;
      x.kasir += h.bersih;
      x.jumlahTrx = h.jumlah;
    }
    return [...peta.values()].sort((a, b) => (a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : 0)).slice(0, 10);
  })();
  const terlarisBulan = barangTerlaris(rekapBulan.data?.perProduk, { urut: "qty", batas: 5 });
  const perKasirBulan = (rekapBulan.data?.perKasir || []).slice(0, 5);

  // Daftar semua toko marketplace (Shopee/TikTok/Lazada digabung) — dipakai
  // di kartu "Marketplace" pada Dashboard Penjualan supaya nama toko +
  // nama marketplace-nya kelihatan langsung, tanpa perlu pindah halaman.
  // Sumber & pola hitungnya SAMA PERSIS dengan daftar toko di halaman
  // Penjualan Marketplace (lihat DaftarToko di Penjualanmarketplace.jsx).
  const daftarTokoSemuaPlatform = Object.keys(PLATFORM_LABEL).flatMap((platform) => {
    const tokoMasterList = master?.[`toko_${platform}`] || [];
    return daftarTokoMarketplace(marketplaceTransaksi, tokoMasterList, platform).map((t) => ({
      ...t,
      platform,
      platformLabel: PLATFORM_LABEL[platform],
      key: `${platform}-${t.kode ?? "tanpa-toko"}`,
    }));
  });

  // Gabungkan toko yang NAMANYA SAMA lintas platform (mis. "Selma Acc" ada
  // di Shopee & TikTok) jadi satu tab — di bawah tab itu baru ditampilkan
  // platform mana saja yang punya toko dengan nama tersebut. Dicocokkan by
  // label saja (tidak peduli besar/kecil huruf/spasi), bukan by kode, karena
  // kode toko memang beda-beda per platform meski namanya sama.
  const grupTokoByNama = new Map();
  daftarTokoSemuaPlatform.forEach((t) => {
    const namaKey = (t.label || "").trim().toLowerCase();
    const grup = grupTokoByNama.get(namaKey) || { key: namaKey, label: t.label, platforms: [] };
    grup.platforms.push(t);
    grupTokoByNama.set(namaKey, grup);
  });
  const daftarNamaTokoUnik = Array.from(grupTokoByNama.values());

  // Default tab yang aktif = nama toko pertama di daftar, biar pas kartu
  // Marketplace dibuka langsung ada yang terpilih.
  const tokoAktif = daftarNamaTokoUnik.find((t) => t.key === tokoAktifKey) || daftarNamaTokoUnik[0] || null;
  // Default platform yang aktif di dalam grup = platform pertama grup itu.
  const platformAktif = tokoAktif
    ? tokoAktif.platforms.find((p) => p.key === platformAktifKey) || tokoAktif.platforms[0]
    : null;

  // Rincian Pemasukan / Iklan / Dicairkan untuk platform yang dipilih,
  // mengikuti filter Bulan & Tahun di atas Dashboard (periodeDari-periodeSampai)
  // — pola sama seperti StatCard "Pemasukan/Iklan/Dicairkan Bulan Ini" di
  // DetailToko (Penjualanmarketplace.jsx), cuma di sini ikut filter periode
  // Dashboard, bukan selalu bulan berjalan.
  const pemasukanPeriodeMarketplace = platformAktif
    ? jumlahMarketplaceByTipe(marketplaceTransaksi, platformAktif.platform, platformAktif.kode, "pemasukan", periodeDari, periodeSampai)
    : 0;
  const iklanPeriodeMarketplace = platformAktif
    ? jumlahMarketplaceByTipe(marketplaceTransaksi, platformAktif.platform, platformAktif.kode, "iklan", periodeDari, periodeSampai)
    : 0;
  const dicairkanPeriodeMarketplace = platformAktif
    ? jumlahMarketplaceByTipe(marketplaceTransaksi, platformAktif.platform, platformAktif.kode, "pencairan", periodeDari, periodeSampai)
    : 0;

  // Reseller Toko — pesanan sama persis dengan Grosir (tabel & kolom sama),
  // dibedakan cuma lewat jenis_transaksi === "reseller" (lihat filter
  // pesananGrosir_ untuk Grosir asli di atas). Dipakai buat panel ringkasan
  // "Reseller Toko" yang tampil LANGSUNG di Dashboard (tanpa pindah halaman)
  // begitu kartu "Reseller Toko" diklik.
  const pesananResellerToko = (pesananGrosir || []).filter((p) => p.jenis_transaksi === "reseller");
  const pesananResellerAktif = pesananResellerToko.filter((p) => p.status !== "Batal");

  const laporanResellerHarian = ringkasanGrosir(pesananResellerToko, hariIniStr, hariIniStr);
  const laporanResellerBulanan = ringkasanGrosir(pesananResellerToko, periodeDari, periodeSampai);
  const laporanResellerTahunan = ringkasanGrosir(pesananResellerToko, awalTahunTerpilih, akhirTahunTerpilih);

  const totalPiutangReseller = pesananResellerAktif.reduce((a, p) => a + sisaHutangPesanan(p, pembayaranGrosir), 0);

  // Data Pelanggan Reseller Toko — direkap per pelanggan_id (nama, jumlah
  // pesanan, total omset, sisa hutang), diurutkan sisa hutang terbesar dulu.
  const dataPelangganReseller = (() => {
    const map = new Map();
    for (const p of pesananResellerAktif) {
      const key = p.pelanggan_id || "-";
      const entri = map.get(key) || { id: key, nama: namaPelanggan(p.pelanggan_id), jumlahPesanan: 0, omset: 0, sisaHutang: 0, pesanan: [] };
      entri.pesanan.push(p);
      entri.jumlahPesanan += 1;
      entri.omset += Number(p.total) || 0;
      entri.sisaHutang += sisaHutangPesanan(p, pembayaranGrosir);
      map.set(key, entri);
    }
    return Array.from(map.values()).sort((a, b) => b.sisaHutang - a.sisaHutang);
  })();

  // Reseller Cekout — sama persis polanya dengan Reseller Toko di atas,
  // dibedakan lewat jenis_transaksi === "reseller_cekout". Dipakai buat
  // panel ringkasan "Reseller Cekout" yang tampil LANGSUNG di Dashboard
  // (tanpa pindah halaman) begitu kartu "Reseller Cekout" diklik.
  const pesananResellerCekout = (pesananGrosir || []).filter((p) => p.jenis_transaksi === "reseller_cekout");
  const pesananCekoutAktif = pesananResellerCekout.filter((p) => p.status !== "Batal");

  const laporanCekoutHarian = ringkasanGrosir(pesananResellerCekout, hariIniStr, hariIniStr);
  const laporanCekoutBulanan = ringkasanGrosir(pesananResellerCekout, periodeDari, periodeSampai);
  const laporanCekoutTahunan = ringkasanGrosir(pesananResellerCekout, awalTahunTerpilih, akhirTahunTerpilih);

  // Deposit Reseller Cekout — dipakai buat StatCard "Deposit Belum
  // Dicairkan" & ringkasan "Deposit yang Dicairkan" di panel Omset. Kriteria
  // filter SAMA PERSIS dengan entriDeposit di RiwayatPenagihanPencairan
  // (pages/Reseller.jsx): milik pelanggan yang pernah pesan Reseller Cekout,
  // DAN (terkait pesanan cekout ATAU keterangannya menyebut "Reseller
  // Cekout"). jumlah positif = deposit masuk (kelebihan cair), jumlah
  // negatif = sudah dicairkan ke pelanggan.
  const cekoutPelangganIds = new Set(pesananResellerCekout.map((p) => p.pelanggan_id));
  const cekoutIds = new Set(pesananResellerCekout.map((p) => p.id));
  const depositCekout = (depositGrosir || []).filter(
    (d) =>
      cekoutPelangganIds.has(d.pelanggan_id) &&
      ((d.pesanan_id_terkait && cekoutIds.has(d.pesanan_id_terkait)) || (d.keterangan || "").includes("Reseller Cekout"))
  );

  const depositBelumDicairkanCekout = depositCekout.reduce((a, d) => a + (Number(d.jumlah) || 0), 0);

  const jumlahDicairkanCekout = (dari, sampai) =>
    depositCekout.reduce((a, d) => {
      const jumlah = Number(d.jumlah) || 0;
      if (jumlah >= 0) return a; // cuma yang sudah dicairkan (negatif) yang dihitung di sini
      const tgl = (d.created_at || "").slice(0, 10);
      if (dari && tgl < dari) return a;
      if (sampai && tgl > sampai) return a;
      return a + Math.abs(jumlah);
    }, 0);

  const dicairkanCekoutHarian = jumlahDicairkanCekout(hariIniStr, hariIniStr);
  const dicairkanCekoutBulanan = jumlahDicairkanCekout(periodeDari, periodeSampai);
  const dicairkanCekoutTahunan = jumlahDicairkanCekout(awalTahunTerpilih, akhirTahunTerpilih);

  const belumLunasCekout = pesananCekoutAktif
    .filter((p) => p.status_bayar !== "Lunas")
    .sort((a, b) => sisaHutangPesanan(b, pembayaranGrosir) - sisaHutangPesanan(a, pembayaranGrosir));

  // Daftar deposit Reseller Cekout yang SUDAH DICAIRKAN (jumlah negatif di
  // depositCekout) — dipakai buat panel "Deposit yang Dicairkan" di bawah,
  // menggantikan panel "Belum Bayar / Hutang" yang untuk Reseller Cekout
  // hampir selalu kosong (pesanan cekout dibayar dari saldo deposit, bukan
  // berhutang).
  const daftarDicairkanCekout = depositCekout
    .filter((d) => (Number(d.jumlah) || 0) < 0)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const riwayatCekout = [...pesananCekoutAktif].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );

  // Data Pelanggan Reseller Cekout — direkap per pelanggan_id, diurutkan
  // sisa hutang (piutang) terbesar dulu — sama seperti Reseller Toko.
  const dataPelangganCekout = (() => {
    const map = new Map();
    for (const p of pesananCekoutAktif) {
      const key = p.pelanggan_id || "-";
      const entri = map.get(key) || { id: key, nama: namaPelanggan(p.pelanggan_id), jumlahPesanan: 0, omset: 0, sisaHutang: 0 };
      entri.jumlahPesanan += 1;
      entri.omset += Number(p.total) || 0;
      entri.sisaHutang += sisaHutangPesanan(p, pembayaranGrosir);
      map.set(key, entri);
    }
    return Array.from(map.values()).sort((a, b) => b.sisaHutang - a.sisaHutang);
  })();

  return (
    <div>
      {/* Kartu toggle per channel penjualan — pola sama persis seperti
          "Alur Barang" / "Data Barang" di Dashboard Gudang: klik untuk
          buka/tutup panel detail channel itu di bawah, klik lagi untuk
          menutup. Cuma satu channel yang terbuka dalam satu waktu. */}
      <div className="grid sm:grid-cols-3 gap-4 mb-4">
        <button
          type="button"
          onClick={() => setChannelAktif((v) => (v === "store-selma" ? null : "store-selma"))}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            channelAktif === "store-selma" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <Store size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">{namaStore}</div>
          <div className="text-[11px] text-slate-500 mt-1">Grosir & Toko Offline</div>
        </button>

        <button
          type="button"
          onClick={() => setChannelAktif((v) => (v === "marketplace" ? null : "marketplace"))}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            channelAktif === "marketplace" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <ShoppingBag size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Marketplace</div>
          <div className="text-[11px] text-slate-500 mt-1">Data Semua Toko berserta Marketplacenya </div>
        </button>

        <button
          type="button"
          onClick={() => setChannelAktif((v) => (v === "reseller" ? null : "reseller"))}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            channelAktif === "reseller" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <Truck size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Reseller</div>
          <div className="text-[11px] text-slate-500 mt-1">Toko & Cekout</div>
        </button>
      </div>

      {channelAktif === "marketplace" && (
        <div className="rounded-xl border border-slate-800 overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-slate-800">
            <div className="text-sm font-semibold flex items-center gap-2 mb-3">
              <ShoppingBag size={14} className="text-amber-400" /> Toko Marketplace
            </div>
            {daftarNamaTokoUnik.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {daftarNamaTokoUnik.map((t) => {
                  const active = tokoAktif?.key === t.key;
                  return (
                    <button
                      key={t.key}
                      onClick={() => setTokoAktifKey(t.key)}
                      className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border transition whitespace-nowrap ${
                        active
                          ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                          : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                      }`}
                    >
                      <Store size={13} /> {t.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {daftarNamaTokoUnik.length === 0 ? (
            <div className="p-6">
              <EmptyState label="Belum ada toko marketplace. Tambah toko lewat menu Penjualan Marketplace." />
            </div>
          ) : (
            <div className="p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="text-sm font-medium text-slate-100">{tokoAktif.label}</div>
                {platformAktif && (
                  <button
                    onClick={() => onNavigate && onNavigate("penjualan-marketplace", platformAktif.platform)}
                    className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1 flex-shrink-0"
                  >
                    Buka Detail <ArrowRight size={11} />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2 mb-4">
                {tokoAktif.platforms.map((p) => {
                  const activePlatform = platformAktif?.key === p.key;
                  return (
                    <button
                      key={p.key}
                      onClick={() => setPlatformAktifKey(p.key)}
                      className={`flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full border transition ${
                        activePlatform
                          ? "border-amber-500/50 bg-slate-900/70"
                          : "border-slate-800 hover:border-slate-700 bg-slate-900/60"
                      }`}
                    >
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 bg-md-on-surface/[0.06] ${PLATFORM_COLOR[p.platform]}`}>
                        <Store size={12} />
                      </div>
                      <span className={`text-xs font-medium ${activePlatform ? "text-slate-100" : "text-slate-300"}`}>{p.platformLabel}</span>
                    </button>
                  );
                })}
              </div>

              {/* 4 kartu ringkasan platform yang dipilih — Saldo (akumulasi
                  dari awal) + Pemasukan/Iklan/Dicairkan (ikut filter Bulan &
                  Tahun di atas Dashboard). Klik salah satu buka rincian
                  transaksinya di bawah. */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard
                  label="Saldo Saat Ini"
                  value={fmtRp(platformAktif?.saldo || 0)}
                  icon={Wallet}
                  accent="text-md-primary"
                  onClick={() => setRincianAktif((v) => (v === "saldo" ? null : "saldo"))}
                />
                <StatCard
                  label={`Pemasukan ${periodeLabel}`}
                  value={fmtRp(pemasukanPeriodeMarketplace)}
                  icon={TrendingUp}
                  iconColor="text-emerald-400"
                  onClick={() => setRincianAktif((v) => (v === "pemasukan" ? null : "pemasukan"))}
                />
                <StatCard
                  label={`Iklan ${periodeLabel}`}
                  value={fmtRp(iklanPeriodeMarketplace)}
                  icon={Megaphone}
                  iconColor="text-amber-400"
                  onClick={() => setRincianAktif((v) => (v === "iklan" ? null : "iklan"))}
                />
                <StatCard
                  label={`Dicairkan ${periodeLabel}`}
                  value={fmtRp(dicairkanPeriodeMarketplace)}
                  icon={Banknote}
                  iconColor="text-sky-400"
                  onClick={() => setRincianAktif((v) => (v === "dicairkan" ? null : "dicairkan"))}
                />
              </div>

              {rincianAktif && platformAktif && (
                <RincianMarketplaceToko
                  platformAktif={platformAktif}
                  rincianAktif={rincianAktif}
                  marketplaceTransaksi={marketplaceTransaksi}
                  periodeDari={periodeDari}
                  periodeSampai={periodeSampai}
                  periodeLabel={periodeLabel}
                />
              )}
            </div>
          )}
        </div>
      )}

      {channelAktif === "reseller" && (
        <div className="rounded-xl border border-slate-800 overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-slate-800">
            <div className="text-sm font-semibold flex items-center gap-2">
              <Truck size={14} className="text-amber-400" /> Reseller
            </div>
          </div>
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSubReseller((v) => (v === "toko" ? null : "toko"))}
              className={`rounded-xl border p-4 text-left transition flex items-center justify-between gap-2 ${
                subReseller === "toko" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-slate-100">Reseller Toko</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Pesanan reseller dengan sistem hutang</div>
              </div>
              <ArrowRight size={14} className="text-slate-500 flex-shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => setSubReseller((v) => (v === "cekout" ? null : "cekout"))}
              className={`rounded-xl border p-4 text-left transition flex items-center justify-between gap-2 ${
                subReseller === "cekout" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-slate-100">Reseller Cekout</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Pesanan reseller yang dibayar sesuai nominal cair marketplace</div>
              </div>
              <ArrowRight size={14} className="text-slate-500 flex-shrink-0" />
            </button>
          </div>

          {subReseller === "toko" && (
            <div className="border-t border-slate-800 p-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                <StatCard label="Total Pesanan" value={pesananResellerAktif.length} icon={ClipboardList} iconColor="text-amber-400" />
                <StatCard label="Piutang Belum Lunas" value={fmtRp(totalPiutangReseller)} icon={Wallet} accent="text-amber-400" iconColor="text-amber-500" />
                <StatCard label="Jumlah Pelanggan" value={dataPelangganReseller.length} icon={Users} iconColor="text-sky-400" />
              </div>

              <div className="mb-4">
                <div className="text-xs text-slate-400 mb-2">Omset Reseller Toko</div>
                <MiniLaporanPeriode
                  hariIniStr={hariIniStr}
                  periodeLabel={periodeLabel}
                  tahunTerpilih={tahunTerpilih}
                  harian={laporanResellerHarian}
                  bulanan={laporanResellerBulanan}
                  tahunan={laporanResellerTahunan}
                  satuanLabel="pesanan"
                />
              </div>

              <div className="rounded-xl border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users size={14} className="text-sky-400" /> <div className="text-sm font-semibold">Data Pelanggan</div>
                  </div>
                </div>
                {dataPelangganReseller.length === 0 ? (
                  <div className="p-6">
                    <EmptyState label="Belum ada pelanggan Reseller Toko." />
                  </div>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
                        <th className="px-4 py-2.5 font-medium">Pelanggan</th>
                        <th className="px-4 py-2.5 font-medium text-right">Jml. Pesanan</th>
                        <th className="px-4 py-2.5 font-medium text-right">Total Omset</th>
                        <th className="px-4 py-2.5 font-medium text-right">Sisa Hutang</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataPelangganReseller.slice(0, 5).map((d) => (
                        <BarisPelangganRinci
                          key={d.id}
                          d={d}
                          terbuka={pelangganTerbukaReseller.has(d.id)}
                          onToggle={() => setPelangganTerbukaReseller((prev) => toggleSet(prev, d.id))}
                          setModal={setModal}
                        />
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

            </div>
          )}

          {subReseller === "cekout" && (
            <div className="border-t border-slate-800 p-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                <StatCard label="Total Pesanan" value={pesananCekoutAktif.length} icon={ClipboardList} iconColor="text-amber-400" />
                <StatCard label="Deposit Belum Dicairkan" value={fmtRp(depositBelumDicairkanCekout)} icon={Wallet} accent="text-sky-400" iconColor="text-sky-500" />
                <StatCard label="Jumlah Pelanggan" value={dataPelangganCekout.length} icon={Users} iconColor="text-sky-400" />
              </div>

              <div className="mb-4">
                <div className="text-xs text-slate-400 mb-2">Omset Reseller Cekout</div>
                <MiniLaporanPeriode
                  hariIniStr={hariIniStr}
                  periodeLabel={periodeLabel}
                  tahunTerpilih={tahunTerpilih}
                  harian={laporanCekoutHarian}
                  bulanan={laporanCekoutBulanan}
                  tahunan={laporanCekoutTahunan}
                  satuanLabel="pesanan"
                />
              </div>

              <div className="mb-4">
                <div className="text-xs text-slate-400 mb-2">Deposit yang Dicairkan</div>
                <MiniLaporanPeriode
                  hariIniStr={hariIniStr}
                  periodeLabel={periodeLabel}
                  tahunTerpilih={tahunTerpilih}
                  harian={{ omset: dicairkanCekoutHarian }}
                  bulanan={{ omset: dicairkanCekoutBulanan }}
                  tahunan={{ omset: dicairkanCekoutTahunan }}
                  satuanLabel=""
                />
              </div>

              <div className="rounded-xl border border-slate-800 overflow-hidden mb-4">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users size={14} className="text-sky-400" /> <div className="text-sm font-semibold">Data Pelanggan</div>
                  </div>
                </div>
                {dataPelangganCekout.length === 0 ? (
                  <div className="p-6">
                    <EmptyState label="Belum ada pelanggan Reseller Cekout." />
                  </div>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
                        <th className="px-4 py-2.5 font-medium">Pelanggan</th>
                        <th className="px-4 py-2.5 font-medium text-right">Jml. Pesanan</th>
                        <th className="px-4 py-2.5 font-medium text-right">Total Omset</th>
                        <th className="px-4 py-2.5 font-medium text-right">Sisa Hutang</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataPelangganCekout.slice(0, 5).map((d) => (
                        <tr key={d.id} className="border-b border-slate-800/60 last:border-0">
                          <td className="px-4 py-2.5 text-slate-300">{d.nama}</td>
                          <td className="px-4 py-2.5 text-right text-slate-400">{d.jumlahPesanan}</td>
                          <td className="px-4 py-2.5 text-right text-slate-300">{fmtRp(d.omset)}</td>
                          <td className={`px-4 py-2.5 text-right ${d.sisaHutang > 0 ? "text-amber-400" : "text-slate-500"}`}>{fmtRp(d.sisaHutang)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="rounded-xl border border-slate-800 overflow-hidden mb-4">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold">Deposit yang Dicairkan</div>
                </div>
                {daftarDicairkanCekout.length === 0 ? (
                  <div className="p-6">
                    <EmptyState label="Belum ada deposit Reseller Cekout yang dicairkan." />
                  </div>
                ) : (
                  <>
                    <table className="w-full text-sm">
                      <tbody>
                        {daftarDicairkanCekout
                          .slice(
                            (halamanDicairkanCekout - 1) * BARIS_PER_HALAMAN_RESELLER,
                            halamanDicairkanCekout * BARIS_PER_HALAMAN_RESELLER
                          )
                          .map((d) => (
                            <tr key={d.id} className="border-b border-slate-800/60 last:border-0">
                              <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                                {formatTanggalID((d.created_at || "").slice(0, 10))}
                              </td>
                              <td className="px-4 py-2.5 text-slate-300">{namaPelanggan(d.pelanggan_id)}</td>
                              <td className="px-4 py-2.5 text-slate-400">{d.keterangan}</td>
                              <td className="px-4 py-2.5 text-right text-rose-400 whitespace-nowrap">
                                -{fmtRp(Math.abs(Number(d.jumlah) || 0))}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {daftarDicairkanCekout.length > BARIS_PER_HALAMAN_RESELLER && (
                      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-800/70 text-xs text-slate-400">
                        <span>
                          Halaman {halamanDicairkanCekout} dari{" "}
                          {Math.ceil(daftarDicairkanCekout.length / BARIS_PER_HALAMAN_RESELLER)}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setHalamanDicairkanCekout((h) => Math.max(1, h - 1))}
                            disabled={halamanDicairkanCekout <= 1}
                            className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                          >
                            Sebelumnya
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setHalamanDicairkanCekout((h) =>
                                Math.min(Math.ceil(daftarDicairkanCekout.length / BARIS_PER_HALAMAN_RESELLER), h + 1)
                              )
                            }
                            disabled={
                              halamanDicairkanCekout >= Math.ceil(daftarDicairkanCekout.length / BARIS_PER_HALAMAN_RESELLER)
                            }
                            className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                          >
                            Berikutnya
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="rounded-xl border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold">Riwayat Pesanan</div>
                  <button
                    onClick={() => onNavigate && onNavigate("reseller", "cekout")}
                    className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1 flex-shrink-0"
                  >
                    Lihat Semua <ArrowRight size={11} />
                  </button>
                </div>
                {riwayatCekout.length === 0 ? (
                  <div className="p-6">
                    <EmptyState label="Belum ada pesanan Reseller Cekout." />
                  </div>
                ) : (
                  <>
                    <table className="w-full text-sm">
                      <tbody>
                        {riwayatCekout
                          .slice(
                            (halamanRiwayatCekout - 1) * BARIS_PER_HALAMAN_RESELLER,
                            halamanRiwayatCekout * BARIS_PER_HALAMAN_RESELLER
                          )
                          .map((p) => (
                            <tr key={p.id} className="border-b border-slate-800/60 last:border-0">
                              <td className="px-4 py-2.5 font-mono text-xs">{p.nomor_pesanan}</td>
                              <td className="px-4 py-2.5 text-slate-300">{namaPelanggan(p.pelanggan_id)}</td>
                              <td className="px-4 py-2.5 text-slate-400 text-right">{fmtRp(p.total)}</td>
                              <td className="px-4 py-2.5">
                                <Badge color={p.status_bayar === "Lunas" ? "emerald" : p.status_bayar === "Sebagian" ? "sky" : "amber"}>
                                  {p.status_bayar}
                                </Badge>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {riwayatCekout.length > BARIS_PER_HALAMAN_RESELLER && (
                      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-800/70 text-xs text-slate-400">
                        <span>
                          Halaman {halamanRiwayatCekout} dari{" "}
                          {Math.ceil(riwayatCekout.length / BARIS_PER_HALAMAN_RESELLER)}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setHalamanRiwayatCekout((h) => Math.max(1, h - 1))}
                            disabled={halamanRiwayatCekout <= 1}
                            className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                          >
                            Sebelumnya
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setHalamanRiwayatCekout((h) =>
                                Math.min(Math.ceil(riwayatCekout.length / BARIS_PER_HALAMAN_RESELLER), h + 1)
                              )
                            }
                            disabled={halamanRiwayatCekout >= Math.ceil(riwayatCekout.length / BARIS_PER_HALAMAN_RESELLER)}
                            className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                          >
                            Berikutnya
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {channelAktif === "store-selma" && (
        <div>
      {/* Pill-tab Laporan Grosir / Laporan Toko Offline — pola sama persis
          seperti ALUR_TABS ("Barang yang di Pesan" dkk) di DashboardGudang:
          cuma satu laporan yang tampil, ganti dengan klik tab. */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {STORE_SELMA_TABS.map((t) => {
          const Icon = t.icon;
          const active = tabStoreSelma === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTabStoreSelma(t.key)}
              className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border transition whitespace-nowrap ${
                active
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                  : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
              }`}
            >
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      {tabStoreSelma === "grosir" && (
        <div className="rounded-xl border border-slate-800 overflow-hidden mb-6">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold flex items-center gap-2">
              <Store size={14} className="text-amber-400" /> Laporan Grosir
            </div>
            <button
              onClick={() => onNavigate && onNavigate("grosir", "laporan")}
              className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
            >
              Lihat Laporan Lengkap <ArrowRight size={11} />
            </button>
          </div>
          <div className="p-4">
            {/* Susunan sama persis dengan panel Reseller Toko: kartu ringkasan,
                omset per periode, Data Pelanggan, Belum Bayar / Hutang, lalu
                Riwayat Pesanan (5 baris per halaman). */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              <StatCard label="Total Pesanan" value={pesananAktif.length} icon={ClipboardList} iconColor="text-amber-400" />
              <StatCard label="Piutang Belum Lunas" value={fmtRp(totalPiutang)} icon={Wallet} accent="text-amber-400" iconColor="text-amber-500" />
              <StatCard label="Jumlah Pelanggan" value={dataPelangganGrosir.length} icon={Users} iconColor="text-sky-400" />
              <StatCard label="Saldo Deposit Grosir" value={fmtRp(totalDeposit)} icon={Package} />
            </div>

            <div className="mb-4">
              <div className="text-xs text-slate-400 mb-2">Omset Grosir</div>
              <MiniLaporanPeriode
                hariIniStr={hariIniStr}
                periodeLabel={periodeLabel}
                tahunTerpilih={tahunTerpilih}
                harian={laporanHarian}
                bulanan={laporanBulanan}
                tahunan={laporanTahunan}
                satuanLabel="pesanan"
              />
            </div>

            <div className="rounded-xl border border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users size={14} className="text-sky-400" /> <div className="text-sm font-semibold">Data Pelanggan</div>
                </div>
              </div>
              {dataPelangganGrosir.length === 0 ? (
                <div className="p-6">
                  <EmptyState label="Belum ada pelanggan Grosir." />
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
                      <th className="px-4 py-2.5 font-medium">Pelanggan</th>
                      <th className="px-4 py-2.5 font-medium text-right">Jml. Pesanan</th>
                      <th className="px-4 py-2.5 font-medium text-right">Total Omset</th>
                      <th className="px-4 py-2.5 font-medium text-right">Sisa Hutang</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dataPelangganGrosir.slice(0, 5).map((d) => (
                      <BarisPelangganRinci
                        key={d.id}
                        d={d}
                        terbuka={pelangganTerbukaGrosir.has(d.id)}
                        onToggle={() => setPelangganTerbukaGrosir((prev) => toggleSet(prev, d.id))}
                        setModal={setModal}
                      />
                    ))}
                  </tbody>
                </table>
              )}
            </div>

          </div>
        </div>
      )}

      {tabStoreSelma === "toko-offline" && (
        <>
        <div className="rounded-xl border border-slate-800 overflow-hidden mb-6">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold flex items-center gap-2">
              <LayoutGrid size={14} className="text-amber-400" /> Laporan Toko Offline
              {memuatKasir && <span className="text-[11px] font-normal text-slate-500">memuat data kasir…</span>}
            </div>
            <button
              onClick={() => onNavigate && onNavigate("toko-offline", "pos")}
              className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
            >
              Buka Rekap Kasir <ArrowRight size={11} />
            </button>
          </div>
          <div className="p-4">
            <MiniLaporanPeriode
              hariIniStr={hariIniStr}
              periodeLabel={periodeLabel}
              tahunTerpilih={tahunTerpilih}
              harian={laporanTokoOfflineHarian}
              bulanan={laporanTokoOfflineBulanan}
              tahunan={laporanTokoOfflineTahunan}
              satuanLabel={tanggalMulai ? "transaksi kasir" : ""}
            />
            {errorKasir && <div className="mt-3 text-[11px] text-red-300">Data kasir gagal dimuat: {errorKasir}</div>}
            {tanggalMulai && (
              <div className="mt-3 text-[11px] text-slate-500">
                Omzet kasir (bersih setelah retur, tanpa void) dihitung mulai {formatTanggalID(tanggalMulai)}, ditambah input harian manual toko offline. Penjualan grosir tidak ikut (lihat Laporan Grosir).
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 overflow-hidden mb-8">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold">Riwayat Harian Toko Offline</div>
            <button
              onClick={() => onNavigate && onNavigate("toko-offline", "pos")}
              className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
            >
              Lihat Rekap Lengkap →
            </button>
          </div>
          {riwayatHarianTO.length === 0 ? (
            <div className="p-6">
              <EmptyState label="Belum ada penjualan toko offline." />
            </div>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
                  <th className="px-4 py-2.5 font-medium">Tanggal</th>
                  <th className="px-4 py-2.5 font-medium text-right">Cash</th>
                  <th className="px-4 py-2.5 font-medium text-right">Cashless</th>
                  <th className="px-4 py-2.5 font-medium text-right">Retur</th>
                  <th className="px-4 py-2.5 font-medium text-right">Kasir</th>
                  <th className="px-4 py-2.5 font-medium text-right">Input Manual</th>
                  <th className="px-4 py-2.5 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {riwayatHarianTO.map((r) => (
                  <tr key={r.tanggal} className="border-b border-slate-800/60 last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {formatTanggalID(r.tanggal)}
                      {r.jumlahTrx != null && <span className="ml-2 text-[11px] text-slate-500">{r.jumlahTrx} trx</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-300">{fmtRp(r.cash)}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300">{fmtRp(r.cashless)}</td>
                    <td className="px-4 py-2.5 text-right text-slate-500">{r.retur ? fmtRp(r.retur) : "—"}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300">{r.kasir ? fmtRp(r.kasir) : "—"}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300">{r.manual ? fmtRp(r.manual) : "—"}</td>
                    <td className="px-4 py-2.5 text-right font-medium text-amber-400">{fmtRp(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>

        {tanggalMulai && (
          <div className="grid lg:grid-cols-2 gap-4 mb-8">
            <div className="rounded-xl border border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                <div className="text-sm font-semibold">Barang Terlaris — {periodeLabel}</div>
                <button
                  onClick={() => onNavigate && onNavigate("toko-offline", "pos")}
                  className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                >
                  Selengkapnya →
                </button>
              </div>
              {terlarisBulan.length === 0 ? (
                <div className="p-6">
                  <EmptyState label={rekapBulan.memuat ? "Memuat…" : "Belum ada barang terjual di periode ini."} />
                </div>
              ) : (
                <table className="w-full text-sm">
                  <tbody>
                    {terlarisBulan.map((p, i) => (
                      <tr key={`${p.sku}|${p.nama}`} className="border-b border-slate-800/60 last:border-0">
                        <td className="pl-4 pr-2 py-2.5 text-xs text-slate-500 w-8">#{i + 1}</td>
                        <td className="px-2 py-2.5">
                          <div className="font-medium">{p.sku || p.nama}</div>
                          {p.sku && <div className="text-[11px] text-slate-500 truncate max-w-[220px]">{p.nama}</div>}
                        </td>
                        <td className="px-2 py-2.5 text-right text-slate-300 whitespace-nowrap">{p.qty} pcs</td>
                        <td className="pl-2 pr-4 py-2.5 text-right font-medium text-amber-400 whitespace-nowrap">{fmtRp(p.nilai)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">Per Kasir — {periodeLabel}</div>
              {perKasirBulan.length === 0 ? (
                <div className="p-6">
                  <EmptyState label={rekapBulan.memuat ? "Memuat…" : "Belum ada transaksi kasir di periode ini."} />
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
                      <th className="px-4 py-2.5 font-medium">Kasir</th>
                      <th className="px-4 py-2.5 font-medium text-right">Trx</th>
                      <th className="px-4 py-2.5 font-medium text-right">Omzet Bersih</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perKasirBulan.map((k) => (
                      <tr key={k.kasirId} className="border-b border-slate-800/60 last:border-0">
                        <td className="px-4 py-2.5">{k.nama}</td>
                        <td className="px-4 py-2.5 text-right text-slate-300">{k.jumlah}</td>
                        <td className="px-4 py-2.5 text-right font-medium text-amber-400">{fmtRp(k.bersih)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
        </>
      )}

      {tabStoreSelma === "pesanan-web" && (
        <LaporanPesananWeb
          periodeDari={periodeDari}
          periodeSampai={periodeSampai}
          periodeLabel={periodeLabel}
          tahunTerpilih={tahunTerpilih}
          hariIniStr={hariIniStr}
          onNavigate={onNavigate}
        />
      )}

        </div>
      )}
    </div>
  );
}

function DashboardAbsensi({ absensiRows, karyawanList, onNavigate, bulan, tahun, periodeLabel }) {
  const hariIniStr = hariIniIso();
  // Kartu toggle Harian / Mingguan / Bulanan — pola sama seperti kartu channel
  // di Dashboard Penjualan: klik untuk buka panelnya di bawah, klik lagi untuk
  // menutup. Cuma satu panel terbuka dalam satu waktu; awalnya "harian".
  const [panelAktif, setPanelAktif] = useState("harian");

  const rekapHarian = rekapHarianAbsensi(absensiRows);
  const rekapBulanan = rekapBulananAbsensi(rekapHarian);
  const rekapMingguan = rekapMingguanAbsensi(rekapHarian, hariIniStr, karyawanList);

  const hadirHariIni = rekapHarian.filter((r) => r.tanggal === hariIniStr && r.masuk);
  const telatHariIni = hadirHariIni.filter((r) => r.telatMenit > 0).length;

  // Rekap Bulanan mengikuti filter Bulan & Tahun di atas Dashboard — "Hadir
  // Hari Ini" & "Rekap Mingguan" tetap mengacu ke hari berjalan karena
  // keduanya memang status kehadiran langsung, bukan rekap historis.
  const bulanIni = `${tahun}-${String(bulan).padStart(2, "0")}`;
  const rekapBulanIni = rekapBulanan.filter((r) => r.bulan === bulanIni);

  return (
    <div>
      <div className="grid sm:grid-cols-3 gap-4 mb-4">
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "harian" ? null : "harian"))}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            panelAktif === "harian" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <UserCheck size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Harian</div>
          <div className="text-[11px] text-slate-500 mt-1">{`Hadir ${hadirHariIni.length} · Telat ${telatHariIni} — hari ini`}</div>
        </button>
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "mingguan" ? null : "mingguan"))}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            panelAktif === "mingguan" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <CalendarRange size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Mingguan</div>
          <div className="text-[11px] text-slate-500 mt-1">{`${rekapMingguan.tanggalMinggu[0]} – ${rekapMingguan.tanggalMinggu[6]}`}</div>
        </button>
        <button
          type="button"
          onClick={() => setPanelAktif((v) => (v === "bulanan" ? null : "bulanan"))}
          className={`rounded-xl border p-6 text-left transition min-h-[180px] flex flex-col ${
            panelAktif === "bulanan" ? "border-amber-500/50 bg-slate-900/70" : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-md-on-surface/[0.06] text-md-on-surface-variant mb-3">
            <BarChart3 size={17} />
          </div>
          <div className="text-base font-semibold text-slate-100">Bulanan</div>
          <div className="text-[11px] text-slate-500 mt-1">{periodeLabel}</div>
        </button>
      </div>

      {panelAktif === "harian" && (
        <div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
            <StatCard label="Hadir Hari Ini" value={hadirHariIni.length} accent="text-emerald-400" icon={UserCheck} iconColor="text-emerald-500" />
            <StatCard label="Telat Hari Ini" value={telatHariIni} accent="text-amber-400" icon={Clock} iconColor="text-amber-500" />
          </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">Hadir Hari Ini ({hariIniStr})</div>
          <button
            onClick={() => onNavigate && onNavigate("absensi", "rekap")}
            className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1"
          >
            Lihat Rekap Lengkap <ArrowRight size={12} />
          </button>
        </div>
        {hadirHariIni.length === 0 ? (
          <div className="p-6">
            <EmptyState label="Belum ada karyawan yang absen hari ini." />
          </div>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {hadirHariIni.map((r) => (
                <tr key={r.idKaryawan} className="border-b border-slate-800/60 last:border-0">
                  <td className="px-4 py-2.5 text-slate-200 font-medium">{r.nama}</td>
                  <td className="px-4 py-2.5 text-slate-400 text-xs">Masuk {r.masuk}{r.pulang ? ` — Pulang ${r.pulang}` : ""}</td>
                  <td className="px-4 py-2.5">
                    <Badge color={r.status === "Normal" ? "emerald" : r.status.includes("Tidak Absen") ? "slate" : "amber"}>
                      {r.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
        </div>
      )}

      {panelAktif === "mingguan" && (
        <div>
      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">
          Rekap Mingguan ({rekapMingguan.tanggalMinggu[0]} – {rekapMingguan.tanggalMinggu[6]})
        </div>
        {rekapMingguan.data.length === 0 ? (
          <div className="p-6">
            <EmptyState label="Belum ada karyawan aktif." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/70 text-slate-400 text-xs">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium sticky left-0 bg-slate-900/70">Nama</th>
                  {rekapMingguan.tanggalMinggu.map((tgl, i) => (
                    <th key={tgl} className="text-center px-2 py-2.5 font-medium whitespace-nowrap">
                      <div>{NAMA_HARI[i]}</div>
                      <div className="text-slate-500 font-normal">{tgl.slice(8, 10)}/{tgl.slice(5, 7)}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rekapMingguan.data.map((p) => (
                  <tr key={p.idKaryawan} className="border-t border-slate-800/70">
                    <td className="px-4 py-2.5 font-medium whitespace-nowrap sticky left-0 bg-slate-950">{p.nama}</td>
                    {rekapMingguan.tanggalMinggu.map((tgl) => {
                      const r = p.hari[tgl];
                      return (
                        <td key={tgl} className="px-2 py-2.5 text-center">
                          {!r ? (
                            <span className="text-slate-600">—</span>
                          ) : !r.masuk ? (
                            <Badge color="slate">Tidak Absen</Badge>
                          ) : (
                            <span className={r.telatMenit > 0 ? "text-amber-400 font-semibold" : "text-emerald-400 font-semibold"}>
                              {r.masuk}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </div>
      )}

      {panelAktif === "bulanan" && (
        <div>
      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">Rekap Bulanan ({periodeLabel})</div>
        {rekapBulanIni.length === 0 ? (
          <div className="p-6">
            <EmptyState label="Belum ada data absensi bulan ini." />
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-900/70 text-slate-400 text-xs">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Nama</th>
                <th className="text-left px-4 py-2.5 font-medium">Hari Masuk</th>
                <th className="text-left px-4 py-2.5 font-medium">Hari Telat</th>
                <th className="text-left px-4 py-2.5 font-medium">Total Lembur</th>
                <th className="text-left px-4 py-2.5 font-medium">Total Jam Kerja</th>
              </tr>
            </thead>
            <tbody>
              {rekapBulanIni.map((r) => (
                <tr key={r.idKaryawan} className="border-t border-slate-800/70">
                  <td className="px-4 py-2.5 font-medium">{r.nama}</td>
                  <td className="px-4 py-2.5">{r.hariMasuk}</td>
                  <td className="px-4 py-2.5">{r.hariTelat}</td>
                  <td className="px-4 py-2.5">{r.totalLemburJam} jam</td>
                  <td className="px-4 py-2.5">{r.totalJamKerja} jam</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
        </div>
      )}
    </div>
  );
}
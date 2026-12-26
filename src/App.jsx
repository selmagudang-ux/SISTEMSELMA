import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense, startTransition } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import { useJudulTab, namaEntitasJudul } from "./lib/judulTab";
import { RefreshCw, AlertCircle, Loader2, Bell, MapPin, Wrench } from "lucide-react";
import { sb, sbAll, setSaldoDasarRekening, awalRentangKeuanganDefault, resetKeuanganLama, aturEntitasBaca, entitasBacaSaatIni, masterDataUntukPT, namaStoreEntitas, kodeHoldingPasti, daftarkanProfilEntitas, lingkupTokoMarketplace, ENTITAS_DEFAULT, ENTITAS_HOLDING } from "./lib/api";
import { panggil as panggilPesananWeb } from "./lib/pesananWebApi";
import { STAGE_ORDER, STAGE_META, findNavLabel, bisa, bolehTransferAntarEntitas, allowedMenus, allowedSubMenus, fiturMatiEntitas, setAksesRole, SUB_KEUANGAN_LAMA, NAV, withParentBadges, AMBANG_MENIPIS_RESTOCK } from "./lib/constants";
import { getSession, logout, gantiPtSesi, ptAsliSesi } from "./lib/auth";
import { chatBelumDibaca } from "./lib/chatApi";
import { getAbsenSession, logoutKaryawan } from "./lib/absensi";
import Sidebar, { MobileMenuButton } from "./components/Sidebar";
import { rippleEffect, iconBtnClass } from "./components/ui";
import PengingatGaji from "./components/PengingatGaji";
import NotifDaftar from "./components/NotifDaftar";
import NotifTransfer from "./components/NotifTransfer";
import { muatNotifTransfer, muatPermintaanPerlu, teksNotifTransfer } from "./lib/notifTransfer";
import Login from "./pages/Login";

// Halaman-halaman di bawah ini di-load "malas" (lazy) — kode & library
// beratnya (mis. jszip/html2canvas dipakai Keuangan, SkuHarga) baru diambil
// browser begitu menu itu benar-benar dibuka, bukan ikut numpuk di bundle
// awal. Tidak mengubah tampilan/fitur sama sekali, cuma mempercepat loading.
// "Rak" TETAP diimpor biasa (bukan lazy) karena beberapa fungsinya
// (cariPerluDitempatkanUlang, dst) dipakai di luar halaman Rak sendiri, mis.
// untuk badge & notifikasi di Dashboard/Sidebar yang selalu dihitung.
// ModalRouter (+ forms.jsx) berat (~550KB kode sumber) dan baru dipakai saat ada modal dibuka —
// dimuat malas supaya tidak ikut bundle awal. Diunduh diam-diam di waktu senggang setelah
// login (lihat useEffect di MainApp) supaya klik modal pertama tetap terasa instan.
const muatModalRouter = () => import("./components/ModalRouter");
const ModalRouter = lazy(muatModalRouter);
const Dashboard = lazy(() => import("./pages/Dashboard"));
const PersetujuanRestock = lazy(() => import("./pages/PersetujuanRestock"));
const BarangDatang = lazy(() => import("./pages/BarangDatang"));
const BarangMasuk = lazy(() => import("./pages/BarangMasuk"));
const BelanjaHabisPakai = lazy(() => import("./pages/BelanjaHabisPakai"));
const Aset = lazy(() => import("./pages/Aset"));
const DataBarang = lazy(() => import("./pages/DataBarang"));
const SkuHarga = lazy(() => import("./pages/SkuHarga"));
const Stok = lazy(() => import("./pages/Stok"));
import Rak, { cariPerluDitempatkanUlang, rakTerpakai, barangSisaDiGudang } from "./pages/Rak";
const CetakLabel = lazy(() => import("./pages/CetakLabel"));
const FotoProduk = lazy(() => import("./pages/FotoProduk"));
const Marketplace = lazy(() => import("./pages/Marketplace"));
import { latestHistoryBySku, computeStokTipisNotifs, computeStokTambahNotifs, computeRakBerubahNotifs, computeRakPindahNotifs, computeRakKosongNotifs } from "./lib/marketplaceNotif";
const Grosir = lazy(() => import("./pages/Grosir"));
// "Pelanggan" sekarang menu sendiri (bukan sub "Grosir" lagi) tapi
// komponennya tetap satu file dengan Grosir (named export) — lazy-load lewat
// .then() supaya tetap satu chunk terpisah dari bundle utama.
const PelangganList = lazy(() => import("./pages/Grosir").then((m) => ({ default: m.PelangganList })));
// "Toko Pengirim" sekarang menu sendiri juga (bukan sub "Grosir" lagi),
// pola sama persis seperti PelangganList di atas.
const TokoList = lazy(() => import("./pages/Grosir").then((m) => ({ default: m.TokoList })));
const TokoOffline = lazy(() => import("./pages/TokoOffline"));
const PesananWeb = lazy(() => import("./pages/PesananWeb"));
const Penjualanmarketplace = lazy(() => import("./pages/Penjualanmarketplace"));
const Reseller = lazy(() => import("./pages/Reseller"));
const ScanResi = lazy(() => import("./pages/ScanResi"));
const UrutResi = lazy(() => import("./pages/UrutResi"));
const RekapPerpindahan = lazy(() => import("./pages/RekapPerpindahan"));
const TransferEntitas = lazy(() => import("./pages/TransferEntitas"));
const Keuangan = lazy(() => import("./pages/Keuangan"));
const Penggajian = lazy(() => import("./pages/Penggajian"));
const Pengaturan = lazy(() => import("./pages/Pengaturan"));
const Absensi = lazy(() => import("./pages/Absensi"));
const Panduan = lazy(() => import("./pages/Panduan"));
const Chat = lazy(() => import("./pages/Chat"));
import { FormAbsen } from "./pages/AbsenKaryawan";
import { listAbsensi, listKaryawan } from "./lib/absensi";

// Halaman "Sedang Dalam Perbaikan" — ditampilkan pengganti MainApp untuk
// SEMUA role kecuali "superappa" (role tersembunyi, lihat catatan di
// lib/constants.js) selagi settings.maintenance_mode aktif. Karyawan yang
// login untuk absen TIDAK LEWAT sini sama sekali — dicek terpisah di
// SistemSelmaApp di bawah, jadi absen tetap jalan normal walau mode ini aktif.
function MaintenancePage({ onLogout, onRetry, checking }) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
      <div className="max-w-sm text-center">
        <div className="w-14 h-14 rounded-2xl bg-amber-500 flex items-center justify-center mx-auto mb-4">
          <Wrench size={26} className="text-slate-950" />
        </div>
        <div className="font-bold text-lg mb-1">Sedang Dalam Perbaikan</div>
        <p className="text-sm text-slate-400 mb-6">
          Sistem sedang dalam perbaikan/pemeliharaan. Silakan coba lagi beberapa saat lagi.
        </p>
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={onRetry}
            disabled={checking}
            className="text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 px-3 py-2 rounded-lg border border-slate-700"
          >
            {checking ? "Mengecek…" : "Coba Lagi"}
          </button>
          <button onClick={onLogout} className="text-xs text-slate-500 hover:text-slate-300 underline">
            Keluar
          </button>
        </div>
      </div>
    </div>
  );
}

// Satu gerbang login untuk semua orang — link yang dibagikan ke karyawan
// maupun ke pemegang role SELMA (admin, gudang, dst.) SAMA PERSIS. Login.jsx
// (lewat lib/unifiedLogin.js) yang menentukan jenis akunnya (admin/app_users
// vs karyawan absen), lalu di sini tinggal dirutekan ke tampilan yang sesuai.
// Daftar kolom eksplisit buat 3 tabel terbesar yang ditarik di loadCore()
// (menggantikan select=*). Hasil audit pemakaian di seluruh src/ (Sept 2026):
// cuma kolom yang benar-benar DIBACA frontend yang ditarik, sisanya (kolom
// yang tidak pernah dirujuk kode) tidak ikut dikirim PostgREST lagi.
// PENTING: kalau nanti ada fitur baru yang baca kolom lain dari items /
// sku_master / penempatan, tambahkan namanya di sini — kalau lupa, field-nya
// akan `undefined` tanpa error apa pun.
const KOLOM_ITEMS = [
  "id", "created_at", "tanggal", "gudang", "jumlah", "jumlah_rusak", "alasan_rusak",
  "harga", "stage", "stage_setelah_rak", "kode_pesanan", "barcode_supplier", "sku",
  "foto_url", "rak_code", "perlu_foto_ulang", "harga_lama_foto", "harga_baru_foto",
  "marketplace_status", "marketplace_uploaded_at",
].join(",");
const KOLOM_SKU_MASTER = [
  "id", "created_at", "sku", "bahan", "peruntukan", "kategori", "subkategori", "model",
  "warna", "ukuran", "harga_asli", "harga_asli_baru", "hpp", "grosir", "tengah", "ecer",
  "stok", "barcode_supplier", "nonaktif",
].join(",");
// Kolom Set (nama, komponen) baru ada setelah supabase/migrations/20261125_master_barang_set.sql dijalankan; sebelum itu
// pemuatan jatuh ke daftar kolom lama supaya aplikasi tidak error.
const KOLOM_SKU_MASTER_SET = KOLOM_SKU_MASTER + ",nama,pelengkap,komponen,jenis_set";
const KOLOM_SKU_MASTER_SET_MINIM = KOLOM_SKU_MASTER + ",nama,komponen,jenis_set";
const KOLOM_PENEMPATAN = ["id", "created_at", "sku", "rak_code", "qty"].join(",");
// Audit pemakaian tabel "suppliers" di seluruh src/ (Sept 2026, lanjutan dari
// audit items/sku_master/penempatan di atas) — cuma 7 kolom ini yang benar-
// benar dibaca/ditulis (SupplierForm, SupplierDatalist, ModelNamaDatalist,
// syncSupplierMaster, SupplierList, filter di PersetujuanRestock). Beda
// dengan pesanan_masuk/rak/master_data yang dioper ke banyak form kompleks
// dengan puluhan kolom & penamaan variabel yang tumpang tindih antar tabel —
// tabel ini kecil & pemakaiannya sempit, jadi lebih aman diaudit sekarang.
const KOLOM_SUPPLIERS = ["id", "kode", "nama", "alamat", "telepon", "catatan", "models"].join(",");
// Sama — audit "rak" (dipakai Rak.jsx/MasterRak/Peta Rak, CetakLabel.jsx,
// TempatkanRakForm/PindahRakForm/AturZonaForm/EditRakForm di forms.jsx &
// ModalRouter.jsx): cuma id/code/meja/baris/zona yang pernah dibaca di
// mana pun. "qty"/"stok"/"sku" yang kelihatan di Rak.jsx sebenarnya BUKAN
// kolom tabel rak — itu dari tabel penempatan/sku_master yang digabung di
// memori (skuForRak/skuDiRak), jadi sengaja TIDAK ikut di sini.
const KOLOM_RAK = ["id", "code", "meja", "baris", "zona"].join(",");
// master_data: dipakai luas (kategori/subkategori/warna/ukuran/rekening,
// dll) tapi tabelnya sendiri sempit — semua POST/PATCH di ModalRouter.jsx
// cuma pernah kirim tipe/kode/label, dan pembacaannya juga cuma 4 kolom ini
// (id dipakai buat React key, tipe buat pengelompokan di loadCore).
const KOLOM_MASTER_DATA = ["id", "tipe", "kode", "label"].join(",");
// Dengan kolom entitas (Master Data kode-SKU per PT, lihat master_data_per_pt.sql).
const KOLOM_MASTER_DATA_PT = KOLOM_MASTER_DATA + ",entitas";

export default function SistemSelmaApp() {
  const [session, setSession] = useState(() => getSession());
  const [absenSession, setAbsenSession] = useState(() => getAbsenSession());

  // Status mode perbaikan (kolom settings.maintenance_mode) — ditarik
  // TERPISAH dari loadCore() di MainApp (yang jauh lebih berat & baru jalan
  // setelah MainApp benar-benar dimount), supaya begitu ketahuan mode ini
  // aktif, MainApp untuk role selain "superappa" tidak sempat dimuat sama
  // sekali. Dicek ulang tiap kali sesi berubah (login/logout) supaya begitu
  // superappa menyalakan/mematikan mode ini, akun lain yang login berikutnya
  // langsung dapat status terbaru.
  const [maintenance, setMaintenance] = useState(false);
  const [checkingMaintenance, setCheckingMaintenance] = useState(false);

  const cekMaintenance = useCallback(async () => {
    setCheckingMaintenance(true);
    try {
      const ent = session?.entitas || "";
      // Mode perbaikan global (semua PT) ATAU khusus PT akun ini (master_data entitas_set "<PT>:perbaikan").
      const [res, perPt] = await Promise.all([
        sb("settings?select=maintenance_mode"),
        ent
          ? sb(`master_data?tipe=eq.entitas_set&kode=eq.${encodeURIComponent(ent + ":perbaikan")}&select=label`)
          : Promise.resolve([]),
      ]);
      setMaintenance(!!res?.[0]?.maintenance_mode || (Array.isArray(perPt) && perPt.some((m) => m.label === "1")));
    } catch {
      // Gagal cek (mis. offline) — biarkan status lama, jangan asal kunci akses.
    } finally {
      setCheckingMaintenance(false);
    }
  }, [session?.entitas]);

  useEffect(() => {
    cekMaintenance();
  }, [cekMaintenance, session, absenSession]);

  // Poll berkala SELAMA ada sesi admin aktif (kecuali "superappa") — supaya
  // begitu superappa MENGAKTIFKAN mode perbaikan dari tab/perangkat lain,
  // user yang SUDAH terlanjur login duluan (dan sedang duduk di MainApp)
  // ikut ketahuan & langsung ditendang (lihat efek logout otomatis di
  // bawah) — bukan cuma dicegah masuk pada login berikutnya. Query yang
  // dipoll cuma 1 kolom kecil (settings.maintenance_mode), jauh lebih
  // ringan daripada grup data MainApp yang mau kita hentikan.
  // Karyawan yang sedang absen SENGAJA tidak ikut dipoll sama sekali —
  // absen harus tetap jalan mulus tanpa gangguan walau mode ini aktif.
  // Dinaikkan dari 8 detik -> 60 detik (Sept 2026, ketahuan dari Log
  // Explorer Supabase: poll 8 detik ini bikin ratusan request/jam per tab
  // yang terbuka, non-stop, dikali berapa pun staf yang lagi login —
  // volume request inilah yang bikin egress PostgREST boros, BUKAN ukuran
  // datanya (cuma 1 kolom boolean per request). Delay maksimal 1 menit buat
  // admin lain ke-logout otomatis setelah superappa aktifkan mode perbaikan
  // masih sangat wajar (dibanding 8 detik yang berlebihan untuk kebutuhan
  // ini). "focus"/"visibilitychange" di bawah tetap bikin pengecekan
  // instan begitu tab dibuka/difokuskan lagi, jadi tidak kerasa lambat
  // buat pemakaian normal sehari-hari.
  const MAINTENANCE_POLL_MS = 60_000;
  useEffect(() => {
    if (!session || session.role === "superappa") return;
    const id = setInterval(cekMaintenance, MAINTENANCE_POLL_MS);
    // Tab yang di-background di-throttle browser (setInterval bisa molor
    // jauh lebih dari 8 detik kalau tab tidak sedang aktif dilihat) — begitu
    // tab ini balik jadi aktif/fokus lagi (switch tab, buka HP lagi, dst),
    // langsung cek ulang instan alih-alih nunggu antrian interval berikutnya.
    const cekUlangKalauAktif = () => {
      if (document.visibilityState === "visible") cekMaintenance();
    };
    document.addEventListener("visibilitychange", cekUlangKalauAktif);
    window.addEventListener("focus", cekUlangKalauAktif);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", cekUlangKalauAktif);
      window.removeEventListener("focus", cekUlangKalauAktif);
    };
  }, [session, cekMaintenance]);

  // Begitu mode perbaikan ketahuan AKTIF untuk sesi yang BUKAN "superappa"
  // — langsung logout PAKSA dari sessionStorage (bukan cuma disembunyikan
  // di balik halaman perbaikan sementara sesinya tetap "nyala" di
  // background). Efeknya dua: (1) kalau tab ini di-refresh, user balik ke
  // Login (bukan otomatis masuk lagi), dan (2) begitu kita render
  // MaintenancePage di bawah (bukan MainApp lagi), semua proses tarik-data
  // MainApp (loadAll & polling internalnya) ikut berhenti seketika karena
  // MainApp-nya sendiri di-unmount — bukan cuma disembunyikan doang.
  useEffect(() => {
    if (maintenance && session && session.role !== "superappa") {
      logout();
    }
  }, [maintenance, session]);

  if (session) {
    // "superappa" (Super Admin tersembunyi) TETAP bisa akses penuh walau
    // mode perbaikan aktif — supaya selalu ada jalan untuk mematikannya
    // lagi lewat Pengaturan > Mode Perbaikan.
    if (maintenance && session.role !== "superappa") {
      return (
        <MaintenancePage
          checking={checkingMaintenance}
          onRetry={cekMaintenance}
          onLogout={() => setSession(null)}
        />
      );
    }
    return <MainApp session={session} onLogout={() => { logout(); setSession(null); }} />;
  }

  // Karyawan absen SENGAJA tidak dicek ke `maintenance` sama sekali di sini
  // — absen harus tetap bisa dilakukan walau mode perbaikan aktif.
  if (absenSession) {
    return (
      <FormAbsen
        session={absenSession}
        onLogout={() => {
          logoutKaryawan();
          setAbsenSession(null);
        }}
      />
    );
  }

  return (
    <Login
      onLogin={(result) => {
        if (result.type === "admin") setSession(result.session);
        else setAbsenSession(result.session);
      }}
    />
  );
}

// Dipisah dari MainApp SENGAJA supaya state buka/tutup sidebar di HP
// (mobileOpen) tidak ikut memicu render ulang seluruh halaman yang sedang
// aktif (mis. tabel Stok/Data Barang yang bisa ribuan baris) — dulu
// mobileOpen disimpan di MainApp yang sama dengan semua data aplikasi,
// jadi tiap klik tombol ☰ ikut me-render ulang SEMUANYA (kerasa lag,
// apalagi di halaman dengan tabel besar). Sekarang mobileOpen cuma dikenal
// komponen ini sendiri — konten halaman (children) sudah "jadi" dari render
// MainApp sebelumnya dan referensinya tidak berubah kalau MainApp sendiri
// tidak re-render, jadi klik ☰ cuma menggeser sidebar tanpa menyentuh
// konten halaman di baliknya. TIDAK ada perubahan tampilan/fitur, murni
// perbaikan kecepatan.
function AppShell({
  active,
  onNavigate,
  badges,
  allowedMenuKeys,
  user,
  onLogout,
  setModal,
  namaToko,
  menuLabel,
  subLabel,
  canSee,
  belumSelesaiCount,
  tanpaRakCount,
  daftarBelumSelesai,
  daftarTanpaRak,
  navigate,
  loadAll,
  loading,
  ptOpsi,
  ptAktif,
  ptAsli,
  onGantiPt,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <Sidebar
        active={active}
        onNavigate={onNavigate}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        badges={badges}
        allowedMenuKeys={allowedMenuKeys}
        user={user}
        onLogout={onLogout}
        setModal={setModal}
        namaToko={namaToko}
      />

      <div className="flex-1 min-w-0">
        {/* Top App Bar Material 3 — selalu tampil di semua halaman (termasuk
            Cetak Label) supaya tombol buka menu di HP tetap bisa diakses.
            Disembunyikan otomatis saat print lewat class print:hidden. */}
        <header className="print:hidden sticky top-0 bg-md-surface z-20 h-16 flex items-center">
          <div className="px-3 w-full flex items-center justify-between gap-4">
            <div className="flex items-center gap-1 min-w-0">
              <MobileMenuButton onClick={() => setMobileOpen(true)} />
              <div className="min-w-0 px-2">
                <div className="text-base font-medium text-md-on-surface truncate">
                  {menuLabel}{subLabel ? <span className="text-md-on-surface-variant font-normal"> / {subLabel}</span> : ""}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {canSee("data-barang") && belumSelesaiCount > 0 && (
                <NotifDaftar
                  ikon={Bell}
                  jumlah={belumSelesaiCount}
                  judul="Barang belum selesai"
                  baris={daftarBelumSelesai}
                  onBukaHalaman={() => navigate("data-barang", null)}
                />
              )}
              {canSee("rak") && (
                <NotifDaftar
                  ikon={MapPin}
                  jumlah={tanpaRakCount}
                  judul="SKU belum punya rak"
                  baris={daftarTanpaRak}
                  onBukaHalaman={() => navigate("rak", "tempatkan")}
                />
              )}
              {ptOpsi && ptOpsi.length > 1 && (
                <select
                  value={ptAktif}
                  onChange={(e) => onGantiPt(e.target.value)}
                  title="PT yang sedang dikelola (semua menu mengikuti PT ini)"
                  className={`text-xs font-medium rounded-md-md px-2 py-1.5 mr-1 max-w-[9rem] sm:max-w-[14rem] border focus:outline-none ${
                    ptAktif === ptAsli
                      ? "bg-md-surface text-md-on-surface border-md-outline-variant"
                      : "bg-amber-500/20 text-amber-600 border-amber-500/60"
                  }`}
                >
                  {ptOpsi.map((e) => (
                    <option key={e.kode} value={e.kode}>
                      {e.label || e.kode}
                    </option>
                  ))}
                </select>
              )}
              <button onClick={loadAll} onMouseDown={rippleEffect} className={iconBtnClass} title="Muat ulang">
                <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
              </button>
            </div>
          </div>
        </header>

        {children}
      </div>
    </>
  );
}

function MainApp({ session, onLogout }) {
  // Menu awal (sebelum master dimuat); daftar final `allowed` (sudah dipotong fitur yang
  // dimatikan untuk perusahaan ini) dihitung setelah state master di bawah.
  const allowedAwal = allowedMenus(session.role, session.entitas);

  // Badge "Chat" di sidebar = jumlah pesan belum dibaca. Polling ringan tiap 20 detik
  // (hanya saat tab terlihat); Chat.jsx memanggil refreshChatBadge() begitu pesan dibaca.
  const [chatBelumDibacaCount, setChatBelumDibacaCount] = useState(0);
  const refreshChatBadge = useCallback(async () => {
    if (!session?.token || document.visibilityState !== "visible") return;
    try { setChatBelumDibacaCount(await chatBelumDibaca()); } catch { /* diam: badge tidak kritis */ }
  }, [session?.token]);
  useEffect(() => {
    refreshChatBadge();
    const t = setInterval(refreshChatBadge, 20000);
    return () => clearInterval(t);
  }, [refreshChatBadge]);

  // Menu terakhir disimpan di sessionStorage supaya begitu halaman di-reload
  // (lihat fungsi navigate di bawah), tampilan langsung kembali ke menu yang
  // baru saja diklik, bukan balik lagi ke dashboard.
  // Landing awal login pakai "dashboard" HANYA untuk role yang dashboard-nya
  // memang halaman utama (superadmin/owner) — role operasional (termasuk
  // gudang) tidak punya akses "dashboard" sama sekali, langsung ke halaman
  // kerja masing-masing (allowed[0]).
  const landingKeDashboard = allowedAwal.includes("dashboard") && ["superadmin", "superappa", "owner"].includes(session.role);
  const [nav, setNav] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("selma-nav") || "null");
      if (saved) {
        // Sub-menu Keuangan/Holding lama (sudah digabung jadi tab) dipetakan ke yang baru.
        const lama = (saved.menu === "keuangan" || saved.menu === "holding") && SUB_KEUANGAN_LAMA[saved.sub];
        let s = lama ? { ...saved, sub: lama.sub } : saved;
        // Menu Holding lama dipecah: halaman grup/antar-entitas sekarang di "Perusahaan Grup".
        if (s.menu === "holding" && ["grup", "antar-entitas"].includes(s.sub)) s = { ...s, menu: "perusahaan" };
        // Penggajian dulu menu sendiri, sekarang sub-menu SDM (key menu "absensi").
        if (s.menu === "penggajian") s = { menu: "absensi", sub: "penggajian" };
        // Transfer Antar Entitas dulu sub-menu Stok, sekarang menu sendiri.
        if (s.menu === "stok" && s.sub === "transfer") s = { menu: "transfer-entitas", sub: null };
        if (allowedAwal.includes(s.menu)) return s;
      }
    } catch {}
    return { menu: landingKeDashboard ? "dashboard" : allowedAwal[0], sub: null };
  });

  const [loading, setLoading] = useState(true);
  // Sudah pernah selesai memuat sekali. Dipakai supaya Dashboard TIDAK dibongkar-pasang oleh layar
  // "Memuat data…" saat akun pusat berpindah ke entitas yang belum punya barang (mis. Holding):
  // kalau dibongkar, pilihan kartu entitas di Dashboard ikut hilang dan terlihat "tidak terjadi apa-apa".
  const [sudahPernahMuat, setSudahPernahMuat] = useState(false);
  useEffect(() => {
    if (!loading) setSudahPernahMuat(true);
  }, [loading]);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [items, setItems] = useState([]);
  const [pesananMasuk, setPesananMasuk] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [skuMaster, setSkuMaster] = useState([]);
  const [rak, setRak] = useState([]);
  const [master, setMaster] = useState({});
  // Judul tab = "<nama akun> · <nama entitas>" (nama, bukan kode); sebelum master termuat memakai "SELMA".
  useJudulTab(session, namaEntitasJudul(master, session?.entitas) || "SELMA");
  // Fitur yang dimatikan Super Appa untuk perusahaan akun ini (master_data tipe "entitas_fitur").
  const fiturMati = useMemo(() => fiturMatiEntitas(master, session.entitas), [master, session.entitas]);
  // Hak akses yang diatur Super Appa (master_data tipe "role_akses") dipasang SEBELUM menu dihitung,
  // jadi allowedMenus/allowedSubMenus di bawah (dan sidebar) langsung memakainya.
  const allowed = useMemo(() => {
    setAksesRole(master?.role_akses);
    return allowedMenus(session.role, session.entitas, fiturMati);
  }, [master, session.role, session.entitas, fiturMati]);
  const [settings, setSettings] = useState(null);
  const [penempatan, setPenempatan] = useState([]);
  // stockHistory di sini SENGAJA cuma baris TERBARU per SKU (dari view
  // stock_history_latest — lihat lib/api.js loadCore), bukan seluruh riwayat
  // — dipakai untuk badge/notifikasi dashboard yang memang cuma butuh
  // kondisi terkini. Riwayat LENGKAP (buat halaman Stok > Riwayat Stok)
  // ditarik terpisah lewat stockHistoryFull, cuma saat halaman itu benar-
  // benar dibuka (lihat loadRiwayatStokFull di bawah) — supaya tabel yang
  // terus bertambah ini tidak ikut ditarik ulang di SETIAP pindah menu.
  const [stockHistory, setStockHistory] = useState([]);
  const [stockHistoryFull, setStockHistoryFull] = useState([]);
  // rakEvents juga cuma baris terbaru per SKU + per rak asal (gabungan dua
  // view rak_events_latest_sku & rak_events_latest_rak_dari) — dipakai murni
  // untuk notifikasi "Cek Marketplace", tidak pernah ditampilkan sebagai
  // daftar utuh di halaman manapun, jadi tabel rak_events aslinya (yang
  // terus bertambah) tidak perlu ditarik penuh sama sekali.
  const [rakEvents, setRakEvents] = useState([]);
  const [barangRusak, setBarangRusak] = useState([]);
  const [marketplaceNotifAck, setMarketplaceNotifAck] = useState([]);
  const [pelangganGrosir, setPelangganGrosir] = useState([]);
  const [tokoGrosir, setTokoGrosir] = useState([]);
  const [produkManualGrosir, setProdukManualGrosir] = useState([]);
  const [pesananGrosir, setPesananGrosir] = useState([]);
  const [pembayaranGrosir, setPembayaranGrosir] = useState([]);
  const [depositGrosir, setDepositGrosir] = useState([]);
  const [keuanganTransaksi, setKeuanganTransaksi] = useState([]);
  const [marketplaceTransaksi, setMarketplaceTransaksi] = useState([]);
  const [absensiRows, setAbsensiRows] = useState([]);
  const [karyawanList, setKaryawanList] = useState([]);
  const [pengajuanRestock, setPengajuanRestock] = useState([]);

  const [modal, setModal] = useState(null); // {type, item}
  // Unduh kode modal di latar belakang SETELAH aplikasi tampil & data mulai dimuat (jeda 4 detik +
  // waktu senggang browser), supaya tidak berebut koneksi dengan data awal di HP.
  useEffect(() => {
    const t = setTimeout(() => {
      const pra = () => { muatModalRouter().catch(() => {}); };
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(pra, { timeout: 8000 });
      else pra();
    }, 4000);
    return () => clearTimeout(t);
  }, []);
  const [saving, setSaving] = useState(false);
  const hasNotifiedRef = useRef(false);
  const hasNotifiedRakRef = useRef(false);

  const showToast = (msg, kind = "ok", duration = 3200) => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), duration);
  };

  // Notifikasi Pengajuan Dana (Perusahaan Grup > Antar Entitas > Pengajuan Dana): akun yang berhak menyetujui
  // (hak yang sama dengan mencatat transfer dari PEMBERI ke PEMINTA) melihat badge di sidebar dan toast begitu
  // ada pengajuan "menunggu". Polling ringan tiap 30 detik (hanya saat tab terlihat) + segera setelah
  // halaman Pengajuan Dana memuat ulang datanya (event "selma:dana-berubah").
  const [danaPerluCount, setDanaPerluCount] = useState(0);
  const danaSebelumnyaRef = useRef(-1);
  const kodeHoldingDana = useMemo(() => kodeHoldingPasti(master?.entitas, master?.entitas_set), [master?.entitas, master?.entitas_set]);
  const bisaLihatDana = allowed.includes("perusahaan") && !!kodeHoldingDana;
  const refreshBadgeDana = useCallback(async () => {
    if (!bisaLihatDana || !session?.token || document.visibilityState !== "visible") return;
    try {
      const rows = (await sb("pengajuan_dana?status=eq.menunggu&select=id,kode,entitas_peminta,entitas_pemberi,jumlah&limit=200")) || [];
      const perlu = rows.filter((p) => bolehTransferAntarEntitas(session.role, p.entitas_pemberi, p.entitas_peminta, kodeHoldingDana, session.entitas));
      setDanaPerluCount(perlu.length);
      const sebelumnya = danaSebelumnyaRef.current;
      danaSebelumnyaRef.current = perlu.length;
      if (perlu.length > 0 && (sebelumnya === -1 || perlu.length > sebelumnya)) {
        const pesan = `${perlu.length} pengajuan dana menunggu persetujuan Anda — buka Perusahaan Grup > Antar Entitas`;
        showToast(pesan, "warn", 7000);
        try {
          if (sebelumnya !== -1 && "Notification" in window && Notification.permission === "granted") new Notification("Pengajuan dana baru", { body: pesan });
        } catch { /* abaikan */ }
      }
    } catch { /* diam: tabel belum ada / jaringan — badge tidak kritis */ }
  }, [bisaLihatDana, session?.token, session?.role, session?.entitas, kodeHoldingDana]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    refreshBadgeDana();
    const t = setInterval(refreshBadgeDana, 30000);
    window.addEventListener("selma:dana-berubah", refreshBadgeDana);
    document.addEventListener("visibilitychange", refreshBadgeDana);
    return () => {
      clearInterval(t);
      window.removeEventListener("selma:dana-berubah", refreshBadgeDana);
      document.removeEventListener("visibilitychange", refreshBadgeDana);
    };
  }, [refreshBadgeDana]);

  // Notifikasi Pesanan Web: HANYA pesanan berstatus "baru". Badge di sidebar = jumlahnya; toast (dan notifikasi
  // browser, kalau sudah diizinkan) muncul saat aplikasi dibuka dan setiap ada pesanan baru masuk. Dicek tiap 30 detik,
  // juga saat tab di belakang. Tabel pesanan_web butuh JWT login, jadi lewat panggil(), bukan sb().
  const [pesananWebBaru, setPesananWebBaru] = useState(0);
  const pesananWebDikenalRef = useRef({ ent: null, ids: null });
  const bisaNotifPesananWeb = allowed.includes("pesanan-web") && !!session?.jwtUser;
  const entPesananWeb = entitasBacaSaatIni();
  const refreshNotifPesananWeb = useCallback(async () => {
    if (!bisaNotifPesananWeb) return setPesananWebBaru(0);
    try {
      const filter = entPesananWeb ? `&entitas=eq.${encodeURIComponent(entPesananWeb)}` : "";
      const rows = (await panggilPesananWeb(`pesanan_web?select=id&status=eq.baru${filter}&order=dibuat.desc&limit=500`)) || [];
      setPesananWebBaru(rows.length);
      const lama = pesananWebDikenalRef.current.ent === entPesananWeb ? pesananWebDikenalRef.current.ids : null;
      pesananWebDikenalRef.current = { ent: entPesananWeb, ids: new Set(rows.map((r) => r.id)) };
      const masuk = lama ? rows.filter((r) => !lama.has(r.id)).length : rows.length;
      if (masuk === 0) return;
      const pesan = `${masuk} pesanan web baru — buka Pesanan Web`;
      showToast(pesan, "warn", 7000);
      if (!lama) return;
      window.dispatchEvent(new Event("selma:pesanan-web-masuk"));
      try {
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("Pesanan web baru", { body: pesan, tag: "selma-pesanan-web", renotify: true });
        }
      } catch { /* abaikan */ }
    } catch { /* diam: tabel belum ada / sesi habis / jaringan — notifikasi tidak kritis */ }
  }, [bisaNotifPesananWeb, entPesananWeb]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    refreshNotifPesananWeb();
    const t = setInterval(refreshNotifPesananWeb, 30000);
    window.addEventListener("selma:pesanan-web-berubah", refreshNotifPesananWeb);
    return () => {
      clearInterval(t);
      window.removeEventListener("selma:pesanan-web-berubah", refreshNotifPesananWeb);
    };
  }, [refreshNotifPesananWeb]);

  // Notifikasi Transfer Barang: badge di sidebar, banner di atas halaman, dan notifikasi browser saat ada
  // yang baru. Hanya untuk akun yang boleh kirim/terima transfer. Dicek tiap 30 detik (juga saat tab di
  // belakang, supaya notifikasi browser tetap muncul) + setiap halaman Transfer Barang memuat ulang datanya.
  const [notifTransfer, setNotifTransfer] = useState({ masuk: [], kembali: [], minta: [] });
  const [tutupNotifTransfer, setTutupNotifTransfer] = useState(false);
  const transferDikenalRef = useRef(null);
  const bisaNotifTransfer = allowed.includes("transfer-entitas") && (bisa(session.role, "stok.transfer_entitas") || bisa(session.role, "stok.validasi_minta"));
  const refreshNotifTransfer = useCallback(async () => {
    if (!bisaNotifTransfer || !session?.token) return;
    try {
      const kosong = { masuk: [], kembali: [] };
      const [transfer, minta] = await Promise.all([
        bisa(session.role, "stok.transfer_entitas") ? muatNotifTransfer().catch(() => kosong) : kosong,
        muatPermintaanPerlu(session.role).catch(() => []), // tabel permintaan_stok boleh belum ada
      ]);
      const data = { ...transfer, minta };
      setNotifTransfer(data);
      const ids = [...data.masuk, ...data.kembali, ...data.minta];
      const dikenal = transferDikenalRef.current;
      transferDikenalRef.current = new Set(ids);
      if (dikenal && ids.some((id) => !dikenal.has(id))) {
        setTutupNotifTransfer(false);
        try {
          if ("Notification" in window && Notification.permission === "granted") {
            new Notification("Transfer Barang", { body: teksNotifTransfer({ masuk: data.masuk.length, kembali: data.kembali.length, minta: data.minta.length }), tag: "selma-transfer", renotify: true });
          }
        } catch { /* abaikan */ }
      }
    } catch { /* diam: tabel belum ada / jaringan — notifikasi tidak kritis */ }
  }, [bisaNotifTransfer, session?.token, session?.role, session?.entitas]);
  useEffect(() => {
    refreshNotifTransfer();
    const t = setInterval(refreshNotifTransfer, 30000);
    window.addEventListener("selma:transfer-berubah", refreshNotifTransfer);
    return () => {
      clearInterval(t);
      window.removeEventListener("selma:transfer-berubah", refreshNotifTransfer);
    };
  }, [refreshNotifTransfer]);
  const jumlahNotifTransfer = notifTransfer.masuk.length + notifTransfer.kembali.length + notifTransfer.minta.length;

  // Setiap pindah menu, datanya tetap di-refresh (loadForMenu()) supaya
  // selalu segar — penting karena sistemnya sering dipakai barengan
  // beberapa staf sekaligus. TAPI sebelumnya ini dilakukan lewat
  // window.location.reload() (reload total browser: layar putih kedip,
  // seluruh JS di-parse ulang dari nol, sesi login di-cek ulang) — sekarang
  // cukup ganti state `nav` dan panggil loadForMenu() di background. Selama
  // data lama masih ada di memori (items.length > 0), tampilan lama tetap
  // kelihatan sambil data baru dimuat (lihat kondisi "loading &&
  // items.length === 0" di bawah), jadi pindah menu jadi terasa instan,
  // bukan nunggu reload total tiap kali. loadForMenu() juga cuma menarik
  // data yang relevan sama menu tujuan (bukan SEMUA tabel), lihat penjelasan
  // lengkap di dekat definisinya.
  const navigate = (menu, sub) => {
    if (!allowed.includes(menu)) return;
    const subs = allowedSubMenus(session.role, menu);
    if (subs && sub && !subs.includes(sub)) return;
    if (menu === "absensi" && sub === "penggajian" && allowed.includes("-penggajian")) return;

    if (menu === nav.menu && (sub || null) === (nav.sub || null)) return; // sudah di menu itu, tidak perlu apa-apa

    try {
      sessionStorage.setItem("selma-nav", JSON.stringify({ menu, sub: sub || null }));
    } catch {}
    setModal(null); // dulu ikut ke-reset otomatis gara-gara reload total — sekarang ditutup manual
    // loadForMenu() cuma nge-branch berdasarkan `menu` (lihat definisinya) —
    // TIDAK PERNAH melihat `sub` sama sekali. Jadi kalau cuma pindah TAB di
    // dalam menu yang sama (mis. Stok Barang -> Stok Menipis -> Riwayat
    // Stok, atau Transaksi -> Laporan Keuangan di Keuangan), data yang mau
    // ditarik ulang 100% SAMA PERSIS dengan yang baru saja ada di memori —
    // sebelumnya ini tetap narik ulang SEMUA tabel grup itu (items, stok,
    // riwayat, dst) tiap kali klik tab, padahal tidak ada yang berubah.
    // Ini kemungkinan besar penyebab utama "lag" sehari-hari, karena
    // pindah-pindah tab jauh lebih sering terjadi daripada pindah menu
    // besar. Begitu benar-benar pindah ke MENU lain, loadForMenu tetap
    // jalan seperti biasa (freshness lintas-staf yang dijaga di sini TIDAK
    // berubah) — cuma reload yang percuma (klik tab tanpa ganti menu) yang
    // dihapus.
    const menuBerubah = menu !== nav.menu;
    setNav({ menu, sub: sub || null });
    if (menuBerubah) {
      loadForMenu(menu);
    }
    // Riwayat Stok butuh data lengkap (bukan cuma yang terbaru per SKU) —
    // ditarik di sini (bukan lewat loadForMenu) supaya HANYA jalan saat
    // sub-halaman ini yang dibuka, tetap kena cache 45 detik yang sama biar
    // tidak ditarik ulang tiap klik tab kalau memang baru saja dimuat.
    if (menu === "stok" && sub === "riwayat") {
      loadRiwayatStokFull();
    }
    // Barang Rusak (Data Barang > Reject) — sama polanya, cuma ditarik saat
    // sub-halaman ini benar-benar dibuka (lihat loadBarangRusak di atas).
    if (menu === "sku-harga" && sub === "reject") {
      loadBarangRusak();
    }
  };

  // Kalau menu yang sedang dibuka ternyata dimatikan untuk perusahaan ini (mis. Super Appa
  // baru mematikan fiturnya, atau menu tersimpan di sessionStorage), pindah ke menu pertama
  // yang masih boleh. Tunggu master selesai dimuat supaya tidak salah pindah saat awal.
  useEffect(() => {
    if (loading || allowed.includes(nav.menu) || !allowed.length) return;
    const tujuan = allowed.includes("dashboard") && ["superadmin", "superappa", "owner"].includes(session.role) ? "dashboard" : allowed[0];
    navigate(tujuan, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, loading, nav.menu]);

  // Aksi satu-klik untuk tahap yang tidak butuh form (marketplace)
  const quickAdvance = async (item, stage) => {
    const patches = {
      marketplace: {
        marketplace_status: "sudah",
        marketplace_uploaded_at: new Date().toISOString(),
        stage: "selesai",
      },
    };
    const messages = {
      marketplace: "Ditandai sudah upload — selesai!",
    };
    try {
      await sb(`items?id=eq.${item.id}`, {
        method: "PATCH",
        body: JSON.stringify(patches[stage]),
      });
      await loadCore(true); // cuma tabel items yang berubah — bagian dari core
      showToast(messages[stage]);
    } catch (e) {
      showToast(e.message || "Gagal menyimpan", "err");
    }
  };

  // Konfirmasi notifikasi "Cek Marketplace" (stok tipis / stok bertambah /
  // rak berubah) — simpan key-nya sebagai "sudah dikonfirmasi". Kalau kena
  // duplikat (mis. sudah diklik dari sesi lain persis di saat yang sama),
  // anggap sukses, cukup refresh datanya. Terima satu key (string) atau
  // banyak key sekaligus (array) — dipakai fitur "bulk aksi" khusus
  // superadmin di halaman Cek Marketplace, dikirim jadi satu kali POST saja.
  const ackNotif = async (keyOrKeys) => {
    const keys = Array.isArray(keyOrKeys) ? keyOrKeys : [keyOrKeys];
    if (keys.length === 0) return;
    try {
      await sb("marketplace_notif_ack?on_conflict=entitas,notif_key", {
        method: "POST",
        prefer: "return=representation,resolution=merge-duplicates",
        body: JSON.stringify(keys.map((k) => ({ notif_key: k }))),
      });
      await loadCore(true); // cuma tabel marketplace_notif_ack yang berubah — bagian dari core
    } catch (e) {
      if (e.pgCode === "23505") {
        await loadCore(true);
        return;
      }
      showToast(e.message || "Gagal menyimpan konfirmasi", "err");
    }
  };

  // ---- Loader per "kelompok data" -----------------------------------------
  // loadAll() (dulu) selalu menarik SEMUA 22 tabel tiap kali pindah menu —
  // termasuk data Grosir/Keuangan/Absensi yang sebenarnya cuma dipakai di
  // halaman masing-masing. Efeknya app kerasa berat terus-menerus (tiap
  // klik menu = 22 request + render ulang semua data), apalagi di WebView
  // Android yang lebih berat dibanding browser desktop.
  // Sekarang dipecah jadi 4 kelompok:
  //  - loadCore()    : dipakai badge sidebar & hampir semua halaman gudang
  //                    (persetujuan restok, barang datang/masuk, data
  //                    barang, sku & harga, stok, rak, cetak label, foto,
  //                    marketplace, pengaturan) — SELALU ditarik tiap
  //                    pindah menu karena badge sidebar butuh ini.
  //  - loadGrosir()  : data modul Grosir saja — cuma ditarik kalau lagi
  //                    buka menu Grosir (atau Dashboard).
  //  - loadKeuangan(): data modul Keuangan saja — cuma ditarik kalau lagi
  //                    buka menu Keuangan (atau Dashboard).
  //  - loadAbsensi() : dipakai HANYA oleh tab "Dashboard Absensi" (halaman
  //                    Absensi sendiri sudah narik datanya sendiri-sendiri,
  //                    lihat pages/Absensi.jsx) — cuma ditarik kalau lagi
  //                    buka Dashboard.
  // loadAll() (gabungan kelimanya) dipakai untuk: load pertama kali app
  // dibuka & tombol "Muat ulang" manual di header — dua tempat yang memang
  // butuh SEMUA grup data sekaligus. Setelah form/modal disimpan/dihapus,
  // dulu juga pakai loadAll (reload={loadAll} di banyak tempat) sehingga
  // tiap Simpan/Hapus menarik ulang ~25 tabel walau cuma satu menu kecil
  // yang lagi dibuka — bikin app kerasa lambat tiap kali submit. Sekarang
  // dipakai reloadCurrentMenu() (bungkus loadForMenu dengan force=true) di
  // situ, supaya cuma grup yang relevan buat menu yang lagi aktif yang
  // ditarik ulang.
  // Cache singkat per grup data — supaya pindah-pindah menu dalam waktu
  // dekat (mis. Dashboard -> Stok -> Dashboard lagi dalam <1 menit) tidak
  // narik ulang tabel yang sama dari nol tiap kali, padahal datanya baru
  // saja diambil. TTL sengaja pendek (bukan cache permanen) supaya sistem
  // tetap terasa "segar" untuk pemakaian barengan banyak staf — cuma
  // menghapus pemborosan pindah-menu yang terjadi dalam hitungan detik,
  // BUKAN mengubah freshness untuk penggunaan normal sehari-hari.
  // Aksi yang menulis data (quickAdvance, ackNotif, & semua form lewat
  // reload={reloadCurrentMenu}) selalu lewat parameter force=true di bawah,
  // jadi TIDAK PERNAH kena skip cache ini — user yang baru saja menyimpan
  // selalu langsung lihat data terbaru miliknya sendiri (untuk grup data
  // yang relevan di menu yang lagi dibuka; grup lain tetap fresh nanti
  // begitu menu itu dibuka, lihat catatan di reloadCurrentMenu).
  // Dinaikkan dari 45 detik -> 90 detik (Sept 2026, lanjutan penekanan
  // egress PostgREST) — trade-off nya: perubahan yang dibuat staf LAIN baru
  // kelihatan maksimal 90 detik kemudian saat pindah menu (bukan 45 detik),
  // TAPI perubahan yang kamu buat SENDIRI tetap langsung kelihatan (lihat
  // reloadCurrentMenu, selalu force=true, tidak kena cache ini). Kalau nanti
  // kerasa data dari staf lain terlalu lama update, turunkan lagi angka ini.
  const CACHE_TTL_MS = 15_000; // dipendekkan dari 90 dtk (Nov 2026): perubahan staf lain & transfer antar entitas terlalu lama terlihat
  const lastLoadedRef = useRef({});
  const masihSegar = (kunci) => Date.now() - (lastLoadedRef.current[kunci] || 0) < CACHE_TTL_MS;
  const tandaiSudahDimuat = (kunci) => {
    lastLoadedRef.current[kunci] = Date.now();
  };

  // Cache 90 detik di atas cuma hidup di memori (lastLoadedRef) — jadi tiap
  // kali browser di-refresh atau menu dibuka di tab/device baru, cache itu
  // "amnesia" (lastLoadedRef.current kosong lagi) dan loadCore() SELALU
  // narik ulang ~13 tabel dari nol walau datanya baru saja diambil beberapa
  // detik sebelumnya. localStorage TIDAK amnesia lintas refresh/tab, jadi
  // dipakai di sini sebagai lapisan cache tambahan KHUSUS untuk grup "core"
  // (loadCore) — grup yang paling sering ditarik karena hampir semua menu
  // butuh dia (lihat loadForMenu). Bukan pengganti cache di atas, cuma
  // nyambungin freshness-nya lintas reload. TTL & semantik force=true tetap
  // sama persis (lihat catatan CACHE_TTL_MS di atas) — cuma sumber "kapan
  // terakhir dimuat & datanya apa" yang ditambah localStorage.
  // Cache dipisah per PT: tanpa ini, akun Alivia yang login di browser yang sama
  // dengan Selma (dalam 90 dtk / 6 jam) ikut menampilkan data cache milik Selma.
  const kunciCacheCore = () => `selma-cache-core-v1-${entitasBacaSaatIni()}`;
  const bacaCacheCoreLokal = () => {
    try {
      const raw = localStorage.getItem(kunciCacheCore());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.disimpanPada !== "number") return null;
      if (Date.now() - parsed.disimpanPada >= CACHE_TTL_MS) return null;
      return parsed;
    } catch {
      // localStorage penuh/diblokir browser/corrupt JSON — anggap saja tidak
      // ada cache, jatuh balik ke fetch normal (tidak pernah bikin error).
      return null;
    }
  };
  // Cache LAMA (lewat TTL, maks 6 jam) dipakai hanya untuk menampilkan
  // sesuatu SEKETIKA setelah refresh browser, sambil data terbaru tetap
  // ditarik di belakang layar (loadCore di bawah TIDAK berhenti di sini).
  // Jadi setelah refresh tidak lagi menatap layar "Memuat data…" sampai
  // semua tabel selesai diunduh.
  const bacaCacheCoreBasi = () => {
    try {
      const raw = localStorage.getItem(kunciCacheCore());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.disimpanPada !== "number" || !parsed.data) return null;
      if (Date.now() - parsed.disimpanPada >= 6 * 60 * 60 * 1000) return null;
      return parsed;
    } catch {
      return null;
    }
  };
  const simpanCacheCoreLokal = (data) => {
    try {
      localStorage.setItem(kunciCacheCore(), JSON.stringify({ disimpanPada: Date.now(), data }));
    } catch {
      // Kalau gagal simpan (mis. quota localStorage penuh), tidak masalah —
      // ini cuma optimisasi, app tetap jalan seperti sebelum ada cache ini,
      // cuma tidak dapat manfaat "skip fetch pas refresh" kali ini saja.
    }
  };

  // Batas bawah default (awal bulan sebelumnya, jadi bulan berjalan + 1
  // bulan ke belakang) buat tabel log yang terus nambah tanpa henti
  // (keuangan_transaksi, marketplace_transaksi, & histori pengajuan_restock
  // yang sudah direspon) — pola sama seperti awalRentangAbsensiDefault di
  // lib/absensi.js. Filter "Bulan & Tahun" di Dashboard ikut dibatasi ke
  // rentang ini juga (dikonfirmasi user, Okt 2026) — kalau nanti perlu
  // lihat lebih jauh ke belakang lagi, naikkan jumlah bulannya di sini.
  const awalRentangEgressDefault = () => {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  // Taruh hasil loadCore (baik dari fetch PostgREST maupun dari cache
  // localStorage, lihat bacaCacheCoreLokal/simpanCacheCoreLokal di atas) ke
  // state — dipisah dari loadCore supaya kedua sumber itu (fetch & cache)
  // pakai jalur setState yang SAMA PERSIS, tidak ada logic yang kegandaan
  // atau ketinggalan salah satu.
  // Penyebab HP "freeze" saat pindah menu: tiap pindah menu (TTL cache 15 dtk) loadCore menarik ulang
  // belasan tabel besar lalu MENIMPA semua state dengan array baru walau isinya sama persis -> seluruh
  // halaman + semua useMemo berat (ribuan SKU) dihitung & digambar ulang di HP. Sekarang state hanya
  // diganti kalau isinya benar-benar berubah (dibandingkan lewat JSON), dan diganti sebagai pembaruan
  // non-mendesak (startTransition) supaya sentuhan/scroll tidak tertahan.
  const jejakCoreRef = useRef({});
  const terapkanDataCore = useCallback((data) => {
    const ganti = (kunci, nilai, setter) => {
      let teks;
      try {
        teks = JSON.stringify(nilai);
      } catch {
        teks = null;
      }
      if (teks !== null && jejakCoreRef.current[kunci] === teks) return;
      jejakCoreRef.current[kunci] = teks;
      setter(nilai);
    };
    daftarkanProfilEntitas(data.masterGrouped || {});
    const masterBaru = lingkupTokoMarketplace(data.masterGrouped || {}, entitasBacaSaatIni());
    startTransition(() => {
      ganti("items", data.items || [], setItems);
      ganti("pesananMasuk", data.pesananMasuk || [], setPesananMasuk);
      ganti("suppliers", data.suppliers || [], setSuppliers);
      ganti("skuMaster", data.skuMaster || [], setSkuMaster);
      ganti("rak", data.rak || [], setRak);
      ganti("master", masterBaru, setMaster);
      ganti("settings", data.settings || null, setSettings);
      ganti("penempatan", data.penempatan || [], setPenempatan);
      ganti("stockHistory", data.stockHistory || [], setStockHistory);
      ganti("rakEvents", data.rakEvents || [], setRakEvents);
      ganti("marketplaceNotifAck", data.marketplaceNotifAck || [], setMarketplaceNotifAck);
      ganti("pengajuanRestock", data.pengajuanRestock || [], setPengajuanRestock);
    });
  }, []);

  const loadCore = useCallback(async (force = false) => {
    if (!force && masihSegar("core")) return;
    // Belum fresh di memori (mis. baru saja refresh browser) — cek dulu
    // localStorage sebelum menembak PostgREST. Kalau force=true (tombol
    // "Muat ulang" atau habis Simpan/Hapus), lewati ini seperti biasa.
    if (!force) {
      const cacheLokal = bacaCacheCoreLokal();
      if (cacheLokal) {
        terapkanDataCore(cacheLokal.data);
        tandaiSudahDimuat("core");
        return;
      }
      // Tidak ada cache segar — kalau ada cache lama, tampilkan dulu
      // (sementara), lalu lanjut tarik data terbaru di bawah.
      const cacheBasi = bacaCacheCoreBasi();
      if (cacheBasi) terapkanDataCore(cacheBasi.data);
    }
    // stock_history & rak_events SENGAJA TIDAK ditarik dari tabel aslinya di
    // sini (keduanya log yang terus bertambah, bisa jadi jauh lebih besar
    // dari tabel lain) — dipakai lewat view *_latest yang cuma balikin 1
    // baris per SKU/rak (lihat hemat_egress_views.sql). Riwayat stok LENGKAP
    // ditarik terpisah oleh loadRiwayatStokFull(), cuma saat halaman Stok >
    // Riwayat Stok dibuka. Ini perubahan Sept 2026 buat menekan PostgREST
    // egress yang sebelumnya ~500MB/hari — dua tabel log inilah biang utamanya.
    const [itemsRes, pesananMasukRes, supplierRes, skuRes, rakRes, masterRes, settingsRes, penempatanRes, historyRes, rakEventsSkuRes, rakEventsRakDariRes, notifAckRes, pengajuanRestockRes] = await Promise.all([
      sbAll(`items?select=${KOLOM_ITEMS}&order=created_at.desc`),
      sbAll("pesanan_masuk?select=*&order=created_at.desc"),
      sbAll(`suppliers?select=${KOLOM_SUPPLIERS}&order=nama`),
      sbAll(`sku_master?select=${KOLOM_SKU_MASTER_SET}&order=created_at.desc`).catch(() =>
        sbAll(`sku_master?select=${KOLOM_SKU_MASTER_SET_MINIM}&order=created_at.desc`).catch(() =>
          sbAll(`sku_master?select=${KOLOM_SKU_MASTER}&order=created_at.desc`)
        )
      ),
      sbAll(`rak?select=${KOLOM_RAK}&order=code`),
      // Kalau kolom entitas belum ada (SQL belum dijalankan), jatuh ke bacaan lama tanpa kolom itu.
      sbAll(`master_data?select=${KOLOM_MASTER_DATA_PT}&order=label`).catch(() =>
        sbAll(`master_data?select=${KOLOM_MASTER_DATA}&order=label`)
      ),
      sb("settings?select=*"),
      sbAll(`penempatan?select=${KOLOM_PENEMPATAN}&order=created_at.desc`),
      sbAll("stock_history_latest?select=*"),
      sbAll("rak_events_latest_sku?select=*"),
      sbAll("rak_events_latest_rak_dari?select=*"),
      // Hanya notif_key yang dipakai (ackedKeys) — kolom lain tidak perlu ikut diunduh.
      sbAll("marketplace_notif_ack?select=notif_key"),
      // Status "menunggu" TETAP ditarik berapa pun umurnya (masih perlu
      // ditindaklanjuti) — cuma histori yang SUDAH direspon (disetujui/
      // ditolak) yang dibatasi ke bulan berjalan + 1 bulan sebelumnya, sesuai
      // kebutuhan riil (badge sidebar cuma butuh yang menunggu; PersetujuanRestock
      // & Dashboard cuma tampilkan histori 10 terakhir / bulan berjalan).
      sbAll(
        `pengajuan_restock?select=*&order=created_at.desc&or=(status.eq.menunggu,created_at.gte.${awalRentangEgressDefault()})`
      ),
    ]);
    const grouped = {};
    // Kode SKU hanya milik PT yang sedang dilihat; tipe global (rekening, entitas, dst) utuh.
    masterDataUntukPT(masterRes, entitasBacaSaatIni()).forEach((m) => {
      grouped[m.tipe] = grouped[m.tipe] || [];
      grouped[m.tipe].push(m);
    });
    const dataCore = {
      items: itemsRes || [],
      pesananMasuk: pesananMasukRes || [],
      suppliers: supplierRes || [],
      skuMaster: skuRes || [],
      rak: rakRes || [],
      masterGrouped: grouped,
      settings: (settingsRes || [])[0] || null,
      penempatan: penempatanRes || [],
      stockHistory: historyRes || [],
      // Gabungan dua view "terbaru" — latestRakEventBySku/latestRakEventByRakDari
      // di lib/marketplaceNotif.js membandingkan created_at sendiri per key,
      // jadi aman digabung begini walau urutannya tidak dijamin selang-seling.
      rakEvents: [...(rakEventsSkuRes || []), ...(rakEventsRakDariRes || [])],
      marketplaceNotifAck: notifAckRes || [],
      pengajuanRestock: pengajuanRestockRes || [],
    };
    simpanCacheCoreLokal(dataCore);
    terapkanDataCore(dataCore);
    tandaiSudahDimuat("core");
  }, []);

  // Dashboard akun Holding (Pemilik/Super Appa): pilih PT yang dilihat. null = PT akun sendiri;
  // "GABUNGAN" = ringkasan keuangan semua PT (data gudang tidak berubah). Pilihan PT lain hanya
  // mengubah BACAAN data gudang (aturEntitasBaca) dan di-reset begitu keluar dari Dashboard.
  // Pemilik/Super Appa membuka Dashboard langsung di mode Gabungan (Ringkasan Grup); akun lain null.
  const bolehPilihPT = ["owner", "superappa"].includes(session.role);
  const PT_AWAL = bolehPilihPT ? "GABUNGAN" : null;
  const [ptLihat, setPtLihat] = useState(PT_AWAL);
  const gantiPtLihat = async (kode) => {
    const sendiri = session.entitas || "OPS";
    const baru = !kode || kode === sendiri ? null : kode;
    aturEntitasBaca(baru && baru !== "GABUNGAN" ? baru : null);
    setPtLihat(baru);
    // Data gudang, grosir & marketplace dibaca per PT di server (aturEntitasBaca), jadi ketiganya
    // harus ditarik ulang saat PT yang dilihat berganti (keuangan disaring di klien, tidak perlu).
    // Absensi ikut ditarik ulang: loadAbsensi membaca PT yang sedang dilihat (lihat di bawah).
    if (baru !== "GABUNGAN") await runLoaders([loadCore, loadGrosir, loadMarketplace, loadAbsensi], true);
  };
  useEffect(() => {
    if (nav.menu !== "dashboard" && ptLihat && ptLihat !== PT_AWAL) {
      aturEntitasBaca(null);
      setPtLihat(PT_AWAL);
      runLoaders([loadCore, loadGrosir, loadMarketplace, loadAbsensi], true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.menu]);

  const loadGrosir = useCallback(async (force = false) => {
    if (!force && masihSegar("grosir")) return;
    const [pelangganRes, tokoRes, produkManualRes, pesananRes, pembayaranRes, depositRes] = await Promise.all([
      sbAll("grosir_pelanggan?select=*&order=nama"),
      sbAll("grosir_toko?select=*&order=nama_toko"),
      sbAll("grosir_produk_manual?select=*&order=nama_produk"),
      sbAll("grosir_pesanan?select=*&order=created_at.desc"),
      sbAll("grosir_pembayaran?select=*&order=created_at.desc"),
      sbAll("grosir_deposit?select=*&order=created_at.desc"),
    ]);
    setPelangganGrosir(pelangganRes || []);
    setTokoGrosir(tokoRes || []);
    setProdukManualGrosir(produkManualRes || []);
    setPesananGrosir(pesananRes || []);
    setPembayaranGrosir(pembayaranRes || []);
    setDepositGrosir(depositRes || []);
    tandaiSudahDimuat("grosir");
  }, []);

  // Riwayat stok LENGKAP (seluruh baris, bukan cuma yang terbaru per SKU) —
  // dulu ikut ditarik di loadCore() SETIAP pindah menu walau cuma dipakai di
  // satu halaman (Stok > Riwayat Stok). Sekarang dipisah jadi loader sendiri,
  // cuma dipanggil saat halaman itu benar-benar dibuka (lihat useEffect di
  // bawah navigate()) — supaya tabel log yang terus bertambah ini tidak ikut
  // membebani egress di menu-menu lain yang sama sekali tidak menampilkannya.
  const loadRiwayatStokFull = useCallback(async (force = false) => {
    if (!force && masihSegar("riwayat-stok")) return;
    const res = await sbAll("stock_history?select=*&order=created_at.desc");
    setStockHistoryFull(res || []);
    tandaiSudahDimuat("riwayat-stok");
  }, []);

  // Riwayat Barang Rusak — dulu ikut ditarik di loadCore() SETIAP pindah
  // menu (termasuk menu yang sama sekali tidak menampilkannya), padahal
  // cuma dipakai di satu halaman (Data Barang > Reject, lihat pages/Rusak.jsx
  // — dicek: TIDAK dipakai di badge/ringkasan Dashboard manapun). Tabel ini
  // terus bertambah seiring waktu (log kerusakan barang, tidak pernah
  // berkurang), jadi dipisah jadi loader sendiri seperti loadRiwayatStokFull,
  // cuma dipanggil saat sub-halaman itu benar-benar dibuka — supaya tidak
  // ikut membebani egress di menu-menu lain.
  const loadBarangRusak = useCallback(async (force = false) => {
    if (!force && masihSegar("barang-rusak")) return;
    const res = await sbAll("barang_rusak?select=*&order=created_at.desc");
    setBarangRusak(res || []);
    tandaiSudahDimuat("barang-rusak");
  }, []);

  const loadKeuangan = useCallback(async (force = false) => {
    if (!force && masihSegar("keuangan")) return;
    // Dibatasi ke bulan berjalan + 1 bulan sebelumnya (bukan seluruh histori)
    // — tabel ini terus nambah tanpa henti; lihat catatan di
    // awalRentangEgressDefault di atas.
    // Keuangan dimuat BULAN INI saja; bulan/tahun lalu ditarik saat user memilihnya
    // (lib/useKeuanganRentang.js). Cache data lama dibuang tiap muat ulang.
    const awalRentang = awalRentangKeuanganDefault();
    resetKeuanganLama();
    const keuanganRes = await sbAll(
      `keuangan_transaksi?select=*&tanggal=gte.${awalRentang}&order=tanggal.desc`
    );
    // Saldo semua transaksi SEBELUM rentang di atas (hasil agregasi kecil dari
    // database, bukan menarik ulang seluruh histori) — supaya saldo per
    // rekening tetap akumulasi seluruh transaksi walau datanya dibatasi.
    // Kalau fungsi database belum dibuat, jangan bikin halaman gagal.
    try {
      const dasar = await sb(`rpc/saldo_rekening_sebelum?p_tanggal=${awalRentang}`);
      const peta = {};
      (dasar || []).forEach((r) => { if (r.rekening) peta[r.rekening] = Number(r.saldo) || 0; });
      setSaldoDasarRekening(awalRentang, peta);
    } catch (e) {
      console.warn("saldo_rekening_sebelum belum tersedia:", e?.message || e);
    }
    setKeuanganTransaksi(keuanganRes || []);
    tandaiSudahDimuat("keuangan");
  }, []);

  // Data modul Marketplace (Shopee/TikTok/Lazada) — lihat catatan lengkap di
  // saldoMarketplace() (lib/api.js). Tabel sendiri, terpisah dari
  // keuangan_transaksi, cuma ditarik kalau lagi buka menu ini (atau dashboard).
  const loadMarketplace = useCallback(async (force = false) => {
    if (!force && masihSegar("marketplace")) return;
    // SEMUA riwayat dimuat (TIDAK dibatasi bulan). Beda dari keuangan_transaksi: saldo toko
    // marketplace = akumulasi pemasukan - iklan - pencairan DARI AWAL (lihat saldoMarketplace di
    // lib/api.js), dan Riwayat di Penjualan > Marketplace harus menampilkan bulan-bulan sebelumnya.
    // Dulu dibatasi 2 bulan (hemat egress) -> riwayat lama hilang & saldo toko ikut salah.
    const res = await sbAll(
      `marketplace_transaksi?select=*&order=tanggal.desc`
    );
    setMarketplaceTransaksi(res || []);
    tandaiSudahDimuat("marketplace");
  }, []);

  const loadAbsensi = useCallback(async (force = false) => {
    if (!force && masihSegar("absensi")) return;
    // Teruskan `force` ke listAbsensi/listKaryawan juga (lib/absensi.js
    // sekarang punya cache singkat sendiri) — supaya "Muat ulang" manual
    // benar-benar narik data baru, bukan ikut kena cache 45 detik di sana.
    // Ringkasan absensi di Dashboard mengikuti PT yang sedang dilihat: akun biasa = PT sendiri;
    // akun Holding (Pemilik/Super Appa) yang memilih PT lain = PT pilihannya (entitasBacaSaatIni
    // membaca override dari aturEntitasBaca, jadi nilainya selalu terbaru walau callback ini stabil).
    // Bukan pilihan di halaman Absensi (halaman itu punya pemilih perusahaan sendiri).
    const entLihat = entitasBacaSaatIni() || session.entitas || ENTITAS_DEFAULT;
    const [absensiRes, karyawanRes] = await Promise.all([listAbsensi(force, entLihat), listKaryawan(force, entLihat)]);
    setAbsensiRows(absensiRes || []);
    setKaryawanList(karyawanRes || []);
    tandaiSudahDimuat("absensi");
  }, []);

  // Bungkus 1+ loader di atas jadi satu pemanggilan dengan indikator
  // loading & error yang seragam — persis perilaku loadAll() yang lama.
  // `force` diteruskan ke tiap loader supaya bisa lewati cache di atas
  // kalau memang perlu data yang benar-benar baru (lihat loadAll).
  const runLoaders = useCallback(async (loaders, force = false) => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all(loaders.map((fn) => fn(force)));
    } catch (e) {
      setError(e.message || "Gagal memuat data");
    } finally {
      setLoading(false);
    }
  }, []);

  // loadAll SELALU force (bypass cache) — sekarang cuma dipakai load pertama
  // app dibuka & tombol "Muat ulang" manual. Refresh setelah form/modal
  // disimpan pakai reloadCurrentMenu() (di bawah loadForMenu), bukan ini lagi.
  const loadAll = useCallback(
    () => runLoaders([loadCore, loadGrosir, loadKeuangan, loadMarketplace, loadAbsensi, loadBarangRusak], true),
    [runLoaders, loadCore, loadGrosir, loadKeuangan, loadMarketplace, loadAbsensi, loadBarangRusak]
  );

  // Data apa saja yang perlu ditarik tergantung menu yang dituju — dashboard
  // butuh semuanya (dia nampilin ringkasan tiap modul dalam beberapa tab),
  // Grosir & Keuangan cuma butuh datanya sendiri (+ core buat badge &
  // data gabungan seperti skuMasterGrosir), sisanya cukup loadCore saja.
  // TIDAK pakai force — kalau grup datanya baru saja dimuat (<45 detik
  // lalu) lewat pindah menu sebelumnya, loader di atas otomatis skip.
  // `force` diteruskan ke runLoaders/tiap loader — dipakai reloadCurrentMenu()
  // di bawah supaya refresh setelah SIMPAN/HAPUS tetap bypass cache 45 detik
  // (sama seperti loadAll dulu), tapi cuma buat grup data yang relevan untuk
  // menu yang lagi dibuka, bukan lagi SEMUA 25 tabel tiap kali.
  const loadForMenu = useCallback(
    (menu, force = false) => {
      if (menu === "dashboard") return runLoaders([loadCore, loadGrosir, loadKeuangan, loadMarketplace, loadAbsensi], force);
      if (menu === "grosir") return runLoaders([loadCore, loadGrosir], force);
      // Pelanggan dulunya sub-menu "grosir" (jadi datanya otomatis ikut ke-load
      // lewat baris di atas) — sekarang menu sendiri, jadi didaftarkan terpisah
      // di sini supaya loadGrosir tetap jalan saat menu ini dibuka langsung.
      if (menu === "pelanggan") return runLoaders([loadCore, loadGrosir], force);
      // Sama seperti "pelanggan" di atas — "toko" (Toko Pengirim) juga dulu
      // sub-menu "grosir", sekarang menu sendiri, jadi didaftarkan terpisah
      // di sini supaya loadGrosir tetap jalan saat menu ini dibuka langsung.
      if (menu === "toko") return runLoaders([loadCore, loadGrosir], force);
      // Reseller pakai data Grosir (pelanggan/produk manual/pesanan/pembayaran/
      // deposit) SEKALIGUS Keuangan (riwayat transaksi ditampilkan di sana) —
      // sebelum ini menu "reseller" tidak terdaftar sama sekali di sini
      // (jatuh ke fallback loadCore saja), makanya dulu masih dipaksa pakai
      // loadAll penuh supaya kedua grup itu ikut ke-refresh setelah simpan.
      if (menu === "reseller") return runLoaders([loadCore, loadGrosir, loadKeuangan], force);
      // loadMarketplace juga ditarik di sini supaya Laporan Keuangan bisa
      // menampilkan info tambahan "Iklan Marketplace" periode berjalan
      // (murni tampilan, tidak ikut dihitung ke saldo/rekening Keuangan).
      if (menu === "keuangan" || menu === "holding" || menu === "perusahaan") return runLoaders([loadCore, loadKeuangan, loadMarketplace], force);
      // Rekap Perpindahan membaca keuangan_transaksi (Uang: Antar Entitas & Transaksi periode terpilih),
      // jadi datanya harus ditarik juga; kalau tidak, hasilnya kosong kecuali menu Keuangan sudah pernah dibuka.
      if (menu === "rekap-perpindahan") return runLoaders([loadCore, loadKeuangan], force);
      // Toko Offline nyatat langsung ke keuangan_transaksi (lihat pages/TokoOffline.jsx)
      // jadi butuh master (rekening/kategori) + riwayat transaksi juga, sama seperti "keuangan".
      if (menu === "toko-offline") return runLoaders([loadCore, loadKeuangan], force);
      // Marketplace butuh master (rekening, buat form Pencairan) + data
      // marketplace_transaksi sendiri. loadKeuangan TIDAK perlu ditarik di
      // sini — pencairan cuma nulis satu baris baru ke keuangan_transaksi,
      // tidak perlu baca isinya dulu.
      if (menu === "penjualan-marketplace") return runLoaders([loadCore, loadMarketplace], force);
      return runLoaders([loadCore], force);
    },
    [runLoaders, loadCore, loadGrosir, loadKeuangan, loadMarketplace, loadAbsensi]
  );

  // Dipakai sebagai `reload` di ModalRouter & tiap halaman (dulu semuanya
  // pakai loadAll langsung) — sekarang setelah SIMPAN/HAPUS cuma menarik
  // ulang grup data yang relevan untuk menu yang SEDANG dibuka (persis
  // logika loadForMenu di atas), bukan lagi SEMUA 25 tabel tiap kali. Tetap
  // force=true supaya cache 45 detik tidak bikin hasil simpanan sendiri
  // ketahan/telat kelihatan. Data grup lain (mis. Keuangan waktu lagi buka
  // Barang Datang) tetap otomatis ke-refresh nanti begitu user pindah ke
  // menu itu (lihat navigate() -> loadForMenu), jadi tidak ada yang jadi
  // basi permanen — cuma tidak lagi ditarik sia-sia di menu yang tidak
  // menampilkannya.
  const reloadCurrentMenu = useCallback(() => {
    const p = [loadForMenu(nav.menu, true)];
    // Reject (Data Barang > Reject) punya aksi hapus/tambah catatan rusak
    // langsung di halamannya sendiri — loadForMenu("sku-harga") TIDAK ikut
    // menarik loadBarangRusak lagi (lihat catatan di loadBarangRusak),
    // jadi ditambahkan manual di sini supaya catatan yang baru
    // disimpan/dihapus langsung kelihatan tanpa pindah menu dulu.
    if (nav.menu === "sku-harga" && nav.sub === "reject") p.push(loadBarangRusak(true));
    return Promise.all(p);
  }, [loadForMenu, nav.menu, nav.sub, loadBarangRusak]);

  useEffect(() => {
    // Sengaja cuma sekali saat app pertama dibuka, pakai menu awal (nav.menu)
    // saat itu — pindah menu berikutnya sudah ditangani fungsi navigate().
    // eslint-disable-next-line react-hooks/exhaustive-deps
    loadForMenu(nav.menu);
    // Kalau nav awal (dipulihkan dari sessionStorage) memang sudah di Riwayat
    // Stok — mis. user reload browser di halaman itu — riwayat lengkapnya
    // perlu ditarik juga di sini, karena navigate() (yang biasanya menangani
    // ini) tidak ikut kepanggil saat mount pertama.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    if (nav.menu === "stok" && nav.sub === "riwayat") loadRiwayatStokFull();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    if (nav.menu === "sku-harga" && nav.sub === "reject") loadBarangRusak();
  }, []);

  // Seluruh badge/ringkasan/notifikasi di bawah ini dihitung ulang dari
  // tabel-tabel inti (items, skuMaster, rak, penempatan, dst) — beberapa di
  // antaranya (rakTerpakai, cariPerluDitempatkanUlang, dst) melakukan
  // pencarian bolak-balik antar array (bukan cuma satu kali lewat), jadi
  // biayanya naik seiring jumlah SKU/rak/barang. SEBELUMNYA blok ini dihitung
  // ulang setiap kali MainApp render — termasuk untuk hal yang sama sekali
  // tidak menyentuh tabel-tabel ini (buka/tutup modal, pindah tab, dsb),
  // jadi kerasa lag tiap klik begitu jumlah data sudah banyak. Sekarang
  // dibungkus useMemo supaya cuma dihitung ulang kalau salah satu tabel
  // sumbernya (items/skuMaster/rak/penempatan/marketplaceNotifAck/
  // stockHistory/rakEvents/pengajuanRestock) benar-benar berubah — isi &
  // urutan perhitungannya PERSIS SAMA seperti sebelumnya, cuma waktu
  // eksekusinya yang berubah (di-cache, bukan diulang tiap render).
  const derived = useMemo(() => {
    const stageCounts = STAGE_ORDER.reduce((acc, s) => {
      acc[s] = items.filter((i) => i.stage === s).length;
      return acc;
    }, {});
    // Set / SKU Induk (kolom komponen terisi) tidak punya stok sendiri -> jangan ikut hitungan & notifikasi stok.
    const skuReal = skuMaster.filter((s) => !Array.isArray(s.komponen));
    const totalStok = skuReal.reduce((a, s) => a + (s.stok || 0), 0);

    // SKU yang sudah tuntas alur barangnya (stage "selesai" — sama dengan sudah
    // diupload ke marketplace, lihat quickAdvance) — inilah barang yang boleh
    // dipilih untuk transaksi Grosir. Ditandai lewat flag "siapGrosir" di
    // skuMaster (bukan filter array) supaya skuMaster tetap utuh dipakai
    // halaman lain (SKU & Harga, Stok, Rak, Marketplace, Laporan, dll).
    const skuSelesaiSet = new Set(
      items.filter((i) => i.stage === "selesai" && i.sku).map((i) => i.sku)
    );
    const skuMasterGrosir = skuMaster.map((s) => ({ ...s, siapGrosir: skuSelesaiSet.has(s.sku) }));
    const belumSelesaiCount = items.filter((i) => i.stage !== "selesai").length;

    // SKU tanpa rak = barang yang belum pernah ditempatkan + SKU yang rak lamanya
    // sudah ditimpa SKU lain (butuh ditempatkan ulang).
    const perluRakUlang = cariPerluDitempatkanUlang(skuMaster, penempatan);
    const tanpaRakCount = stageCounts.rak + perluRakUlang.length;
    // Rak Terpakai (Dashboard) = rak yang benar-benar masih diisi SKU berstok > 0,
    // pakai logika yang SAMA dengan Peta Rak supaya angkanya selalu sinkron.
    const rakTerpakaiList = rakTerpakai(rak, penempatan, skuMaster);
    const rakTerpakaiCount = rakTerpakaiList.length;
    // Rak Kosong (Dashboard) = rak yang terdaftar tapi tidak ada di daftar rak terpakai.
    const idRakTerpakai = new Set(rakTerpakaiList.map((t) => t.id));
    const rakKosong = rak.filter((r) => !idRakTerpakai.has(r.id));
    // Sisa di Gudang = SKU berstok yang belum sepenuhnya masuk rak (belum pernah
    // ditempatkan, atau rak yang biasa dipakai sudah penuh sehingga sisanya nyangkut).
    const sisaGudangList = barangSisaDiGudang(skuMaster, rak, penempatan);
    // Cek Marketplace — notifikasi stok tipis/habis, stok bertambah, dan rak
    // berubah, dikurangi yang sudah dikonfirmasi (marketplace_notif_ack).
    const ackedKeys = new Set((marketplaceNotifAck || []).map((a) => a.notif_key));
    const historyMap = latestHistoryBySku(stockHistory);
    const notifTipis = computeStokTipisNotifs(skuReal, historyMap).filter((n) => !ackedKeys.has(n.key));
    const notifTambah = computeStokTambahNotifs(skuReal, historyMap).filter((n) => !ackedKeys.has(n.key));
    const notifRak = computeRakBerubahNotifs(skuMaster, rak, penempatan).filter((n) => !ackedKeys.has(n.key));
    const notifRakPindah = computeRakPindahNotifs(rakEvents).filter((n) => !ackedKeys.has(n.key));
    const notifRakKosong = computeRakKosongNotifs(rak, penempatan, rakEvents).filter((n) => !ackedKeys.has(n.key));
    const cekMarketplaceCount =
      notifTipis.length + notifTambah.length + notifRak.length + notifRakPindah.length + notifRakKosong.length;

    const stokMenipisCount = skuReal.filter(
      (s) => !s.nonaktif && Number(s.stok || 0) <= AMBANG_MENIPIS_RESTOCK
    ).length;

    // Badge di menu "Persetujuan Restok" (sidebar) = jumlah pengajuan restock
    // yang masih "menunggu" — supaya owner/superadmin langsung lihat ada yang
    // perlu ditinjau tanpa harus buka halamannya dulu (reminder pasif, bukan
    // notifikasi push — cukup untuk kasus ini karena menu ini memang sudah
    // dibatasi hanya untuk role owner/superadmin di ROLE_MENUS).
    const pengajuanMenungguCount = (pengajuanRestock || []).filter((p) => p.status === "menunggu").length;

    const sidebarBadges = withParentBadges(NAV, {
      "persetujuan-restock": pengajuanMenungguCount,
      "perusahaan.antar-entitas": danaPerluCount,
      "transfer-entitas": jumlahNotifTransfer,
      "pesanan-web.pesanan": pesananWebBaru,
      "sku-harga.buat": stageCounts.sku,
      "rak.tempatkan": tanpaRakCount,
      "rak.gudang": sisaGudangList.length,
      "stok.menipis": stokMenipisCount,
      foto: stageCounts.verifikasi,
      "marketplace.belum": stageCounts.marketplace,
      "marketplace.cek": cekMarketplaceCount,
    });
    const belumSelesaiBreakdown = STAGE_ORDER.filter((s) => s !== "selesai")
      .map((s) => ({ label: STAGE_META[s]?.label || s, count: stageCounts[s] }))
      .filter((s) => s.count > 0);

    return {
      stageCounts,
      totalStok,
      skuMasterGrosir,
      belumSelesaiCount,
      perluRakUlang,
      tanpaRakCount,
      rakTerpakaiList,
      rakTerpakaiCount,
      rakKosong,
      sisaGudangList,
      notifTipis,
      notifTambah,
      notifRak,
      notifRakPindah,
      notifRakKosong,
      cekMarketplaceCount,
      stokMenipisCount,
      pengajuanMenungguCount,
      sidebarBadges,
      belumSelesaiBreakdown,
    };
  }, [items, skuMaster, rak, penempatan, marketplaceNotifAck, stockHistory, rakEvents, pengajuanRestock, danaPerluCount, jumlahNotifTransfer, pesananWebBaru]);

  const {
    stageCounts,
    totalStok,
    skuMasterGrosir,
    belumSelesaiCount,
    perluRakUlang,
    tanpaRakCount,
    rakTerpakaiList,
    rakTerpakaiCount,
    rakKosong,
    sisaGudangList,
    notifTipis,
    notifTambah,
    notifRak,
    notifRakPindah,
    notifRakKosong,
    cekMarketplaceCount,
    stokMenipisCount,
    pengajuanMenungguCount,
    sidebarBadges,
    belumSelesaiBreakdown,
  } = derived;

  // Akun pusat yang sedang MELIHAT PT lain di Dashboard: angka/notifikasi gudang (badge menu, lonceng,
  // toast "belum selesai") milik PT itu, bukan tugas akun ini, jadi tidak ditampilkan.
  const lihatPTLain = !!ptLihat && ptLihat !== "GABUNGAN";

  // Notif sekali saat data pertama kali selesai dimuat (bukan tiap reload manual).
  useEffect(() => {
    if (!loading && !lihatPTLain && !hasNotifiedRef.current && items.length > 0) {
      hasNotifiedRef.current = true;
      if (belumSelesaiCount > 0) {
        const rincian = belumSelesaiBreakdown
          .map((s) => `${s.count} di ${s.label}`)
          .join(", ");
        showToast(`${belumSelesaiCount} barang belum selesai: ${rincian}`, "warn", 6000);
      }
    }
  }, [loading, items, belumSelesaiCount, lihatPTLain]);

  // Notif terpisah khusus SKU tanpa rak — digeser sedikit biar tidak tabrakan
  // dengan toast "belum selesai" di atas (toast cuma bisa tampil satu per waktu).
  useEffect(() => {
    if (!loading && !lihatPTLain && !hasNotifiedRakRef.current && items.length > 0) {
      hasNotifiedRakRef.current = true;
      if (tanpaRakCount > 0) {
        const delay = belumSelesaiCount > 0 ? 6300 : 0;
        setTimeout(() => {
          showToast(`${tanpaRakCount} SKU belum punya rak — cek Tempatkan Barang`, "warn", 5000);
        }, delay);
      }
    }
  }, [loading, items, tanpaRakCount, belumSelesaiCount, lihatPTLain]);

  const { menuLabel, subLabel } = findNavLabel(nav.menu, nav.sub);
  const canSee = (menuKey) => allowed.includes(menuKey);
  const canSeeSub = (menuKey, subKey) => {
    if (!subKey) return true;
    if (menuKey === "absensi" && subKey === "penggajian" && allowed.includes("-penggajian")) return false;
    const subs = allowedSubMenus(session.role, menuKey);
    return !subs || subs.includes(subKey);
  };

  return (
    <div className="min-h-screen print:min-h-0 bg-md-surface text-md-on-surface font-sans flex print:block overflow-x-clip">
      <AppShell
        active={nav}
        onNavigate={navigate}
        badges={lihatPTLain ? { chat: chatBelumDibacaCount, ...(danaPerluCount ? { "perusahaan.antar-entitas": danaPerluCount } : {}), ...(pesananWebBaru ? { "pesanan-web": pesananWebBaru, "pesanan-web.pesanan": pesananWebBaru } : {}) } : { ...sidebarBadges, chat: chatBelumDibacaCount }}
        allowedMenuKeys={allowed}
        user={session}
        onLogout={onLogout}
        setModal={setModal}
        namaToko={
          session.entitas && session.entitas !== ENTITAS_HOLDING && session.entitas !== kodeHoldingPasti(master?.entitas, master?.entitas_set)
            ? namaStoreEntitas(master, session.entitas)
            : null
        }
        menuLabel={menuLabel}
        subLabel={subLabel}
        canSee={canSee}
        belumSelesaiCount={lihatPTLain ? 0 : belumSelesaiCount}
        tanpaRakCount={lihatPTLain ? 0 : tanpaRakCount}
        // Fungsi (bukan array) supaya daftarnya baru disusun saat panelnya dibuka.
        daftarBelumSelesai={() =>
          lihatPTLain ? [] : items.filter((i) => i.stage !== "selesai").map((i) => ({
            id: i.id,
            judul: i.sku || i.barcode_supplier || "Belum ada SKU",
            ket: [STAGE_META[i.stage]?.label || i.stage, i.gudang, i.tanggal].filter(Boolean).join(" · "),
            kanan: `${i.jumlah ?? 0} pcs`,
          }))
        }
        daftarTanpaRak={() =>
          lihatPTLain ? [] : [
            ...items.filter((i) => i.stage === "rak").map((i) => ({
              id: `baru-${i.id}`,
              judul: i.sku || i.barcode_supplier || "Belum ada SKU",
              ket: ["Belum ditempatkan", i.gudang, i.tanggal].filter(Boolean).join(" · "),
              kanan: `${i.jumlah ?? 0} pcs`,
            })),
            ...perluRakUlang.map((p) => ({
              id: `ulang-${p.sku}`,
              judul: p.sku,
              ket: `Rak lama ${p.rakLama} sudah dipakai ${p.ditimpaOleh}`,
              kanan: `${p.stok} pcs`,
            })),
          ]
        }
        navigate={navigate}
        loadAll={loadAll}
        loading={loading}
        ptOpsi={session.role === "superappa" ? master?.entitas || [] : null}
        ptAktif={session.entitas || ENTITAS_DEFAULT}
        ptAsli={ptAsliSesi()}
        onGantiPt={(kode) => {
          if (gantiPtSesi(kode)) window.location.reload();
        }}
      >
        <main className="px-5 py-6 w-full print:p-0">
          {/* Pengingat gajian: Sabtu/Minggu (mingguan) dan tanggal 23 (bulanan). Hanya untuk yang boleh mengelola gaji. */}
          <PengingatGaji
            bolehKelola={canSee("absensi") && canSeeSub("absensi", "penggajian") && bisa(session.role, "penggajian.ubah")}
            menuAktif={nav.menu === "absensi" && nav.sub === "penggajian" ? "penggajian" : nav.menu}
            onNavigate={navigate}
          />
          {!lihatPTLain && !tutupNotifTransfer && jumlahNotifTransfer > 0 && nav.menu !== "transfer-entitas" && (
            <NotifTransfer
              data={notifTransfer}
              onBuka={() => navigate("transfer-entitas")}
              onTutup={() => setTutupNotifTransfer(true)}
            />
          )}
          {error && (
            <div className="mb-4 flex items-center gap-2 bg-md-error-container text-md-on-error-container text-sm px-4 py-3 rounded-md-md">
              <AlertCircle size={16} /> {error}
            </div>
          )}

          {loading && items.length === 0 && !(nav.menu === "dashboard" && sudahPernahMuat) ? (
            <div className="flex items-center justify-center py-24 text-md-on-surface-variant gap-2 text-sm">
              <Loader2 size={18} className="animate-spin" /> Memuat data…
            </div>
          ) : !canSee(nav.menu) || !canSeeSub(nav.menu, nav.sub) ? (
            <div className="flex items-center justify-center py-24 text-md-on-surface-variant text-sm">
              Anda tidak punya akses ke halaman ini.
            </div>
          ) : (
            <ErrorBoundary key={`${nav.menu}/${nav.sub || ""}`}>
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-24 text-md-on-surface-variant gap-2 text-sm">
                  <Loader2 size={18} className="animate-spin" /> Memuat halaman…
                </div>
              }
            >
              {/* Dibungkus div ber-key menu/sub: tiap pindah menu/tab isi halaman memudar masuk (lihat .halaman-masuk di index.css). */}
              <div key={`${nav.menu}/${nav.sub || ""}`} className="halaman-masuk">
              {nav.menu === "dashboard" && (
                <Dashboard
                  stageCounts={stageCounts}
                  skuCount={skuMaster.length}
                  totalStok={totalStok}
                  rakCount={rakTerpakaiCount}
                  rakKosong={rakKosong}
                  items={items}
                  skuMaster={skuMaster}
                  onNavigate={navigate}
                  setModal={setModal}
                  pesananMasuk={pesananMasuk}
                  penempatan={penempatan}
                  pesananGrosir={pesananGrosir}
                  pembayaranGrosir={pembayaranGrosir}
                  depositGrosir={depositGrosir}
                  pelangganGrosir={pelangganGrosir}
                  keuanganTransaksi={keuanganTransaksi}
                  marketplaceTransaksi={marketplaceTransaksi}
                  master={master}
                  absensiRows={absensiRows}
                  karyawanList={karyawanList}
                  pengajuanRestock={pengajuanRestock}
                  entitas={session.entitas || "OPS"}
                  bolehPilihPT={bolehPilihPT}
                  ptLihat={ptLihat}
                  onGantiPT={gantiPtLihat}
                />
              )}
              {nav.menu === "persetujuan-restock" && (
                <PersetujuanRestock
                  pengajuanRestock={pengajuanRestock}
                  session={session}
                  setModal={setModal}
                  filterJenis={nav.sub}
                  onNavigate={navigate}
                  skuMaster={skuMaster}
                  items={items}
                  suppliers={suppliers}
                  pesananMasuk={pesananMasuk}
                  master={master}
                />
              )}
              {nav.menu === "barang-datang" && nav.sub === "habis-pakai" && (
                <BelanjaHabisPakai
                  suppliers={suppliers}
                  master={master}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  session={session}
                />
              )}
              {nav.menu === "barang-datang" && nav.sub === "aset" && <Aset />}
              {nav.menu === "barang-datang" && nav.sub !== "habis-pakai" && nav.sub !== "aset" && (
                <BarangDatang
                  sub={nav.sub || "datang"}
                  pesananMasuk={pesananMasuk}
                  suppliers={suppliers}
                  setModal={setModal}
                />
              )}
              {nav.menu === "barang-masuk" && (
                <BarangMasuk items={items} setModal={setModal} />
              )}
              {nav.menu === "data-barang" && (
                <DataBarang items={items} penempatan={penempatan} skuMaster={skuMaster} setModal={setModal} />
              )}
              {nav.menu === "sku-harga" && (
                <SkuHarga
                  settings={settings}
                  sub={nav.sub || "buat"}
                  items={items}
                  skuMaster={skuMaster}
                  master={master}
                  penempatan={penempatan}
                  setModal={setModal}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  session={session}
                  barangRusak={barangRusak}
                  pesananMasuk={pesananMasuk}
                />
              )}
              {nav.menu === "transfer-entitas" && (
                <TransferEntitas
                  skuMaster={skuMaster}
                  penempatan={penempatan}
                  master={master}
                  session={session}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                />
              )}
              {nav.menu === "stok" && (
                <Stok
                  sub={nav.sub || "barang"}
                  skuMaster={skuMaster}
                  penempatan={penempatan}
                  stockHistory={stockHistoryFull}
                  pengajuanRestock={pengajuanRestock}
                  session={session}
                  setModal={setModal}
                  master={master}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                />
              )}
              {nav.menu === "rak" && (
                <Rak
                  sub={nav.sub || "tempatkan"}
                  items={items}
                  rak={rak}
                  penempatan={penempatan}
                  skuMaster={skuMaster}
                  master={master}
                  pengajuanRestock={pengajuanRestock}
                  session={session}
                  setModal={setModal}
                />
              )}
              {nav.menu === "cetak-label" && (
                <CetakLabel items={items} skuMaster={skuMaster} penempatan={penempatan} rak={rak} master={master} />
              )}
              {nav.menu === "foto" && (
                <FotoProduk items={items} setModal={setModal} skuMaster={skuMaster} settings={settings} />
              )}
              {nav.menu === "marketplace" && (
                <Marketplace
                  sub={nav.sub || "belum"}
                  items={items}
                  quickAdvance={quickAdvance}
                  setModal={setModal}
                  skuMaster={skuMaster}
                  rak={rak}
                  penempatan={penempatan}
                  stockHistory={stockHistory}
                  navigate={navigate}
                  notifTipis={notifTipis}
                  notifTambah={notifTambah}
                  notifRak={notifRak}
                  notifRakPindah={notifRakPindah}
                  notifRakKosong={notifRakKosong}
                  ackNotif={ackNotif}
                  session={session}
                />
              )}
              {nav.menu === "grosir" && (
                <Grosir
                  sub={nav.sub || "semua-pesanan"}
                  pelangganGrosir={pelangganGrosir}
                  tokoGrosir={tokoGrosir}
                  produkManualGrosir={produkManualGrosir}
                  skuMaster={skuMasterGrosir}
                  pesananGrosir={pesananGrosir}
                  pembayaranGrosir={pembayaranGrosir}
                  depositGrosir={depositGrosir}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  setModal={setModal}
                />
              )}
              {nav.menu === "pelanggan" && (
                <PelangganList
                  pelangganGrosir={pelangganGrosir}
                  pesananGrosir={pesananGrosir}
                  pembayaranGrosir={pembayaranGrosir}
                  depositGrosir={depositGrosir}
                  setModal={setModal}
                />
              )}
              {nav.menu === "toko" && (
                <TokoList tokoGrosir={tokoGrosir} setModal={setModal} />
              )}
              {nav.menu === "pesanan-web" && <PesananWeb sub={nav.sub || "pesanan"} showToast={showToast} />}
              {nav.menu === "toko-offline" && (
                <TokoOffline
                  sub={nav.sub || "input-harian"}
                  master={master}
                  keuanganTransaksi={keuanganTransaksi}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                />
              )}
              {nav.menu === "penjualan-marketplace" && (
                <Penjualanmarketplace
                  sub={nav.sub || "shopee"}
                  marketplaceTransaksi={marketplaceTransaksi}
                  master={master}
                  skuMaster={skuMaster}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  setModal={setModal}
                />
              )}
              {nav.menu === "scan-resi" && (
                <ScanResi sub={nav.sub || "scan"} session={session} showToast={showToast} />
              )}
              {nav.menu === "urut-resi" && <UrutResi showToast={showToast} />}
              {nav.menu === "reseller" && (
                <Reseller
                  sub={nav.sub || "toko"}
                  pelangganGrosir={pelangganGrosir}
                  produkManualGrosir={produkManualGrosir}
                  skuMaster={skuMasterGrosir}
                  penempatan={penempatan}
                  pesananGrosir={pesananGrosir}
                  pembayaranGrosir={pembayaranGrosir}
                  depositGrosir={depositGrosir}
                  keuanganTransaksi={keuanganTransaksi}
                  session={session}
                  master={master}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  setModal={setModal}
                />
              )}
              {nav.menu === "keuangan" && (
                <Keuangan
                  mode="ops"
                  sub={nav.sub || "transaksi"}
                  session={session}
                  keuanganTransaksi={keuanganTransaksi}
                  pesananMasuk={pesananMasuk}
                  marketplaceTransaksi={marketplaceTransaksi}
                  master={master}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  setModal={setModal}
                />
              )}
              {nav.menu === "perusahaan" && (
                <Keuangan
                  mode="grup"
                  navigasi={navigate}
                  sub={nav.sub || "grup"}
                  session={session}
                  keuanganTransaksi={keuanganTransaksi}
                  pesananMasuk={pesananMasuk}
                  marketplaceTransaksi={marketplaceTransaksi}
                  master={master}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  setModal={setModal}
                />
              )}
              {nav.menu === "holding" && (
                <Keuangan
                  mode="holding"
                  navigasi={navigate}
                  sub={nav.sub || "transaksi"}
                  session={session}
                  keuanganTransaksi={keuanganTransaksi}
                  pesananMasuk={pesananMasuk}
                  marketplaceTransaksi={marketplaceTransaksi}
                  master={master}
                  reload={reloadCurrentMenu}
                  showToast={showToast}
                  setModal={setModal}
                />
              )}
              {nav.menu === "rekap-perpindahan" && (
                <RekapPerpindahan keuanganTransaksi={keuanganTransaksi} master={master} session={session} showToast={showToast} />
              )}
              {nav.menu === "absensi" && nav.sub === "penggajian" && (
                <Penggajian session={session} master={master} showToast={showToast} />
              )}
              {nav.menu === "absensi" && nav.sub !== "penggajian" && (
                <Absensi sub={nav.sub || "rekap"} showToast={showToast} session={session} master={master} />
              )}
              {nav.menu === "pengaturan" && (
                <Pengaturan settings={settings} reload={reloadCurrentMenu} showToast={showToast} session={session} />
              )}
              {nav.menu === "panduan" && <Panduan session={session} />}
              {nav.menu === "chat" && <Chat session={session} showToast={showToast} onBacaBerubah={refreshChatBadge} />}
              </div>
            </Suspense>
            </ErrorBoundary>
          )}
        </main>
      </AppShell>

      {modal && (
        <Suspense fallback={null}>
        <ModalRouter
          modal={modal}
          setModal={setModal}
          master={master}
          settings={settings}
          rakList={rak}
          skuMaster={skuMasterGrosir}
          penempatan={penempatan}
          items={items}
          pesananMasuk={pesananMasuk}
          suppliers={suppliers}
          keuanganTransaksi={keuanganTransaksi}
          marketplaceTransaksi={marketplaceTransaksi}
          saving={saving}
          setSaving={setSaving}
          reload={reloadCurrentMenu}
          showToast={showToast}
          session={session}
          quickAdvance={quickAdvance}
          pelangganGrosir={pelangganGrosir}
          tokoGrosir={tokoGrosir}
          produkManualGrosir={produkManualGrosir}
          pesananGrosir={pesananGrosir}
          pembayaranGrosir={pembayaranGrosir}
          depositGrosir={depositGrosir}
        />
        </Suspense>
      )}

      {/* Snackbar Material 3 — sudut kecil (4px, khas snackbar, beda dari
          dialog/kartu yang membulat besar), permukaan inverse + elevation 3. */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 max-w-xs px-4 py-3.5 rounded-md-xs text-sm font-medium shadow-elevation-3 z-50 ${
            toast.kind === "ok"
              ? "bg-emerald-200 text-emerald-950"
              : toast.kind === "warn"
              ? "bg-md-primary text-md-on-primary"
              : "bg-md-error-container text-md-on-error-container"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
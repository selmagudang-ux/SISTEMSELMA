import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, ScanLine, Plus, Minus, Trash2, RefreshCw, ShoppingCart, ChevronDown, Loader2, AlertCircle, Tag, BadgePercent, CloudUpload, CloudDownload, Users, PencilLine, X } from "lucide-react";
import { sb, sbAll, fmtRp, nextKode } from "../../lib/api";
import { kasirModeMaster, kasirModeOtomatis, bisa } from "../../lib/constants";
import { ScanKameraModal } from "../../components/ScanKamera";
import { hitungItem, hitungKeranjang, buatJerami, namaTampil } from "./kasirHitung";
import { muatPromoKasir, petaPromoAktif, tanggalHariIni as tanggalHariIniKasir, hargaSetelahPromo, labelDiskon, tglPendek, muatDataPaket, paketKeBarisPromo, paketBerlaku, statusPaket, normKat } from "./kasirPromo";
import ModalBayar from "./ModalBayar";
import { buatKunci } from "./kasirApi";
import { usePromoGrosir, useMinQtyEcer, hitungPromoGrosir, labelPromo } from "../../lib/promoGrosir";
import { simpanKeranjangTersimpan, hapusKeranjangTersimpan, muatKeranjangTersimpan } from "./kasirKeranjang";
import KeranjangTersimpan from "./KeranjangTersimpan";
import ModalItemManual from "./ModalItemManual";
import PilihPelanggan, { kunciHargaPelanggan, LABEL_KATEGORI_PELANGGAN, warnaKategori } from "./PilihPelanggan";
import {
  useStatusKasir,
  statusSekarang,
  simpanCacheEnt,
  bacaCacheEnt,
  qtyDiAntrian,
  adalahGalatJaringan,
  tandaiOnline,
  tandaiOffline,
  padaTersinkron,
  hangatkanCache,
} from "./kasirOffline";

// =========================================================
// KASIR — LAYAR KASIR INTI (fase 2)
// Cari/scan SKU -> keranjang -> diskon -> total.
// Barang & harga jual = Master Barang TOKO (master_toko: harga_jual, stok toko), terpisah
// dari Master Barang gudang. (Role dengan hak akses "kasir.dari_master" memakai mode Master Barang: lihat KOLOM_MASTER.) Stok dibatasi sesuai stok toko yang tercatat. Pembayaran & potong stok (fase 3): ModalBayar.jsx
// + kasirApi.js, disimpan lewat fungsi database kasir_simpan_transaksi.
// Scanner USB/Bluetooth bekerja seperti keyboard: ketik kode + Enter di kolom cari.
// KERANJANG CAMPURAN: keranjang berisi barang Toko saja = transaksi ecer (Penjualan Toko Offline). Begitu ada barang Master Barang,
// keranjang jadi transaksi Grosir (Pesanan Grosir, wajib pelanggan). Barang Toko yang ikut di dalamnya bertanda `asal: "toko"`,
// tetap harga jual Toko (bukan kategori pelanggan), tanpa promo, stok dipotong dari master_toko (migrasi 20261126_keranjang_campuran.sql).
// =========================================================

const KOLOM_LAMA = "id,kode,nama,kategori,barcode,hpp,harga_jual,stok,nonaktif,foto_url,sku_gudang";
const KOLOM = `${KOLOM_LAMA},harga_grosir`;
// Kalau kolom harga_grosir belum dibuat di database (SQL belum dijalankan), kasir tetap jalan tanpa kolom itu.
async function muatBarangToko() {
  try {
    return await sbAll(`master_toko?select=${KOLOM}&order=kode`);
  } catch (e) {
    if (/harga_grosir/i.test(String(e?.message || e))) return sbAll(`master_toko?select=${KOLOM_LAMA}&order=kode`);
    throw e;
  }
}
// Bentuk master_toko disamakan dengan bentuk lama (sku/model/ecer/...) supaya seluruh
// layar kasir, pencarian, scan dan keranjang di bawah tidak perlu diubah.
const dariToko = (r) => ({
  id: r.id,
  sku: r.kode,
  model: r.nama,
  kategori: r.kategori,
  barcode_supplier: r.barcode,
  hpp: r.hpp,
  ecer: r.harga_jual,
  stok: r.stok,
  nonaktif: r.nonaktif,
  foto: r.foto_url,
  skuGudang: r.sku_gudang,
  grosir: r.harga_grosir,
});
// MODE MASTER BARANG (hak akses "kasir.dari_master"): barang = sku_master (katalog bersama), harga = kolom ecer,
// stok = sku_stok PT ini (sb/sbAll menyamarkannya jadi kolom `stok`, lihat lib/api.js). Bentuknya sudah sama dengan
// bentuk yang dipakai layar ini, jadi cukup dipilih kolomnya. Disimpan lewat kasir_simpan_transaksi_master.
const KOLOM_MASTER = "id,sku,model,warna,ukuran,kategori,barcode_supplier,hpp,ecer,tengah,grosir,stok,nonaktif";
// Harga jual mode ini mengikuti KATEGORI PELANGGAN (kolom grosir / tengah / ecer di Master Barang), disimpan di field `ecer` supaya seluruh layar
// tidak perlu diubah. Foto Master Barang disimpan per-barang di tabel items (foto terbaru per SKU), sama seperti
// halaman SKU & Harga. Foto ikut disimpan di cache offline bersama datanya.
async function muatBarangMaster() {
  const [rows, items] = await Promise.all([
    sbAll(`sku_master?select=${KOLOM_MASTER}&order=sku`),
    sbAll("items?select=sku,foto_url,created_at,tanggal&foto_url=not.is.null").catch(() => []), // foto gagal dimuat: kasir tetap jalan tanpa foto
  ]);
  const terbaru = new Map();
  for (const i of items || []) {
    if (!i.sku || !i.foto_url) continue;
    const t = new Date(i.created_at || i.tanggal || 0).getTime() || 0;
    const cur = terbaru.get(i.sku);
    if (!cur || t > cur.t) terbaru.set(i.sku, { t, url: i.foto_url });
  }
  return (rows || []).map((r) => ({ ...r, foto_url: terbaru.get(r.sku)?.url || null }));
}
const dariMaster = (r, kunciHarga = "grosir") => ({ ...r, ecer: r[kunciHarga], grosir: 0, hargaGrosirMaster: Number(r.grosir) || 0, foto: r.foto_url || null, skuGudang: r.sku });
// Daftar pelanggan Menu Grosir (difilter per PT otomatis oleh sbAll). Dipakai mode Master Barang.
const muatDaftarPelanggan = async () => (await sbAll("grosir_pelanggan?select=id,kode,nama,kategori,wa&order=nama")) || [];
const MAKS_HASIL = 40;
const tglPendekJam = (ms) => new Date(ms).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

function kunciSimpan(session) {
  return `kasir_keranjang_${session?.id ?? "x"}`;
}
// Kasir meja: barang Master Barang yang dipilih dari hasil cari saat layar masih mode Toko. Disimpan sebentar supaya layar mode Grosir
// (yang baru dibuka) bisa langsung memasukkannya ke keranjang.
function kunciTunda(session) {
  return `kasir_cari_tunda_${session?.id ?? "x"}`;
}
// DRAF OTOMATIS: keranjang yang terisi juga disalin ke localStorage (per akun), jadi tidak hilang walau aplikasi / tab ditutup
// atau HP mati. Hangus 12 jam setelah perubahan terakhir, dan hanya dipulihkan di mode yang sama (Toko / Master Barang).
// Dikosongkan (Kosongkan / selesai bayar) = draf ikut terhapus. Beda dengan tombol Simpan (ke database, untuk kasir lain).
const DRAF_MS = 12 * 60 * 60 * 1000;
function kunciDraf(session) {
  return `kasir_draf_${session?.id ?? "x"}`;
}
function bacaDraf(session, modeMaster) {
  try {
    const raw = localStorage.getItem(kunciDraf(session));
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d?.exp || Date.now() >= d.exp) {
      localStorage.removeItem(kunciDraf(session));
      return null;
    }
    if (!!d.master !== !!modeMaster || !Array.isArray(d.data?.items) || !d.data.items.length) return null;
    return d.data;
  } catch {
    return null;
  }
}
function bacaSimpan(session, modeMaster = false) {
  try {
    const raw = sessionStorage.getItem(kunciSimpan(session));
    // Tab / aplikasi baru (sessionStorage kosong): pakai draf otomatis kalau ada.
    const draf = raw ? null : bacaDraf(session, modeMaster);
    const d = raw ? JSON.parse(raw) : draf;
    return {
      dariDraf: !!draf,
      items: Array.isArray(d?.items) ? d.items : [],
      diskonTrx: d?.diskonTrx || { tipe: "rp", nilai: "" },
      kunci: d?.kunci || null,
      pelanggan: d?.pelanggan?.id ? d.pelanggan : null,
      pramuniaga: d?.pramuniaga?.nama ? d.pramuniaga : null,
      asalId: d?.asalId || null,
    };
  } catch {
    return { items: [], diskonTrx: { tipe: "rp", nilai: "" }, kunci: null, pelanggan: null, pramuniaga: null, asalId: null };
  }
}

// Samakan isi keranjang dengan data terbaru (harga, stok, SKU yang dinonaktifkan).
// Dipakai tiap kali daftar barang dimuat — termasuk keranjang yang dipulihkan setelah refresh.
// tokoRows (hanya mode Master Barang): Map(kode toko -> baris Barang Toko) untuk item bertanda asal "toko" di keranjang campuran.
function sinkronItems(items, rows, promoMap, tokoRows = null) {
  const peta = new Map(rows.map((s) => [s.sku, s]));
  const catatan = [];
  const out = [];
  for (const it of items) {
    if (it.manual) {
      out.push(it); // item manual tidak ada di Master Barang: tidak ikut disinkronkan
      continue;
    }
    if (it.asal === "toko") {
      // Barang Toko di keranjang campuran: harga jual Toko, tanpa promo. Daftar Toko belum dimuat -> biarkan apa adanya.
      if (!tokoRows) {
        out.push(it);
        continue;
      }
      const t = tokoRows.get(it.sku);
      if (!t || t.nonaktif) {
        catatan.push(`${it.sku} dihapus (barang Toko tidak dijual)`);
        continue;
      }
      const stokT = Number(t.stok) || 0;
      const hargaT = Number(t.ecer) || 0;
      if (hargaT <= 0 || stokT <= 0) {
        catatan.push(`${it.sku} dihapus (${hargaT <= 0 ? "harga kosong" : "stok habis"})`);
        continue;
      }
      let qtyT = it.qty;
      if (qtyT > stokT) {
        qtyT = stokT;
        catatan.push(`${it.sku} jumlah jadi ${stokT}`);
      }
      if (hargaT !== it.harga) catatan.push(`${it.sku} harga jadi ${fmtRp(hargaT)}`);
      out.push({ ...it, harga: hargaT, hpp: Number(t.hpp) || 0, stok: stokT, qty: qtyT, promo: null, promoLepas: false });
      continue;
    }
    const s = peta.get(it.sku);
    if (!s || s.nonaktif) {
      catatan.push(`${it.sku} dihapus (tidak dijual)`);
      continue;
    }
    const stok = Number(s.stok) || 0;
    const harga = Number(s.ecer) || 0;
    if (harga <= 0 || stok <= 0) {
      catatan.push(`${it.sku} dihapus (${harga <= 0 ? "harga kosong" : "stok habis"})`);
      continue;
    }
    let qty = it.qty;
    if (qty > stok) {
      qty = stok;
      catatan.push(`${it.sku} jumlah jadi ${stok}`);
    }
    if (harga !== it.harga) catatan.push(`${it.sku} harga jadi ${fmtRp(harga)}`);
    // Promo ikut disinkronkan: mulai, berakhir, atau berubah nilainya sejak barang masuk keranjang.
    const promoBaru = promoMap?.get(it.sku) || null;
    const promoLama = it.promo || null;
    if (promoBaru && !promoLama) catatan.push(`${it.sku} kena promo ${labelDiskon(promoBaru)}`);
    else if (!promoBaru && promoLama) catatan.push(`promo ${it.sku} sudah berakhir`);
    else if (promoBaru && promoLama && (promoBaru.id !== promoLama.id || promoBaru.nilai !== promoLama.nilai || promoBaru.tipe !== promoLama.tipe)) catatan.push(`promo ${it.sku} berubah jadi ${labelDiskon(promoBaru)}`);
    out.push({ ...it, harga, hpp: Number(s.hpp) || 0, stok, qty, promo: promoBaru, promoLepas: promoBaru ? !!it.promoLepas && promoLama?.id === promoBaru.id : false });
  }
  return { items: out, catatan };
}

function InputDiskon({ tipe, nilai, onTipe, onNilai, kecil = false }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex p-0.5 rounded-lg bg-slate-950 border border-slate-800 flex-shrink-0">
        {["rp", "persen"].map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onTipe(t)}
            className={`px-2.5 ${kecil ? "py-1 text-[11px]" : "py-1.5 text-xs"} font-semibold rounded-md transition-colors ${
              tipe === t ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t === "rp" ? "Rp" : "%"}
          </button>
        ))}
      </div>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        value={nilai}
        onChange={(e) => onNilai(e.target.value)}
        placeholder="0"
        className={`w-full min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2.5 tabular-nums ${
          kecil ? "py-1.5 text-xs" : "py-2 text-sm"
        } outline-none focus:border-amber-500`}
      />
    </div>
  );
}

// versiData: angka yang dinaikkan induk (mis. setelah Barang Toko ditutup) supaya daftar barang dimuat ulang.
// pilihMaster: pilihan dari tombol Mode di header KasirApp (Super Appa / role dengan izin kasir.pilih_mode); selain itu mode ikut izin kasir.dari_master.
// onModeKeranjang(master:boolean): hanya dipakai kasir meja (kasirModeOtomatis) — minta induk memindah mode layar mengikuti keranjang yang diambil.
export default function LayarKasir({ session, versiData = 0, pilihMaster = null, hanyaKeranjang = false, onModeKeranjang = null }) {
  const modeMaster = kasirModeMaster(session?.role, pilihMaster);
  const modeOtomatis = !hanyaKeranjang && kasirModeOtomatis(session?.role);
  // Kasir meja (tanpa tombol Mode): selagi di mode Toko, pencarian JUGA mencari di Master Barang (harga grosir). Memilih barangnya memindah layar ke mode Grosir.
  const cariMaster = modeOtomatis && !modeMaster && !!onModeKeranjang;
  const [masterCari, setMasterCari] = useState([]);
  // Mode Master Barang: daftar Barang Toko (bertanda asal "toko") supaya bisa ikut dimasukkan ke keranjang Grosir.
  const [tokoList, setTokoList] = useState([]);
  const tokoMapRef = useRef(null);
  const selesaiBayarRef = useRef(false); // true setelah transaksi tersimpan; mode Grosir otomatis dikembalikan ke Toko saat modal bayar ditutup
  const kunciCacheBarang = modeMaster ? "master_barang" : "master_toko";
  const [skuList, setSkuList] = useState([]);
  // Map(sku -> promo yang sedang berjalan). Gagal dimuat (mis. tabel belum dibuat) = tanpa promo, kasir tetap jalan.
  const [promoMap, setPromoMap] = useState(() => new Map());
  const [loading, setLoading] = useState(true);
  const [errMuat, setErrMuat] = useState("");
  // Data barang berasal dari salinan di perangkat (internet putus). waktu = kapan salinan itu dibuat.
  const [dariCache, setDariCache] = useState(null);
  const statusKoneksi = useStatusKasir();
  const [q, setQ] = useState("");
  const dariDrafRef = useRef(null); // true = keranjang awal layar ini dipulihkan dari draf otomatis (diberi tahu lewat toast)
  if (dariDrafRef.current === null) dariDrafRef.current = bacaSimpan(session, modeMaster).dariDraf;
  const pernahIsiRef = useRef(false); // draf baru dihapus setelah keranjang ini pernah terisi lalu dikosongkan (layar kosong yang baru dibuka tidak menghapus draf)
  const [items, setItems] = useState(() => bacaSimpan(session, modeMaster).items);
  const [diskonTrx, setDiskonTrx] = useState(() => bacaSimpan(session, modeMaster).diskonTrx);
  // Satu keranjang = satu kunci. Dikirim ke database supaya transaksi yang sama tidak
  // tersimpan dua kali kalau tombol Bayar ditekan ulang (mis. koneksi putus).
  const [kunci, setKunci] = useState(() => bacaSimpan(session, modeMaster).kunci);
  // Mode Master Barang: pelanggan (dari menu Grosir) menentukan kategori harga, dan transaksinya masuk Pesanan Grosir saat tutup kasir.
  const [pelanggan, setPelanggan] = useState(() => bacaSimpan(session, modeMaster).pelanggan);
  // Pramuniaga yang membuat keranjang yang diambil kasir (hilang dari database saat diambil, jadi dibawa di sini sampai transaksi tersimpan).
  const [pramuniaga, setPramuniaga] = useState(() => bacaSimpan(session, modeMaster).pramuniaga);
  // id keranjang tersimpan (database) yang sedang dikerjakan di layar ini. Salinannya baru dihapus setelah transaksi dibayar.
  const [asalId, setAsalId] = useState(() => bacaSimpan(session, modeMaster).asalId);
  const asalRef = useRef(asalId);
  asalRef.current = asalId;
  // Keranjang tersimpan (database) milik kasir/pramuniaga lain: isinya ditahan, jadi stok yang tampil & bisa dijual dikurangi.
  const tersimpanRef = useRef([]);
  const [daftarPelanggan, setDaftarPelanggan] = useState([]);
  const [memuatPelanggan, setMemuatPelanggan] = useState(false);
  const [pilihPelBuka, setPilihPelBuka] = useState(false);
  const [manualBuka, setManualBuka] = useState(false);
  // Data kategori terbaru dari daftar (kalau kategori pelanggan diubah di menu Grosir), selain itu pakai yang tersimpan di keranjang.
  // Mode Toko: pelanggan OPSIONAL dan tidak mengubah harga (hanya dicatat di transaksi). Mode Master: wajib & menentukan kategori harga.
  const pelTerbaru = pelanggan ? daftarPelanggan.find((p) => p.id === pelanggan.id) : null;
  const pelangganAktif = pelanggan ? (pelTerbaru ? { id: pelanggan.id, nama: pelTerbaru.nama, kategori: kunciHargaPelanggan(pelTerbaru) } : pelanggan) : null;
  const kunciHarga = modeMaster ? kunciHargaPelanggan(pelangganAktif) : "grosir";
  const kunciHargaRef = useRef(kunciHarga);
  kunciHargaRef.current = kunciHarga;
  const rawRef = useRef(null); // data barang terakhir (mentah) supaya harga bisa dihitung ulang tanpa memuat ulang dari server
  const [bayarBuka, setBayarBuka] = useState(false);
  const [daftarTersimpanBuka, setDaftarTersimpanBuka] = useState(false);
  // Di HP keranjang berupa lembar yang naik dari bawah (dibuka lewat bar bawah); di layar lebar tetap kolom kanan.
  const [keranjangHp, setKeranjangHp] = useState(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const [bukaDiskon, setBukaDiskon] = useState(() => new Set());
  const [toast, setToast] = useState(null);
  const [scanBuka, setScanBuka] = useState(false);
  const [hasilScan, setHasilScan] = useState(null);
  const inputRef = useRef(null);
  const toastTimer = useRef(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const promoRef = useRef(new Map());
  // Promo paket ("Promo A": diskon/grosir untuk banyak kategori) + peta harga grosir per SKU toko.
  // Gagal dimuat = pakai yang terakhir berhasil dimuat (kasir tetap jalan).
  const [daftarPaket, setDaftarPaket] = useState([]);
  const [grosirMap, setGrosirMap] = useState(() => new Map());
  const paketRef = useRef({ paket: [], master: new Map() });

  const tampilToast = useCallback((pesan, tipe = "err", lamaMs = 2800) => {
    clearTimeout(toastTimer.current);
    setToast({ pesan, tipe });
    toastTimer.current = setTimeout(() => setToast(null), lamaMs);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const terakhirMuat = useRef(0);
  // Terapkan daftar barang + promo (dari server ATAU dari salinan di perangkat) ke layar.
  // Stok dikurangi penjualan yang masih antri (belum terkirim ke server) supaya barang yang sama
  // tidak terjual melebihi stok saat offline.
  const terapkan = useCallback(
    async (rowsToko, rowsPromo, dataPaket, rowsTokoExtra = null) => {
      rawRef.current = { rowsToko, rowsPromo, dataPaket, rowsTokoExtra };
      const antri = await qtyDiAntrian(modeMaster ? "master" : "toko");
      // Stok yang ditahan keranjang tersimpan (jenis sama, selain keranjang yang sedang dikerjakan di layar ini).
      const tahan = new Map();
      for (const k of tersimpanRef.current || []) {
        if (k.id === asalRef.current) continue;
        if ((k.diskon_trx?.sumber || "toko") !== (modeMaster ? "master" : "toko")) continue;
        for (const it of Array.isArray(k.items) ? k.items : []) {
          if (!it?.sku || it.manual) continue;
          tahan.set(it.sku, (tahan.get(it.sku) || 0) + (Number(it.qty) || 0));
        }
      }
      const rows = (rowsToko || [])
        .map(modeMaster ? (r) => dariMaster(r, kunciHargaRef.current) : dariToko)
        .map((r) => (antri.has(r.sku) ? { ...r, stok: Math.max(0, (Number(r.stok) || 0) - antri.get(r.sku)) } : r))
        .map((r) => (tahan.has(r.sku) ? { ...r, stok: Math.max(0, (Number(r.stok) || 0) - tahan.get(r.sku)) } : r));
      setSkuList(rows.filter((s) => !s.nonaktif));
      // Keranjang campuran: Barang Toko dikurangi penjualan Toko yang masih antri DAN penjualan Grosir antri yang memuat barang Toko.
      if (modeMaster) {
        if (rowsTokoExtra) {
          const antriToko = await qtyDiAntrian("toko");
          const rowsT = rowsTokoExtra
            .map(dariToko)
            .map((r) => ({ ...r, asal: "toko" }))
            .map((r) => {
              const n = (antriToko.get(r.sku) || 0) + (antri.get(r.sku) || 0);
              return n ? { ...r, stok: Math.max(0, (Number(r.stok) || 0) - n) } : r;
            });
          tokoMapRef.current = new Map(rowsT.map((r) => [r.sku, r]));
          setTokoList(rowsT.filter((s) => !s.nonaktif));
        } else {
          tokoMapRef.current = null;
          setTokoList([]);
        }
      }
      // Promo paket (diskon) dijadikan baris promo per kategori dan digabung dengan promo lama.
      if (dataPaket) paketRef.current = { paket: dataPaket.paket || [], master: new Map(dataPaket.master || []) };
      const kategoriSemua = [...new Map(rows.filter((r) => r.kategori && !r.nonaktif).map((r) => [normKat(r.kategori), String(r.kategori).trim()])).values()];
      // Harga grosir sudah harga jual, jadi promo apa pun (termasuk paket & grosir bertingkat) dimatikan.
      const rowsGab = modeMaster ? [] : rowsPromo ? [...rowsPromo, ...paketKeBarisPromo(paketRef.current.paket, kategoriSemua)] : null;
      // Kalau promo gagal dimuat, pakai promo terakhir yang berhasil dimuat (jangan hilang mendadak).
      const peta = rowsGab ? petaPromoAktif(rowsGab, new Map(rows.map((s) => [s.sku, { harga: Number(s.ecer) || 0, kategori: s.kategori }]))) : promoRef.current;
      promoRef.current = peta;
      setPromoMap(peta);
      // Harga grosir per SKU toko (lewat SKU gudang -> Master Barang).
      const gm = paketRef.current.master;
      const pg = new Map();
      rows.forEach((r) => {
        // Harga grosir Barang Toko dipakai dulu; kalau kosong dan barang tertaut ke Master Barang, ikut Master Barang.
        const g = Number(r.grosir) > 0 ? Number(r.grosir) : r.skuGudang ? gm.get(r.skuGudang) : 0;
        if (g > 0) pg.set(r.sku, g);
      });
      setGrosirMap(pg);
      setDaftarPaket(modeMaster ? [] : paketRef.current.paket);
      const { items: baru, catatan } = sinkronItems(itemsRef.current, rows, peta, tokoMapRef.current);
      if (catatan.length) {
        setItems(baru);
        tampilToast(`Keranjang disesuaikan: ${catatan.join("; ")}`, "err", 10000);
      }
    },
    [tampilToast, modeMaster]
  );

  // diam = true: muat ulang di latar belakang (tanpa spinner / pesan galat), dipakai sinkronisasi otomatis.
  // Saat status offline, muat diam-diam langsung memakai salinan di perangkat (tidak menunggu jaringan).
  const muat = useCallback(async (diam = false) => {
    if (!diam) {
      setLoading(true);
      setErrMuat("");
    }
    try {
      if (diam && statusSekarang().offline) {
        const c = await bacaCacheEnt(kunciCacheBarang);
        if (c) {
          const p = await bacaCacheEnt("promo");
          const g = await bacaCacheEnt("paket");
          const t = modeMaster ? await bacaCacheEnt("master_toko").catch(() => null) : null;
          await terapkan(c.data, p?.data ?? null, g?.data ?? null, t?.data ?? null);
          setDariCache({ waktu: c.waktu });
          return;
        }
      }
      const [rowsToko, rowsPromo, dataPaket, rowsTersimpan, rowsTokoExtra] = await Promise.all([
        modeMaster ? muatBarangMaster() : muatBarangToko(),
        muatPromoKasir().catch(() => null), // null = promo gagal dimuat, jangan ganggu penjualan
        muatDataPaket().catch(() => null), // null = promo paket gagal dimuat, jangan ganggu penjualan
        muatKeranjangTersimpan(session, null).catch(() => null), // null = gagal dimuat: pakai daftar terakhir yang berhasil
        modeMaster ? muatBarangToko().catch(() => null) : Promise.resolve(null), // keranjang campuran: gagal dimuat = tanpa barang Toko
      ]);
      if (rowsTersimpan) tersimpanRef.current = rowsTersimpan;
      terakhirMuat.current = Date.now();
      tandaiOnline();
      setDariCache(null);
      simpanCacheEnt(kunciCacheBarang, rowsToko || []);
      if (rowsPromo) simpanCacheEnt("promo", rowsPromo);
      if (dataPaket) simpanCacheEnt("paket", dataPaket);
      if (rowsTokoExtra) simpanCacheEnt("master_toko", rowsTokoExtra);
      await terapkan(rowsToko, rowsPromo, dataPaket, rowsTokoExtra || (modeMaster ? (await bacaCacheEnt("master_toko").catch(() => null))?.data ?? null : null));
    } catch (e) {
      if (adalahGalatJaringan(e)) {
        tandaiOffline();
        const c = await bacaCacheEnt(kunciCacheBarang);
        if (c) {
          const p = await bacaCacheEnt("promo");
          const g = await bacaCacheEnt("paket");
          const t = modeMaster ? await bacaCacheEnt("master_toko").catch(() => null) : null;
          await terapkan(c.data, p?.data ?? null, g?.data ?? null, t?.data ?? null);
          setDariCache({ waktu: c.waktu });
          return;
        }
        if (!diam) setErrMuat("Tidak ada koneksi dan daftar barang belum tersimpan di perangkat ini. Sambungkan internet sekali untuk memuat barang.");
        return;
      }
      if (!diam) setErrMuat(e.message || "Gagal memuat daftar barang");
    } finally {
      if (!diam) setLoading(false);
    }
  }, [terapkan, modeMaster, kunciCacheBarang, session]);
  useEffect(() => {
    muat();
  }, [muat, versiData]);

  // Sinkronisasi otomatis (perubahan dari perangkat lain: stok, harga, barang baru, foto):
  // muat ulang diam-diam tiap 60 detik, dan saat jendela/aplikasi kembali dibuka kalau sudah >20 detik.
  useEffect(() => {
    const cukupLama = (ms) => Date.now() - terakhirMuat.current > ms;
    const tiapMenit = setInterval(() => {
      if (!document.hidden && cukupLama(55000)) muat(true);
    }, 60000);
    const saatKembali = () => {
      if (!document.hidden && cukupLama(20000)) muat(true);
    };
    document.addEventListener("visibilitychange", saatKembali);
    window.addEventListener("focus", saatKembali);
    return () => {
      clearInterval(tiapMenit);
      document.removeEventListener("visibilitychange", saatKembali);
      window.removeEventListener("focus", saatKembali);
    };
  }, [muat]);

  // Mode offline: (1) siapkan bahan penjualan offline ke perangkat saat online, (2) begitu transaksi antrian
  // terkirim muat ulang stok dari server, (3) begitu koneksi kembali dari offline muat ulang juga.
  useEffect(() => {
    hangatkanCache();
    const lepas = padaTersinkron(() => muat(true));
    const tiapMenit = setInterval(() => {
      if (!statusSekarang().offline) hangatkanCache();
    }, 5 * 60 * 1000);
    return () => {
      lepas();
      clearInterval(tiapMenit);
    };
  }, [muat]);
  const pernahOffline = useRef(false);
  useEffect(() => {
    if (statusKoneksi.offline) pernahOffline.current = true;
    else if (pernahOffline.current) {
      pernahOffline.current = false;
      muat(true);
      hangatkanCache({ paksa: true });
    }
  }, [statusKoneksi.offline, muat]);

  // Daftar pelanggan (mode Master Barang). Gagal dimuat / offline = pakai salinan di perangkat.
  const muatPelangganList = useCallback(async () => {
    setMemuatPelanggan(true);
    try {
      if (statusSekarang().offline) throw new Error("offline");
      const rows = await muatDaftarPelanggan();
      setDaftarPelanggan(rows);
      simpanCacheEnt("pelanggan", rows);
    } catch {
      const c = await bacaCacheEnt("pelanggan");
      if (c?.data) setDaftarPelanggan(c.data);
    } finally {
      setMemuatPelanggan(false);
    }
  }, []);
  useEffect(() => {
    muatPelangganList();
  }, [muatPelangganList, versiData]);

  // Tambah pelanggan baru dari layar Pilih Pelanggan (butuh izin "kasir.tambah_pelanggan" & koneksi internet).
  // Kode PLG-xxxx dihitung dari daftar TERBARU di database supaya tidak tabrakan; format sama dengan menu Grosir.
  const tambahPelanggan = useCallback(async ({ nama, wa, kategori }) => {
    if (statusSekarang().offline) throw new Error("Tidak ada koneksi internet. Pelanggan baru hanya bisa ditambah saat online.");
    const terbaru = await sbAll("grosir_pelanggan?select=kode");
    const kode = nextKode(terbaru, "kode", "PLG-");
    const kat = kategori === "tengah" || kategori === "ecer" ? kategori : "grosir";
    const [baru] = await sb("grosir_pelanggan", {
      method: "POST",
      body: JSON.stringify({ kode, nama: nama.trim(), wa: (wa || "").trim() || null, kategori: kat }),
    });
    const rows = await muatDaftarPelanggan().catch(() => null);
    if (rows) {
      setDaftarPelanggan(rows);
      simpanCacheEnt("pelanggan", rows);
    } else {
      setDaftarPelanggan((d) => [...d, baru]);
    }
    setPelanggan({ id: baru.id, nama: baru.nama, kategori: kat });
    setPilihPelBuka(false);
  }, []);

  // Ganti kategori pelanggan (Grosir / Tengah / Ecer) dari layar Pilih Pelanggan — izin "kasir.ubah_kategori_pelanggan", butuh internet.
  // Disimpan ke grosir_pelanggan (sama dengan menu Grosir > Pelanggan); harga di keranjang ikut berubah karena pelangganAktif
  // diturunkan dari daftarPelanggan.
  const ubahKategoriPelanggan = useCallback(async (id, kategori) => {
    if (statusSekarang().offline) throw new Error("Tidak ada koneksi internet. Kategori pelanggan hanya bisa diubah saat online.");
    const kat = kategori === "tengah" || kategori === "ecer" ? kategori : "grosir";
    await sb(`grosir_pelanggan?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ kategori: kat }) });
    setDaftarPelanggan((d) => {
      const baru = d.map((p) => (p.id === id ? { ...p, kategori: kat } : p));
      simpanCacheEnt("pelanggan", baru);
      return baru;
    });
  }, []);

  // Keranjang yang dikerjakan berganti (diambil / selesai): stok yang ditahan dihitung ulang tanpa memuat dari server.
  const asalTerakhir = useRef(asalId);
  useEffect(() => {
    if (asalTerakhir.current === asalId) return;
    asalTerakhir.current = asalId;
    const r = rawRef.current;
    if (r) terapkan(r.rowsToko, r.rowsPromo, r.dataPaket, r.rowsTokoExtra);
  }, [asalId, terapkan]);

  // Pelanggan berganti kategori (grosir/tengah/ecer) -> harga keranjang dihitung ulang dari data barang yang sudah dimuat.
  const kunciHargaTerakhir = useRef(kunciHarga);
  useEffect(() => {
    if (kunciHargaTerakhir.current === kunciHarga) return;
    kunciHargaTerakhir.current = kunciHarga;
    const r = rawRef.current;
    if (modeMaster && r) terapkan(r.rowsToko, r.rowsPromo, r.dataPaket, r.rowsTokoExtra);
  }, [kunciHarga, modeMaster, terapkan]);

  // Keranjang bertahan kalau halaman di-refresh (hilang saat tab ditutup / logout).
  useEffect(() => {
    try {
      sessionStorage.setItem(kunciSimpan(session), JSON.stringify({ items, diskonTrx, kunci, pelanggan, pramuniaga, asalId }));
    } catch {
      /* penyimpanan penuh / diblokir — abaikan */
    }
    // Draf otomatis (lihat bacaDraf).
    try {
      if (items.length) {
        pernahIsiRef.current = true;
        localStorage.setItem(kunciDraf(session), JSON.stringify({ exp: Date.now() + DRAF_MS, master: !!modeMaster, data: { items, diskonTrx, kunci, pelanggan, pramuniaga, asalId } }));
      } else if (pernahIsiRef.current) {
        localStorage.removeItem(kunciDraf(session));
      }
    } catch {
      /* penyimpanan penuh / diblokir — abaikan */
    }
  }, [items, diskonTrx, kunci, pelanggan, pramuniaga, asalId, session, modeMaster]);
  useEffect(() => {
    if (dariDrafRef.current) tampilToast("Keranjang yang belum selesai dipulihkan dari draf otomatis.", "ok", 5000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Keranjang kosong (dihapus kasir / selesai) -> catatan pramuniaga ikut dibersihkan.
  useEffect(() => {
    if (!items.length) {
      setPramuniaga(null);
      setAsalId(null);
    }
  }, [items.length]);

  // Daftar Master Barang untuk pencarian kasir meja (tanpa foto supaya ringan). Gagal / offline = pakai salinan di perangkat, atau kosong.
  useEffect(() => {
    if (!cariMaster) {
      setMasterCari([]);
      return undefined;
    }
    let batal = false;
    const muatMaster = async () => {
      try {
        const rows = await sbAll(`sku_master?select=${KOLOM_MASTER}&order=sku`);
        if (batal) return;
        setMasterCari(rows || []);
        simpanCacheEnt("master_cari", rows || []);
      } catch {
        const c = await bacaCacheEnt("master_cari").catch(() => null);
        if (!batal && c?.data) setMasterCari(c.data);
      }
    };
    muatMaster();
    const tiapMenit = setInterval(() => {
      if (!document.hidden && !statusSekarang().offline) muatMaster();
    }, 60000);
    return () => {
      batal = true;
      clearInterval(tiapMenit);
    };
  }, [cariMaster, versiData]);

  // Indeks pencarian: dibuat sekali per daftar SKU.
  const indeks = useMemo(() => {
    const perKode = new Map();
    const jerami = [];
    for (const s of skuList) {
      perKode.set(String(s.sku).toLowerCase(), s);
      if (s.barcode_supplier) perKode.set(String(s.barcode_supplier).toLowerCase(), s);
      jerami.push([buatJerami(s), s]);
    }
    return { perKode, jerami };
  }, [skuList]);

  const hasilCari = useMemo(() => {
    const kata = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!kata.length) return [];
    const out = [];
    for (const [j, s] of indeks.jerami) {
      if (kata.every((k) => j.includes(k))) {
        out.push(s);
        if (out.length >= MAKS_HASIL) break;
      }
    }
    return out;
  }, [q, indeks]);

  // Kolom cari kosong -> tampilkan daftar barang toko (urut kode) supaya kasir bisa
  // langsung pilih tanpa mengetik. Ada isi -> tampilkan hasil pencarian.
  const cariKosong = !q.trim();
  const daftarTampil = cariKosong ? skuList.slice(0, MAKS_HASIL) : hasilCari;

  // Hasil dari Master Barang (hanya kasir meja di mode Toko). Barang yang sudah ada di Barang Toko (kode sama atau SKU gudang sama) tidak diulang.
  const hasilMaster = useMemo(() => {
    if (!cariMaster || cariKosong || !masterCari.length) return [];
    const kata = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!kata.length) return [];
    const sudahAda = new Set();
    for (const t of skuList) {
      sudahAda.add(String(t.sku).toLowerCase());
      if (t.skuGudang) sudahAda.add(String(t.skuGudang).toLowerCase());
    }
    const out = [];
    for (const m of masterCari) {
      if (m.nonaktif || !m.sku || sudahAda.has(String(m.sku).toLowerCase())) continue;
      const j = buatJerami(m);
      if (kata.every((k) => j.includes(k))) {
        out.push(dariMaster(m, "grosir"));
        if (out.length >= MAKS_HASIL) break;
      }
    }
    return out;
  }, [cariMaster, cariKosong, masterCari, skuList, q]);

  // Mode Master Barang: Barang Toko ikut bisa dicari / di-scan (kode toko, barcode, nama). Dijual dengan harga jual Toko di keranjang Grosir.
  const indeksToko = useMemo(() => {
    const perKode = new Map();
    const jerami = [];
    for (const s of tokoList) {
      perKode.set(String(s.sku).toLowerCase(), s);
      if (s.barcode_supplier) perKode.set(String(s.barcode_supplier).toLowerCase(), s);
      jerami.push([buatJerami(s), s]);
    }
    return { perKode, jerami };
  }, [tokoList]);
  const hasilToko = useMemo(() => {
    if (!modeMaster || cariKosong || !tokoList.length) return [];
    const kata = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!kata.length) return [];
    const out = [];
    for (const [j, s] of indeksToko.jerami) {
      if (kata.every((k) => j.includes(k))) {
        out.push(s);
        if (out.length >= MAKS_HASIL) break;
      }
    }
    return out;
  }, [modeMaster, cariKosong, tokoList, indeksToko, q]);

  // Tambah 1 pcs ke keranjang. Mengembalikan { ok, pesan } supaya bisa dipakai
  // oleh klik hasil cari, Enter (scanner USB), dan kamera.
  const tambah = useCallback(
    (s) => {
      const harga = Number(s.ecer) || 0;
      const stok = Number(s.stok) || 0;
      const dariTokoKeranjang = s.asal === "toko"; // barang Toko di keranjang Grosir (campuran)
      if (harga <= 0) return { ok: false, pesan: dariTokoKeranjang ? `${s.sku}: harga jual belum diisi di Barang Toko` : `${s.sku}: harga ${modeMaster ? (LABEL_KATEGORI_PELANGGAN[kunciHarga] || "grosir").toLowerCase() : "ecer"} belum diisi di Master Barang` };
      if (stok <= 0) return { ok: false, pesan: `${s.sku}: stok habis` };
      // SKU untuk struk: barang Toko tersimpan dengan kode toko (OPS-xxxx), struk menampilkan SKU gudang / SKU yang diisi di Barang Toko.
      const skuStruk = s.skuGudang || ((!modeMaster || dariTokoKeranjang) && s.barcode_supplier && s.barcode_supplier !== s.sku ? s.barcode_supplier : "");
      const ada = items.find((it) => it.sku === s.sku);
      if (ada?.manual) return { ok: false, pesan: `${s.sku}: sudah ada sebagai item manual di keranjang` };
      if (ada && ada.qty + 1 > stok) return { ok: false, pesan: `${s.sku}: stok hanya ${stok}` };
      setItems((prev) =>
        ada
          ? prev.map((it) => (it.sku === s.sku ? { ...it, qty: it.qty + 1, stok } : it))
          : [
              ...prev,
              { sku: s.sku, nama: namaTampil(s), harga, hpp: Number(s.hpp) || 0, stok, qty: 1, diskonTipe: "rp", diskonNilai: "", promo: dariTokoKeranjang ? null : promoMap.get(s.sku) || null, promoLepas: false, ...(skuStruk ? { skuGudang: skuStruk } : {}), ...(dariTokoKeranjang ? { asal: "toko" } : {}) },
            ]
      );
      return { ok: true, pesan: `${namaTampil(s)} ditambahkan` };
    },
    [items, promoMap, modeMaster, kunciHarga]
  );

  // Item manual (mode Master Barang): SKU diketik kasir, tanpa batas stok, HPP 0.
  // Keranjang memakai SKU sebagai kunci, jadi SKU yang sudah ada di keranjang ditolak.
  const tambahManual = ({ sku, nama, harga, qty }) => {
    const kode = String(sku || "").trim();
    if (!kode) return { ok: false, pesan: "SKU wajib diisi." };
    if (items.some((it) => String(it.sku).toLowerCase() === kode.toLowerCase())) {
      return { ok: false, pesan: `SKU ${kode} sudah ada di keranjang.` };
    }
    const namaItem = (nama || "").trim() || kode;
    setItems((prev) => [...prev, { sku: kode, nama: namaItem, harga, hpp: 0, stok: 999999, qty, manual: true, diskonTipe: "rp", diskonNilai: "", promo: null, promoLepas: false }]);
    setManualBuka(false);
    tampilToast(`${kode} ditambahkan (item manual)`, "ok");
    return { ok: true };
  };

  const tambahDariKode = (kode) => {
    const kunciKode = String(kode).trim().toLowerCase();
    const s = indeks.perKode.get(kunciKode) || (modeMaster ? indeksToko.perKode.get(kunciKode) : null);
    if (!s) return { ok: false, pesan: `Kode "${kode}" tidak ditemukan` };
    return tambah(s);
  };

  const onEnterCari = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const teks = q.trim();
    if (!teks) return;
    // Kode persis (scanner / ketik SKU lengkap) menang atas hasil pencarian.
    let s = indeks.perKode.get(teks.toLowerCase()) || (modeMaster ? indeksToko.perKode.get(teks.toLowerCase()) : null);
    if (!s && hasilCari.length === 1 && !hasilToko.length) s = hasilCari[0];
    if (!s && !hasilCari.length && hasilToko.length === 1) s = hasilToko[0];
    if (!s && hasilMaster.length) {
      const persis = hasilMaster.find((m) => String(m.sku).toLowerCase() === teks.toLowerCase() || String(m.barcode_supplier || "").toLowerCase() === teks.toLowerCase());
      const m = persis || (hasilMaster.length === 1 && !hasilCari.length ? hasilMaster[0] : null);
      if (m) {
        pilihDariMaster(m);
        return;
      }
    }
    if (!s) {
      tampilToast(hasilCari.length ? "Pilih salah satu dari daftar" : `"${teks}" tidak ditemukan`);
      return;
    }
    const r = tambah(s);
    if (!r.ok) tampilToast(r.pesan);
    else {
      setQ("");
      inputRef.current?.focus();
    }
  };

  const pilihHasil = (s) => {
    const r = tambah(s);
    if (!r.ok) return tampilToast(r.pesan);
    // Kata pencarian SENGAJA tidak dikosongkan: pembeli sering menambah qty / memilih barang serupa dari hasil yang sama.
    // Kosongkan lewat tombol X di kolom cari. (Enter / scanner tetap mengosongkan, supaya scan berikutnya langsung siap.)
    if (typeof window !== "undefined" && window.matchMedia?.("(pointer:fine)").matches) inputRef.current?.focus();
  };

  // Barang dari Master Barang dijual sebagai transaksi Grosir (mode Master). Keranjang Toko yang sudah berisi ikut dibawa:
  // tiap barangnya ditandai asal "toko" (harga jual Toko tetap, tanpa promo) dan seluruh keranjang jadi satu transaksi Grosir.
  function pilihDariMaster(m) {
    try {
      if (items.length) {
        sessionStorage.setItem(
          kunciSimpan(session),
          JSON.stringify({
            items: items.map((it) => ({ ...it, asal: "toko", promo: null, promoLepas: false, hargaGrosirAktif: undefined })),
            diskonTrx,
            kunci: null,
            pelanggan: null,
            pramuniaga,
            asalId: asalRef.current || null,
          })
        );
      }
      sessionStorage.setItem(kunciTunda(session), m.sku);
    } catch {
      tampilToast("Gagal pindah ke mode Grosir (penyimpanan perangkat penuh / diblokir).", "err");
      return;
    }
    setQ("");
    onModeKeranjang(true);
  }

  // Layar mode Grosir yang baru dibuka dari pilihan di atas: masukkan barangnya ke keranjang.
  useEffect(() => {
    if (!modeMaster || !skuList.length) return;
    let sku = null;
    try {
      sku = sessionStorage.getItem(kunciTunda(session));
      if (sku) sessionStorage.removeItem(kunciTunda(session));
    } catch {
      /* diabaikan */
    }
    if (!sku) return;
    const s = skuList.find((x) => x.sku === sku);
    if (!s) {
      tampilToast(`${sku} tidak ada di Master Barang PT ini (stoknya belum tercatat di PT ini).`, "err");
      return;
    }
    const r = tambah(s);
    tampilToast(r.ok ? `${sku} masuk keranjang Grosir. Pilih pelanggan, lalu bayar.` : r.pesan, r.ok ? "ok" : "err");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeMaster, skuList]);

  const onDetectKamera = (kode) => {
    const r = tambahDariKode(kode);
    setHasilScan({ tipe: r.ok ? "ok" : "err", pesan: r.pesan });
  };

  const ubahQty = (sku, qtyBaru) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.sku !== sku) return it;
        let n = Math.floor(Number(qtyBaru) || 0);
        if (n < 1) n = 1;
        if (n > it.stok) {
          tampilToast(`${sku}: stok hanya ${it.stok}`);
          n = it.stok;
        }
        return { ...it, qty: n };
      })
    );
  };
  const hapusItem = (sku) => setItems((prev) => prev.filter((it) => it.sku !== sku));
  const ubahItem = (sku, patch) => setItems((prev) => prev.map((it) => (it.sku === sku ? { ...it, ...patch } : it)));
  const toggleDiskon = (sku) =>
    setBukaDiskon((prev) => {
      const n = new Set(prev);
      n.has(sku) ? n.delete(sku) : n.add(sku);
      return n;
    });
  const kosongkan = () => {
    if (!items.length) return;
    if (!window.confirm("Kosongkan keranjang?")) return;
    setItems([]);
    setDiskonTrx({ tipe: "rp", nilai: "" });
    setBukaDiskon(new Set());
    setKunci(null);
  };

  // Simpan keranjang ke database (lanjutkan di perangkat lain lewat tombol "Ambil"), lalu kosongkan keranjang ini.
  const simpanKeCloud = async () => {
    if (!items.length || menyimpan) return;
    if (statusKoneksi.offline) return tampilToast("Tidak ada internet — keranjang hanya bisa disimpan saat online.");
    if (!pelangganAktif) {
      tampilToast("Pilih pelanggan dulu sebelum menyimpan keranjang.");
      muatPelangganList();
      setPilihPelBuka(true);
      return;
    }
    const nama = window.prompt(hanyaKeranjang ? "Nama / nomor keranjang (mis. nama pelanggan), supaya mudah dicari kasir:" : "Nama keranjang (boleh dikosongkan), mis. nama pelanggan:", "");
    if (nama === null) return; // dibatalkan
    setMenyimpan(true);
    try {
      await simpanKeranjangTersimpan({ session, items, diskonTrx, nama, jumlahPcs: ringkas.jumlahQty, totalPerkiraan: ringkas.total, sumber: modeMaster ? "master" : "toko", pelanggan: pelangganAktif });
      // Keranjang ini tadinya diambil dari daftar tersimpan: salinan lamanya diganti dengan yang baru disimpan (tidak dobel).
      const asalLama = asalRef.current;
      if (asalLama) tersimpanRef.current = tersimpanRef.current.filter((k) => k.id !== asalLama);
      (asalLama ? hapusKeranjangTersimpan(asalLama).catch(() => {}) : Promise.resolve()).then(() => muat(true)); // keranjang yang baru disimpan ikut menahan stok
      setAsalId(null);
      setItems([]);
      setPelanggan(null);
      setDiskonTrx({ tipe: "rp", nilai: "" });
      setBukaDiskon(new Set());
      setKunci(null);
      tampilToast("Keranjang disimpan. Ambil lewat tombol Ambil di perangkat mana pun.", "ok");
    } catch (e) {
      tampilToast(`Gagal menyimpan keranjang: ${e?.message || "coba lagi"}`);
    } finally {
      setMenyimpan(false);
    }
  };
  // Dipanggil dari daftar keranjang tersimpan. Mengembalikan true kalau keranjang berhasil dimuat ke layar ini.
  const ambilDariCloud = async (r) => {
    if (items.length && !window.confirm("Keranjang yang sedang berisi akan diganti dengan keranjang tersimpan ini. Lanjutkan?")) return false;
    const pramuniagaR = r.kasir_nama ? { id: r.kasir_id || null, nama: r.kasir_nama } : null;
    // Kasir meja: keranjang berbeda jenis (Toko <-> Grosir) -> simpan keranjangnya ke sesi lalu pindah mode. Layar baru memulihkannya
    // dan menyamakan harga/stok dengan data mode itu (sinkronItems), jadi tidak diproses di sini.
    if (modeOtomatis && onModeKeranjang && (r.diskon_trx?.sumber === "master") !== modeMaster) {
      const keMaster = r.diskon_trx?.sumber === "master";
      try {
        sessionStorage.setItem(
          kunciSimpan(session),
          JSON.stringify({
            items: Array.isArray(r.items) ? r.items : [],
            diskonTrx: r.diskon_trx ? { tipe: r.diskon_trx.tipe || "rp", nilai: r.diskon_trx.nilai ?? "" } : { tipe: "rp", nilai: "" },
            kunci: null,
            pelanggan: r.diskon_trx?.pelanggan?.id ? r.diskon_trx.pelanggan : null,
            pramuniaga: pramuniagaR,
            asalId: r.id || null,
          })
        );
      } catch {
        tampilToast("Gagal memindahkan keranjang ke mode lain (penyimpanan perangkat penuh / diblokir).");
        return false;
      }
      onModeKeranjang(keMaster);
      return true;
    }
    // Cek daftar barang HANYA untuk keranjang semode (pindah mode di atas tidak butuh daftar barang layar ini).
    if (!skuList.length) {
      tampilToast(loading ? "Daftar barang belum selesai dimuat. Coba lagi sebentar." : `Tidak ada barang aktif di mode ${modeMaster ? "Master Barang" : "Toko"} ini, jadi keranjang tidak bisa dimuat. Periksa stok barangnya.`);
      return false;
    }
    // Stok di skuList sudah dikurangi stok yang DITAHAN keranjang tersimpan, termasuk keranjang ini sendiri (belum berstatus
    // "sedang dikerjakan"). Kembalikan dulu bagian milik keranjang ini, kalau tidak barangnya dianggap habis / jumlahnya terpotong.
    const itemsR = Array.isArray(r.items) ? r.items : [];
    const milikIni = new Map();
    if (r.id !== asalRef.current && tersimpanRef.current.some((k) => k.id === r.id)) {
      for (const it of itemsR) {
        if (!it?.sku || it.manual) continue;
        milikIni.set(it.sku, (milikIni.get(it.sku) || 0) + (Number(it.qty) || 0));
      }
    }
    const rowsSinkron = milikIni.size ? skuList.map((s) => (milikIni.has(s.sku) ? { ...s, stok: (Number(s.stok) || 0) + milikIni.get(s.sku) } : s)) : skuList;
    const { items: baru, catatan } = sinkronItems(itemsR, rowsSinkron, promoRef.current, tokoMapRef.current);
    if (!baru.length) {
      tampilToast("Semua barang di keranjang ini sudah tidak bisa dijual (habis / dinonaktifkan).");
      return false;
    }
    setItems(baru);
    setPramuniaga(pramuniagaR);
    setAsalId(r.id || null);
    setPelanggan(r.diskon_trx?.pelanggan?.id ? r.diskon_trx.pelanggan : null);
    setDiskonTrx(r.diskon_trx ? { tipe: r.diskon_trx.tipe || "rp", nilai: r.diskon_trx.nilai ?? "" } : { tipe: "rp", nilai: "" });
    setBukaDiskon(new Set());
    setKunci(null);
    tampilToast(catatan.length ? `Keranjang dimuat, disesuaikan: ${catatan.join("; ")}` : "Keranjang dimuat.", catatan.length ? "err" : "ok", catatan.length ? 10000 : 2800);
    return true;
  };

  const bukaBayar = () => {
    if (!pelangganAktif) {
      tampilToast("Pilih pelanggan dulu sebelum bayar.");
      setPilihPelBuka(true);
      return;
    }
    if (!kunci) setKunci(buatKunci());
    setBayarBuka(true);
  };
  // Transaksi tersimpan -> keranjang langsung dikosongkan (supaya tidak bisa terbayar dua kali),
  // stok di layar dimuat ulang. Modal tetap terbuka menampilkan kembalian.
  const setelahBayar = () => {
    selesaiBayarRef.current = true;
    // Keranjang tersimpan yang tadi diambil: baru sekarang (setelah dibayar) salinannya di database dihapus.
    const asal = asalRef.current;
    if (asal) tersimpanRef.current = tersimpanRef.current.filter((k) => k.id !== asal);
    setAsalId(null);
    setItems([]);
    setPramuniaga(null);
    setPelanggan(null);
    setDiskonTrx({ tipe: "rp", nilai: "" });
    setBukaDiskon(new Set());
    setKunci(null);
    // Hapus salinannya dulu, baru stok dimuat ulang (supaya salinan itu tidak ikut menahan stok yang baru saja dipotong).
    (asal ? hapusKeranjangTersimpan(asal).catch(() => {}) : Promise.resolve()).then(() => muat(true));
  };

  // Promo grosir: total pcs gabungan SELURUH keranjang >= minimal promo -> barang di kategori/daftar barang
  // promo itu yang punya harga grosir dihitung harga grosir. Satu barang cukup masuk ke salah satu promo yang tercapai.
  const totalQty = items.reduce((a, it) => a + (Number(it.qty) || 0), 0);
  const hariIni = tanggalHariIniKasir();
  const grosirJalan = daftarPaket.filter((p) => p.jenis === "grosir" && statusPaket(p, hariIni) === "berjalan");
  const grosirTercapai = grosirJalan.filter((p) => totalQty >= p.min_qty);
  const katSku = new Map(skuList.map((s) => [s.sku, normKat(s.kategori)]));
  const itemsPaket = grosirTercapai.length
    ? items.map((it) => {
        const hg = grosirMap.get(it.sku);
        if (!(hg > 0)) return it;
        const kat = katSku.get(it.sku);
        return grosirTercapai.some((p) => paketBerlaku(p, it.sku, kat)) ? { ...it, hargaGrosirAktif: hg } : it;
      })
    : items;
  // Mode Master Barang: pelanggan kategori Ecer + total qty mencapai batas (Grosir > Promo Grosir) -> harga grosir.
  // Barang Toko yang ikut di keranjang tidak diganti. Sama dengan aturan di Grosir > Buat Pesanan.
  const { minQty: minQtyEcer } = useMinQtyEcer();
  const itemsH =
    modeMaster && pelangganAktif?.kategori === "ecer" && minQtyEcer > 0 && totalQty >= minQtyEcer
      ? itemsPaket.map((it) => {
          if (it.asal === "toko") return it;
          const hg = skuList.find((s) => s.sku === it.sku)?.hargaGrosirMaster;
          return hg > 0 ? { ...it, hargaGrosirAktif: hg } : it;
        })
      : itemsPaket;
  // Promo Grosir otomatis (aturan: Grosir > Semua Pesanan > Promo Grosir). Hanya untuk transaksi mode Grosir
  // (Master Barang). Harga grosir per barang itu tingkatan harga, bukan promo, jadi promo ini DITUMPUK di atasnya:
  // dihitung dari subtotal setelah harga grosir/diskon item, lalu dikurangkan sebagai bagian dari diskon transaksi.
  const { rules: promoGrosirRules } = usePromoGrosir();
  const dasarPromo = hitungKeranjang(itemsH, diskonTrx);
  const promoGrosir = modeMaster
    ? hitungPromoGrosir(promoGrosirRules, { subtotal: dasarPromo.subtotal, qty: dasarPromo.jumlahQty, tanggal: hariIni })
    : null;
  const ringkas = hitungKeranjang(itemsH, diskonTrx, promoGrosir?.potongan || 0);
  // Harga grosir ditampilkan sebagai HARGA (bukan potongan). Data yang disimpan tetap harga normal + diskon,
  // karena database mencocokkan harga normal (HARGA_BERUBAH).
  const potonganGrosir = itemsH.reduce((a, it) => {
    const h = hitungItem(it);
    return a + (h.grosir ? h.diskonPromo : 0);
  }, 0);
  const totalDiskonItem = itemsH.reduce((a, it) => a + hitungItem(it).diskon, 0) - potonganGrosir;
  useEffect(() => {
    if (!items.length) setKeranjangHp(false);
  }, [items.length]);
  const qtyDiKeranjang = useMemo(() => new Map(items.map((it) => [it.sku, it.qty])), [items]);

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
      {/* ===== KIRI: cari & pilih barang ===== */}
      <section className={`lg:flex-1 p-3 lg:p-5 lg:overflow-y-auto ${items.length ? "pb-24" : ""} lg:pb-5`}>
        {(
          <div className="mb-3 flex items-stretch gap-2">
          <button
            type="button"
            onClick={() => {
              muatPelangganList();
              setPilihPelBuka(true);
            }}
            className={`flex-1 min-w-0 flex items-center gap-3 text-left px-4 py-3 rounded-2xl border transition-colors ${
              pelangganAktif ? "border-slate-800 bg-slate-900 hover:border-amber-500/50" : "border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/15"
            }`}
          >
            <Users size={18} className={pelangganAktif ? "text-slate-400" : "text-amber-400"} />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-slate-500">Pelanggan</div>
              <div className="text-sm font-semibold truncate">{pelangganAktif ? pelangganAktif.nama : "Pilih pelanggan (wajib)"}</div>
            </div>
            {pelangganAktif && modeMaster && (
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${warnaKategori(kunciHarga)}`}>Harga {LABEL_KATEGORI_PELANGGAN[kunciHarga]}</span>
            )}
            <ChevronDown size={16} className="text-slate-500 flex-shrink-0" />
          </button>
          {modeMaster && (
          <button
            type="button"
            onClick={() => setManualBuka(true)}
            title="Tambah barang yang tidak ada di Master Barang (nama & harga diketik)"
            className="flex items-center gap-2 px-4 rounded-2xl border border-slate-800 bg-slate-900 text-slate-300 hover:border-amber-500/50 hover:text-amber-300 text-sm font-semibold flex-shrink-0 transition-colors"
          >
            <PencilLine size={16} /> <span className="hidden sm:inline">Item manual</span>
          </button>
          )}
          {modeMaster && modeOtomatis && onModeKeranjang && (
            <button
              type="button"
              onClick={() => {
                if (items.length && !window.confirm("Keranjang grosir yang sedang berisi akan dikosongkan. Kembali ke mode Toko?")) return;
                try {
                  sessionStorage.removeItem(kunciSimpan(session));
                } catch {
                  /* diabaikan */
                }
                setItems([]);
                setPramuniaga(null);
                setPelanggan(null);
                onModeKeranjang(false);
              }}
              title="Keluar dari keranjang grosir, kembali ke penjualan Toko"
              className="flex items-center gap-2 px-4 rounded-2xl border border-slate-800 bg-slate-900 text-slate-300 hover:border-amber-500/50 hover:text-amber-300 text-sm font-semibold flex-shrink-0 transition-colors"
            >
              <span>Ke Toko</span>
            </button>
          )}
          </div>
        )}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              ref={inputRef}
              autoFocus={typeof window !== "undefined" && window.matchMedia?.("(pointer:fine)").matches}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onEnterCari}
              placeholder="Scan atau ketik kode, nama barang"
              className="w-full bg-slate-900 border border-slate-800 rounded-2xl pl-11 pr-11 py-3.5 text-[15px] outline-none transition-colors focus:border-amber-500 focus:ring-4 focus:ring-amber-500/10"
            />
            {q && (
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  inputRef.current?.focus();
                }}
                title="Hapus pencarian"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-200"
              >
                <X size={16} />
              </button>
            )}
          </div>
          <button
            onClick={() => {
              setHasilScan(null);
              setScanBuka(true);
            }}
            className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm px-4 py-3.5 rounded-2xl flex-shrink-0 transition-colors"
          >
            <ScanLine size={18} /> <span className="hidden sm:inline">Scan</span>
          </button>
          <button
            onClick={() => muat()}
            disabled={loading}
            title="Muat ulang stok & harga"
            className="p-3.5 rounded-2xl border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200 disabled:opacity-50 flex-shrink-0 transition-colors"
          >
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
          </button>
        </div>

        {dariCache && (
          <div className="mt-3 flex items-center gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs px-3 py-2 rounded-lg">
            <AlertCircle size={14} className="flex-shrink-0" />
            <span>
              Memakai data barang yang tersimpan di perangkat (terakhir diperbarui {tglPendekJam(dariCache.waktu)}). Stok dihitung dari penjualan di perangkat ini.
            </span>
          </div>
        )}
        {errMuat && (
          <div className="mt-3 flex items-center gap-2 bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-3 py-2 rounded-lg">
            <AlertCircle size={14} className="flex-shrink-0" /> {errMuat}
          </div>
        )}

        {loading && !skuList.length ? (
          <div className="mt-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 size={15} className="animate-spin" /> Memuat daftar barang…
          </div>
        ) : daftarTampil.length === 0 && hasilMaster.length === 0 && hasilToko.length === 0 ? (
          cariKosong ? (
            <div className="mt-12 text-center text-sm text-slate-400">
              <Tag size={28} className="mx-auto mb-2 text-slate-600" />
              {modeMaster ? "Belum ada barang di Master Barang PT ini." : "Belum ada barang toko aktif."}
              <div className="text-xs text-slate-500 mt-1">
                {modeMaster ? "Barang muncul setelah SKU-nya punya stok di PT ini." : "Tambahkan lewat Barang Toko atau pindahkan dari Master Barang."}
              </div>
            </div>
          ) : (
            <div className="mt-12 text-center text-sm text-slate-400">
              Tidak ada barang yang cocok dengan “{q.trim()}”.
              <div className="text-xs text-slate-500 mt-1">Coba kata kunci lain atau scan barcode barangnya.</div>
            </div>
          )
        ) : (
          <>
            {daftarTampil.length > 0 && (<>
            <div className="mt-4 mb-2.5 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-slate-200">{cariKosong ? "Barang toko" : "Hasil pencarian"}</h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {cariKosong ? `${skuList.length} barang aktif` : `${daftarTampil.length} barang`}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 sm:gap-2.5">
              {daftarTampil.map((s) => {
                const diKeranjang = qtyDiKeranjang.get(s.sku) || 0;
                // Stok yang tampil = stok tersedia dikurangi yang sudah ada di keranjang ini (balik lagi kalau dihapus dari keranjang).
                const stok = Math.max(0, (Number(s.stok) || 0) - diKeranjang);
                const harga = Number(s.ecer) || 0;
                const tidakBisa = stok <= 0 || harga <= 0;
                const promo = promoMap.get(s.sku) || null;
                const hargaPromo = promo ? hargaSetelahPromo(harga, promo) : 0;
                return (
                  <button
                    key={s.id ?? s.sku}
                    onClick={() => pilihHasil(s)}
                    disabled={tidakBisa}
                    className={`relative text-left rounded-2xl p-2.5 sm:p-3.5 border transition-all active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed ${
                      diKeranjang > 0
                        ? "bg-amber-500/[0.06] border-amber-500/50"
                        : "bg-slate-900/70 border-slate-800 hover:border-slate-600 hover:bg-slate-900"
                    }`}
                  >
                    {diKeranjang > 0 && (
                      <span className="absolute top-2 right-2 sm:top-3 sm:right-3 text-[11px] font-bold bg-amber-500 text-slate-950 rounded-full px-2 py-0.5 tabular-nums">
                        × {diKeranjang}
                      </span>
                    )}
                    {promo && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-emerald-500/15 text-emerald-400 rounded-full px-2 py-0.5 mb-2">
                        <BadgePercent size={12} /> Promo {labelDiskon(promo)}
                      </span>
                    )}
                    <div className="flex gap-3">
                      {s.foto && (
                        <img
                          src={s.foto}
                          alt=""
                          loading="lazy"
                          className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl object-cover bg-slate-800 flex-shrink-0"
                          onError={(e) => { e.currentTarget.style.display = "none"; }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className={`text-sm font-semibold text-slate-100 leading-snug line-clamp-2 sm:min-h-[2.5rem] ${diKeranjang > 0 ? "pr-12" : ""}`}>
                          {namaTampil(s)}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 font-mono">{s.sku}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-1.5 sm:mt-3 sm:pt-3 sm:border-t border-dashed border-slate-800">
                      {promo && harga > 0 ? (
                        <span className="flex flex-col leading-tight">
                          <span className="text-[11px] text-slate-500 line-through tabular-nums">{fmtRp(harga)}</span>
                          <span className="text-base font-bold tabular-nums text-emerald-400">{fmtRp(hargaPromo)}</span>
                        </span>
                      ) : (
                        <span className={`text-base font-bold tabular-nums ${harga > 0 ? "text-amber-400" : "text-red-400"}`}>
                          {harga > 0 ? fmtRp(harga) : "Harga kosong"}
                        </span>
                      )}
                      <span
                        className={`text-[11px] font-medium rounded-full px-2 py-0.5 tabular-nums ${
                          stok <= 0
                            ? "bg-red-500/15 text-red-400"
                            : stok <= 3
                            ? "bg-amber-500/15 text-amber-400"
                            : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {stok <= 0 ? (diKeranjang > 0 ? "Semua di keranjang" : "Stok habis") : stok <= 3 ? `Sisa ${stok}` : `Stok ${stok}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            </>)}
            {hasilMaster.length > 0 && (
              <>
                <div className="mt-5 mb-2.5 flex items-baseline justify-between">
                  <h2 className="text-sm font-semibold text-slate-200">Dari Master Barang (harga grosir)</h2>
                  <span className="text-xs text-slate-500 tabular-nums">{hasilMaster.length} barang</span>
                </div>
                <div className="text-[11px] text-slate-500 -mt-1.5 mb-2.5">Memilih barang di sini memindah kasir ke transaksi Grosir. Barang Toko yang sudah di keranjang ikut dibawa (harga tetap harga Toko), lalu pilih pelanggan.</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 sm:gap-2.5">
                  {hasilMaster.map((s) => {
                    const stok = Number(s.stok) || 0;
                    const harga = Number(s.ecer) || 0;
                    const tidakBisa = stok <= 0 || harga <= 0;
                    return (
                      <button
                        key={`m-${s.id ?? s.sku}`}
                        onClick={() => pilihDariMaster(s)}
                        disabled={tidakBisa}
                        className="relative text-left rounded-2xl p-2.5 sm:p-3.5 border border-slate-800 bg-slate-900/70 hover:border-slate-600 hover:bg-slate-900 transition-all active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <span className="inline-flex items-center text-[11px] font-bold bg-sky-500/15 text-sky-300 rounded-full px-2 py-0.5 mb-2">Master Barang · Grosir</span>
                        <div className="text-sm font-semibold text-slate-100 leading-snug line-clamp-2">{namaTampil(s)}</div>
                        <div className="text-[11px] text-slate-500 mt-1 font-mono">{s.sku}</div>
                        <div className="flex items-center justify-between mt-1.5 sm:mt-3 sm:pt-3 sm:border-t border-dashed border-slate-800">
                          <span className={`text-base font-bold tabular-nums ${harga > 0 ? "text-amber-400" : "text-red-400"}`}>{harga > 0 ? fmtRp(harga) : "Harga grosir kosong"}</span>
                          <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 tabular-nums ${stok <= 0 ? "bg-red-500/15 text-red-400" : stok <= 3 ? "bg-amber-500/15 text-amber-400" : "bg-slate-800 text-slate-400"}`}>
                            {stok <= 0 ? "Stok habis" : stok <= 3 ? `Sisa ${stok}` : `Stok ${stok}`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            {hasilToko.length > 0 && (
              <>
                <div className="mt-5 mb-2.5 flex items-baseline justify-between">
                  <h2 className="text-sm font-semibold text-slate-200">Dari Barang Toko (harga toko)</h2>
                  <span className="text-xs text-slate-500 tabular-nums">{hasilToko.length} barang</span>
                </div>
                <div className="text-[11px] text-slate-500 -mt-1.5 mb-2.5">Ikut dijual di transaksi Grosir ini dengan harga jual Toko (bukan harga pelanggan), tanpa promo. Stok dipotong dari Barang Toko.</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 sm:gap-2.5">
                  {hasilToko.map((s) => {
                    const diKeranjang = qtyDiKeranjang.get(s.sku) || 0;
                    const stok = Math.max(0, (Number(s.stok) || 0) - diKeranjang);
                    const harga = Number(s.ecer) || 0;
                    const tidakBisa = stok <= 0 || harga <= 0;
                    return (
                      <button
                        key={`t-${s.id ?? s.sku}`}
                        onClick={() => pilihHasil(s)}
                        disabled={tidakBisa}
                        className={`relative text-left rounded-2xl p-2.5 sm:p-3.5 border transition-all active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed ${
                          diKeranjang > 0 ? "bg-amber-500/[0.06] border-amber-500/50" : "bg-slate-900/70 border-slate-800 hover:border-slate-600 hover:bg-slate-900"
                        }`}
                      >
                        {diKeranjang > 0 && (
                          <span className="absolute top-2 right-2 sm:top-3 sm:right-3 text-[11px] font-bold bg-amber-500 text-slate-950 rounded-full px-2 py-0.5 tabular-nums">× {diKeranjang}</span>
                        )}
                        <span className="inline-flex items-center text-[11px] font-bold bg-amber-500/15 text-amber-300 rounded-full px-2 py-0.5 mb-2">Barang Toko · harga toko</span>
                        <div className="text-sm font-semibold text-slate-100 leading-snug line-clamp-2">{namaTampil(s)}</div>
                        <div className="text-[11px] text-slate-500 mt-1 font-mono">{s.sku}</div>
                        <div className="flex items-center justify-between mt-1.5 sm:mt-3 sm:pt-3 sm:border-t border-dashed border-slate-800">
                          <span className={`text-base font-bold tabular-nums ${harga > 0 ? "text-amber-400" : "text-red-400"}`}>{harga > 0 ? fmtRp(harga) : "Harga kosong"}</span>
                          <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 tabular-nums ${stok <= 0 ? "bg-red-500/15 text-red-400" : stok <= 3 ? "bg-amber-500/15 text-amber-400" : "bg-slate-800 text-slate-400"}`}>
                            {stok <= 0 ? (diKeranjang > 0 ? "Semua di keranjang" : "Stok habis") : stok <= 3 ? `Sisa ${stok}` : `Stok ${stok}`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
        {daftarTampil.length >= MAKS_HASIL && (!cariKosong || skuList.length > MAKS_HASIL) && (
          <div className="mt-3 text-xs text-slate-500 text-center">Menampilkan {MAKS_HASIL} pertama. Persempit pencarian untuk melihat yang lain.</div>
        )}
      </section>

      {/* ===== KANAN: keranjang (seperti struk) ===== */}
      <aside className={`${keranjangHp ? "fixed inset-0 z-40 flex bg-slate-900" : "hidden"} lg:static lg:z-auto lg:flex lg:bg-slate-900/50 lg:w-[420px] lg:border-l border-slate-800 flex-col lg:overflow-hidden`}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShoppingCart size={17} className="text-amber-500" />
            <button onClick={() => setKeranjangHp(false)} className="lg:hidden -ml-1.5 p-1.5 text-slate-400 hover:text-slate-200" title="Kembali ke daftar barang" aria-label="Tutup keranjang">
              <ChevronDown size={20} />
            </button>
            <span className="text-[15px] font-semibold">Keranjang</span>
            {ringkas.jumlahQty > 0 && (
              <span className="text-xs font-semibold bg-slate-800 text-slate-300 rounded-full px-2 py-0.5 tabular-nums">{ringkas.jumlahQty} pcs</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={simpanKeCloud}
              disabled={!items.length || menyimpan}
              title="Simpan keranjang ini untuk dilanjutkan di perangkat lain"
              className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-amber-400 disabled:opacity-40 disabled:hover:text-slate-400 transition-colors"
            >
              {menyimpan ? <Loader2 size={13} className="animate-spin" /> : <CloudUpload size={13} />} Simpan
            </button>
            <button
              onClick={() => setDaftarTersimpanBuka(true)}
              title={hanyaKeranjang ? "Ambil lagi keranjang yang tadi kamu simpan (untuk diubah / ditambah)" : "Ambil keranjang yang disimpan dari perangkat lain"}
              className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-amber-400 transition-colors"
            >
              <CloudDownload size={13} /> Ambil
            </button>
            <button
              onClick={kosongkan}
              disabled={!items.length}
              className="text-xs font-medium text-slate-500 hover:text-red-400 disabled:opacity-40 disabled:hover:text-slate-500 transition-colors"
            >
              Kosongkan
            </button>
          </div>
        </div>

        {grosirJalan.length > 0 && items.length > 0 && (
          <div className="mx-3 mt-3 space-y-1.5">
            {grosirJalan.map((p) => {
              const ok = totalQty >= p.min_qty;
              return (
                <div key={p.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${ok ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-amber-500/30 bg-amber-500/10 text-amber-300"}`}>
                  <BadgePercent size={14} className="flex-shrink-0" />
                  {ok
                    ? `${p.nama || "Promo grosir"}: harga grosir aktif (${totalQty} pcs, min. ${p.min_qty})`
                    : `${p.nama || "Promo grosir"}: beli ${p.min_qty} pcs (campur barang boleh) → harga grosir. Kurang ${p.min_qty - totalQty} pcs`}
                </div>
              );
            })}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 min-h-[120px]">
          {items.length === 0 ? (
            <div className="text-center py-12">
              <ShoppingCart size={30} className="mx-auto mb-2 text-slate-700" />
              <div className="text-sm text-slate-400">Keranjang masih kosong</div>
              <div className="text-xs text-slate-500 mt-1">Scan barcode atau pilih barang di sebelah kiri.</div>
            </div>
          ) : (
            itemsH.map((it, idx) => {
              const h = hitungItem(it);
              const terbuka = bukaDiskon.has(it.sku) || h.diskonManual > 0;
              return (
                <div key={it.sku} className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-100 leading-snug">
                        <span className="text-amber-500 tabular-nums mr-1.5">{idx + 1}.</span>
                        {it.nama}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        {it.manual ? `${it.sku} (manual)` : it.sku} · <span className="tabular-nums">{fmtRp(h.grosir ? it.hargaGrosirAktif : it.harga)}</span>
                        {it.asal === "toko" && <span className="ml-1.5 inline-flex items-center text-[10px] font-bold bg-amber-500/15 text-amber-300 rounded-full px-1.5 py-px">Toko · harga toko</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => hapusItem(it.sku)}
                      className="p-1.5 -m-1 rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10 flex-shrink-0 transition-colors"
                      title="Hapus dari keranjang"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between mt-3">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => ubahQty(it.sku, it.qty - 1)}
                        disabled={it.qty <= 1}
                        className="w-9 h-9 rounded-xl border border-slate-700 hover:bg-slate-800 flex items-center justify-center text-slate-300 disabled:opacity-35 transition-colors"
                      >
                        <Minus size={15} />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={it.qty}
                        onChange={(e) => ubahQty(it.sku, e.target.value)}
                        className="w-12 h-9 text-center bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold tabular-nums outline-none focus:border-amber-500"
                      />
                      <button
                        onClick={() => ubahQty(it.sku, it.qty + 1)}
                        disabled={it.qty >= it.stok}
                        className="w-9 h-9 rounded-xl border border-slate-700 hover:bg-slate-800 flex items-center justify-center text-slate-300 disabled:opacity-35 transition-colors"
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                    <div className="text-right">
                      {(h.grosir ? h.diskonManual : h.diskon) > 0 && <div className="text-[11px] text-slate-500 line-through tabular-nums">{fmtRp(h.grosir ? h.kotor - h.diskonPromo : h.kotor)}</div>}
                      <div className="text-[15px] font-bold text-slate-100 tabular-nums">{fmtRp(h.subtotal)}</div>
                    </div>
                  </div>

                  {it.promo && !h.grosir && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className={`inline-flex items-center gap-1 font-semibold ${it.promoLepas ? "text-slate-500 line-through" : "text-emerald-400"}`}>
                        <BadgePercent size={13} /> Promo {labelDiskon(it.promo)}{it.promo.kategori ? ` · ${it.promo.kategori}` : ""}
                        {!it.promoLepas && h.diskonPromo > 0 && <span className="tabular-nums">· − {fmtRp(h.diskonPromo)}</span>}
                      </span>
                      <button
                        type="button"
                        onClick={() => ubahItem(it.sku, { promoLepas: !it.promoLepas })}
                        title={`Berlaku s/d ${tglPendek(it.promo.selesai)}`}
                        className="text-slate-500 hover:text-amber-400 font-medium transition-colors"
                      >
                        {it.promoLepas ? "Pakai promo" : "Lepas promo"}
                      </button>
                    </div>
                  )}
                  {terbuka ? (
                    <div className="mt-2.5">
                      <InputDiskon
                        kecil
                        tipe={it.diskonTipe}
                        nilai={it.diskonNilai}
                        onTipe={(t) => ubahItem(it.sku, { diskonTipe: t })}
                        onNilai={(v) => ubahItem(it.sku, { diskonNilai: v })}
                      />
                    </div>
                  ) : (
                    <button onClick={() => toggleDiskon(it.sku)} className="mt-2.5 text-xs font-medium text-slate-500 hover:text-amber-400 transition-colors">
                      + Diskon item
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Ringkasan & tombol bayar */}
        <div className="border-t border-slate-800 px-5 pt-4 pb-5 space-y-2.5 bg-slate-900 sticky bottom-0">
          <div className="flex items-center justify-between text-[13px] text-slate-400">
            <span>Subtotal</span>
            <span className="tabular-nums">{fmtRp(ringkas.subtotal + totalDiskonItem)}</span>
          </div>
          {totalDiskonItem > 0 && (
            <div className="flex items-center justify-between text-[13px] text-slate-400">
              <span>Diskon item</span>
              <span className="text-emerald-400 tabular-nums">− {fmtRp(totalDiskonItem)}</span>
            </div>
          )}
          {ringkas.promoTransaksi > 0 && (
            <div className="flex items-center justify-between text-[13px] text-slate-400">
              <span>
                Promo: {promoGrosir?.rule?.nama || "Promo Grosir"}
                {promoGrosir?.rule ? ` (${labelPromo(promoGrosir.rule)})` : ""}
              </span>
              <span className="text-emerald-400 tabular-nums">− {fmtRp(ringkas.promoTransaksi)}</span>
            </div>
          )}
          <div>
            <div className="flex items-center justify-between text-[13px] text-slate-400 mb-1.5">
              <span>Diskon transaksi</span>
              {ringkas.diskonManual > 0 && <span className="text-emerald-400 tabular-nums">− {fmtRp(ringkas.diskonManual)}</span>}
            </div>
            <InputDiskon
              kecil
              tipe={diskonTrx.tipe}
              nilai={diskonTrx.nilai}
              onTipe={(t) => setDiskonTrx((d) => ({ ...d, tipe: t }))}
              onNilai={(v) => setDiskonTrx((d) => ({ ...d, nilai: v }))}
            />
          </div>
          <div className="flex items-end justify-between pt-3 mt-1 border-t border-dashed border-slate-700">
            <span className="text-sm font-semibold text-slate-300 pb-1">Total</span>
            <span className="text-3xl font-extrabold text-amber-400 tabular-nums tracking-tight leading-none">{fmtRp(ringkas.total)}</span>
          </div>
          {hanyaKeranjang ? (
            <button
              onClick={simpanKeCloud}
              disabled={!items.length || menyimpan}
              className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 font-bold text-base py-3.5 rounded-2xl transition-colors"
            >
              {menyimpan ? <Loader2 size={16} className="animate-spin" /> : <CloudUpload size={16} />} Simpan Keranjang untuk Kasir
            </button>
          ) : (
          <button
            onClick={bukaBayar}
            disabled={!items.length || ringkas.total <= 0}
            className="w-full bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 font-bold text-base py-3.5 rounded-2xl transition-colors"
          >
            {!pelangganAktif ? "Pilih Pelanggan & Bayar" : "Bayar"}
          </button>
          )}
        </div>
      </aside>

      {items.length > 0 && !keranjangHp && (
        <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 p-3 bg-slate-950 border-t border-slate-800" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <button
            onClick={() => setKeranjangHp(true)}
            className="w-full flex items-center justify-between gap-3 bg-amber-500 active:bg-amber-400 text-slate-950 font-bold rounded-2xl px-4 py-3.5"
          >
            <span className="flex items-center gap-2">
              <ShoppingCart size={18} />
              <span className="tabular-nums">{ringkas.jumlahQty} pcs</span>
            </span>
            <span className="tabular-nums text-lg">{fmtRp(ringkas.total)}</span>
            <span className="text-sm">Lihat ›</span>
          </button>
        </div>
      )}

      {toast && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 bottom-24 lg:bottom-6 z-50 max-w-[90vw] px-4 py-3 rounded-2xl text-sm font-medium shadow-elevation-3 border ${
            toast.tipe === "err"
              ? "bg-red-950 border-red-500/40 text-red-200"
              : "bg-emerald-950 border-emerald-500/40 text-emerald-200"
          }`}
        >
          {toast.pesan}
        </div>
      )}

      {manualBuka && <ModalItemManual onTambah={tambahManual} onClose={() => setManualBuka(false)} />}

      {pilihPelBuka && (
        <PilihPelanggan
          daftar={daftarPelanggan}
          terpilih={pelangganAktif}
          memuat={memuatPelanggan}
          ikutiHarga={modeMaster}
          bolehTambah={bisa(session?.role, "kasir.tambah_pelanggan")}
          onTambah={tambahPelanggan}
          bolehUbahKategori={bisa(session?.role, "kasir.ubah_kategori_pelanggan")}
          onUbahKategori={ubahKategoriPelanggan}
          onPilih={(p) => {
            setPelanggan(p);
            setPilihPelBuka(false);
          }}
          onClose={() => setPilihPelBuka(false)}
        />
      )}

      {daftarTersimpanBuka && <KeranjangTersimpan session={session} sumber={modeOtomatis ? null : modeMaster ? "master" : "toko"} hanyaMilikku={hanyaKeranjang} onAmbil={ambilDariCloud} onClose={() => setDaftarTersimpanBuka(false)} />}

      {bayarBuka && (
        <ModalBayar
          total={ringkas.total}
          items={itemsH}
          diskonTransaksi={ringkas.diskonTransaksi}
          session={session}
          kunci={kunci}
          sumber={modeMaster ? "master" : "toko"}
          pelanggan={pelangganAktif}
          pramuniaga={pramuniaga?.nama || ""}
          onSukses={setelahBayar}
          onMuatUlang={muat}
          onClose={() => {
            setBayarBuka(false);
            // Kasir meja: setelah transaksi Grosir selesai, kembali ke mode Toko (penjualan langsung di meja kasir).
            if (selesaiBayarRef.current) {
              selesaiBayarRef.current = false;
              if (modeOtomatis && modeMaster && onModeKeranjang) onModeKeranjang(false);
            }
          }}
        />
      )}

      {scanBuka && (
        <ScanKameraModal
          continuous
          judul="Scan Barang"
          onDetect={onDetectKamera}
          onClose={() => setScanBuka(false)}
          hasil={hasilScan}
          renderHasil={(h) => <div className="text-sm font-medium text-center px-3">{h.pesan}</div>}
        />
      )}
    </div>
  );
}
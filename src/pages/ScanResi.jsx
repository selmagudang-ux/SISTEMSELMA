import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ScanLine, Trash2, Upload, RefreshCw, Volume2, VolumeX, AlertTriangle,
  CheckCircle2, Ban, Download, Search, Copy, CloudOff, Package, FileSpreadsheet, PackageCheck,
} from "lucide-react";
import {
  PageHeader, EmptyState, StatCard, Badge, Field, InputTanggal, inputClass,
  btnFilled, btnOutlined, btnText, formatTanggalID,
} from "../components/ui";
import { TombolScanKamera } from "../components/ScanKamera";
import { sb, sbAll } from "../lib/api";
import { allowedSubMenus, adaOverrideSub, bisa } from "../lib/constants";
import { downloadXlsx } from "../lib/exportData";
import { parseFileOrderan, ringkasBarang, kodeLiveBarang, jumlahPesanan } from "../lib/resiOrderan";
import { ambilInfoPerangkat } from "../lib/infoPerangkat";
import RekapBarangScan from "./RekapBarangScan";
import {
  DAFTAR_EKSPEDISI, labelEkspedisi, normalisasiResi, deteksiEkspedisi, bukanResi,
  parseTeksResi, parseFileCancel,
} from "../lib/resiEkspedisi";

// =========================================================
// SCAN RESI — scan resi paket yang akan dikirim, hitung per ekspedisi, dan
// otomatis memisahkan resi yang pesanannya CANCEL.
//
// Tabel (lihat scan_resi.sql): resi_scan (resi yang sudah di-scan, 1 resi = 1 baris)
// dan resi_cancel (daftar resi cancel dari export marketplace / input manual).
// Status cancel TIDAK disimpan di resi_scan, tapi dihitung dari kecocokan resi dengan
// resi_cancel — jadi resi yang baru diketahui cancel SETELAH di-scan ikut terfilter
// (ditandai "terlanjur di-scan", paketnya perlu ditarik).
//
// Sub-menu: "scan" (scan + rekap hari ini), "cancel" (daftar & input cancel),
// "rekap" (rekap rentang tanggal + export Excel).
//
// ORDERAN (tabel resi_barang, lihat scan_resi_barang.sql): file export TikTok Shop "Untuk Dikirim"
// di-import di halaman Scan, lalu tiap resi yang di-scan dicocokkan dengan orderan — barang & qty
// ikut tampil, resi yang tidak ada di orderan diberi peringatan (tetap tercatat), dan rekap
// menampilkan orderan yang BELUM di-scan. Orderan yang resinya ada di daftar cancel tidak dihitung
// sebagai "harus dikirim". Kalau belum ada orderan sama sekali, scan jalan seperti biasa.
// =========================================================

const HARI_RIWAYAT_CANCEL = 90; // daftar cancel yang dimuat ke layar (hari terakhir)
const POLL_CANCEL_MS = 20000;
const POLL_SCAN_MS = 30000;
const BATAS_BARIS = 300;
const PLATFORM = ["Shopee", "TikTok Shop", "Lazada", "Tokopedia", "Lainnya"];
const KOLOM_SCAN = "id,resi,ekspedisi,tanggal,discan_oleh,created_at,sesi";
// SESI = satu gelombang scan dalam sehari. Sesi yang sudah DITUTUP tidak bisa ditambah lagi — scan
// berikutnya otomatis masuk sesi baru. Sesi yang sudah ditutup bisa ditandai "dikirim": satu
// PENGIRIMAN (pickup kurir) bisa berisi beberapa sesi. Tabelnya resi_sesi (lihat scan_resi_sesi.sql).
const KOLOM_SESI = "id,tanggal,sesi,ditutup_at,ditutup_oleh,pengiriman,dikirim_at,dikirim_oleh";
const KOLOM_CANCEL = "id,resi,no_pesanan,platform,alasan,created_at";
// RETUR RESI: paket yang BALIK ke gudang (cancel yang sudah terlanjur dikirim, atau paket gagal kirim).
// Tabelnya resi_retur (lihat retur_resi.sql). jenis: cancel | kirim_balik | tidak_dikenal.
const KOLOM_RETUR = "id,resi,ekspedisi,jenis,no_pesanan,platform,tanggal,diterima_oleh,created_at";
const LABEL_JENIS_RETUR = { cancel: "Cancel", kirim_balik: "Gagal kirim", tidak_dikenal: "Tidak dikenal" };
const WARNA_JENIS_RETUR = { cancel: "red", kirim_balik: "amber", tidak_dikenal: "slate" };
const KOLOM_ORDERAN = "resi,order_id,platform,barang,total_qty,tanggal";

// Deteksi "resi hilang" saat import orderan ke-2 dst. di hari yang sama. MATI: daftar cancel diisi manual,
// dan import orderan hanya menambah/menjumlahkan orderan (resi yang sudah di-pickup kurir memang tidak
// ada lagi di export TikTok). Ubah ke true kalau suatu saat mau memakai usulan cancel dari file import.
const DETEKSI_RESI_HILANG = false;
const HARI_ORDERAN = 7; // orderan yang dimuat untuk pencocokan: sampai 7 hari sebelum tanggal yang dibuka

// ---- ANTREAN OFFLINE ----
// Tiap scan langsung tercatat di perangkat ini (localStorage) lalu dikirim ke server di
// belakang layar dan diulang otomatis sampai berhasil. Jadi scanning tetap lancar walau
// sinyal putus / lambat, dan tidak ada resi yang hilang kalau halaman ditutup.
const KUNCI_ANTREAN = "selma-scan-resi-antrean";
const INTERVAL_KIRIM_MS = 8000;
function bacaAntrean() {
  try {
    const a = JSON.parse(localStorage.getItem(KUNCI_ANTREAN) || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
function simpanAntrean(a) {
  try {
    localStorage.setItem(KUNCI_ANTREAN, JSON.stringify(a));
  } catch {
    // penyimpanan penuh / diblokir — antrean tetap jalan di memori
  }
}

const hariIni = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const geserHari = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};
// Tanggal (WIB) dari timestamp ISO — dipakai untuk filter daftar cancel per hari.
const tglWIB = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }) : "");
const jam = (iso) =>
  iso ? new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Jakarta" }) : "";

// ---- suara & getar: operator tidak perlu melihat layar tiap scan ----
let audioCtx = null;
function bunyi(tipe) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const pola = {
      ok: [{ f: 880, d: 0.08, t: "sine" }],
      dup: [{ f: 330, d: 0.12, t: "square" }, { f: 330, d: 0.12, t: "square", jeda: 0.08 }],
      cancel: [{ f: 220, d: 0.35, t: "sawtooth" }, { f: 180, d: 0.45, t: "sawtooth", jeda: 0.05 }],
      retur: [{ f: 660, d: 0.1, t: "sine" }, { f: 990, d: 0.14, t: "sine", jeda: 0.04 }],
      ulang: [{ f: 520, d: 0.06, t: "sine" }],
      asing: [{ f: 440, d: 0.18, t: "triangle" }, { f: 300, d: 0.25, t: "triangle", jeda: 0.06 }],
    }[tipe] || [];
    let t0 = audioCtx.currentTime;
    pola.forEach((n) => {
      t0 += n.jeda || 0;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = n.t;
      osc.frequency.value = n.f;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + n.d);
      t0 += n.d;
    });
    if (tipe !== "ok" && tipe !== "retur" && tipe !== "ulang") navigator.vibrate?.(tipe === "cancel" ? [200, 100, 200] : 120);
  } catch {
    // perangkat/browser tanpa audio — abaikan
  }
}

function hitungRekap(rows) {
  const m = new Map();
  rows.forEach((r) => {
    const x = m.get(r.ekspedisi) || { kode: r.ekspedisi, valid: 0, cancel: 0 };
    if (r.cancel) x.cancel += 1;
    else x.valid += 1;
    m.set(r.ekspedisi, x);
  });
  const urut = DAFTAR_EKSPEDISI.map((e) => e.kode);
  return [...m.values()].sort((a, b) => urut.indexOf(a.kode) - urut.indexOf(b.kode));
}

function TabelRekap({ rows, aktif, onPilih }) {
  const rekap = hitungRekap(rows);
  if (!rekap.length) return <EmptyState label="Belum ada resi di-scan." />;
  const tot = rekap.reduce((a, r) => ({ valid: a.valid + r.valid, cancel: a.cancel + r.cancel }), { valid: 0, cancel: 0 });
  return (
    <div className="rounded-md-lg bg-md-container-low shadow-elevation-1 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-md-on-surface-variant text-left">
            <th className="px-4 py-3 font-medium">Ekspedisi</th>
            <th className="px-4 py-3 font-medium text-right">Valid</th>
            <th className="px-4 py-3 font-medium text-right">Cancel</th>
            <th className="px-4 py-3 font-medium text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {rekap.map((r) => (
            <tr
              key={r.kode}
              onClick={onPilih ? () => onPilih(aktif === r.kode ? null : r.kode) : undefined}
              className={`border-t border-md-outline-variant ${onPilih ? "cursor-pointer hover:bg-md-on-surface/[0.05]" : ""} ${
                aktif === r.kode ? "bg-md-primary/10" : ""
              }`}
            >
              <td className="px-4 py-2.5 text-md-on-surface">{labelEkspedisi(r.kode)}</td>
              <td className="px-4 py-2.5 text-right font-medium text-emerald-300">{r.valid}</td>
              <td className={`px-4 py-2.5 text-right font-medium ${r.cancel ? "text-red-400" : "text-md-on-surface-variant"}`}>{r.cancel}</td>
              <td className="px-4 py-2.5 text-right text-md-on-surface">{r.valid + r.cancel}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-md-outline-variant font-semibold">
            <td className="px-4 py-2.5 text-md-on-surface">Total</td>
            <td className="px-4 py-2.5 text-right text-emerald-300">{tot.valid}</td>
            <td className={`px-4 py-2.5 text-right ${tot.cancel ? "text-red-400" : "text-md-on-surface-variant"}`}>{tot.cancel}</td>
            <td className="px-4 py-2.5 text-right text-md-on-surface">{tot.valid + tot.cancel}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function KartuHasil({ hasil }) {
  if (!hasil) {
    return (
      <div className="rounded-md-lg border-2 border-dashed border-md-outline-variant p-6 text-center text-sm text-md-on-surface-variant">
        Scan resi — hasilnya muncul di sini.
      </div>
    );
  }
  const gaya = {
    ok: { box: "bg-emerald-500/15 border-emerald-400/50 text-emerald-200", Ikon: CheckCircle2, judul: "OK — Valid" },
    cancel: { box: "bg-red-600/25 border-red-500 text-red-100", Ikon: Ban, judul: "CANCEL — JANGAN DIKIRIM" },
    dup: hasil.baruSaja
      ? { box: "bg-sky-500/15 border-sky-400/50 text-sky-100", Ikon: CheckCircle2, judul: "SUDAH TERCATAT — TERBACA ULANG" }
      : { box: "bg-orange-500/20 border-orange-400/70 text-orange-100", Ikon: AlertTriangle, judul: "RESI DOUBLE — SUDAH PERNAH DI-SCAN" },
    asing: { box: "bg-amber-500/20 border-amber-400/60 text-amber-100", Ikon: AlertTriangle, judul: "TIDAK ADA DI ORDERAN" },
    err: { box: "bg-md-error-container border-red-400/60 text-md-on-error-container", Ikon: AlertTriangle, judul: "GAGAL" },
  }[hasil.tipe];
  const Ikon = hasil.retur ? PackageCheck : gaya.Ikon;
  return (
    <div className={`rounded-md-lg border-2 p-5 ${gaya.box}`}>
      <div className="flex items-center gap-3">
        <Ikon size={hasil.tipe === "cancel" ? 36 : 28} />
        <div className="min-w-0">
          <div className={`font-bold ${hasil.tipe === "cancel" ? "text-2xl" : "text-lg"}`}>{hasil.judul || (hasil.tipe === "ok" && hasil.barang?.length ? "OK — Sesuai orderan" : gaya.judul)}</div>
          <div className="font-mono text-sm break-all">{hasil.resi}</div>
        </div>
      </div>
      <div className="mt-2 text-sm">
        {hasil.ekspedisi && <span className="mr-3 font-medium">{labelEkspedisi(hasil.ekspedisi)}</span>}
        {hasil.orderId && <span className="mr-3 text-xs opacity-80">Pesanan {hasil.orderId}</span>}
        {hasil.info}
      </div>
      {jumlahPesanan(hasil.orderId) > 1 && (
        <div className="mt-3 rounded-md bg-fuchsia-500 px-3 py-2 text-sm font-bold text-white">
          RESI GABUNGAN — {jumlahPesanan(hasil.orderId)} pesanan dalam 1 paket. Pastikan semua barang di bawah ada di dalam paket.
        </div>
      )}
      {hasil.barang?.length > 0 && (
        <div className="mt-3 rounded-md bg-black/20 p-3 space-y-2">
          {hasil.barang.map((b, i) => (
            <div key={i} className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                {kodeLiveBarang(b) ? (
                  <>
                    <div className="font-bold text-xl break-words">
                      <span className="inline-block rounded-md bg-amber-400 text-slate-950 px-2 py-0.5 font-mono">{kodeLiveBarang(b)}</span>
                      {b.sku && <span className="ml-2 text-sm font-semibold opacity-90">{b.sku}</span>}
                    </div>
                    <div className="text-xs opacity-80 break-words">{b.nama}{b.variasi && b.variasi !== kodeLiveBarang(b) ? ` · ${b.variasi}` : ""}</div>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-base break-words">{[b.sku, b.variasi].filter(Boolean).join(" · ") || b.nama}</div>
                    {(b.sku || b.variasi) && <div className="text-xs opacity-80 break-words">{b.nama}</div>}
                  </>
                )}
              </div>
              <div className="text-xl font-bold shrink-0">×{b.qty}</div>
            </div>
          ))}
          {hasil.barang.length > 1 && (
            <div className="text-xs opacity-80 pt-1 border-t border-white/10">
              {hasil.barang.length} jenis barang · total {hasil.barang.reduce((a, b) => a + b.qty, 0)} pcs
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Barang pada satu resi di daftar scan: kode live tampil sebagai label (paling jelas), sisanya teks biasa.
function BarangKodeLive({ barang }) {
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-1">
      {(barang || []).map((b, i) => {
        const live = kodeLiveBarang(b);
        return live ? (
          <span key={i} className="inline-flex items-center gap-1" title={[b.sku, b.nama].filter(Boolean).join(" · ")}>
            <span className="rounded bg-amber-400 text-slate-950 px-1.5 py-0.5 font-mono font-bold">{live}</span>
            <span className="font-semibold text-md-on-surface">×{b.qty}</span>
          </span>
        ) : (
          <span key={i} className="break-words">{[b.sku, b.variasi].filter(Boolean).join(" · ") || b.nama} ×{b.qty}</span>
        );
      })}
    </div>
  );
}

export default function ScanResi({ sub = "scan", session, showToast }) {
  const toast = useCallback((m, k) => showToast?.(m, k), [showToast]);
  const operator = session?.nama || session?.username || null;
  // Retur Resi sementara KHUSUS Super Appa (sub-menu juga disembunyikan dari sidebar lewat onlyRole di constants.js).
  // Bisa dibuka juga oleh role lain kalau Super Appa memberi akses sub-menu "Retur Resi" di Pengaturan > Hak Akses.
  const bisaRetur =
    session?.role === "superappa" ||
    (adaOverrideSub(session?.role, "scan-resi") && allowedSubMenus(session?.role, "scan-resi").includes("retur"));

  // ---------------- data ----------------
  const [hari, setHari] = useState(hariIni());
  const [dari, setDari] = useState(geserHari(hariIni(), -6));
  const [sampai, setSampai] = useState(hariIni());
  const [scans, setScans] = useState([]);
  const [sesiRows, setSesiRows] = useState([]); // status tutup/kirim tiap sesi (tabel resi_sesi)
  const [galatSesi, setGalatSesi] = useState("");
  const [belumKirim, setBelumKirim] = useState(bacaAntrean); // scan yang belum terkirim ke server
  const belumKirimRef = useRef(belumKirim);
  const [infoKirim, setInfoKirim] = useState("");
  const setAntreanSync = useCallback((fn) => {
    const baru = fn(belumKirimRef.current);
    belumKirimRef.current = baru;
    simpanAntrean(baru);
    setBelumKirim(baru);
  }, []);
  const [cancelRows, setCancelRows] = useState([]);
  const [returRows, setReturRows] = useState([]); // resi yang sudah dikonfirmasi BALIK (tabel resi_retur)
  const [galatRetur, setGalatRetur] = useState("");
  const [orderanRows, setOrderanRows] = useState([]);
  const [orderanGalat, setOrderanGalat] = useState("");
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState("");
  const lastCancel = useRef(null);

  const rentang = sub === "rekap" ? [dari, sampai] : [hari, hari];

  const muatScan = useCallback(async (d1, d2) => {
    const rows = await sbAll(
      `resi_scan?select=${KOLOM_SCAN}&tanggal=gte.${d1}&tanggal=lte.${d2}&order=created_at.desc,id.desc`
    );
    setScans(rows || []);
    // Status sesi dimuat terpisah: kalau tabel resi_sesi belum dibuat, scan tetap jalan (Sesi 1 saja).
    try {
      const sr = await sbAll(`resi_sesi?select=${KOLOM_SESI}&tanggal=gte.${d1}&tanggal=lte.${d2}&order=tanggal.asc,sesi.asc`);
      setSesiRows(sr || []);
      setGalatSesi("");
    } catch (e) {
      setGalatSesi(e.message || "Gagal memuat status sesi.");
    }
  }, []);

  const muatCancel = useCallback(async () => {
    const batas = new Date(Date.now() - HARI_RIWAYAT_CANCEL * 864e5).toISOString();
    const rows = await sbAll(
      `resi_cancel?select=${KOLOM_CANCEL}&created_at=gte.${encodeURIComponent(batas)}&order=created_at.desc,id.desc`
    );
    setCancelRows(rows || []);
    lastCancel.current = rows?.[0]?.created_at || batas;
  }, []);

  // Retur dimuat terpisah: kalau tabel resi_retur belum dibuat (retur_resi.sql), scan & cancel tetap jalan.
  const muatRetur = useCallback(async () => {
    if (!bisaRetur) return;
    try {
      const batas = new Date(Date.now() - HARI_RIWAYAT_CANCEL * 864e5).toISOString();
      const rows = await sbAll(
        `resi_retur?select=${KOLOM_RETUR}&created_at=gte.${encodeURIComponent(batas)}&order=created_at.desc,id.desc`
      );
      setReturRows(rows || []);
      setGalatRetur("");
    } catch (e) {
      setGalatRetur(e.message || "Gagal memuat data retur resi.");
    }
  }, [bisaRetur]);

  // Orderan (resi -> barang) hanya dimuat SEKALI per buka halaman / ganti tanggal / "Muat ulang"
  // (tidak di-poll) supaya hemat egress; pencocokan saat scan dikerjakan di perangkat.
  const muatOrderan = useCallback(async () => {
    try {
      const rows = await sbAll(
        `resi_barang?select=${KOLOM_ORDERAN}&tanggal=gte.${geserHari(hari, -HARI_ORDERAN)}&tanggal=lte.${hari}&order=tanggal.desc,id.asc`
      );
      setOrderanRows(rows || []);
      setOrderanGalat("");
    } catch (e) {
      setOrderanGalat(e.message || "Gagal memuat orderan.");
    }
  }, [hari]);

  const muatSemua = useCallback(async () => {
    setMemuat(true);
    setGalat("");
    try {
      await Promise.all([muatScan(rentang[0], rentang[1]), muatCancel(), muatRetur()]);
    } catch (e) {
      setGalat(e.message || "Gagal memuat data scan resi.");
    } finally {
      setMemuat(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muatScan, muatCancel, muatRetur, rentang[0], rentang[1]]);

  useEffect(() => {
    muatSemua();
  }, [muatSemua]);

  useEffect(() => {
    if (sub === "scan") muatOrderan();
  }, [sub, muatOrderan]);

  // Ambil resi cancel yang BARU masuk dari perangkat lain (incremental), dan segarkan scan
  // dari perangkat lain — tanpa menarik ulang seluruh daftar.
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden || !lastCancel.current) return;
      try {
        const baru = await sb(
          `resi_cancel?select=${KOLOM_CANCEL}&created_at=gt.${encodeURIComponent(lastCancel.current)}&order=created_at.asc&limit=1000`
        );
        if (baru?.length) {
          lastCancel.current = baru[baru.length - 1].created_at;
          setCancelRows((lama) => {
            const ada = new Set(lama.map((r) => r.id));
            return [...baru.filter((r) => !ada.has(r.id)).reverse(), ...lama];
          });
        }
      } catch {
        // gagal sesaat (sinyal) — coba lagi di putaran berikutnya
      }
    }, POLL_CANCEL_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (sub !== "scan") return undefined;
    const t = setInterval(() => {
      if (!document.hidden) muatScan(hari, hari).catch(() => {});
    }, POLL_SCAN_MS);
    return () => clearInterval(t);
  }, [sub, hari, muatScan]);

  const cancelMap = useMemo(() => new Map(cancelRows.map((r) => [r.resi, r])), [cancelRows]);
  const orderanMap = useMemo(() => new Map(orderanRows.map((o) => [o.resi, o])), [orderanRows]);
  const adaOrderan = orderanRows.length > 0;
  // Scan dari server + scan yang masih menunggu terkirim (ditandai tertunda).
  const gabungScan = useMemo(() => {
    const sudah = new Set(scans.map((x) => x.resi));
    const tertunda = belumKirim
      .filter((a) => !sudah.has(a.resi) && a.tanggal >= rentang[0] && a.tanggal <= rentang[1])
      .map((a) => ({ ...a, id: `t-${a.resi}`, tertunda: true }))
      .reverse();
    return [...tertunda, ...scans];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scans, belumKirim, rentang[0], rentang[1]]);
  const rows = useMemo(
    () =>
      gabungScan.map((s) => {
        const c = cancelMap.get(s.resi);
        const o = orderanMap.get(s.resi) || null;
        // Resi yang dulu tersimpan "Lainnya" dihitung ulang dengan pola terbaru, jadi kalau pola
        // ekspedisi diperbaiki, scan lama ikut benar tanpa perlu update database.
        const ekspedisi = s.ekspedisi === "LAINNYA" ? deteksiEkspedisi(s.resi) : s.ekspedisi;
        return {
          ...s, sesi: s.sesi || 1, ekspedisi, cancel: !!c, infoCancel: c || null, terlanjur: !!c && new Date(s.created_at) < new Date(c.created_at),
          orderan: o, asing: adaOrderan && !c && !o,
        };
      }),
    [gabungScan, cancelMap, orderanMap, adaOrderan]
  );
  const terlanjur = useMemo(() => rows.filter((r) => r.terlanjur), [rows]);

  // ---------------- scan ----------------
  const [input, setInput] = useState("");
  const [hasil, setHasil] = useState(null);
  // Banyak sesi boleh TERBUKA bersamaan (tidak ada batas jumlah sesi). Sesi terbuka = sesi hari ini yang
  // belum ditutup (ada di resi_sesi = sudah ditutup). Operator memilih sesi aktif di antara sesi terbuka,
  // bisa kembali ke sesi sebelumnya selama belum ditutup. Sesi yang sudah ditutup tidak bisa ditambah lagi.
  const sesiHari = useMemo(() => sesiRows.filter((x) => x.tanggal === hari), [sesiRows, hari]);
  const tutupSet = useMemo(() => new Set(sesiHari.map((x) => x.sesi)), [sesiHari]);
  const [baruLokal, setBaruLokal] = useState({ hari: null, list: [] }); // sesi kosong yang baru dibuat di perangkat ini
  const [pilihan, setPilihan] = useState(() => {
    try {
      const o = JSON.parse(localStorage.getItem("selma-scan-resi-sesi-pilih") || "null");
      return o && o.hari === hariIni() ? o : null;
    } catch {
      return null;
    }
  });
  const maxPakai = useMemo(() => {
    let m = 0;
    sesiHari.forEach((x) => { if (x.sesi > m) m = x.sesi; });
    rows.forEach((r) => { if (r.tanggal === hari && r.sesi > m) m = r.sesi; });
    (baruLokal.hari === hari ? baruLokal.list : []).forEach((n) => { if (n > m) m = n; });
    return m;
  }, [sesiHari, rows, baruLokal, hari]);
  const sesiTerbuka = useMemo(() => {
    const st = new Set((baruLokal.hari === hari ? baruLokal.list : []).filter((n) => !tutupSet.has(n)));
    rows.forEach((r) => { if (r.tanggal === hari && !tutupSet.has(r.sesi)) st.add(r.sesi); });
    if (!st.size) st.add(maxPakai + 1);
    return [...st].sort((a, b) => a - b);
  }, [rows, tutupSet, baruLokal, hari, maxPakai]);
  // Sesi aktif = pilihan operator (kalau masih terbuka), kalau tidak: sesi terbuka paling baru.
  const sesi = pilihan && pilihan.hari === hari && sesiTerbuka.includes(pilihan.sesi) ? pilihan.sesi : sesiTerbuka[sesiTerbuka.length - 1];
  const [sesiFilter, setSesiFilter] = useState(null); // null = semua sesi
  // NAMA PEMEGANG SCAN: tiap sesi wajib diawali nama orang yang memegang scan (bukan nama akun). Nama ini
  // dicatat di kolom "discan_oleh" setiap resi di sesi itu. Disimpan di perangkat ini per tanggal+sesi,
  // jadi setelah refresh tidak ditanya lagi; "Ganti" dipakai kalau scanner diserahkan ke orang lain.
  const [namaSesi, setNamaSesi] = useState(() => {
    try {
      const o = JSON.parse(localStorage.getItem("selma-scan-resi-nama-sesi") || "{}");
      return o && typeof o === "object" ? o : {};
    } catch {
      return {};
    }
  });
  const [inputNama, setInputNama] = useState(() => {
    try {
      return localStorage.getItem("selma-scan-resi-nama-terakhir") || "";
    } catch {
      return "";
    }
  });
  const namaRef = useRef(null);
  const namaAktif = namaSesi[`${hari}|${sesi}`] || "";
  const simpanNamaSesi = (nama) => {
    const kunci = `${hari}|${sesi}`;
    // buang nama sesi hari lain supaya penyimpanan tidak menumpuk
    const baru = Object.fromEntries(Object.entries(namaSesi).filter(([k]) => k.startsWith(`${hari}|`)));
    if (nama) baru[kunci] = nama;
    else delete baru[kunci];
    setNamaSesi(baru);
    try {
      localStorage.setItem("selma-scan-resi-nama-sesi", JSON.stringify(baru));
      if (nama) localStorage.setItem("selma-scan-resi-nama-terakhir", nama);
    } catch {
      // abaikan
    }
  };
  const mulaiSesi = () => {
    const nama = inputNama.trim().replace(/\s+/g, " ");
    if (nama.length < 2) {
      toast("Isi nama pemegang scan dulu (minimal 2 huruf).", "err");
      return;
    }
    // Scanner keyboard mengirim Enter setelah tiap resi: tolak kalau yang masuk ke kolom ini ternyata nomor resi.
    if (/\d{6,}/.test(nama)) {
      toast("Itu terlihat seperti nomor resi, bukan nama. Ketik nama orang yang memegang scan.", "err");
      setInputNama("");
      return;
    }
    simpanNamaSesi(nama);
    setTimeout(() => inputRef.current?.focus(), 50);
  };
  const gantiPemegang = () => {
    simpanNamaSesi("");
    setTimeout(() => namaRef.current?.focus(), 50);
  };
  const [suara, setSuara] = useState(() => {
    try {
      return localStorage.getItem("selma-scan-resi-suara") !== "off";
    } catch {
      return true;
    }
  });
  const inputRef = useRef(null);
  const antrean = useRef(Promise.resolve());
  // resi -> waktu tercatat di perangkat ini. Dipakai membedakan "terbaca ulang" (paket yang sama baru saja
  // dicatat, kamera membacanya dua kali) dari "RESI DOUBLE" (sudah pernah di-scan sebelumnya).
  const barusan = useRef(new Map());
  // Konfirmasi untuk resi yang TIDAK ada di orderan: scan menunggu jawaban operator sebelum tercatat.
  // Scan berikutnya ikut mengantre (antrean berurutan), jadi tidak ada yang terlewat atau tertimpa.
  const [konfirm, setKonfirm] = useState(null);
  const jawabKonfirm = useRef(null);
  const mintaKonfirm = useCallback(
    (data) =>
      new Promise((selesai) => {
        jawabKonfirm.current = selesai;
        setKonfirm(data);
      }),
    []
  );
  const putuskan = (setuju) => {
    const f = jawabKonfirm.current;
    jawabKonfirm.current = null;
    setKonfirm(null);
    f?.(setuju);
  };
  const ref = useRef({});
  ref.current = { scans, cancelMap, suara, hari, operator: namaAktif || operator, namaAktif, orderanMap, adaOrderan, sesi };

  const sedangKirim = useRef(false);
  const kirimAntrean = useCallback(async () => {
    if (sedangKirim.current) return;
    sedangKirim.current = true;
    try {
      while (belumKirimRef.current.length) {
        // Kirim BANYAK resi sekaligus (1 request) supaya antrean cepat habis walau sinyal lambat.
        // Kalau ada yang ditolak (mis. duplikat), jatuh ke pengiriman satu-satu di bawah.
        if (belumKirimRef.current.length > 1) {
          const paket = belumKirimRef.current.slice(0, 50);
          try {
            const hasilBatch = await sb("resi_scan", {
              method: "POST",
              body: JSON.stringify(paket.map((it) => ({
                resi: it.resi, ekspedisi: it.ekspedisi, tanggal: it.tanggal,
                created_at: it.created_at, discan_oleh: it.discan_oleh, sesi: it.sesi || 1,
              }))),
            });
            const resiTerkirim = new Set(paket.map((x) => x.resi));
            const barisBaru = (Array.isArray(hasilBatch) ? hasilBatch : []).filter((b) => b.tanggal === ref.current.hari);
            if (barisBaru.length) {
              const idBaru = new Set(barisBaru.map((b) => b.id));
              setScans((l) => [...barisBaru.reverse(), ...l.filter((x) => !idBaru.has(x.id))]);
            }
            setAntreanSync((a) => a.filter((x) => !resiTerkirim.has(x.resi)));
            continue;
          } catch (e) {
            if (!e.pgCode) {
              setInfoKirim(e.message || "jaringan bermasalah");
              return;
            }
            // ditolak database -> lanjut kirim satu-satu supaya yang bermasalah bisa dipilah
          }
        }
        const it = belumKirimRef.current[0];
        const buang = () => setAntreanSync((a) => a.filter((x) => x.resi !== it.resi));
        try {
          const hasilPost = await sb("resi_scan", {
            method: "POST",
            body: JSON.stringify({
              resi: it.resi, ekspedisi: it.ekspedisi, tanggal: it.tanggal,
              created_at: it.created_at, discan_oleh: it.discan_oleh, sesi: it.sesi || 1,
            }),
          });
          const baris = Array.isArray(hasilPost) ? hasilPost[0] : hasilPost;
          if (baris && baris.tanggal === ref.current.hari) setScans((l) => [baris, ...l.filter((x) => x.id !== baris.id)]);
          buang();
        } catch (e) {
          if (e.pgCode === "23505") {
            // Sudah ada di server: scan sebelumnya yang timeout (sebenarnya tersimpan), atau
            // sudah di-scan dari perangkat lain. Keduanya tidak perlu dikirim lagi.
            buang();
            toast(`Resi ${it.resi} ternyata sudah pernah di-scan (mungkin dari perangkat lain).`, "err");
            const tSendiri = barusan.current.get(it.resi);
            const sendiri = tSendiri && Date.now() - tSendiri < 10 * 60 * 1000;
            setHasil(sendiri
              ? { tipe: "dup", baruSaja: true, tercatat: false, resi: it.resi, ekspedisi: it.ekspedisi, info: "Resi ini sudah tersimpan di server (kiriman sebelumnya yang sempat timeout). Aman, tidak dicatat dobel." }
              : { tipe: "dup", tercatat: false, resi: it.resi, ekspedisi: it.ekspedisi, info: "Ternyata resi ini sudah ada di server (di-scan dari perangkat lain atau sebelumnya) — TIDAK ditambahkan, hitungan dikoreksi." });
            if (ref.current.suara) bunyi("dup");
            continue;
          }
          if (e.pgCode) {
            buang();
            toast(`Resi ${it.resi} ditolak server: ${e.message}`, "err");
            continue;
          }
          // Tanpa kode database = masalah jaringan / timeout: simpan di antrean, coba lagi nanti.
          setInfoKirim(e.message || "jaringan bermasalah");
          return;
        }
      }
      setInfoKirim("");
    } finally {
      sedangKirim.current = false;
    }
  }, [setAntreanSync, toast]);

  useEffect(() => {
    kirimAntrean();
    const t = setInterval(() => {
      if (belumKirimRef.current.length) kirimAntrean();
    }, INTERVAL_KIRIM_MS);
    const saatOnline = () => kirimAntrean();
    const saatTutup = (e) => {
      if (belumKirimRef.current.length) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("online", saatOnline);
    document.addEventListener("visibilitychange", saatOnline);
    window.addEventListener("beforeunload", saatTutup);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", saatOnline);
      document.removeEventListener("visibilitychange", saatOnline);
      window.removeEventListener("beforeunload", saatTutup);
    };
  }, [kirimAntrean]);

  const kerjakanScan = useCallback(async (raw) => {
    const { scans: daftar, cancelMap: cmap, suara: bunyiAktif, hari: hariAktif, operator: op, orderanMap: omap, adaOrderan: adaO, sesi: sesiAktif } = ref.current;
    const bip = (t) => bunyiAktif && bunyi(t);
    if (!ref.current.namaAktif) {
      setHasil({ tipe: "err", tercatat: false, resi: String(raw).trim().slice(0, 60), info: "Nama pemegang scan belum diisi untuk sesi ini — TIDAK disimpan. Isi nama dulu, lalu scan ulang." });
      bip("dup");
      return;
    }
    const resi = normalisasiResi(raw);
    if (!resi) {
      setHasil({ tipe: "err", tercatat: false, resi: String(raw).trim().slice(0, 60), info: "Bukan format resi yang valid (6–40 karakter huruf/angka)." });
      bip("dup");
      return;
    }
    if (bukanResi(resi)) {
      setHasil({ tipe: "err", tercatat: false, resi, info: "Ini bukan nomor resi (hanya angka pendek) — kemungkinan QR/barcode lain di paket. TIDAK disimpan. Arahkan ke barcode resi (garis)." });
      bip("dup");
      return;
    }
    // Resi cancel yang di-scan ULANG tetap tampil merah CANCEL (bukan sekadar "sudah di-scan"), tidak dicatat dobel.
    const infoCancel = (c) => [c.platform, c.no_pesanan && `Pesanan ${c.no_pesanan}`, c.alasan].filter(Boolean).join(" · ") || "Pesanan sudah dibatalkan.";
    const ada = daftar.find((s) => s.resi === resi);
    const tBaru = barusan.current.get(resi);
    const detikLalu = tBaru ? Math.round((Date.now() - tBaru) / 1000) : null;
    const baruSaja = detikLalu != null && detikLalu <= 60;
    if (ada) {
      const cx = cmap.get(resi);
      if (cx) {
        setHasil({ tipe: "cancel", ulang: true, tercatat: false, resi, ekspedisi: ada.ekspedisi, barang: omap.get(resi)?.barang, info: `${infoCancel(cx)} · Scan ulang, sudah di-scan ${formatTanggalID(ada.tanggal)} pukul ${jam(ada.created_at)}.` });
        bip("cancel");
        return;
      }
      if (baruSaja) {
        setHasil({ tipe: "dup", baruSaja: true, tercatat: false, resi, ekspedisi: ada.ekspedisi, info: `Resi ini baru dicatat ${detikLalu} detik lalu, jadi hitungan tidak bertambah. Kalau ini paket KEDUA dengan resi yang sama, itu resi double — pisahkan.` });
        bip("ulang");
        return;
      }
      setHasil({ tipe: "dup", tercatat: false, resi, ekspedisi: ada.ekspedisi, info: `Sudah di-scan ${ada.discan_oleh ? `oleh ${ada.discan_oleh} ` : ""}${formatTanggalID(ada.tanggal)} pukul ${jam(ada.created_at)} (Sesi ${ada.sesi || 1}). Tidak dicatat lagi, hitungan tidak bertambah.` });
      bip("dup");
      return;
    }
    const tunda = belumKirimRef.current.find((x) => x.resi === resi);
    if (tunda) {
      const cx = cmap.get(resi);
      if (cx) {
        setHasil({ tipe: "cancel", ulang: true, tercatat: false, resi, ekspedisi: tunda.ekspedisi, barang: omap.get(resi)?.barang, info: `${infoCancel(cx)} · Scan ulang, sudah di-scan pukul ${jam(tunda.created_at)} (menunggu terkirim ke server).` });
        bip("cancel");
        return;
      }
      if (baruSaja) {
        setHasil({ tipe: "dup", baruSaja: true, tercatat: false, resi, ekspedisi: tunda.ekspedisi, info: `Resi ini baru dicatat ${detikLalu} detik lalu (menunggu terkirim ke server), jadi hitungan tidak bertambah. Kalau ini paket KEDUA dengan resi yang sama, itu resi double — pisahkan.` });
        bip("ulang");
        return;
      }
      setHasil({ tipe: "dup", tercatat: false, resi, ekspedisi: tunda.ekspedisi, info: `Sudah di-scan pukul ${jam(tunda.created_at)} (Sesi ${tunda.sesi || 1}, menunggu terkirim ke server). Tidak dicatat lagi, hitungan tidak bertambah.` });
      bip("dup");
      return;
    }
    const ekspedisi = deteksiEkspedisi(resi);
    const c = cmap.get(resi);
    const o = omap.get(resi);
    // Orderan sudah di-import tapi resi ini tidak ada di dalamnya (dan bukan resi cancel):
    // minta konfirmasi dulu — TIDAK tercatat sebelum operator memilih "Simpan".
    if (!c && adaO && !o) {
      bip("asing");
      const setuju = await mintaKonfirm({ resi, ekspedisi, sesi: sesiAktif });
      if (!setuju) {
        setHasil({ tipe: "err", tercatat: false, resi, ekspedisi, info: "Tidak ada di daftar orderan — TIDAK disimpan (dibatalkan oleh operator)." });
        return;
      }
    }
    // Catat dulu di perangkat ini, kirim ke server di belakang layar (lihat ANTREAN OFFLINE).
    setAntreanSync((a) => [...a, { resi, ekspedisi, tanggal: hariAktif, discan_oleh: op, sesi: sesiAktif, created_at: new Date().toISOString() }]);
    barusan.current.set(resi, Date.now());
    kirimAntrean();
    if (c) {
      setHasil({
        tipe: "cancel", tercatat: true, resi, ekspedisi, barang: o?.barang,
        info: infoCancel(c),
      });
      bip("cancel");
    } else if (adaO && !o) {
      // Orderan sudah di-import tapi resi ini tidak ada di dalamnya: tetap dicatat, hanya diperingatkan.
      setHasil({
        tipe: "asing", tercatat: true, resi, ekspedisi,
        info: "Tidak ada di daftar orderan, tetapi Anda memilih menyimpannya — cek paketnya (salah paket?) atau file orderan terbaru belum di-import.",
      });
      bip("asing");
    } else {
      setHasil({
        tipe: "ok", tercatat: true, resi, ekspedisi, barang: o?.barang, orderId: o?.order_id,
        info: ekspedisi === "LAINNYA" ? "Ekspedisi belum dikenali — bisa dikoreksi manual di daftar bawah." : "",
      });
      bip("ok");
    }
  }, [kirimAntrean, setAntreanSync, mintaKonfirm]);

  // Antrean berurutan: scanner cepat tidak membuat dua scan saling menimpa.
  const prosesScan = useCallback(
    (raw) => {
      antrean.current = antrean.current.then(() => kerjakanScan(raw)).catch(() => {});
    },
    [kerjakanScan]
  );

  const kirimInput = () => {
    const v = input;
    setInput("");
    if (v.trim()) prosesScan(v);
    inputRef.current?.focus();
  };

  useEffect(() => {
    if (sub === "scan") inputRef.current?.focus();
  }, [sub, memuat]);

  useEffect(() => {
    if (sub !== "scan" || memuat) return;
    (namaAktif ? inputRef : namaRef).current?.focus();
  }, [sub, memuat, sesi, namaAktif]);

  const gantiSuara = () => {
    const baru = !suara;
    setSuara(baru);
    try {
      localStorage.setItem("selma-scan-resi-suara", baru ? "on" : "off");
    } catch {
      // abaikan
    }
  };

  // ---------------- pencocokan dengan orderan (hanya halaman Scan) ----------------
  // Orderan "tanggal yang dibuka" dibandingkan dengan resi yang sudah di-scan (termasuk yang masih
  // antre kirim). Orderan yang resinya cancel dikeluarkan dari hitungan "harus dikirim".
  const cocok = useMemo(() => {
    if (sub !== "scan" || !adaOrderan) return null;
    const batch = orderanRows.filter((o) => o.tanggal === hari);
    const sudahSet = new Set(rows.map((r) => r.resi));
    const aktif = batch.filter((o) => !cancelMap.has(o.resi));
    const belum = aktif
      .filter((o) => !sudahSet.has(o.resi))
      .map((o) => ({ ...o, ekspedisi: deteksiEkspedisi(o.resi) }))
      .sort((a, b) => a.ekspedisi.localeCompare(b.ekspedisi) || a.resi.localeCompare(b.resi));
    return {
      batch, sudahSet,
      total: batch.length,
      cancel: batch.length - aktif.length,
      aktif: aktif.length,
      // Seller Centre menghitung PESANAN; resi gabungan = beberapa pesanan dalam 1 resi/paket.
      aktifPesanan: aktif.reduce((a, o) => a + (jumlahPesanan(o.order_id) || 1), 0),
      sudah: aktif.length - belum.length,
      // Versi hitungan per PESANAN (resi gabungan = beberapa pesanan), supaya bisa dicocokkan dengan Seller Centre.
      sudahPesanan: aktif.filter((o) => sudahSet.has(o.resi)).reduce((a, o) => a + (jumlahPesanan(o.order_id) || 1), 0),
      belumPesanan: belum.reduce((a, o) => a + (jumlahPesanan(o.order_id) || 1), 0),
      belum,
      // Semua resi gabungan di batch ini (sudah maupun belum di-scan): yang belum di-scan paling atas.
      gabungan: batch
        .filter((o) => jumlahPesanan(o.order_id) > 1)
        .map((o) => ({ ...o, ekspedisi: deteksiEkspedisi(o.resi), status: cancelMap.has(o.resi) ? "cancel" : sudahSet.has(o.resi) ? "sudah" : "belum" }))
        .sort((a, b) => a.status.localeCompare(b.status) || a.resi.localeCompare(b.resi)),
      asing: rows.filter((r) => r.asing),
    };
  }, [sub, adaOrderan, orderanRows, hari, rows, cancelMap]);
  const [bukaBelum, setBukaBelum] = useState(false);
  const [bukaGabungan, setBukaGabungan] = useState(false);
  // Cek balance dengan Seller Centre: angka "Untuk dikirim" (jumlah PESANAN) yang diketik manual. Tidak disimpan.
  const [angkaSC, setAngkaSC] = useState("");

  // ---------------- daftar scan: filter & aksi ----------------
  const [filter, setFilter] = useState("semua");
  const [ekspFilter, setEkspFilter] = useState(null);
  const [cariResi, setCariResi] = useState("");
  // Filter sesi hanya berlaku di halaman Scan (rekap rentang tanggal selalu menghitung semua sesi).
  const rowsView = useMemo(
    () => (sub === "scan" && sesiFilter ? rows.filter((r) => r.sesi === sesiFilter) : rows),
    [rows, sesiFilter, sub]
  );
  // Angka besar di atas kamera: scan yang SUDAH TERCATAT (termasuk yang masih menunggu terkirim) di sesi aktif.
  const jumlahSesiAktif = useMemo(() => rows.filter((r) => r.sesi === sesi && r.tanggal === hari).length, [rows, sesi, hari]);
  const jumlahHariIni = useMemo(() => rows.filter((r) => r.tanggal === hari).length, [rows, hari]);
  const daftarSesi = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => m.set(r.sesi, (m.get(r.sesi) || 0) + 1));
    if (sub === "scan") sesiTerbuka.forEach((n) => { if (!m.has(n)) m.set(n, 0); });
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [rows, sesiTerbuka, sub]);
  const infoSesi = useMemo(() => new Map(sesiHari.map((x) => [x.sesi, x])), [sesiHari]);
  // Kunci "tanggal|sesi" -> pengiriman ke-n (dipakai di export Excel, bisa lintas tanggal).
  const kirimPerSesi = useMemo(() => new Map(sesiRows.filter((x) => x.pengiriman).map((x) => [`${x.tanggal}|${x.sesi}`, x.pengiriman])), [sesiRows]);
  const [pilihKirim, setPilihKirim] = useState(new Set());
  const [sibukSesi, setSibukSesi] = useState(false);
  const jmlSesiAktif = rows.filter((r) => r.sesi === sesi).length;

  const pilihSesi = (n) => {
    const o = { hari, sesi: n };
    setPilihan(o);
    try {
      localStorage.setItem("selma-scan-resi-sesi-pilih", JSON.stringify(o));
    } catch {
      // abaikan
    }
    inputRef.current?.focus();
  };
  // Buka sesi baru TANPA menutup sesi yang sedang jalan. Kalau sudah ada sesi terbuka yang masih kosong, pakai itu.
  const tambahSesi = () => {
    const kosong = sesiTerbuka.find((n) => !rows.some((r) => r.sesi === n));
    if (kosong != null) {
      pilihSesi(kosong);
      return;
    }
    const n = maxPakai + 1;
    setBaruLokal((b) => ({ hari, list: [...(b.hari === hari ? b.list : []), n] }));
    pilihSesi(n);
  };

  const tutupSesi = async () => {
    if (sibukSesi || !jmlSesiAktif) return;
    if (!window.confirm(`Tutup Sesi ${sesi} (${jmlSesiAktif} resi)? Setelah ditutup, Sesi ${sesi} tidak bisa ditambah lagi.`)) return;
    setSibukSesi(true);
    try {
      const res = await sb("resi_sesi?on_conflict=entitas,tanggal,sesi", {
        method: "POST",
        prefer: "resolution=ignore-duplicates,return=representation",
        body: JSON.stringify({ tanggal: hari, sesi, ditutup_at: new Date().toISOString(), ditutup_oleh: namaAktif || operator }),
      });
      const baris = Array.isArray(res) ? res[0] : res;
      setSesiRows((l) => [...l.filter((x) => !(x.tanggal === hari && x.sesi === sesi)), baris || { tanggal: hari, sesi, ditutup_at: new Date().toISOString() }]);
      toast(`Sesi ${sesi} ditutup.`);
    } catch (e) {
      toast(e.message || "Gagal menutup sesi.", "err");
    } finally {
      setSibukSesi(false);
    }
  };

  const tandaiDikirim = async () => {
    const daftar = [...pilihKirim].sort((a, b) => a - b);
    if (sibukSesi || !daftar.length) return;
    const nomor = sesiHari.reduce((m, x) => Math.max(m, x.pengiriman || 0), 0) + 1;
    if (!window.confirm(`Tandai Sesi ${daftar.join(", ")} sebagai Pengiriman ${nomor}?`)) return;
    setSibukSesi(true);
    try {
      const waktu = new Date().toISOString();
      await sb(`resi_sesi?tanggal=eq.${hari}&sesi=in.(${daftar.join(",")})&pengiriman=is.null`, {
        method: "PATCH",
        prefer: "return=minimal",
        body: JSON.stringify({ pengiriman: nomor, dikirim_at: waktu, dikirim_oleh: operator }),
      });
      setSesiRows((l) => l.map((x) => (x.tanggal === hari && daftar.includes(x.sesi) && !x.pengiriman ? { ...x, pengiriman: nomor, dikirim_at: waktu, dikirim_oleh: operator } : x)));
      setPilihKirim(new Set());
      toast(`Pengiriman ${nomor} dicatat: Sesi ${daftar.join(", ")}.`);
    } catch (e) {
      toast(e.message || "Gagal mencatat pengiriman.", "err");
    } finally {
      setSibukSesi(false);
    }
  };

  const batalKirim = async (nomor) => {
    if (sibukSesi || !window.confirm(`Batalkan Pengiriman ${nomor}? Sesi di dalamnya kembali berstatus "ditutup, belum dikirim".`)) return;
    setSibukSesi(true);
    try {
      await sb(`resi_sesi?tanggal=eq.${hari}&pengiriman=eq.${nomor}`, {
        method: "PATCH",
        prefer: "return=minimal",
        body: JSON.stringify({ pengiriman: null, dikirim_at: null, dikirim_oleh: null }),
      });
      setSesiRows((l) => l.map((x) => (x.tanggal === hari && x.pengiriman === nomor ? { ...x, pengiriman: null, dikirim_at: null, dikirim_oleh: null } : x)));
    } catch (e) {
      toast(e.message || "Gagal membatalkan pengiriman.", "err");
    } finally {
      setSibukSesi(false);
    }
  };

  // Pengiriman hari ini: nomor -> sesi-sesi di dalamnya + jumlah resi.
  const daftarKirim = useMemo(() => {
    const m = new Map();
    sesiHari.filter((x) => x.pengiriman).forEach((x) => {
      const g = m.get(x.pengiriman) || { nomor: x.pengiriman, sesi: [], waktu: x.dikirim_at, jumlah: 0 };
      g.sesi.push(x.sesi);
      g.jumlah += rows.filter((r) => r.sesi === x.sesi && !r.cancel).length;
      m.set(x.pengiriman, g);
    });
    return [...m.values()].sort((a, b) => a.nomor - b.nomor);
  }, [sesiHari, rows]);
  const tampil = useMemo(
    () =>
      rowsView.filter(
        (r) =>
          (filter === "semua" || (filter === "cancel" ? r.cancel : !r.cancel)) &&
          (!ekspFilter || r.ekspedisi === ekspFilter) &&
          (!cariResi || r.resi.includes(cariResi.trim().toUpperCase()))
      ),
    [rowsView, filter, ekspFilter, cariResi]
  );
  const totalValid = rowsView.filter((r) => !r.cancel).length;
  const totalCancel = rowsView.length - totalValid;

  // ---- hapus massal: HANYA role superappa ----
  const bisaHapusMassal = bisa(session?.role, "scan.hapus_massal");
  const [pilih, setPilih] = useState(() => new Set());
  const [sedangHapus, setSedangHapus] = useState(false);
  const terpilih = useMemo(() => tampil.filter((r) => pilih.has(r.id)), [tampil, pilih]);
  const semuaTerpilih = tampil.length > 0 && terpilih.length === tampil.length;
  const togglePilih = (id) =>
    setPilih((lama) => {
      const baru = new Set(lama);
      if (baru.has(id)) baru.delete(id);
      else baru.add(id);
      return baru;
    });
  const pilihSemua = () => setPilih(semuaTerpilih ? new Set() : new Set(tampil.map((r) => r.id)));

  const hapusTerpilih = async () => {
    if (!bisaHapusMassal || !terpilih.length || sedangHapus) return;
    if (!window.confirm(`Hapus ${terpilih.length} hasil scan yang dipilih? Tindakan ini tidak bisa dibatalkan.`)) return;
    setSedangHapus(true);
    try {
      const tunda = terpilih.filter((r) => r.tertunda);
      const server = terpilih.filter((r) => !r.tertunda);
      if (tunda.length) {
        const resiTunda = new Set(tunda.map((r) => r.resi));
        setAntreanSync((a) => a.filter((x) => !resiTunda.has(x.resi)));
      }
      const terhapus = new Set();
      try {
        for (let i = 0; i < server.length; i += 100) {
          const potong = server.slice(i, i + 100);
          await sb(`resi_scan?id=in.(${potong.map((r) => r.id).join(",")})`, { method: "DELETE", prefer: "return=minimal" });
          potong.forEach((r) => terhapus.add(r.id));
        }
      } finally {
        // Yang sudah terhapus tetap dibuang dari layar walau putaran berikutnya gagal.
        if (terhapus.size) setScans((l) => l.filter((x) => !terhapus.has(x.id)));
        setPilih((lama) => {
          const baru = new Set(lama);
          terhapus.forEach((id) => baru.delete(id));
          tunda.forEach((r) => baru.delete(r.id));
          return baru;
        });
      }
      toast(`${tunda.length + server.length} hasil scan dihapus.`);
    } catch (e) {
      toast(`Sebagian gagal dihapus: ${e.message}`, "err");
    } finally {
      setSedangHapus(false);
    }
  };

  const hapusScan = async (r) => {
    if (!window.confirm(`Hapus scan resi ${r.resi}?`)) return;
    if (r.tertunda) {
      setAntreanSync((a) => a.filter((x) => x.resi !== r.resi));
      return;
    }
    try {
      await sb(`resi_scan?id=eq.${r.id}`, { method: "DELETE", prefer: "return=minimal" });
      setScans((l) => l.filter((x) => x.id !== r.id));
    } catch (e) {
      toast(e.message, "err");
    }
  };

  const koreksiEkspedisi = async (r, ekspedisi) => {
    if (r.tertunda) {
      setAntreanSync((a) => a.map((x) => (x.resi === r.resi ? { ...x, ekspedisi } : x)));
      return;
    }
    try {
      await sb(`resi_scan?id=eq.${r.id}`, { method: "PATCH", body: JSON.stringify({ ekspedisi }), prefer: "return=minimal" });
      setScans((l) => l.map((x) => (x.id === r.id ? { ...x, ekspedisi } : x)));
    } catch (e) {
      toast(e.message, "err");
    }
  };

  const exportExcel = () => {
    const nama = sub === "rekap" ? `${dari}_sd_${sampai}` : hari;
    const lembar = [
      {
        name: "Rekap",
        columns: [
          { key: "ekspedisi", label: "Ekspedisi" }, { key: "valid", label: "Valid" },
          { key: "cancel", label: "Cancel" }, { key: "total", label: "Total" },
        ],
        rows: hitungRekap(rows).map((r) => ({ ekspedisi: labelEkspedisi(r.kode), valid: r.valid, cancel: r.cancel, total: r.valid + r.cancel })),
      },
      {
        name: "Detail",
        columns: [
          { key: "tanggal", label: "Tanggal" }, { key: "sesi", label: "Sesi" }, { key: "kirim", label: "Pengiriman" }, { key: "jam", label: "Jam" }, { key: "resi", label: "Resi" },
          { key: "ekspedisi", label: "Ekspedisi" }, { key: "status", label: "Status" },
          { key: "oleh", label: "Discan oleh" }, { key: "pesanan", label: "No. Pesanan (cancel)" },
          { key: "barang", label: "Barang (orderan)" },
        ],
        rows: [...rows].reverse().map((r) => ({
          tanggal: r.tanggal, sesi: r.sesi, kirim: kirimPerSesi.get(`${r.tanggal}|${r.sesi}`) || "", jam: jam(r.created_at), resi: r.resi, ekspedisi: labelEkspedisi(r.ekspedisi),
          status: r.cancel ? (r.terlanjur ? "CANCEL (terlanjur di-scan)" : "CANCEL") : r.asing ? "Tidak ada di orderan" : "Valid",
          oleh: r.discan_oleh || "", pesanan: r.infoCancel?.no_pesanan || "",
          barang: r.orderan ? ringkasBarang(r.orderan.barang) : "",
        })),
      },
    ];
    if (cocok && cocok.total) {
      lembar.push({
        name: "Orderan",
        columns: [
          { key: "resi", label: "Resi" }, { key: "ekspedisi", label: "Ekspedisi" }, { key: "pesanan", label: "No. Pesanan" },
          { key: "barang", label: "Barang" }, { key: "qty", label: "Qty" }, { key: "status", label: "Status" },
        ],
        rows: cocok.batch.map((o) => ({
          resi: o.resi, ekspedisi: labelEkspedisi(deteksiEkspedisi(o.resi)), pesanan: o.order_id || "",
          barang: ringkasBarang(o.barang), qty: o.total_qty,
          status: cancelMap.has(o.resi) ? "CANCEL" : cocok.sudahSet.has(o.resi) ? "Sudah di-scan" : "Belum di-scan",
        })),
      });
    }
    downloadXlsx(`scan-resi-${nama}.xlsx`, lembar).catch((e) => toast(e.message, "err"));
  };

  // ---------------- orderan: import ----------------
  const [draftOrderan, setDraftOrderan] = useState(null);
  const [menyimpanOrderan, setMenyimpanOrderan] = useState(false);
  const [laporanOrderan, setLaporanOrderan] = useState("");
  const fileOrderanRef = useRef(null);
  const fileCancelKonfirmRef = useRef(null);

  // ---- Riwayat import (khusus superappa): siapa, kapan, file apa, dari perangkat mana ----
  const bolehLihatLogImport = bisa(session?.role, "scan.lihat_log_import");
  const [bukaLogImport, setBukaLogImport] = useState(false);
  const [logImport, setLogImport] = useState([]);
  const [memuatLogImport, setMemuatLogImport] = useState(false);
  const [galatLogImport, setGalatLogImport] = useState("");

  const muatLogImport = useCallback(async () => {
    if (!bolehLihatLogImport) return;
    setMemuatLogImport(true);
    setGalatLogImport("");
    try {
      const rows = await sb("resi_import_log?select=*&order=waktu.desc&limit=100");
      setLogImport(rows || []);
    } catch (e) {
      const pesan = String(e?.message || e);
      setGalatLogImport(
        /resi_import_log|PGRST205|does not exist|404/i.test(pesan)
          ? "Tabel log belum dibuat. Jalankan supabase/migrations/20261103_resi_import_log.sql di Supabase > SQL Editor, lalu klik Muat ulang."
          : pesan
      );
      setLogImport([]);
    } finally {
      setMemuatLogImport(false);
    }
  }, [bolehLihatLogImport]);

  const pilihFileOrderan = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setLaporanOrderan("");
    try {
      const hasilBaca = await parseFileOrderan(f);
      // Import ke-2 (dst.) di hari yang sama: resi yang SUDAH ada di orderan hari ini tapi TIDAK
      // ada lagi di file baru = pesanan hilang dari "Untuk Dikirim" (umumnya dibatalkan pembeli).
      // Diusulkan masuk daftar cancel, tapi user yang konfirmasi. Resi yang sudah di-scan tidak
      // dicentang otomatis: bisa jadi paketnya sudah diambil kurir (status pindah dari "Untuk Dikirim").
      let hilang = [];
      let hilangDikirim = 0;
      if (DETEKSI_RESI_HILANG && hasilBaca.baris.length) {
        const resiBaru = new Set(hasilBaca.baris.map((b) => b.resi));
        const sesiScan = new Map(rows.map((r) => [r.resi, r.sesi]));
        const semuaHilang = orderanRows
          .filter((o) => o.tanggal === hari && !resiBaru.has(o.resi) && !cancelMap.has(o.resi))
          .map((o) => ({ resi: o.resi, order_id: o.order_id, sudahScan: sesiScan.has(o.resi), sesi: sesiScan.get(o.resi) ?? null }));
        // Resi yang sesinya SUDAH ditandai "dikirim" paketnya sudah diserahkan ke kurir, jadi wajar tidak
        // ada lagi di export "Untuk Dikirim" — tidak perlu dicek/ditawarkan jadi cancel. Kalau pengiriman
        // dibatalkan (Batalkan), resinya otomatis muncul lagi di import berikutnya.
        hilang = semuaHilang.filter((h) => !(h.sesi != null && kirimPerSesi.has(`${hari}|${h.sesi}`)));
        hilangDikirim = semuaHilang.length - hilang.length;
      }
      setDraftOrderan({
        ...hasilBaca, nama: f.name, hilang, hilangDikirim,
        hilangPilih: new Set(), // tidak ada yang dicentang otomatis: resi bisa hilang karena sudah diambil kurir, bukan hanya cancel
        fileCancel: null,
        totalLama: orderanRows.filter((o) => o.tanggal === hari).length,
      });
    } catch (err) {
      setDraftOrderan(null);
      toast(err.message, "err");
    }
  };

  // Konfirmasi resi hilang dengan export cancel TikTok: hanya yang ada di file itu yang dicentang otomatis.
  const pilihFileCancelKonfirm = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const { baris } = await parseFileCancel(f);
      const set = new Set(baris.map((b) => b.resi));
      setDraftOrderan((d) => (d ? {
        ...d,
        fileCancel: { nama: f.name, jumlah: baris.length, resi: set },
        hilangPilih: new Set((d.hilang || []).filter((h) => set.has(h.resi)).map((h) => h.resi)),
      } : d));
    } catch (err) {
      toast(err.message, "err");
    }
  };

  const simpanOrderan = async () => {
    if (!draftOrderan?.baris.length || menyimpanOrderan) return;
    setMenyimpanOrderan(true);
    // Untuk log: resi yang belum ada di orderan yang termuat = baru, sisanya diperbarui.
    const sudahAdaSebelumnya = new Set(orderanRows.map((o) => o.resi));
    const jumlahBaru = draftOrderan.baris.filter((b) => !sudahAdaSebelumnya.has(b.resi)).length;
    try {
      let n = 0;
      for (let i = 0; i < draftOrderan.baris.length; i += 300) {
        const potong = draftOrderan.baris.slice(i, i + 300).map((b) => ({
          resi: b.resi, order_id: b.order_id, platform: b.platform,
          barang: b.barang, total_qty: b.total_qty, tanggal: hari,
        }));
        // Resi yang sudah ada diperbarui (tidak digandakan). select=id supaya respons kecil.
        const res = await sb("resi_barang?on_conflict=entitas,resi&select=id", {
          method: "POST",
          body: JSON.stringify(potong),
          prefer: "resolution=merge-duplicates,return=representation",
        });
        n += (res || []).length;
      }
      // Resi hilang yang dicentang -> daftar cancel (platform TikTok Shop, alasan otomatis).
      const pilihCancel = (draftOrderan.hilang || []).filter((h) => draftOrderan.hilangPilih?.has(h.resi));
      let nCancel = 0;
      let nTerlanjur = 0;
      if (pilihCancel.length) {
        const simpanan = [];
        for (let i = 0; i < pilihCancel.length; i += 500) {
          const potong = pilihCancel.slice(i, i + 500).map((h) => ({
            resi: h.resi, no_pesanan: h.order_id, platform: "TikTok Shop",
            alasan: draftOrderan.fileCancel?.resi.has(h.resi)
              ? "Cancel (terkonfirmasi file cancel TikTok)"
              : "Hilang dari import orderan terbaru (dicentang manual)",
          }));
          const res = await sb("resi_cancel?on_conflict=entitas,resi", {
            method: "POST",
            body: JSON.stringify(potong),
            prefer: "resolution=ignore-duplicates,return=representation",
          });
          simpanan.push(...(res || []));
        }
        nCancel = simpanan.length;
        nTerlanjur = pilihCancel.filter((h) => h.sudahScan).length;
        setCancelRows((l) => {
          const ada = new Set(l.map((r) => r.id));
          return [...simpanan.filter((r) => !ada.has(r.id)), ...l];
        });
        if (simpanan.length) {
          lastCancel.current = simpanan.reduce((a, r) => (r.created_at > a ? r.created_at : a), lastCancel.current || "");
        }
      }
      await muatOrderan();
      setLaporanOrderan(
        `${n} resi orderan disimpan untuk ${formatTanggalID(hari)} (yang sudah ada diperbarui).` +
          (nCancel ? ` ${nCancel} resi yang hilang dari file baru dimasukkan ke daftar cancel (${pilihCancel.filter((h) => draftOrderan.fileCancel?.resi.has(h.resi)).length} terkonfirmasi file cancel TikTok, ${pilihCancel.filter((h) => !draftOrderan.fileCancel?.resi.has(h.resi)).length} dicentang manual).` : "") +
          (nTerlanjur ? ` ${nTerlanjur} di antaranya sudah di-scan — cek/tarik paketnya.` : "") +
          (draftOrderan.tanpaResi ? ` ${draftOrderan.tanpaResi} pesanan belum punya resi — import ulang nanti setelah resinya terbit.` : "")
      );
      // Catat log import. Gagal mencatat TIDAK boleh menggagalkan import yang sudah tersimpan.
      try {
        const dev = await ambilInfoPerangkat();
        await sb("resi_import_log", {
          method: "POST",
          prefer: "return=minimal",
          body: JSON.stringify({
            user_id: session?.id != null ? String(session.id) : null,
            username: session?.username || null,
            nama: session?.nama || null,
            role: session?.role || null,
            tanggal_orderan: hari,
            nama_file: draftOrderan.nama,
            jumlah_terbaca: draftOrderan.baris.length,
            total_pcs: draftOrderan.totalPcs || 0,
            resi_baru: jumlahBaru,
            resi_diperbarui: Math.max(0, draftOrderan.baris.length - jumlahBaru),
            tanpa_resi: draftOrderan.tanpaResi || 0,
            batal_diabaikan: draftOrderan.diabaikanBatal || 0,
            jumlah_hilang: draftOrderan.hilang?.length || 0,
            jumlah_cancel: nCancel,
            cancel_sudah_scan: nTerlanjur,
            resi_cancel: pilihCancel.map((h) => h.resi),
            ...dev,
          }),
        });
        if (bolehLihatLogImport && bukaLogImport) muatLogImport();
      } catch (errLog) {
        console.warn("Log import gagal dicatat:", errLog?.message || errLog);
      }
      setDraftOrderan(null);
      toast(`${n} resi orderan disimpan.`);
    } catch (e) {
      toast(e.message, "err");
    } finally {
      setMenyimpanOrderan(false);
    }
  };

  // ---------------- cancel: input ----------------
  const [teks, setTeks] = useState("");
  const [dariFile, setDariFile] = useState([]);
  const [infoFile, setInfoFile] = useState("");
  const [platform, setPlatform] = useState(PLATFORM[0]);
  const [menyimpan, setMenyimpan] = useState(false);
  const [laporan, setLaporan] = useState(null);
  const [cariCancel, setCariCancel] = useState("");
  const fileRef = useRef(null);

  const draft = useMemo(() => {
    const { baris, ditolak } = parseTeksResi(teks);
    const m = new Map();
    [...dariFile, ...baris].forEach((b) => !m.has(b.resi) && m.set(b.resi, b));
    const semua = [...m.values()];
    return { semua, baru: semua.filter((b) => !cancelMap.has(b.resi)), ditolak };
  }, [teks, dariFile, cancelMap]);

  const pilihFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const { baris, diabaikanBukanBatal, batalTanpaResi, duplikat } = await parseFileCancel(f);
      setDariFile(baris);
      setInfoFile(
        `${f.name}: ${baris.length} resi cancel terbaca` +
          (diabaikanBukanBatal ? `, ${diabaikanBukanBatal} baris non-batal diabaikan` : "") +
          (duplikat ? `, ${duplikat} resi dobel digabung` : "") +
          (batalTanpaResi ? `, ${batalTanpaResi} pesanan batal TANPA resi valid (belum terbit resi, tidak bisa dicocokkan saat scan)` : "") + "."
      );
    } catch (err) {
      setDariFile([]);
      setInfoFile("");
      toast(err.message, "err");
    }
  };

  const simpanCancel = async () => {
    if (!draft.baru.length) return;
    setMenyimpan(true);
    try {
      const simpanan = [];
      for (let i = 0; i < draft.baru.length; i += 500) {
        const potong = draft.baru.slice(i, i + 500).map((b) => ({ resi: b.resi, no_pesanan: b.no_pesanan, alasan: b.alasan, platform }));
        const res = await sb("resi_cancel?on_conflict=entitas,resi", {
          method: "POST",
          body: JSON.stringify(potong),
          prefer: "resolution=ignore-duplicates,return=representation",
        });
        simpanan.push(...(res || []));
      }
      // Resi yang ternyata SUDAH di-scan sebelum cancel diketahui -> paketnya perlu ditarik.
      const sudahDiscan = [];
      for (let i = 0; i < simpanan.length; i += 80) {
        const daftar = simpanan.slice(i, i + 80).map((r) => encodeURIComponent(r.resi)).join(",");
        const hit = await sb(`resi_scan?select=resi,ekspedisi,tanggal&resi=in.(${daftar})`);
        sudahDiscan.push(...(hit || []));
      }
      setCancelRows((l) => {
        const ada = new Set(l.map((r) => r.id));
        return [...simpanan.filter((r) => !ada.has(r.id)), ...l];
      });
      if (simpanan.length) {
        lastCancel.current = simpanan.reduce((a, r) => (r.created_at > a ? r.created_at : a), lastCancel.current || "");
      }
      setLaporan({ disimpan: simpanan.length, sudahAda: draft.semua.length - draft.baru.length, sudahDiscan });
      setTeks("");
      setDariFile([]);
      setInfoFile("");
      toast(`${simpanan.length} resi cancel disimpan.`);
      muatScan(rentang[0], rentang[1]).catch(() => {});
    } catch (e) {
      toast(e.message, "err");
    } finally {
      setMenyimpan(false);
    }
  };

  const hapusCancel = async (r) => {
    if (!window.confirm(`Hapus ${r.resi} dari daftar cancel?`)) return;
    try {
      await sb(`resi_cancel?id=eq.${r.id}`, { method: "DELETE", prefer: "return=minimal" });
      setCancelRows((l) => l.filter((x) => x.id !== r.id));
    } catch (e) {
      toast(e.message, "err");
    }
  };

  // ---------------- RETUR RESI ----------------
  // Scan resi paket yang BALIK ke gudang. Jenisnya ditentukan otomatis:
  //  - cancel        : resi ada di Daftar Cancel (pesanan batal, paket sudah terlanjur keluar)
  //  - kirim_balik   : resi pernah di-scan kirim tapi BUKAN cancel (gagal kirim / ditolak / alamat salah)
  //  - tidak_dikenal : tidak ada di keduanya -> minta konfirmasi dulu sebelum dicatat
  // Satu resi hanya bisa dicatat balik SEKALI (unik per PT). Cek ke server dilakukan per scan, jadi
  // tidak bergantung pada rentang tanggal yang sedang dimuat di layar.
  const [returInput, setReturInput] = useState("");
  const [hasilRetur, setHasilRetur] = useState(null);
  const returInputRef = useRef(null);
  const antreanRetur = useRef(Promise.resolve());
  const returMap = useMemo(() => new Map(returRows.map((r) => [r.resi, r])), [returRows]);
  const refRetur = useRef({});
  refRetur.current = { returMap, suara, operator };
  const [returTampil, setReturTampil] = useState("menunggu"); // menunggu | diterima
  const [modeMenunggu, setModeMenunggu] = useState("dikirim"); // dikirim = cancel yg terlanjur keluar | semua
  const [tglRetur, setTglRetur] = useState(hariIni());
  const [semuaTglRetur, setSemuaTglRetur] = useState(false);
  const [cariRetur, setCariRetur] = useState("");

  // Info scan untuk resi cancel: menentukan mana yang "terlanjur dikirim" (di-scan SEBELUM cancel diketahui).
  const [scanCancel, setScanCancel] = useState(() => new Map());
  const cekScanRef = useRef(new Set());
  useEffect(() => {
    if (sub !== "retur" || !bisaRetur || memuat) return undefined;
    const belum = cancelRows.map((r) => r.resi).filter((x) => !cekScanRef.current.has(x));
    if (!belum.length) return undefined;
    let batal = false;
    (async () => {
      try {
        const potong = [];
        for (let i = 0; i < belum.length; i += 80) potong.push(belum.slice(i, i + 80));
        const hasilMap = new Map();
        for (let i = 0; i < potong.length; i += 4) {
          const grup = await Promise.all(
            potong.slice(i, i + 4).map((p) =>
              sb(`resi_scan?select=resi,ekspedisi,tanggal,created_at,sesi&resi=in.(${p.map(encodeURIComponent).join(",")})`)
            )
          );
          grup.flat().forEach((x) => x && hasilMap.set(x.resi, x));
        }
        if (batal) return;
        belum.forEach((x) => cekScanRef.current.add(x));
        setScanCancel((lama) => {
          const m = new Map(lama);
          hasilMap.forEach((v, k) => m.set(k, v));
          return m;
        });
      } catch {
        // gagal sesaat — dicoba lagi saat tab Retur dibuka berikutnya
      }
    })();
    return () => { batal = true; };
  }, [sub, bisaRetur, memuat, cancelRows]);

  // Cancel yang belum dikonfirmasi balik. "terlanjur" = paketnya sudah di-scan kirim sebelum cancel diketahui.
  const menunggu = useMemo(
    () =>
      cancelRows
        .filter((c) => !returMap.has(c.resi))
        .map((c) => {
          const sc = scanCancel.get(c.resi) || null;
          return { ...c, scan: sc, terlanjur: !!sc && new Date(sc.created_at) < new Date(c.created_at) };
        }),
    [cancelRows, returMap, scanCancel]
  );
  const menungguDikirim = useMemo(() => menunggu.filter((r) => r.terlanjur), [menunggu]);
  const menungguView = useMemo(() => {
    const dasar = modeMenunggu === "dikirim" ? menungguDikirim : menunggu;
    const q = cariRetur.trim().toUpperCase();
    return q ? dasar.filter((r) => r.resi.includes(q) || (r.no_pesanan || "").toUpperCase().includes(q)) : dasar;
  }, [modeMenunggu, menungguDikirim, menunggu, cariRetur]);
  const diterimaView = useMemo(() => {
    const dasar = semuaTglRetur ? returRows : returRows.filter((r) => r.tanggal === tglRetur);
    const q = cariRetur.trim().toUpperCase();
    return q ? dasar.filter((r) => r.resi.includes(q) || (r.no_pesanan || "").toUpperCase().includes(q)) : dasar;
  }, [returRows, tglRetur, semuaTglRetur, cariRetur]);
  const returHariIni = useMemo(() => returRows.filter((r) => r.tanggal === hariIni()).length, [returRows]);

  const kerjakanRetur = useCallback(async (raw) => {
    const { returMap: rmap, suara: bunyiAktif, operator: op } = refRetur.current;
    const bip = (t) => bunyiAktif && bunyi(t);
    const resi = normalisasiResi(raw);
    if (!resi) {
      setHasilRetur({ tipe: "err", resi: String(raw).trim().slice(0, 60), info: "Bukan format resi yang valid (6–40 karakter huruf/angka)." });
      bip("dup");
      return;
    }
    if (bukanResi(resi)) {
      setHasilRetur({ tipe: "err", resi, info: "Ini bukan nomor resi (hanya angka pendek) — kemungkinan QR/barcode lain di paket. TIDAK disimpan. Arahkan ke barcode resi (garis)." });
      bip("dup");
      return;
    }
    const sudah = rmap.get(resi);
    if (sudah) {
      setHasilRetur({
        tipe: "dup", judul: "SUDAH PERNAH DI-RETUR", resi, ekspedisi: sudah.ekspedisi,
        info: `Sudah dicatat balik ${formatTanggalID(sudah.tanggal)} pukul ${jam(sudah.created_at)}${sudah.diterima_oleh ? ` oleh ${sudah.diterima_oleh}` : ""}.`,
      });
      bip("dup");
      return;
    }
    // Cek ke server: pernah di-scan kirim? ada di daftar cancel? ada di orderan (untuk tampilkan barang)?
    let sc = null, cn = null, od = null;
    try {
      const q = encodeURIComponent(resi);
      const [a, b, c] = await Promise.all([
        sb(`resi_scan?select=resi,ekspedisi,tanggal,created_at,sesi&resi=eq.${q}&limit=1`),
        sb(`resi_cancel?select=${KOLOM_CANCEL}&resi=eq.${q}&limit=1`),
        sb(`resi_barang?select=${KOLOM_ORDERAN}&resi=eq.${q}&order=tanggal.desc&limit=1`).catch(() => []),
      ]);
      sc = a?.[0] || null; cn = b?.[0] || null; od = c?.[0] || null;
    } catch (e) {
      setHasilRetur({ tipe: "err", resi, info: `Gagal mengecek resi: ${e.message || "jaringan bermasalah"}. TIDAK dicatat — scan ulang.` });
      bip("dup");
      return;
    }
    const ekspedisi = sc?.ekspedisi && sc.ekspedisi !== "LAINNYA" ? sc.ekspedisi : deteksiEkspedisi(resi);
    const jenis = cn ? "cancel" : sc ? "kirim_balik" : "tidak_dikenal";
    if (jenis === "tidak_dikenal") {
      bip("asing");
      const setuju = await mintaKonfirm({
        resi, ekspedisi, judul: "Resi tidak dikenal",
        teks: "Resi ini tidak ada di Daftar Cancel maupun di riwayat scan kirim. Kemungkinan salah scan, atau paket dari sistem/tanggal lain. Tetap catat sebagai retur?",
      });
      if (!setuju) {
        setHasilRetur({ tipe: "err", resi, ekspedisi, info: "Resi tidak dikenal — TIDAK dicatat (dibatalkan oleh operator)." });
        return;
      }
    }
    try {
      const res = await sb("resi_retur", {
        method: "POST",
        body: JSON.stringify({
          resi, ekspedisi, jenis, tanggal: hariIni(), diterima_oleh: op,
          no_pesanan: cn?.no_pesanan || od?.order_id || null,
          platform: cn?.platform || od?.platform || null,
        }),
      });
      const baris = Array.isArray(res) ? res[0] : res;
      if (baris) setReturRows((l) => [baris, ...l.filter((x) => x.id !== baris.id)]);
    } catch (e) {
      if (e.pgCode === "23505") {
        // Sudah dicatat dari perangkat lain.
        setHasilRetur({ tipe: "dup", judul: "SUDAH PERNAH DI-RETUR", resi, ekspedisi, info: "Sudah dicatat balik (mungkin dari perangkat lain)." });
        bip("dup");
        muatRetur();
        return;
      }
      setHasilRetur({ tipe: "err", resi, ekspedisi, info: `Gagal menyimpan: ${e.message || "jaringan bermasalah"}. TIDAK dicatat — scan ulang.` });
      bip("dup");
      return;
    }
    const infoDikirim = sc ? `Dikirim ${formatTanggalID(sc.tanggal)} pukul ${jam(sc.created_at)} (Sesi ${sc.sesi || 1}).` : "";
    if (jenis === "cancel") {
      setHasilRetur({
        tipe: "ok", retur: true, judul: "RETUR CANCEL DITERIMA", resi, ekspedisi, barang: od?.barang, orderId: od?.order_id || cn.no_pesanan,
        info: [cn.platform, cn.alasan, infoDikirim].filter(Boolean).join(" · ") || "Paket cancel sudah kembali ke gudang.",
      });
      bip("retur");
    } else if (jenis === "kirim_balik") {
      setHasilRetur({
        tipe: "ok", retur: true, judul: "PAKET KEMBALI DITERIMA", resi, ekspedisi, barang: od?.barang, orderId: od?.order_id,
        info: `${infoDikirim} Bukan pesanan cancel — cek penyebab kembalinya (gagal kirim / ditolak / alamat salah).`,
      });
      bip("retur");
    } else {
      setHasilRetur({
        tipe: "asing", retur: true, judul: "TIDAK DIKENAL — TERCATAT SEBAGAI RETUR", resi, ekspedisi,
        info: "Tidak ada di Daftar Cancel maupun riwayat scan kirim; tetap dicatat atas konfirmasi Anda.",
      });
      bip("asing");
    }
  }, [mintaKonfirm, muatRetur]);

  const prosesRetur = useCallback(
    (raw) => {
      antreanRetur.current = antreanRetur.current.then(() => kerjakanRetur(raw)).catch(() => {});
    },
    [kerjakanRetur]
  );
  const kirimInputRetur = () => {
    const v = returInput;
    setReturInput("");
    if (v.trim()) prosesRetur(v);
    returInputRef.current?.focus();
  };
  useEffect(() => {
    if (sub === "retur" && bisaRetur) returInputRef.current?.focus();
  }, [sub, bisaRetur, memuat]);

  const hapusRetur = async (r) => {
    if (!window.confirm(`Batalkan catatan retur ${r.resi}? (resi ini kembali berstatus belum balik)`)) return;
    try {
      await sb(`resi_retur?id=eq.${r.id}`, { method: "DELETE", prefer: "return=minimal" });
      setReturRows((l) => l.filter((x) => x.id !== r.id));
    } catch (e) {
      toast(e.message, "err");
    }
  };

  // Filter tanggal daftar cancel: default hari ini, bisa pilih hari lain atau semua tanggal.
  const [tglCancel, setTglCancel] = useState(hariIni());
  const [semuaTglCancel, setSemuaTglCancel] = useState(false);
  const cancelPerTanggal = useMemo(
    () => (semuaTglCancel ? cancelRows : cancelRows.filter((r) => tglWIB(r.created_at) === tglCancel)),
    [cancelRows, tglCancel, semuaTglCancel]
  );
  const cancelTampil = useMemo(() => {
    const q = cariCancel.trim().toUpperCase();
    return q ? cancelPerTanggal.filter((r) => r.resi.includes(q) || (r.no_pesanan || "").toUpperCase().includes(q)) : cancelPerTanggal;
  }, [cancelPerTanggal, cariCancel]);

  // ---------------- render ----------------
  const tombolMuat = (
    <button type="button" onClick={() => { muatSemua(); if (sub === "scan") muatOrderan(); }} className={btnOutlined} disabled={memuat}>
      <RefreshCw size={14} className={memuat ? "animate-spin" : ""} /> Muat ulang
    </button>
  );

  const judul = { scan: "Scan Resi", cancel: "Daftar Resi Cancel", retur: "Retur Resi", rekap: "Rekap Scan Resi" }[sub] || "Scan Resi";
  const deskripsi = {
    scan: "Scan resi paket yang mau dikirim. Resi dihitung per ekspedisi, dicocokkan dengan orderan (barang ikut tampil), dan resi yang pesanannya cancel langsung ditandai merah.",
    cancel: "Masukkan resi pesanan yang dibatalkan (tempel / upload export marketplace). Resi ini otomatis terfilter saat di-scan.",
    retur: "Scan resi paket yang BALIK ke gudang untuk mengonfirmasi bahwa paket cancel / gagal kirim sudah kembali. Resi yang belum balik tetap terdaftar di tab \"Menunggu balik\".",
    rekap: "Rekap jumlah resi per ekspedisi untuk rentang tanggal, bisa diekspor ke Excel.",
  }[sub];

  return (
    <div>
      {konfirm && (
        // z di atas layar kamera (z-100). Tombol sengaja TIDAK di-fokus otomatis: scanner keyboard
        // mengirim Enter setelah tiap resi, jangan sampai Enter itu menekan "Simpan".
        <div className="fixed inset-0 z-[200] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl border-2 border-amber-400/70 bg-slate-950 p-5 text-amber-100">
            <div className="flex items-center gap-2 text-lg font-bold">
              <AlertTriangle size={26} /> {konfirm.judul || "Tidak ada di orderan"}
            </div>
            <div className="mt-2 font-mono text-base break-all text-white">{konfirm.resi}</div>
            <div className="mt-1 text-sm">
              {labelEkspedisi(konfirm.ekspedisi)}{konfirm.sesi ? ` · akan masuk Sesi ${konfirm.sesi}` : ""}
            </div>
            <p className="mt-3 text-sm opacity-90">
              {konfirm.teks || "Resi ini tidak ada di daftar orderan. Kemungkinan salah paket, barcode lain di label, atau file orderan terbaru belum di-import. Simpan tetap?"}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => putuskan(false)} className="rounded-lg border border-slate-600 py-3 text-sm font-semibold text-slate-100">
                Jangan simpan
              </button>
              <button type="button" onClick={() => putuskan(true)} className="rounded-lg bg-amber-500 py-3 text-sm font-bold text-black">
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}
      <PageHeader title={judul} description={deskripsi} action={tombolMuat} />
      {galat && <div className="mb-4 rounded-md-lg bg-md-error-container text-md-on-error-container text-sm p-3">{galat}</div>}

      {sub === "scan" && (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <div className="space-y-3">
              {!namaAktif ? (
                <div className="rounded-md-lg border-2 border-amber-400/50 p-4 space-y-3">
                  <div className="text-sm font-semibold text-md-on-surface">Siapa yang memegang scan Sesi {sesi}?</div>
                  <p className="text-xs text-md-on-surface-variant">
                    Nama ini yang tercatat di riwayat setiap resi di sesi ini (bukan nama akun). Isi dulu sebelum mulai scan.
                  </p>
                  <div className="flex gap-2">
                    <input
                      ref={namaRef}
                      value={inputNama}
                      onChange={(e) => setInputNama(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), mulaiSesi())}
                      placeholder="Nama pemegang scan"
                      autoComplete="off"
                      spellCheck={false}
                      className={inputClass}
                    />
                    <button type="button" onClick={mulaiSesi} className={btnFilled}>Mulai Sesi {sesi}</button>
                  </div>
                </div>
              ) : (
              <>
              <div className="flex items-center gap-2 text-sm">
                <span className="text-md-on-surface-variant">Pemegang scan Sesi {sesi}:</span>
                <span className="font-semibold text-md-on-surface">{namaAktif}</span>
                <button type="button" onClick={gantiPemegang} className={btnText}>Ganti</button>
              </div>
              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), kirimInput())}
                  placeholder="Scan / ketik nomor resi lalu Enter"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className={`${inputClass} font-mono text-base`}
                />
                <TombolScanKamera continuous format="resi" label="Kamera" judul={`Scan Resi · Sesi ${sesi}`} onDetect={prosesScan} hasil={hasil} renderHasil={(h) => <KartuHasil hasil={h} />} ringkasan={{ total: jumlahSesiAktif, label: `Sesi ${sesi} · hari ini ${jumlahHariIni}` }} />
                <button type="button" onClick={gantiSuara} className="px-3 rounded-lg border border-md-outline-variant text-md-on-surface-variant" aria-label="Suara">
                  {suara ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
              </div>
              </>
              )}
              {belumKirim.length > 0 && (
                <div className="rounded-lg bg-amber-500/15 text-amber-200 text-sm p-3 flex items-center gap-2">
                  <CloudOff size={16} className="shrink-0" />
                  <span className="flex-1">
                    {belumKirim.length} resi tersimpan di perangkat ini, belum terkirim ke server
                    {infoKirim ? ` (${infoKirim})` : ""}. Dikirim otomatis begitu jaringan pulih; tetap aman kalau halaman ditutup.
                  </span>
                  <button type="button" onClick={kirimAntrean} className={btnText}>Kirim sekarang</button>
                </div>
              )}
              <div className="rounded-md-lg border border-md-outline-variant p-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-md-on-surface">Sesi aktif:</span>
                  {sesiTerbuka.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => pilihSesi(n)}
                      className={`text-xs px-3 py-1.5 rounded-full border ${n === sesi ? "bg-md-primary-container text-md-on-primary-container border-transparent font-semibold" : "border-md-outline-variant text-md-on-surface-variant"}`}
                    >
                      Sesi {n} · {rows.filter((r) => r.sesi === n).length}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={tambahSesi}
                    className="text-xs px-3 py-1.5 rounded-full border border-dashed border-md-outline-variant text-md-on-surface-variant"
                  >
                    + Sesi baru
                  </button>
                  <button
                    type="button"
                    onClick={tutupSesi}
                    disabled={sibukSesi || !jmlSesiAktif}
                    className="ml-auto text-xs font-semibold px-3 py-1.5 rounded-full border border-amber-400/60 text-amber-200 disabled:opacity-40"
                  >
                    Tutup Sesi {sesi}
                  </button>
                </div>
                {galatSesi && (
                  <div className="text-xs text-red-300">Status sesi belum bisa dimuat: {galatSesi}. Pastikan scan_resi_sesi.sql sudah dijalankan.</div>
                )}
                {sesiHari.length > 0 && (
                  <div className="space-y-1.5">
                    {sesiHari.map((x) => {
                      const n = rows.filter((r) => r.sesi === x.sesi).length;
                      const bisaPilih = !x.pengiriman;
                      return (
                        <label key={x.sesi} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            disabled={!bisaPilih}
                            checked={pilihKirim.has(x.sesi)}
                            onChange={() => setPilihKirim((p) => { const b = new Set(p); b.has(x.sesi) ? b.delete(x.sesi) : b.add(x.sesi); return b; })}
                          />
                          <span className="font-medium">Sesi {x.sesi}</span>
                          <span className="text-xs text-md-on-surface-variant">{n} resi · ditutup {jam(x.ditutup_at)}</span>
                          {x.pengiriman ? <Badge color="emerald">Pengiriman {x.pengiriman}</Badge> : <Badge color="amber">Belum dikirim</Badge>}
                        </label>
                      );
                    })}
                    {pilihKirim.size > 0 && (
                      <button type="button" onClick={tandaiDikirim} disabled={sibukSesi} className="text-xs font-semibold px-3 py-1.5 rounded-full bg-md-primary-container text-md-on-primary-container">
                        Tandai dikirim: Sesi {[...pilihKirim].sort((a, b) => a - b).join(", ")}
                      </button>
                    )}
                  </div>
                )}
                {daftarKirim.length > 0 && (
                  <div className="border-t border-md-outline-variant pt-2 space-y-1">
                    {daftarKirim.map((g) => (
                      <div key={g.nomor} className="flex flex-wrap items-center gap-2 text-xs text-md-on-surface-variant">
                        <b className="text-md-on-surface">Pengiriman {g.nomor}</b>
                        <span>Sesi {g.sesi.join(" + ")} · {g.jumlah} resi valid · {jam(g.waktu)}</span>
                        <button type="button" onClick={() => batalKirim(g.nomor)} className="ml-auto underline">Batalkan</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <KartuHasil hasil={hasil} />
            </div>
            <div className="grid grid-cols-3 lg:grid-cols-1 gap-3">
              <StatCard label="Total di-scan" value={rowsView.length} icon={ScanLine} onClick={() => setFilter("semua")} />
              <StatCard label="Valid (kirim)" value={totalValid} accent="text-emerald-300" icon={CheckCircle2} iconColor="text-emerald-300" onClick={() => setFilter("valid")} />
              <StatCard label="Cancel" value={totalCancel} accent={totalCancel ? "text-red-400" : undefined} icon={Ban} iconColor="text-red-400" onClick={() => setFilter("cancel")} />
            </div>
          </div>

          {terlanjur.length > 0 && (
            <div className="rounded-md-lg border border-red-500/60 bg-red-600/15 p-4">
              <div className="flex items-center gap-2 font-semibold text-red-200">
                <AlertTriangle size={16} /> {terlanjur.length} resi sudah di-scan sebelum ketahuan cancel — tarik paketnya
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {terlanjur.map((r) => (
                  <span key={r.id} className="font-mono text-xs bg-red-500/20 text-red-100 rounded-full px-2.5 py-1">
                    {r.resi} · {labelEkspedisi(r.ekspedisi)}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <div className="w-52">
              <Field label="Tanggal">
                <InputTanggal value={hari} onChange={(v) => v && setHari(v)} />
              </Field>
            </div>
            <button type="button" onClick={exportExcel} disabled={!rows.length} className={`${btnOutlined} mb-3`}>
              <Download size={14} /> Export Excel
            </button>
          </div>

          <div className="rounded-md-lg bg-md-container-low shadow-elevation-1 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-md-on-surface">
                <Package size={16} /> Orderan untuk dikirim · {formatTanggalID(hari)}
              </div>
              <input ref={fileOrderanRef} type="file" accept=".xlsx,.xls,.csv" onChange={pilihFileOrderan} className="hidden" />
              <button type="button" onClick={() => fileOrderanRef.current?.click()} className={`${btnOutlined} ml-auto`}>
                <FileSpreadsheet size={14} /> Import orderan (TikTok Shop .xlsx)
              </button>
            </div>

            {orderanGalat && (
              <div className="rounded-lg bg-md-error-container text-md-on-error-container text-sm p-3">
                Orderan belum bisa dimuat: {orderanGalat}. Pastikan scan_resi_barang.sql sudah dijalankan. Scan tetap jalan seperti biasa, hanya tanpa pencocokan orderan.
              </div>
            )}

            {draftOrderan && (
              <div className="rounded-lg bg-md-container-high p-3 text-sm text-md-on-surface space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    {draftOrderan.nama}: {draftOrderan.baris.length} resi
                    {draftOrderan.totalPesanan > draftOrderan.baris.length ? ` (${draftOrderan.totalPesanan} pesanan, ada resi gabungan)` : ""}
                    {` · ${draftOrderan.totalPcs} pcs terbaca`}
                    {draftOrderan.tanpaResi ? ` · ${draftOrderan.tanpaResi} pesanan belum punya resi (dilewati)` : ""}
                    {draftOrderan.diabaikanBatal ? ` · ${draftOrderan.diabaikanBatal} baris batal diabaikan` : ""}
                    {` · akan disimpan untuk ${formatTanggalID(hari)}`}.
                  </span>
                  <button type="button" onClick={simpanOrderan} disabled={!draftOrderan.baris.length || menyimpanOrderan} className={`${btnFilled} ml-auto`}>
                    {menyimpanOrderan
                      ? "Menyimpan…"
                      : `Simpan ${draftOrderan.baris.length} orderan${draftOrderan.hilangPilih?.size ? ` + ${draftOrderan.hilangPilih.size} cancel` : ""}`}
                  </button>
                  <button type="button" onClick={() => setDraftOrderan(null)} className={btnText}>Batal</button>
                </div>

                {draftOrderan.hilangDikirim > 0 && (
                  <div className="text-xs text-md-on-surface-variant">
                    {draftOrderan.hilangDikirim} resi tidak ada di file ini tapi sesinya sudah ditandai dikirim (sudah diserahkan ke kurir), jadi tidak dicek.
                  </div>
                )}
                {draftOrderan.hilang?.length > 0 && (() => {
                  // Export "Untuk Dikirim" TikTok TIDAK memuat paket yang sudah di-pickup kurir, jadi resi yang
                  // sudah di-scan lalu hilang dari file baru umumnya = sudah diambil kurir, bukan cancel.
                  // Dipisah supaya yang perlu dicek (belum di-scan) tidak tertimbun ratusan resi yang wajar hilang.
                  const hilangBelumScan = draftOrderan.hilang.filter((h) => !h.sudahScan);
                  const hilangSudahScan = draftOrderan.hilang.filter((h) => h.sudahScan);
                  const cancelSudahScan = draftOrderan.fileCancel
                    ? hilangSudahScan.filter((h) => draftOrderan.fileCancel.resi.has(h.resi)).length
                    : 0;
                  const barisHilang = (h) => {
                    const kirimKe = h.sesi != null ? kirimPerSesi.get(`${hari}|${h.sesi}`) : null;
                    return (
                      <label key={h.resi} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draftOrderan.hilangPilih.has(h.resi)}
                          onChange={(e) =>
                            setDraftOrderan((d) => {
                              const s = new Set(d.hilangPilih);
                              if (e.target.checked) s.add(h.resi);
                              else s.delete(h.resi);
                              return { ...d, hilangPilih: s };
                            })
                          }
                        />
                        <span className="font-mono">{h.resi}</span>
                        {h.order_id && <span className="text-md-on-surface-variant">· {h.order_id}</span>}
                        {h.sudahScan && (
                          <span className="text-amber-300">
                            · sudah di-scan{h.sesi != null ? ` (sesi ${h.sesi}${kirimKe ? `, pengiriman ${kirimKe}` : ""})` : ""}
                          </span>
                        )}
                        {draftOrderan.fileCancel && (draftOrderan.fileCancel.resi.has(h.resi)
                          ? <span className="text-emerald-300">· cancel di file TikTok</span>
                          : <span className="text-md-on-surface-variant">· belum terkonfirmasi</span>)}
                      </label>
                    );
                  };
                  return (
                    <div className={`rounded-lg border p-3 space-y-2 ${hilangBelumScan.length > 0 || cancelSudahScan > 0 ? "border-amber-400/50 bg-amber-500/10" : "border-md-outline-variant bg-md-container-low"}`}>
                      <div className="font-medium text-amber-100">
                        {draftOrderan.hilang.length} resi ada di import sebelumnya tapi tidak ada di file ini
                      </div>
                      <div className="text-xs text-md-on-surface-variant">
                        <b>{hilangBelumScan.length}</b> belum di-scan (perlu dicek) · <b>{hilangSudahScan.length}</b> sudah di-scan
                        (umumnya sudah diambil kurir, karena export TikTok tidak memuat paket yang sudah di-pickup).
                        Tidak ada yang dicentang otomatis: upload export cancel TikTok untuk mencentang yang benar-benar cancel, atau centang sendiri. Yang dicentang akan masuk daftar cancel.
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <input ref={fileCancelKonfirmRef} type="file" accept=".xlsx,.xls,.csv" onChange={pilihFileCancelKonfirm} className="hidden" />
                        <button type="button" onClick={() => fileCancelKonfirmRef.current?.click()} className={btnOutlined}>
                          <FileSpreadsheet size={14} /> Konfirmasi dengan file cancel TikTok
                        </button>
                        {draftOrderan.hilangPilih?.size > 0 && (
                          <button
                            type="button"
                            onClick={() => setDraftOrderan((d) => (d ? { ...d, hilangPilih: new Set() } : d))}
                            className={btnText}
                          >
                            Kosongkan centang ({draftOrderan.hilangPilih.size})
                          </button>
                        )}
                        {draftOrderan.fileCancel ? (
                          <span className="text-md-on-surface-variant">
                            {draftOrderan.fileCancel.nama}: {draftOrderan.fileCancel.jumlah} resi cancel di file ·{" "}
                            <b className="text-emerald-300">{draftOrderan.hilang.filter((h) => draftOrderan.fileCancel.resi.has(h.resi)).length} terkonfirmasi cancel</b>,{" "}
                            <b className="text-amber-300">{draftOrderan.hilang.filter((h) => !draftOrderan.fileCancel.resi.has(h.resi)).length} belum terkonfirmasi</b> (kemungkinan sudah diambil kurir)
                          </span>
                        ) : (
                          <span className="text-md-on-surface-variant">{draftOrderan.hilang.length} resi hilang · 0 terkonfirmasi cancel</span>
                        )}
                      </div>
                      {draftOrderan.totalLama > 0 && hilangBelumScan.length > draftOrderan.totalLama / 2 && (
                        <div className="text-xs font-medium text-red-300">
                          Hati-hati: lebih dari separuh orderan yang belum di-scan hilang. Pastikan ini file "Untuk Dikirim" yang lengkap, bukan file yang terfilter.
                        </div>
                      )}
                      {hilangBelumScan.length > 0 && (
                        <div>
                          <div className="text-xs font-medium text-amber-100 mb-1">Belum di-scan ({hilangBelumScan.length})</div>
                          <div className="max-h-48 overflow-y-auto space-y-1">{hilangBelumScan.map(barisHilang)}</div>
                        </div>
                      )}
                      {hilangSudahScan.length > 0 && (
                        <details open={cancelSudahScan > 0 || hilangBelumScan.length === 0}>
                          <summary className="text-xs font-medium text-amber-100 cursor-pointer">
                            Sudah di-scan ({hilangSudahScan.length}) — kemungkinan sudah diambil kurir
                          </summary>
                          {cancelSudahScan > 0 && (
                            <div className="text-xs font-medium text-red-300 mt-1">
                              {cancelSudahScan} di antaranya terkonfirmasi cancel di file TikTok — paketnya perlu ditarik.
                            </div>
                          )}
                          <div className="max-h-48 overflow-y-auto space-y-1 mt-1">{hilangSudahScan.map(barisHilang)}</div>
                        </details>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {laporanOrderan && (
              <div className="rounded-lg border border-emerald-400/40 bg-emerald-500/10 p-3 text-sm text-md-on-surface">{laporanOrderan}</div>
            )}

            {bolehLihatLogImport && (
              <div className="rounded-lg border border-md-outline-variant">
                <button
                  type="button"
                  onClick={() => {
                    const buka = !bukaLogImport;
                    setBukaLogImport(buka);
                    if (buka) muatLogImport();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-md-on-surface text-left"
                >
                  <FileSpreadsheet size={14} /> Riwayat import orderan
                  <span className="text-xs font-normal text-md-on-surface-variant">(khusus Super Appa)</span>
                  <span className="ml-auto text-xs text-md-on-surface-variant">{bukaLogImport ? "Tutup" : "Buka"}</span>
                </button>
                {bukaLogImport && (
                  <div className="border-t border-md-outline-variant p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-md-on-surface-variant">{logImport.length} import terakhir (maks. 100)</span>
                      <button type="button" onClick={muatLogImport} disabled={memuatLogImport} className={`${btnText} ml-auto`}>
                        <RefreshCw size={13} className={memuatLogImport ? "animate-spin" : ""} /> Muat ulang
                      </button>
                    </div>
                    {galatLogImport && (
                      <div className="rounded-lg bg-md-error-container text-md-on-error-container text-sm p-3">{galatLogImport}</div>
                    )}
                    {!galatLogImport && !memuatLogImport && logImport.length === 0 && (
                      <div className="text-sm text-md-on-surface-variant">Belum ada import tercatat. Import yang disimpan mulai sekarang akan muncul di sini.</div>
                    )}
                    {logImport.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-md-on-surface-variant">
                              <th className="px-2 py-1.5">Waktu</th>
                              <th className="px-2 py-1.5">Oleh</th>
                              <th className="px-2 py-1.5">Orderan</th>
                              <th className="px-2 py-1.5">File</th>
                              <th className="px-2 py-1.5">Resi</th>
                              <th className="px-2 py-1.5">Perangkat</th>
                            </tr>
                          </thead>
                          <tbody>
                            {logImport.map((l) => (
                              <tr key={l.id} className="border-t border-md-outline-variant align-top">
                                <td className="px-2 py-1.5 whitespace-nowrap">
                                  {new Date(l.waktu).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                                </td>
                                <td className="px-2 py-1.5">
                                  <div className="font-medium">{l.nama || l.username || "-"}</div>
                                  <div className="text-md-on-surface-variant">{l.role}</div>
                                </td>
                                <td className="px-2 py-1.5 whitespace-nowrap">{l.tanggal_orderan ? formatTanggalID(l.tanggal_orderan) : "-"}</td>
                                <td className="px-2 py-1.5 max-w-[180px] break-words">{l.nama_file}</td>
                                <td className="px-2 py-1.5">
                                  <div>{l.jumlah_terbaca} resi · {l.total_pcs} pcs</div>
                                  <div className="text-md-on-surface-variant">
                                    {l.resi_baru} baru · {l.resi_diperbarui} diperbarui
                                    {l.tanpa_resi ? ` · ${l.tanpa_resi} tanpa resi` : ""}
                                  </div>
                                  {l.jumlah_hilang > 0 && (
                                    <details className="text-amber-300">
                                      <summary className="cursor-pointer">
                                        {l.jumlah_hilang} hilang · {l.jumlah_cancel} masuk cancel{l.cancel_sudah_scan ? ` (${l.cancel_sudah_scan} sudah di-scan)` : ""}
                                      </summary>
                                      <div className="font-mono break-all text-md-on-surface-variant">{(l.resi_cancel || []).join(", ") || "-"}</div>
                                    </details>
                                  )}
                                </td>
                                <td className="px-2 py-1.5">
                                  <div className="font-medium">{l.tipe_perangkat ? `${l.tipe_perangkat} · ` : ""}{l.perangkat || "-"}</div>
                                  <div className="text-md-on-surface-variant font-mono">ID {String(l.device_id || "-").slice(0, 8)}{l.ip ? ` · IP ${l.ip}` : ""}</div>
                                  <details className="text-md-on-surface-variant">
                                    <summary className="cursor-pointer">Detail</summary>
                                    <div>Layar {l.layar || "-"} · {l.bahasa || "-"} · {l.zona_waktu || "-"}</div>
                                    <div className="break-all">{l.user_agent}</div>
                                  </details>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {cocok && cocok.total > 0 ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatCard label={`Harus dikirim (orderan)${cocok.aktifPesanan > cocok.aktif ? ` · ${cocok.aktifPesanan} pesanan` : ""}`} value={cocok.aktif} icon={Package} />
                  <StatCard label={`Sudah di-scan${cocok.sudahPesanan > cocok.sudah ? ` · ${cocok.sudahPesanan} pesanan` : ""}`} value={cocok.sudah} accent="text-emerald-300" icon={CheckCircle2} iconColor="text-emerald-300" />
                  <StatCard
                    label={`Belum di-scan${cocok.belumPesanan > cocok.belum.length ? ` · ${cocok.belumPesanan} pesanan` : ""}`} value={cocok.belum.length}
                    accent={cocok.belum.length ? "text-amber-300" : undefined} icon={ScanLine}
                    iconColor={cocok.belum.length ? "text-amber-300" : undefined}
                    onClick={() => setBukaBelum((v) => !v)}
                  />
                  <StatCard
                    label="Scan tidak ada di orderan" value={cocok.asing.length}
                    accent={cocok.asing.length ? "text-amber-300" : undefined} icon={AlertTriangle}
                    iconColor={cocok.asing.length ? "text-amber-300" : undefined}
                  />
                </div>
                <div className="rounded-lg bg-md-container-high p-3 text-sm text-md-on-surface space-y-2">
                  <label className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Cek balance dengan Seller Centre — jumlah pesanan "Untuk dikirim":</span>
                    <input
                      type="number" min="0" inputMode="numeric" value={angkaSC}
                      onChange={(e) => setAngkaSC(e.target.value)}
                      className="w-24 rounded-md border border-md-outline-variant bg-transparent px-2 py-1 text-right"
                      placeholder="mis. 96"
                    />
                  </label>
                  {angkaSC !== "" && (() => {
                    const sc = parseInt(angkaSC, 10) || 0;
                    const selisih = sc - cocok.aktifPesanan;
                    const gab = cocok.aktifPesanan - cocok.aktif;
                    if (selisih === 0) {
                      return (
                        <div className="rounded-md border border-emerald-400/40 bg-emerald-500/10 p-2 font-medium text-emerald-200">
                          BALANCE — SELMA {cocok.aktifPesanan} pesanan = Seller Centre {sc} pesanan
                          {gab > 0 ? ` (${cocok.aktif} paket/resi, ${gab} resi gabungan)` : ""}.
                        </div>
                      );
                    }
                    return (
                      <div className="rounded-md border border-amber-400/50 bg-amber-500/10 p-2 text-amber-100">
                        <div className="font-medium">
                          TIDAK BALANCE — selisih {Math.abs(selisih)} pesanan (Seller Centre {sc}, SELMA {cocok.aktifPesanan}).
                        </div>
                        <div className="mt-1 text-xs opacity-90">
                          {selisih > 0
                            ? "Seller Centre lebih banyak. Kemungkinan: orderan terbaru belum diimpor, pesanan belum punya resi (dilewati saat import), atau tanggal batch yang dibuka berbeda."
                            : "SELMA lebih banyak. Kemungkinan: pesanan sudah dikirim/dibatalkan di Seller Centre tapi masih ada di orderan SELMA (belum masuk daftar cancel)."}
                          {gab > 0 ? ` Resi gabungan sudah dihitung sebagai pesanan (${gab}).` : ""}
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <button type="button" onClick={() => setBukaGabungan((v) => !v)} className={btnText} disabled={!cocok.gabungan.length}>
                  {cocok.gabungan.length
                    ? `${bukaGabungan ? "Sembunyikan" : "Lihat"} Resi Gabungan (${cocok.gabungan.length})`
                    : "Tidak ada resi gabungan di orderan tanggal ini"}
                </button>
                {bukaGabungan && cocok.gabungan.length > 0 && (
                  <div className="rounded-md-lg border border-fuchsia-500/50 overflow-x-auto">
                    <div className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-md-on-surface-variant">
                      <span>{cocok.gabungan.length} resi gabungan · {cocok.gabungan.filter((o) => o.status === "belum").length} belum di-scan</span>
                      <button type="button" onClick={() => navigator.clipboard?.writeText(cocok.gabungan.map((o) => o.resi).join("\n"))} className={btnText}>
                        <Copy size={13} /> Salin daftar resi
                      </button>
                    </div>
                    <table className="w-full text-sm">
                      <tbody>
                        {cocok.gabungan.map((o) => (
                          <tr key={o.resi} className="border-t border-md-outline-variant align-top">
                            <td className="px-4 py-2 font-mono text-md-on-surface">
                              {o.resi}
                              <span className="ml-2 rounded bg-fuchsia-500 px-1.5 py-0.5 font-sans text-[10px] font-bold text-white whitespace-nowrap">×{jumlahPesanan(o.order_id)} pesanan</span>
                              <div className="text-[11px] text-md-on-surface-variant break-all">{o.order_id}</div>
                            </td>
                            <td className={`px-2 py-2 text-xs font-semibold whitespace-nowrap ${o.status === "sudah" ? "text-emerald-300" : o.status === "cancel" ? "text-red-300" : "text-amber-300"}`}>
                              {o.status === "sudah" ? "Sudah di-scan" : o.status === "cancel" ? "CANCEL" : "Belum di-scan"}
                              <div className="font-normal text-md-on-surface-variant">{labelEkspedisi(o.ekspedisi)}</div>
                            </td>
                            <td className="px-2 py-2 text-xs text-md-on-surface-variant">{ringkasBarang(o.barang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {cocok.cancel > 0 && (
                  <div className="text-xs text-md-on-surface-variant">
                    {cocok.cancel} orderan sudah masuk daftar cancel — tidak dihitung sebagai "harus dikirim".
                  </div>
                )}
                {cocok.belum.length === 0 && cocok.asing.length === 0 ? (
                  <div className="rounded-lg border border-emerald-400/40 bg-emerald-500/10 p-3 text-sm font-medium text-emerald-200">
                    Cocok — semua {cocok.aktif} orderan sudah di-scan, tidak ada scan di luar orderan.
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-3 text-sm text-amber-100">
                    Belum cocok: {cocok.belum.length} orderan belum di-scan, {cocok.asing.length} resi ter-scan tidak ada di orderan.
                  </div>
                )}
                {cocok.asing.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {cocok.asing.map((r) => (
                      <span key={r.id} className="font-mono text-xs bg-amber-500/20 text-amber-100 rounded-full px-2.5 py-1">
                        {r.resi} · {labelEkspedisi(r.ekspedisi)}
                      </span>
                    ))}
                  </div>
                )}
                {cocok.belum.length > 0 && (
                  <button type="button" onClick={() => setBukaBelum((v) => !v)} className={btnText}>
                    {bukaBelum ? "Sembunyikan" : "Lihat"} daftar belum di-scan ({cocok.belum.length})
                  </button>
                )}
                {bukaBelum && cocok.belum.length > 0 && (
                  <div className="rounded-md-lg border border-md-outline-variant overflow-x-auto">
                    <div className="flex items-center justify-between px-4 py-2 text-xs text-md-on-surface-variant">
                      <span>{cocok.belum.length} resi belum di-scan</span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(cocok.belum.map((o) => o.resi).join("\n"))}
                        className={btnText}
                      >
                        <Copy size={13} /> Salin daftar resi
                      </button>
                    </div>
                    <table className="w-full text-sm">
                      <tbody>
                        {cocok.belum.slice(0, BATAS_BARIS).map((o) => (
                          <tr key={o.resi} className="border-t border-md-outline-variant">
                            <td className="px-4 py-2 font-mono text-md-on-surface">
                              {o.resi}
                              {jumlahPesanan(o.order_id) > 1 && (
                                <span className="ml-2 rounded bg-fuchsia-500 px-1.5 py-0.5 font-sans text-[10px] font-bold text-white">GABUNGAN ×{jumlahPesanan(o.order_id)}</span>
                              )}
                            </td>
                            <td className="px-2 py-2 text-xs text-md-on-surface-variant whitespace-nowrap">{labelEkspedisi(o.ekspedisi)}</td>
                            <td className="px-2 py-2 text-xs text-md-on-surface-variant">{ringkasBarang(o.barang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {cocok.belum.length > BATAS_BARIS && (
                      <div className="px-4 py-2 text-xs text-md-on-surface-variant border-t border-md-outline-variant">
                        Menampilkan {BATAS_BARIS} dari {cocok.belum.length} — Export Excel (sheet "Orderan") untuk semuanya.
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="text-sm text-md-on-surface-variant">
                {adaOrderan
                  ? "Belum ada orderan untuk tanggal ini — import file orderan untuk tanggal yang dipilih."
                  : 'Belum ada orderan. Import file "Untuk Dikirim" dari TikTok Shop supaya hasil scan dicocokkan dengan orderan (barang ikut tampil).'}
              </div>
            )}
          </div>

          <TabelRekap rows={rowsView} aktif={ekspFilter} onPilih={setEkspFilter} />
          {ekspFilter && (
            <div className="text-xs text-md-on-surface-variant">
              Daftar di bawah difilter: {labelEkspedisi(ekspFilter)} —{" "}
              <button type="button" onClick={() => setEkspFilter(null)} className="text-md-primary underline">tampilkan semua</button>
            </div>
          )}

          {daftarSesi.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-md-on-surface-variant">Lihat sesi:</span>
              {[[null, rows.length], ...daftarSesi].map(([n, jml]) => (
                <button
                  key={n ?? "semua"}
                  type="button"
                  onClick={() => setSesiFilter(n)}
                  className={`text-xs px-3 py-1.5 rounded-full border ${sesiFilter === n ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
                >
                  {n === null ? "Semua sesi" : `Sesi ${n}`} ({jml}){n !== null && infoSesi.get(n)?.pengiriman ? ` · Kirim ${infoSesi.get(n).pengiriman}` : ""}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {["semua", "valid", "cancel"].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`text-xs px-3 py-1.5 rounded-full border ${filter === f ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
              >
                {f === "semua" ? "Semua" : f === "valid" ? "Valid" : "Cancel"}
              </button>
            ))}
            <div className="relative ml-auto w-56">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-md-on-surface-variant" />
              <input value={cariResi} onChange={(e) => setCariResi(e.target.value)} placeholder="Cari resi" className={`${inputClass} pl-9`} />
            </div>
          </div>

          {bisaHapusMassal && tampil.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-md-lg border border-md-outline-variant px-3 py-2 text-sm">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={semuaTerpilih} onChange={pilihSemua} />
                Pilih semua ({tampil.length})
              </label>
              {terpilih.length > 0 && (
                <>
                  <span className="text-md-on-surface-variant">{terpilih.length} dipilih</span>
                  <button type="button" onClick={() => setPilih(new Set())} className={btnText}>Batal pilih</button>
                  <button
                    type="button"
                    onClick={hapusTerpilih}
                    disabled={sedangHapus}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-red-600 text-white px-3 py-1.5 text-xs font-medium disabled:opacity-60"
                  >
                    <Trash2 size={14} /> {sedangHapus ? "Menghapus…" : `Hapus ${terpilih.length} terpilih`}
                  </button>
                </>
              )}
            </div>
          )}

          {memuat ? (
            <div className="text-sm text-md-on-surface-variant py-8 text-center">Memuat…</div>
          ) : tampil.length === 0 ? (
            <EmptyState label="Tidak ada resi untuk filter ini." />
          ) : (
            <div className="rounded-md-lg bg-md-container-low shadow-elevation-1 overflow-x-auto">
              <table className="w-full text-sm">
                <tbody>
                  {tampil.slice(0, BATAS_BARIS).map((r) => (
                    <tr key={r.id} className={`border-b border-md-outline-variant last:border-0 ${r.cancel ? "bg-red-600/10" : ""} ${pilih.has(r.id) ? "bg-md-primary/10" : ""}`}>
                      {bisaHapusMassal && (
                        <td className="pl-3 py-2 w-8">
                          <input type="checkbox" checked={pilih.has(r.id)} onChange={() => togglePilih(r.id)} aria-label={`Pilih ${r.resi}`} />
                        </td>
                      )}
                      <td className="px-4 py-2 text-xs text-md-on-surface-variant whitespace-nowrap">{jam(r.created_at)} <span className="ml-1 rounded bg-md-container-high px-1.5 py-0.5 text-[10px] font-semibold">S{r.sesi}</span></td>
                      <td className="px-2 py-2 font-mono text-md-on-surface">{r.resi}</td>
                      <td className="px-2 py-2">
                        {r.ekspedisi === "LAINNYA" ? (
                          <select value={r.ekspedisi} onChange={(e) => koreksiEkspedisi(r, e.target.value)} className="bg-md-container-high text-xs rounded px-1.5 py-1 text-md-on-surface">
                            {DAFTAR_EKSPEDISI.map((x) => <option key={x.kode} value={x.kode}>{x.label}</option>)}
                          </select>
                        ) : (
                          <span className="text-xs text-md-on-surface-variant">{labelEkspedisi(r.ekspedisi)}</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-xs text-md-on-surface-variant max-w-[320px]" title={r.orderan ? ringkasBarang(r.orderan.barang) : undefined}>
                        {r.orderan ? <BarangKodeLive barang={r.orderan.barang} /> : ""}
                      </td>
                      <td className="px-2 py-2">
                        {r.cancel ? (
                          <Badge color="red">{r.terlanjur ? "Cancel · terlanjur" : "Cancel"}</Badge>
                        ) : r.asing ? (
                          <Badge color="amber">Tdk di orderan</Badge>
                        ) : (
                          <Badge color="emerald">Valid</Badge>
                        )}
                        {r.tertunda && <span className="ml-1 text-[10px] text-amber-300 whitespace-nowrap">menunggu kirim</span>}
                      </td>
                      <td className="px-2 py-2 text-xs text-md-on-surface-variant hidden md:table-cell">{r.discan_oleh}</td>
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => hapusScan(r)} className="text-md-on-surface-variant hover:text-red-400" aria-label="Hapus scan">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {tampil.length > BATAS_BARIS && (
                <div className="px-4 py-2 text-xs text-md-on-surface-variant border-t border-md-outline-variant">
                  Menampilkan {BATAS_BARIS} dari {tampil.length} resi — pakai pencarian/filter, atau Export Excel untuk semuanya.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {sub === "cancel" && (
        <div className="space-y-5">
          <div className="rounded-md-lg bg-md-container-low shadow-elevation-1 p-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
              <Field label="Platform">
                <select value={platform} onChange={(e) => setPlatform(e.target.value)} className={inputClass}>
                  {PLATFORM.map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Tempel daftar resi cancel (satu per baris, atau pisah koma/spasi)">
                <textarea value={teks} onChange={(e) => setTeks(e.target.value)} rows={4} placeholder="SPXID0123456789&#10;JP1234567890" className={`${inputClass} font-mono`} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={pilihFile} className="hidden" />
              <button type="button" onClick={() => fileRef.current?.click()} className={btnOutlined}>
                <Upload size={14} /> Upload export marketplace (.xlsx / .csv)
              </button>
              {infoFile && <span className="text-xs text-md-on-surface-variant">{infoFile}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button type="button" onClick={simpanCancel} disabled={!draft.baru.length || menyimpan} className={btnFilled}>
                {menyimpan ? "Menyimpan…" : `Simpan ${draft.baru.length} resi cancel`}
              </button>
              <span className="text-xs text-md-on-surface-variant">
                {draft.semua.length} terbaca · {draft.semua.length - draft.baru.length} sudah ada di daftar
                {draft.ditolak ? ` · ${draft.ditolak} teks diabaikan (bukan format resi)` : ""}
              </span>
            </div>
          </div>

          {laporan && (
            <div className={`rounded-md-lg border p-4 ${laporan.sudahDiscan.length ? "border-red-500/60 bg-red-600/15" : "border-emerald-400/40 bg-emerald-500/10"}`}>
              <div className="text-sm font-medium text-md-on-surface">
                {laporan.disimpan} resi cancel disimpan{laporan.sudahAda ? `, ${laporan.sudahAda} sudah ada sebelumnya` : ""}.
              </div>
              {laporan.sudahDiscan.length > 0 && (
                <div className="mt-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-red-200">
                    <AlertTriangle size={15} /> {laporan.sudahDiscan.length} di antaranya SUDAH di-scan — tarik paketnya
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {laporan.sudahDiscan.map((r) => (
                      <span key={r.resi} className="font-mono text-xs bg-red-500/20 text-red-100 rounded-full px-2.5 py-1">
                        {r.resi} · {labelEkspedisi(r.ekspedisi)} · {formatTanggalID(r.tanggal)}
                      </span>
                    ))}
                  </div>
                  <button type="button" onClick={() => navigator.clipboard?.writeText(laporan.sudahDiscan.map((r) => r.resi).join("\n"))} className={`${btnText} mt-2`}>
                    <Copy size={13} /> Salin daftar resi
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48">
              <Field label="Tanggal">
                <InputTanggal value={tglCancel} onChange={(v) => { if (v) { setTglCancel(v); setSemuaTglCancel(false); } }} />
              </Field>
            </div>
            <div className="flex gap-2 mb-3">
              <button
                type="button"
                onClick={() => { setTglCancel(hariIni()); setSemuaTglCancel(false); }}
                className={`text-xs px-3 py-1.5 rounded-full border ${!semuaTglCancel && tglCancel === hariIni() ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
              >
                Hari ini
              </button>
              <button
                type="button"
                onClick={() => setSemuaTglCancel(true)}
                className={`text-xs px-3 py-1.5 rounded-full border ${semuaTglCancel ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
              >
                Semua ({HARI_RIWAYAT_CANCEL} hari)
              </button>
            </div>
            <div className="mb-3 text-sm text-md-on-surface-variant">
              {cancelPerTanggal.length} resi cancel {semuaTglCancel ? `(${HARI_RIWAYAT_CANCEL} hari terakhir)` : `pada ${formatTanggalID(tglCancel)}`}
            </div>
            <div className="relative mb-3 ml-auto w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-md-on-surface-variant" />
              <input value={cariCancel} onChange={(e) => setCariCancel(e.target.value)} placeholder="Cari resi / no. pesanan" className={`${inputClass} pl-9`} />
            </div>
          </div>
          {cancelTampil.length === 0 ? (
            <EmptyState label={semuaTglCancel ? "Belum ada resi cancel." : "Tidak ada resi cancel pada tanggal ini."} />
          ) : (
            <div className="rounded-md-lg bg-md-container-low shadow-elevation-1 overflow-x-auto">
              <table className="w-full text-sm">
                <tbody>
                  {cancelTampil.slice(0, BATAS_BARIS).map((r) => (
                    <tr key={r.id} className="border-b border-md-outline-variant last:border-0">
                      <td className="px-4 py-2 font-mono text-md-on-surface">{r.resi}</td>
                      <td className="px-2 py-2 text-xs text-md-on-surface-variant">{labelEkspedisi(deteksiEkspedisi(r.resi))}</td>
                      <td className="px-2 py-2 text-xs text-md-on-surface-variant hidden md:table-cell">{[r.platform, r.no_pesanan].filter(Boolean).join(" · ")}</td>
                      <td className="px-2 py-2 text-xs text-md-on-surface-variant hidden md:table-cell">{formatTanggalID(tglWIB(r.created_at))}</td>
                      <td className="px-2 py-2">{bisaRetur && returMap.has(r.resi) && <Badge color="emerald">Sudah balik</Badge>}</td>
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => hapusCancel(r)} className="text-md-on-surface-variant hover:text-red-400" aria-label="Hapus">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {cancelTampil.length > BATAS_BARIS && (
                <div className="px-4 py-2 text-xs text-md-on-surface-variant border-t border-md-outline-variant">
                  Menampilkan {BATAS_BARIS} dari {cancelTampil.length} — pakai pencarian untuk menemukan resi tertentu.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {sub === "retur" && !bisaRetur && <EmptyState label="Retur Resi belum dibuka untuk role ini." />}
      {sub === "retur" && bisaRetur && (
        <div className="space-y-5">
          {galatRetur && (
            <div className="rounded-md-lg bg-md-error-container text-md-on-error-container text-sm p-3">
              Data retur belum bisa dimuat: {galatRetur}. Pastikan retur_resi.sql sudah dijalankan di Supabase.
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  ref={returInputRef}
                  value={returInput}
                  onChange={(e) => setReturInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), kirimInputRetur())}
                  placeholder="Scan / ketik resi paket yang balik lalu Enter"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className={`${inputClass} font-mono text-base`}
                />
                <TombolScanKamera continuous format="resi" label="Kamera" judul="Scan Retur Resi" onDetect={prosesRetur} hasil={hasilRetur} renderHasil={(h) => <KartuHasil hasil={h} />} />
                <button type="button" onClick={gantiSuara} className="px-3 rounded-lg border border-md-outline-variant text-md-on-surface-variant" aria-label="Suara">
                  {suara ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
              </div>
              <KartuHasil hasil={hasilRetur} />
            </div>
            <div className="grid grid-cols-3 gap-3 lg:grid-cols-1">
              <StatCard label="Balik hari ini" value={returHariIni} icon={PackageCheck} accent="text-emerald-300" />
              <StatCard label="Cancel terlanjur dikirim, belum balik" value={menungguDikirim.length} accent={menungguDikirim.length ? "text-red-400" : undefined} onClick={() => { setReturTampil("menunggu"); setModeMenunggu("dikirim"); }} />
              <StatCard label="Semua cancel belum dikonfirmasi" value={menunggu.length} onClick={() => { setReturTampil("menunggu"); setModeMenunggu("semua"); }} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setReturTampil("menunggu")}
              className={`text-xs px-3 py-1.5 rounded-full border ${returTampil === "menunggu" ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
            >
              Menunggu balik ({modeMenunggu === "dikirim" ? menungguDikirim.length : menunggu.length})
            </button>
            <button
              type="button"
              onClick={() => setReturTampil("diterima")}
              className={`text-xs px-3 py-1.5 rounded-full border ${returTampil === "diterima" ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
            >
              Sudah diterima ({returRows.length})
            </button>
            <div className="relative ml-auto w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-md-on-surface-variant" />
              <input value={cariRetur} onChange={(e) => setCariRetur(e.target.value)} placeholder="Cari resi / no. pesanan" className={`${inputClass} pl-9`} />
            </div>
          </div>

          {returTampil === "menunggu" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModeMenunggu("dikirim")}
                  className={`text-xs px-3 py-1.5 rounded-full border ${modeMenunggu === "dikirim" ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
                >
                  Terlanjur dikirim ({menungguDikirim.length})
                </button>
                <button
                  type="button"
                  onClick={() => setModeMenunggu("semua")}
                  className={`text-xs px-3 py-1.5 rounded-full border ${modeMenunggu === "semua" ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
                >
                  Semua cancel ({menunggu.length})
                </button>
                <span className="text-xs text-md-on-surface-variant">
                  {modeMenunggu === "dikirim"
                    ? "Resi cancel yang paketnya sudah di-scan kirim sebelum cancel diketahui — harus balik ke gudang."
                    : `Semua resi cancel (${HARI_RIWAYAT_CANCEL} hari terakhir) yang belum dikonfirmasi balik, termasuk yang tertahan di gudang.`}
                </span>
                {menungguView.length > 0 && (
                  <button type="button" onClick={() => navigator.clipboard?.writeText(menungguView.map((r) => r.resi).join("\n"))} className={`${btnText} ml-auto`}>
                    <Copy size={13} /> Salin daftar resi
                  </button>
                )}
              </div>
              {menungguView.length === 0 ? (
                <EmptyState label={modeMenunggu === "dikirim" ? "Tidak ada paket cancel yang menunggu balik." : "Semua resi cancel sudah dikonfirmasi."} />
              ) : (
                <div className="rounded-md-lg bg-md-container-low shadow-elevation-1 overflow-x-auto">
                  <table className="w-full text-sm">
                    <tbody>
                      {menungguView.slice(0, BATAS_BARIS).map((r) => (
                        <tr key={r.id} className="border-b border-md-outline-variant last:border-0">
                          <td className="px-4 py-2 font-mono text-md-on-surface">{r.resi}</td>
                          <td className="px-2 py-2 text-xs text-md-on-surface-variant">{labelEkspedisi(deteksiEkspedisi(r.resi))}</td>
                          <td className="px-2 py-2 text-xs text-md-on-surface-variant hidden md:table-cell">{[r.platform, r.no_pesanan].filter(Boolean).join(" · ")}</td>
                          <td className="px-2 py-2 text-xs text-md-on-surface-variant hidden md:table-cell">Cancel {formatTanggalID(tglWIB(r.created_at))}</td>
                          <td className="px-3 py-2 text-right">
                            {r.terlanjur ? <Badge color="red">Sudah dikirim {formatTanggalID(r.scan.tanggal)}</Badge> : <Badge color="slate">Belum keluar gudang</Badge>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {menungguView.length > BATAS_BARIS && (
                    <div className="px-4 py-2 text-xs text-md-on-surface-variant border-t border-md-outline-variant">
                      Menampilkan {BATAS_BARIS} dari {menungguView.length} — pakai pencarian untuk menemukan resi tertentu.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {returTampil === "diterima" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-48">
                  <Field label="Tanggal balik">
                    <InputTanggal value={tglRetur} onChange={(v) => { if (v) { setTglRetur(v); setSemuaTglRetur(false); } }} />
                  </Field>
                </div>
                <div className="flex gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => { setTglRetur(hariIni()); setSemuaTglRetur(false); }}
                    className={`text-xs px-3 py-1.5 rounded-full border ${!semuaTglRetur && tglRetur === hariIni() ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
                  >
                    Hari ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setSemuaTglRetur(true)}
                    className={`text-xs px-3 py-1.5 rounded-full border ${semuaTglRetur ? "bg-md-primary-container text-md-on-primary-container border-transparent" : "border-md-outline-variant text-md-on-surface-variant"}`}
                  >
                    Semua ({HARI_RIWAYAT_CANCEL} hari)
                  </button>
                </div>
                <div className="mb-3 text-sm text-md-on-surface-variant">
                  {diterimaView.length} paket balik {semuaTglRetur ? `(${HARI_RIWAYAT_CANCEL} hari terakhir)` : `pada ${formatTanggalID(tglRetur)}`}
                </div>
              </div>
              {diterimaView.length === 0 ? (
                <EmptyState label="Belum ada paket balik yang dicatat." />
              ) : (
                <div className="rounded-md-lg bg-md-container-low shadow-elevation-1 overflow-x-auto">
                  <table className="w-full text-sm">
                    <tbody>
                      {diterimaView.slice(0, BATAS_BARIS).map((r) => (
                        <tr key={r.id} className="border-b border-md-outline-variant last:border-0">
                          <td className="px-4 py-2 font-mono text-md-on-surface">{r.resi}</td>
                          <td className="px-2 py-2 text-xs text-md-on-surface-variant">{labelEkspedisi(r.ekspedisi || deteksiEkspedisi(r.resi))}</td>
                          <td className="px-2 py-2"><Badge color={WARNA_JENIS_RETUR[r.jenis] || "slate"}>{LABEL_JENIS_RETUR[r.jenis] || r.jenis}</Badge></td>
                          <td className="px-2 py-2 text-xs text-md-on-surface-variant hidden md:table-cell">{[r.platform, r.no_pesanan].filter(Boolean).join(" · ")}</td>
                          <td className="px-2 py-2 text-xs text-md-on-surface-variant hidden md:table-cell">{formatTanggalID(r.tanggal)} · {jam(r.created_at)}{r.diterima_oleh ? ` · ${r.diterima_oleh}` : ""}</td>
                          <td className="px-3 py-2 text-right">
                            <button type="button" onClick={() => hapusRetur(r)} className="text-md-on-surface-variant hover:text-red-400" aria-label="Batalkan retur">
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {diterimaView.length > BATAS_BARIS && (
                    <div className="px-4 py-2 text-xs text-md-on-surface-variant border-t border-md-outline-variant">
                      Menampilkan {BATAS_BARIS} dari {diterimaView.length} — pakai pencarian untuk menemukan resi tertentu.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {sub === "rekap" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48">
              <Field label="Dari"><InputTanggal value={dari} onChange={(v) => v && setDari(v)} /></Field>
            </div>
            <div className="w-48">
              <Field label="Sampai"><InputTanggal value={sampai} onChange={(v) => v && setSampai(v)} /></Field>
            </div>
            <button type="button" onClick={exportExcel} disabled={!rows.length} className={`${btnOutlined} mb-3`}>
              <Download size={14} /> Export Excel
            </button>
          </div>
          <div className="grid grid-cols-3 gap-3 max-w-xl">
            <StatCard label="Total di-scan" value={rowsView.length} icon={ScanLine} />
            <StatCard label="Valid" value={totalValid} accent="text-emerald-300" />
            <StatCard label="Cancel" value={totalCancel} accent={totalCancel ? "text-red-400" : undefined} />
          </div>
          {memuat ? <div className="text-sm text-md-on-surface-variant py-8 text-center">Memuat…</div> : <TabelRekap rows={rowsView} />}
          {!memuat && rowsView.length > 0 && <RekapBarangScan rows={rowsView} dari={dari} sampai={sampai} />}
        </div>
      )}
    </div>
  );
}
import { Fragment, memo, useEffect, useMemo, useState } from "react";
import {
  Search, Plus, Minus, Pencil, Trash2, X, ShoppingCart,
  TrendingUp, Wallet, Download, CalendarRange, BarChart3, Receipt,
  FileClock, Landmark, AlertTriangle, ChevronDown, Tag,
} from "lucide-react";
import { PageHeader, EmptyState, Field, SearchableSelect, inputClass, Badge, ModalShell, StatCard, InputTanggal, InputRupiah, BuktiBayarInput } from "../components/ui";
import {
  sb, sbAll, fmtRp, nextKode, todayDDMMYYYY, sisaHutangPesanan, totalHutangPerPelanggan, totalDepositPerPelanggan, pelangganDenganWa,
  ringkasanGrosir, omsetGrosirPerPeriode, laporanBulananGrosir, rekapTahunanGrosir, downloadCsv,
  rekeningEntitasSesi,
} from "../lib/api";
import { rencanaKurangiRak, simpanItemPesananGrosir } from "./Rak";
import { hppGrosir, simpanHppManual, hapusHppManual } from "../lib/hppPenjualan";
import { useDraftForm } from "../lib/draftForm";
import { sinkronCatatanOngkirGrosir, ongkirPesanan } from "../lib/ongkirGrosir";
import {
  usePromoGrosir, hitungPromoGrosir, labelPromo, simpanPromoGrosir, muatPromoGrosir, promoBaru, potonganPromoPesanan,
  muatMinQtyEcer, simpanMinQtyEcer, useMinQtyEcer,
} from "../lib/promoGrosir";
import { getSession } from "../lib/auth";
import { isSuperadminLike } from "../lib/constants";
import { unggahBuktiBanyak } from "./AlurKas";
import BannerDraf from "../components/BannerDraf";

export default function Grosir({
  sub, pelangganGrosir, tokoGrosir, produkManualGrosir, skuMaster, pesananGrosir, pembayaranGrosir, depositGrosir, reload, showToast, setModal,
}) {
  if (sub === "produk-manual")
    return <ProdukManualList produkManualGrosir={produkManualGrosir} setModal={setModal} />;
  if (sub === "cek-hpp") return <CekHppGrosir showToast={showToast} />;
  if (sub === "semua-pesanan")
    return (
      <SemuaPesanan
        pesananGrosir={pesananGrosir}
        pelangganGrosir={pelangganGrosir}
        pembayaranGrosir={pembayaranGrosir}
        setModal={setModal}
        showToast={showToast}
      />
    );
  if (sub === "laporan")
    return (
      <LaporanGrosir
        pesananGrosir={pesananGrosir}
        pelangganGrosir={pelangganGrosir}
        pembayaranGrosir={pembayaranGrosir}
      />
    );
  // Fallback (sub tidak dikenali/kosong) — tampilkan daftar pesanan; "Buat
  // Pesanan" sekarang diakses lewat tombol "+ Buat Pesanan" di halaman ini
  // (buka sebagai form/modal), bukan halaman tersendiri di sidebar lagi.
  return (
    <SemuaPesanan
      pesananGrosir={pesananGrosir}
      pelangganGrosir={pelangganGrosir}
      pembayaranGrosir={pembayaranGrosir}
      setModal={setModal}
      showToast={showToast}
    />
  );
}

// Diekspor terpisah (bukan lagi lewat sub === "pelanggan" di atas) — sekarang
// jadi menu sendiri di sidebar, sejajar dengan "Grosir" & "Toko Offline"
// (lihat NAV di lib/constants.js, dirender App.jsx saat nav.menu === "pelanggan").
// Isi/logic-nya sendiri TIDAK berubah sama sekali, cuma cara motretnya.
// Tab kategori pelanggan di halaman ini — cocok dengan KATEGORI_PELANGGAN di
// components/forms.jsx (PelangganForm). Pelanggan lama/yang dibuat inline
// dari Buat Pesanan yang belum punya kategori (kolom "kategori" null) dianggap
// "grosir" secara default (lihat kategoriPelanggan() di bawah) — supaya tidak
// ada pelanggan yang "hilang" gara-gara belum pernah diisi kategorinya.
const TAB_KATEGORI_PELANGGAN = [
  { key: "grosir", label: "Pelanggan Grosir" },
  { key: "tengah", label: "Pelanggan Tengah" },
  { key: "ecer", label: "Pelanggan Ecer" },
];

function kategoriPelanggan(p) {
  return p?.kategori || "grosir";
}

// ---- Harga mengikuti kategori pelanggan (Buat Pesanan & Edit Pesanan Grosir) ----
// Pelanggan "grosir" -> harga Grosir, "tengah" -> harga Tengah, "ecer" -> harga Ecer
// (kolom grosir/tengah/ecer di sku_master). Kategori kosong/tak dikenal dianggap grosir.
// Harga 0/kosong = barang itu BELUM bisa dimasukkan ke pesanan untuk kategori tsb.
// Reseller TIDAK memakai ini (ItemRow tanpa prop kategoriHarga = perilaku lama).
const OPSI_KATEGORI_HARGA = [
  { value: "grosir", label: "Grosir" },
  { value: "tengah", label: "Tengah" },
  { value: "ecer", label: "Ecer" },
];
const kunciKategoriHarga = (k) => (k === "tengah" || k === "ecer" ? k : "grosir");
export const hargaSkuUntuk = (s, kategori) => Number(s?.[kunciKategoriHarga(kategori)]) || 0;
const labelKategoriHarga = (k) => OPSI_KATEGORI_HARGA.find((o) => o.value === kunciKategoriHarga(k))?.label || "Grosir";

// Hitung ulang harga baris SKU saat kategori harga berganti. Baris yang harganya pernah
// diubah manual (hargaManual) tidak ditimpa diam-diam: user ditanya dulu.
function terapkanKategoriHarga(rows, skuMaster, kategoriBaru) {
  const adaManual = rows.some((r) => r.sumber_produk === "sku" && r.sku && r.hargaManual);
  const timpaManual = adaManual
    ? window.confirm(
        `Ada baris yang harganya diubah manual. Ganti juga ke harga ${labelKategoriHarga(kategoriBaru)} dari Data Barang?\n\nOK = ganti semua, Batal = harga manual dipertahankan.`
      )
    : false;
  return rows.map((r) => {
    if (r.sumber_produk !== "sku" || !r.sku) return r;
    if (r.hargaManual && !timpaManual) return r;
    const s = skuMaster.find((x) => x.sku === r.sku);
    return { ...r, harga: hargaSkuUntuk(s, kategoriBaru), hargaManual: false };
  });
}

export function PelangganList({ pelangganGrosir, pesananGrosir, pembayaranGrosir, depositGrosir, setModal }) {
  const [kategoriTab, setKategoriTab] = useState("grosir");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("semua"); // 'semua' | 'piutang' | 'deposit'
  const hutangMap = totalHutangPerPelanggan(pesananGrosir, pembayaranGrosir);
  const depositMap = totalDepositPerPelanggan(depositGrosir);

  const tabAktif = TAB_KATEGORI_PELANGGAN.find((t) => t.key === kategoriTab) || TAB_KATEGORI_PELANGGAN[0];

  const filtered = (pelangganGrosir || []).filter((p) => {
    if (kategoriPelanggan(p) !== kategoriTab) return false;
    const s = q.trim().toLowerCase();
    const matchQ =
      !s ||
      p.nama?.toLowerCase().includes(s) ||
      p.kode?.toLowerCase().includes(s) ||
      p.kota?.toLowerCase().includes(s) ||
      p.wa?.toLowerCase().includes(s);
    if (!matchQ) return false;
    if (filter === "piutang") return hutangMap[p.id] > 0;
    if (filter === "deposit") return depositMap[p.id] > 0;
    return true;
  });

  return (
    <div>
      <PageHeader
        title="Pelanggan"
        description="Daftar pelanggan/toko langganan, dipisah per kategori."
        action={
          <button
            onClick={() => setModal({ type: "grosir-pelanggan-form", item: null })}
            className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs px-3 py-2 rounded-lg"
          >
            <Plus size={14} /> Tambah Pelanggan
          </button>
        }
      />

      <div className="flex items-center gap-1.5 mb-4 border-b border-slate-800">
        {TAB_KATEGORI_PELANGGAN.map((t) => {
          const jumlah = (pelangganGrosir || []).filter((p) => kategoriPelanggan(p) === t.key).length;
          return (
            <button
              key={t.key}
              onClick={() => setKategoriTab(t.key)}
              className={`text-sm px-3.5 py-2.5 -mb-px border-b-2 font-medium flex items-center gap-1.5 ${
                kategoriTab === t.key
                  ? "border-amber-500 text-amber-400"
                  : "border-transparent text-slate-500 hover:text-slate-300"
              }`}
            >
              {t.label}
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                  kategoriTab === t.key ? "bg-amber-500/15 text-amber-400" : "bg-slate-800 text-slate-500"
                }`}
              >
                {jumlah}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[220px]">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama, kode, kota, atau WA…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
        <div className="flex items-center gap-1.5">
          {[
            { key: "semua", label: "Semua" },
            { key: "piutang", label: "Berhutang ke saya" },
            { key: "deposit", label: "Saya berhutang" },
          ].map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`text-xs px-3 py-1.5 rounded-lg font-medium ${
                filter === f.key
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          label={
            q
              ? "Tidak ada pelanggan yang cocok."
              : filter === "piutang"
              ? "Tidak ada pelanggan yang berhutang."
              : filter === "deposit"
              ? "Tidak ada pelanggan dengan saldo deposit."
              : `Belum ada ${tabAktif.label.toLowerCase()}.`
          }
        />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {filtered.map((p, i) => (
            <button
              key={p.id}
              onClick={() => setModal({ type: "grosir-riwayat-pelanggan", item: p })}
              className={`w-full flex items-center justify-between px-4 py-2.5 text-left ${
                i % 2 ? "bg-slate-950" : "bg-slate-900"
              } hover:bg-slate-800/60`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-amber-400">{p.kode}</span>
                  <span className="text-sm text-slate-200 truncate">{p.nama}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {[p.wa, p.kota].filter(Boolean).join(" · ") || "—"}
                </div>
                {(hutangMap[p.id] > 0 || depositMap[p.id] > 0) && (
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                    {hutangMap[p.id] > 0 && <Badge color="emerald">Hutang ke saya {fmtRp(hutangMap[p.id])}</Badge>}
                    {depositMap[p.id] > 0 && <Badge color="red">Saya hutang (Hutang) {fmtRp(depositMap[p.id])}</Badge>}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setModal({ type: "grosir-pelanggan-form", item: p })}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-amber-400 hover:bg-slate-800"
                  title="Edit"
                >
                  <Pencil size={14} />
                </button>
                <button
                  onClick={() => setModal({ type: "hapus-grosir-pelanggan", item: p })}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800"
                  title="Hapus"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================
// PROMO GROSIR — editor aturan (hanya owner / superadmin). Aturan disimpan per PT, lihat lib/promoGrosir.js.
// =========================================================
function PromoGrosirEditor({ onClose, showToast }) {
  const [daftar, setDaftar] = useState(null); // null = memuat
  const [minEcer, setMinEcer] = useState(null); // null = memuat / gagal (tidak ikut disimpan)

  useEffect(() => {
    let batal = false;
    muatMinQtyEcer()
      .then((n) => !batal && setMinEcer(n))
      .catch((e) => !batal && showToast?.(e?.message || "Gagal memuat batas harga grosir", "err"));
    return () => {
      batal = true;
    };
  }, [showToast]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let batal = false;
    muatPromoGrosir()
      .then((d) => !batal && setDaftar(d))
      .catch((e) => {
        if (!batal) {
          setDaftar([]);
          showToast?.(e?.message || "Gagal memuat promo", "err");
        }
      });
    return () => {
      batal = true;
    };
  }, [showToast]);

  const ubah = (id, patch) => setDaftar((l) => l.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const salah = (r) => {
    if (!r.nama.trim()) return "Nama promo wajib diisi";
    if (!(Number(r.min_belanja) > 0) && !(Number(r.min_qty) > 0)) return "Isi minimal belanja dan/atau minimal qty";
    if (!(Number(r.nilai) > 0)) return "Besar potongan belum diisi";
    if (r.jenis === "persen" && Number(r.nilai) > 100) return "Persen tidak boleh lebih dari 100";
    if (r.mulai && r.selesai && r.mulai > r.selesai) return "Tanggal mulai setelah tanggal selesai";
    return null;
  };
  const adaSalah = (daftar || []).some((r) => salah(r));

  const simpan = async () => {
    setSaving(true);
    try {
      await simpanPromoGrosir(daftar);
      if (minEcer !== null) await simpanMinQtyEcer(minEcer);
      showToast?.("Promo grosir disimpan");
      onClose();
    } catch (e) {
      showToast?.(e?.message || "Gagal menyimpan promo", "err", 6000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Promo Grosir" onClose={onClose} maxWidth="max-w-2xl">
      <p className="text-[11px] text-slate-500 mb-3">
        Potongan otomatis di Buat Pesanan. Semua syarat harus terpenuhi: minimal belanja (subtotal barang, tanpa ongkir) DAN minimal total qty.
        Kalau beberapa promo terpenuhi sekaligus, hanya satu yang dipakai: yang potongannya paling besar. Pesanan yang sudah dibuat tidak berubah.
      </p>
      {minEcer !== null && (
        <div className="rounded-lg border border-slate-700 p-3 mb-3">
          <Field label="Pelanggan ecer dapat harga grosir mulai total (pcs)">
            <input
              type="number" min="0" step="1" value={minEcer}
              onChange={(e) => setMinEcer(e.target.value === "" ? "" : Number(e.target.value))}
              className={inputClass}
            />
          </Field>
          <div className="text-[11px] text-slate-500 mt-1">Boleh campur barang. Isi 0 untuk mematikan.</div>
        </div>
      )}
      {daftar === null ? (
        <div className="text-xs text-slate-500 py-6 text-center">Memuat…</div>
      ) : (
        <div className="space-y-3 mb-3">
          {daftar.length === 0 && <div className="text-xs text-slate-500 py-4 text-center">Belum ada promo grosir.</div>}
          {daftar.map((r) => {
            const err = salah(r);
            return (
              <div key={r.id} className={`rounded-lg border p-3 ${r.aktif ? "border-slate-700" : "border-slate-800 opacity-60"}`}>
                <div className="flex items-center gap-2 mb-2">
                  <input
                    value={r.nama}
                    onChange={(e) => ubah(r.id, { nama: e.target.value })}
                    placeholder="Nama promo, mis. Promo 24 pcs"
                    className={`${inputClass} flex-1`}
                  />
                  <label className="flex items-center gap-1.5 text-xs text-slate-400 shrink-0">
                    <input type="checkbox" checked={r.aktif} onChange={(e) => ubah(r.id, { aktif: e.target.checked })} /> Aktif
                  </label>
                  <button
                    type="button"
                    onClick={() => setDaftar((l) => l.filter((x) => x.id !== r.id))}
                    className="p-1.5 text-slate-500 hover:text-red-400"
                    title="Hapus promo"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <Field label="Minimal belanja (Rp)">
                    <InputRupiah value={r.min_belanja} onChange={(v) => ubah(r.id, { min_belanja: v })} placeholder="mis. 1.000.000" />
                  </Field>
                  <Field label="Minimal total qty (pcs)">
                    <InputRupiah value={r.min_qty} onChange={(v) => ubah(r.id, { min_qty: v })} placeholder="mis. 24" />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <Field label="Jenis potongan">
                    <select value={r.jenis} onChange={(e) => ubah(r.id, { jenis: e.target.value, nilai: 0 })} className={inputClass}>
                      <option value="persen">Persen (% dari subtotal barang)</option>
                      <option value="nominal">Nominal (Rp per pesanan)</option>
                    </select>
                  </Field>
                  <Field label={r.jenis === "persen" ? "Potongan (%)" : "Potongan (Rp)"}>
                    {r.jenis === "persen" ? (
                      <input
                        type="number" min="0" max="100" step="any" value={r.nilai || ""}
                        onChange={(e) => ubah(r.id, { nilai: e.target.value === "" ? 0 : Number(e.target.value) })}
                        className={inputClass} placeholder="mis. 1"
                      />
                    ) : (
                      <InputRupiah value={r.nilai} onChange={(v) => ubah(r.id, { nilai: v })} placeholder="mis. 10.000" />
                    )}
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Mulai (opsional)">
                    <input type="date" value={r.mulai} onChange={(e) => ubah(r.id, { mulai: e.target.value })} className={inputClass} />
                  </Field>
                  <Field label="Selesai (opsional)">
                    <input type="date" value={r.selesai} onChange={(e) => ubah(r.id, { selesai: e.target.value })} className={inputClass} />
                  </Field>
                </div>
                {err && <div className="text-[11px] text-red-400 mt-1">{err}</div>}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={daftar === null || saving}
          onClick={() => setDaftar((l) => [...(l || []), promoBaru()])}
          className="flex items-center gap-1.5 text-xs font-medium px-3 py-2.5 rounded-lg border border-slate-800 text-slate-300 hover:border-amber-500/50 hover:text-amber-400 disabled:opacity-40"
        >
          <Plus size={14} /> Tambah Promo
        </button>
        <button
          type="button"
          disabled={daftar === null || saving || adaSalah}
          onClick={simpan}
          className="flex-1 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950"
        >
          {saving ? "Menyimpan…" : "Simpan Promo"}
        </button>
      </div>
    </ModalShell>
  );
}

function SemuaPesanan({ pesananGrosir, pelangganGrosir, pembayaranGrosir, setModal, showToast }) {
  const [bukaPromo, setBukaPromo] = useState(false);
  const bisaAturPromo = (() => {
    const role = getSession()?.role;
    return isSuperadminLike(role) || role === "owner";
  })();
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [bulanFilter, setBulanFilter] = useState(""); // "YYYY-MM" atau "" = semua bulan
  const [pelangganFilter, setPelangganFilter] = useState(""); // pelanggan_id atau "" = semua

  const namaPelanggan = (id) => pelangganGrosir.find((p) => p.id === id)?.nama || "—";

  // Halaman ini khusus pesanan Grosir asli — pesanan Reseller Toko
  // (jenis_transaksi='reseller') & Reseller Cekout (jenis_transaksi=
  // 'reseller_cekout') punya riwayat sendiri masing-masing di menu Reseller
  // (lihat pages/Reseller.jsx: SemuaPesananReseller & SemuaPesananCekout).
  // Baris lama yang belum pernah diisi jenis_transaksi-nya (null/undefined)
  // dianggap Grosir juga, sesuai default kolomnya.
  const pesananGrosirSaja = (pesananGrosir || []).filter(
    (p) => !p.jenis_transaksi || p.jenis_transaksi === "grosir"
  );

  const filtered = pesananGrosirSaja.filter((p) => {
    const s = q.trim().toLowerCase();
    const matchQ =
      !s ||
      p.nomor_pesanan?.toLowerCase().includes(s) ||
      namaPelanggan(p.pelanggan_id).toLowerCase().includes(s);
    const matchStatus = !statusFilter || p.status_bayar === statusFilter;
    const matchBulan = !bulanFilter || (p.tanggal || "").slice(0, 7) === bulanFilter;
    const matchPelanggan = !pelangganFilter || p.pelanggan_id === pelangganFilter;
    return matchQ && matchStatus && matchBulan && matchPelanggan;
  });

  // Opsi filter dibangun dari data pesanan grosir yang ada, jadi cuma bulan &
  // pelanggan yang benar-benar punya pesanan yang muncul.
  const bulanOptions = Array.from(
    new Set(pesananGrosirSaja.map((p) => (p.tanggal || "").slice(0, 7)).filter((b) => /^\d{4}-\d{2}$/.test(b)))
  )
    .sort((a, b) => b.localeCompare(a))
    .map((b) => ({ value: b, label: `${BULAN_PANJANG_ID_GROSIR[Number(b.slice(5, 7)) - 1]} ${b.slice(0, 4)}` }));

  const pelangganOptions = [
    { value: "", label: "Semua Pelanggan" },
    ...Array.from(new Set(pesananGrosirSaja.map((p) => p.pelanggan_id).filter(Boolean)))
      .map((id) => ({ value: id, label: namaPelanggan(id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];

  const adaFilter = q || statusFilter || bulanFilter || pelangganFilter;
  const totalFiltered = filtered.reduce((a, p) => (p.status === "Batal" ? a : a + (Number(p.total) || 0)), 0);

  return (
    <div>
      <PageHeader
        title="Semua Pesanan"
        description="Riwayat pesanan grosir. Klik salah satu untuk lihat detail item."
        action={
          <div className="flex items-center gap-2">
            {bisaAturPromo && (
              <button
                onClick={() => setBukaPromo(true)}
                className="flex items-center gap-1.5 border border-slate-700 text-slate-300 hover:border-amber-500/50 hover:text-amber-400 text-xs font-medium px-3 py-2 rounded-lg"
              >
                <Tag size={14} /> Promo Grosir
              </button>
            )}
            <button
              onClick={() => setModal({ type: "grosir-buat-pesanan" })}
              className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg"
            >
              <Plus size={14} /> Buat Pesanan
            </button>
          </div>
        }
      />
      {bukaPromo && <PromoGrosirEditor onClose={() => setBukaPromo(false)} showToast={showToast} />}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[200px]">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nomor pesanan atau nama pelanggan…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`${inputClass} w-auto`}
        >
          <option value="">Semua Status</option>
          <option value="Belum Bayar">Belum Bayar</option>
          <option value="Sebagian">Sebagian</option>
          <option value="Lunas">Lunas</option>
        </select>
        <select
          value={bulanFilter}
          onChange={(e) => setBulanFilter(e.target.value)}
          className={`${inputClass} w-auto`}
        >
          <option value="">Semua Bulan</option>
          {bulanOptions.map((b) => (
            <option key={b.value} value={b.value}>{b.label}</option>
          ))}
        </select>
        <div className="w-56">
          <SearchableSelect
            value={pelangganFilter}
            onChange={setPelangganFilter}
            options={pelangganOptions}
            placeholder="Semua Pelanggan"
          />
        </div>
        {(bulanFilter || pelangganFilter || statusFilter || q) && (
          <button
            onClick={() => { setQ(""); setStatusFilter(""); setBulanFilter(""); setPelangganFilter(""); }}
            className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 px-2 py-2"
          >
            <X size={13} /> Reset
          </button>
        )}
      </div>

      {adaFilter && filtered.length > 0 && (
        <div className="text-[11px] text-slate-500 mb-3">
          {filtered.length} pesanan · total <span className="text-amber-400 font-medium">{fmtRp(totalFiltered)}</span>
          <span className="text-slate-600"> (pesanan Batal tidak dihitung)</span>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState label={adaFilter ? "Tidak ada pesanan yang cocok." : "Belum ada pesanan grosir."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {filtered.map((p, i) => (
            <button
              key={p.id}
              onClick={() => setModal({ type: "grosir-detail-pesanan", item: p })}
              className={`w-full flex items-center justify-between px-4 py-2.5 text-left ${
                i % 2 ? "bg-slate-950" : "bg-slate-900"
              } hover:bg-slate-800/60`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-amber-400">{p.nomor_pesanan}</span>
                  {p.status === "Batal" && <Badge color="red">Batal</Badge>}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {namaPelanggan(p.pelanggan_id)} · {p.tanggal}
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                <Badge color={p.status_bayar === "Lunas" ? "emerald" : p.status_bayar === "Sebagian" ? "sky" : "amber"}>
                  {p.status_bayar}
                </Badge>
                <div className="text-right">
                  <div className="text-sm font-semibold text-slate-200">{fmtRp(p.total)}</div>
                  {p.status_bayar !== "Lunas" && p.status !== "Batal" && (
                    <div className="text-[10px] text-red-400">
                      Sisa {fmtRp(sisaHutangPesanan(p, pembayaranGrosir))}
                    </div>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================
// LAPORAN GROSIR — Harian (rentang tanggal bebas), Bulanan (12 bulan
// dalam satu tahun), dan Tahunan (6 tahun berurutan). Pola & gaya sama
// dengan "Laporan Keuangan" di halaman Keuangan supaya konsisten, tapi
// dihitung dari grosir_pesanan (bukan grosir_pembayaran) — jadi "omset" di
// sini artinya nilai pesanan, bukan uang yang sudah masuk secara kas.
// =========================================================
// =========================================================
// CEK HPP GROSIR — daftar item pesanan grosir yang HPP-nya belum bisa dihitung
// (item manual tidak ketemu di Master Barang, ambigu antar ukuran, atau HPP Master kosong).
// HPP boleh diisi SEMENTARA di sini. Tersimpan di master_data tipe "hpp_grosir_manual" dan hanya
// dipakai selama HPP dari Master belum bisa dipakai (lihat lib/hppPenjualan.js).
// =========================================================
function CekHppGrosir({ showToast }) {
  const [dari, setDari] = useState(awalBulanIniGrosir());
  const [sampai, setSampai] = useState(hariIniIsoGrosir());
  const [data, setData] = useState([]);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState("");
  const [filter, setFilter] = useState("belum"); // belum | sudah | semua
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState({}); // kunci item -> angka HPP yang sedang diketik
  const [menyimpan, setMenyimpan] = useState({}); // kunci item -> true

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setGalat("");
    hppGrosir(dari, sampai)
      .then((r) => {
        if (!batal) setData(r.daftar || []);
      })
      .catch((e) => {
        if (!batal) setGalat(e?.message || "Gagal memuat data");
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
    };
  }, [dari, sampai]);

  const belum = data.filter((m) => !(m.hppManual > 0));
  const sudah = data.filter((m) => m.hppManual > 0);
  const tampil = (filter === "belum" ? belum : filter === "sudah" ? sudah : data).filter((m) => {
    const t = q.trim().toLowerCase();
    return !t || m.nama.toLowerCase().includes(t) || m.masalah.toLowerCase().includes(t);
  });

  const ubahSatu = (kunci, patch) => setData((d) => d.map((m) => (m.kunci === kunci ? { ...m, ...patch } : m)));

  const simpan = async (m) => {
    const nilai = Number(draft[m.kunci]);
    if (!(nilai > 0)) {
      showToast("Isi HPP lebih dari 0", "err");
      return;
    }
    setMenyimpan((x) => ({ ...x, [m.kunci]: true }));
    try {
      const id = await simpanHppManual(m.nama, nilai, m.idManual);
      ubahSatu(m.kunci, { hppManual: Math.round(nilai), idManual: id });
      setDraft((x) => {
        const baru = { ...x };
        delete baru[m.kunci];
        return baru;
      });
      showToast(`HPP ${m.nama} tersimpan`);
    } catch (e) {
      showToast(e.message || "Gagal menyimpan HPP", "err");
    } finally {
      setMenyimpan((x) => ({ ...x, [m.kunci]: false }));
    }
  };

  const hapus = async (m) => {
    setMenyimpan((x) => ({ ...x, [m.kunci]: true }));
    try {
      await hapusHppManual(m.idManual);
      ubahSatu(m.kunci, { hppManual: 0, idManual: null });
      showToast(`HPP manual ${m.nama} dihapus`);
    } catch (e) {
      showToast(e.message || "Gagal menghapus HPP", "err");
    } finally {
      setMenyimpan((x) => ({ ...x, [m.kunci]: false }));
    }
  };

  const unduh = () =>
    downloadCsv(
      `cek-hpp-grosir-${dari}-${sampai}.csv`,
      [
        { key: "masalah", label: "Masalah" },
        { key: "nama", label: "Nama Item" },
        { key: "qty", label: "Total Qty" },
        { key: "harga", label: "Harga di Pesanan" },
        { key: "hppManual", label: "HPP Manual Sementara" },
        { key: "pesananTeks", label: "Contoh Pesanan" },
        { key: "kandidat", label: "Kandidat SKU Master" },
      ],
      tampil.map((m) => ({ ...m, pesananTeks: m.pesanan.join(" ; ") }))
    );

  return (
    <div>
      <PageHeader
        title="Cek HPP Grosir"
        description="Item pesanan grosir yang HPP-nya belum bisa dihitung. Isi HPP sementara di sini. Kalau Master Barang sudah dibetulkan, HPP Master otomatis dipakai dan isian sementara diabaikan."
        action={
          <button onClick={unduh} disabled={tampil.length === 0} className="flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40">
            <Download size={14} /> Unduh CSV
          </button>
        }
      />

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className="text-[11px] text-slate-400">
          Dari
          <input type="date" value={dari} onChange={(e) => setDari(e.target.value)} className={`${inputClass} block mt-1`} />
        </label>
        <label className="text-[11px] text-slate-400">
          Sampai
          <input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} className={`${inputClass} block mt-1`} />
        </label>
        <div className="flex gap-1">
          {[
            ["belum", `Belum diisi (${belum.length})`],
            ["sudah", `Sudah diisi manual (${sudah.length})`],
            ["semua", "Semua"],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`px-3 py-2 rounded-lg text-xs font-medium border ${filter === k ? "bg-amber-500/10 border-amber-500/40 text-amber-300" : "border-slate-800 text-slate-400 hover:text-slate-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama item…" className={`${inputClass} pl-9 w-full`} />
        </div>
      </div>

      {galat && <div className="mb-3 px-3 py-2 rounded-lg text-xs text-red-400 bg-red-500/5 border border-red-500/20">{galat}</div>}
      {memuat ? (
        <div className="py-10 text-center text-xs text-slate-500">Memuat dan mencocokkan item…</div>
      ) : tampil.length === 0 ? (
        <EmptyState label={filter === "belum" ? "Tidak ada item yang HPP-nya belum terisi pada rentang ini." : "Tidak ada item."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800">
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Masalah</th>
                <th className="px-3 py-2 font-medium text-right">Qty</th>
                <th className="px-3 py-2 font-medium text-right">Harga di pesanan</th>
                <th className="px-3 py-2 font-medium">Contoh pesanan</th>
                <th className="px-3 py-2 font-medium w-56">HPP sementara</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((m) => {
                const sibuk = !!menyimpan[m.kunci];
                const nilaiInput = draft[m.kunci] ?? "";
                return (
                  <tr key={`${m.status}|${m.kunci}`} className="border-b border-slate-800/60 align-top">
                    <td className="px-3 py-2 font-mono text-slate-200">
                      {m.nama}
                      {m.kandidat && <div className="mt-0.5 font-sans text-[10px] text-slate-500">Kandidat: {m.kandidat}</div>}
                    </td>
                    <td className="px-3 py-2 text-[12px] text-amber-400">{m.masalah}</td>
                    <td className="px-3 py-2 text-right text-slate-300">{m.qty}</td>
                    <td className="px-3 py-2 text-right text-slate-300">{fmtRp(m.harga)}</td>
                    <td className="px-3 py-2 text-[11px] text-slate-400">{m.pesanan.join(", ")}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <InputRupiah
                          value={nilaiInput === "" ? (m.hppManual > 0 ? m.hppManual : "") : nilaiInput}
                          onChange={(v) => setDraft((x) => ({ ...x, [m.kunci]: v }))}
                          placeholder="HPP per pcs"
                          className={`${inputClass} w-28`}
                        />
                        <button
                          onClick={() => simpan(m)}
                          disabled={sibuk || nilaiInput === "" || Number(nilaiInput) === m.hppManual}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 disabled:opacity-40"
                        >
                          Simpan
                        </button>
                        {m.hppManual > 0 && (
                          <button onClick={() => hapus(m)} disabled={sibuk} title="Hapus HPP manual" className="p-1.5 text-slate-500 hover:text-red-400 disabled:opacity-40">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                      {m.hppManual > 0 && <div className="mt-1 text-[10px] text-emerald-400">Terpakai di laporan: {fmtRp(m.hppManual)}/pcs</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function awalBulanIniGrosir() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function hariIniIsoGrosir() {
  return new Date().toISOString().slice(0, 10);
}

// Tahun-tahun yang ada pesanannya (dari data), dipakai isi dropdown tahun di
// Laporan Bulanan/Tahunan. Tahun berjalan selalu disertakan supaya dropdown
// tidak pernah kosong walau belum ada pesanan tahun ini.
function daftarTahunGrosirTersedia(pesananGrosir) {
  const set = new Set((pesananGrosir || []).map((p) => Number((p.tanggal || "").slice(0, 4))).filter(Boolean));
  set.add(new Date().getFullYear());
  return Array.from(set).sort((a, b) => b - a);
}

// Grafik batang omset per hari/minggu — versi satu-seri dari GrafikArusKas
// di halaman Keuangan (di sana dua seri: masuk vs keluar).
function GrafikOmsetGrosir({ mode, data }) {
  const [hover, setHover] = useState(null);

  if (!data || data.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 p-6 text-center text-slate-500 text-sm mb-5">
        Belum ada pesanan pada rentang ini untuk ditampilkan sebagai grafik.
      </div>
    );
  }

  const H = 220;
  const marginLeft = 46;
  const marginBottom = 30;
  const marginTop = 16;
  const marginRight = 12;
  const minGroupW = 40;
  const chartW = Math.max(560, data.length * minGroupW) - marginLeft - marginRight;
  const W = chartW + marginLeft + marginRight;
  const chartH = H - marginTop - marginBottom;

  const nilaiMax = Math.max(1, ...data.map((d) => d.omset));
  const niceMax = (() => {
    const pow = Math.pow(10, Math.floor(Math.log10(nilaiMax)));
    const norm = nilaiMax / pow;
    const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    return niceNorm * pow;
  })();

  const groupW = chartW / data.length;
  const barW = Math.min(26, groupW * 0.5);
  const y = (v) => marginTop + chartH - (v / niceMax) * chartH;
  const skalaLabel = (v) =>
    v >= 1000000 ? `${v / 1000000}jt` : v >= 1000 ? `${Math.round(v / 1000)}rb` : `${Math.round(v)}`;
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => niceMax * f);
  const labelStep = Math.max(1, Math.ceil(data.length / 14));

  return (
    <div className="rounded-xl border border-slate-800 p-4 mb-5 bg-slate-900/30">
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <div className="text-xs text-slate-400">
          Omset {mode === "harian" ? "per Hari" : "per Minggu"}
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="flex items-center gap-1.5 text-amber-400">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" /> Omset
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
            const isHover = hover === i;
            return (
              <g
                key={d.key}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                style={{ cursor: "pointer" }}
              >
                <rect
                  x={cx - barW / 2}
                  width={barW}
                  y={y(d.omset)}
                  height={Math.max(0, y(0) - y(d.omset))}
                  rx="3"
                  fill="#f59e0b"
                  opacity={hover === null || isHover ? 1 : 0.35}
                />
                <text x={cx} y={H - marginBottom + 14} textAnchor="middle" fontSize="9" fill="#64748b">
                  {i % labelStep === 0 ? d.label : ""}
                </text>
                {isHover && (
                  <g>
                    <rect x={Math.min(Math.max(cx - 58, marginLeft), W - marginRight - 116)} y={marginTop} width="116" height="34" rx="4" fill="#0f172a" stroke="#334155" />
                    <text x={Math.min(Math.max(cx, marginLeft + 58), W - marginRight - 58)} y={marginTop + 13} textAnchor="middle" fontSize="9" fill="#fbbf24">
                      Omset: {fmtRp(d.omset)}
                    </text>
                    <text x={Math.min(Math.max(cx, marginLeft + 58), W - marginRight - 58)} y={marginTop + 25} textAnchor="middle" fontSize="9" fill="#94a3b8">
                      {d.jumlahPesanan} pesanan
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

// Satu baris angka pada tabel Laporan Bulanan/Tahunan — pola sama seperti
// BarisAngka di halaman Laporan Keuangan.
function BarisAngkaGrosir({ label, nilai, bold, tinted, tint = "text-slate-100", isRupiah = true }) {
  const f = (v) => {
    if (Math.round(v) === 0) return "-";
    return isRupiah ? fmtRp(v) : v.toLocaleString("id-ID");
  };
  return (
    <tr className={tinted ? "bg-slate-900/60" : ""}>
      <td className={`px-3 py-1.5 min-w-[150px] sticky left-0 ${tinted ? "bg-slate-900/60" : "bg-slate-950"} ${bold ? "font-semibold text-slate-100" : "text-slate-400"}`}>
        {label}
      </td>
      {nilai.map((v, i) => (
        <td key={i} className={`px-3 py-1.5 text-right whitespace-nowrap ${bold ? `font-semibold ${tint}` : "text-slate-300"}`}>
          {f(v)}
        </td>
      ))}
    </tr>
  );
}

const BULAN_PANJANG_ID_GROSIR = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const BULAN_LABEL_ID_GROSIR = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

function LaporanBulananTahunanGrosir({ pesananGrosir }) {
  const [mode, setMode] = useState("bulanan"); // "bulanan" | "tahunan"
  const tahunTersedia = daftarTahunGrosirTersedia(pesananGrosir);
  const [tahun, setTahun] = useState(tahunTersedia[0]);
  const [tahunMulai, setTahunMulai] = useState(tahunTersedia[tahunTersedia.length - 1]);

  const dataBulanan = laporanBulananGrosir(pesananGrosir, tahun);
  const dataTahunan = rekapTahunanGrosir(pesananGrosir, tahunMulai, 6);

  return (
    <div className="rounded-xl border border-slate-800 mb-5 overflow-hidden">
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
                <option key={th} value={th}>Tahun {th}</option>
              ))}
            </select>
          ) : (
            <select value={tahunMulai} onChange={(e) => setTahunMulai(Number(e.target.value))} className={`${inputClass} w-auto`}>
              {tahunTersedia.map((th) => (
                <option key={th} value={th}>Mulai {th}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="p-3 text-[11px] text-slate-500">
        {mode === "bulanan"
          ? "Omset & jumlah pesanan grosir per bulan untuk satu tahun (pesanan berstatus Batal tidak dihitung)."
          : "Perbandingan omset & jumlah pesanan grosir selama 6 tahun berurutan."}
      </div>

      {mode === "bulanan" ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-800/70 text-slate-300">
                <th className="px-3 py-2 text-left min-w-[150px] sticky left-0 bg-slate-800/70">Bulan {tahun}</th>
                {BULAN_LABEL_ID_GROSIR.map((b) => (
                  <th key={b} className="px-3 py-2 text-right whitespace-nowrap">{b}</th>
                ))}
                <th className="px-3 py-2 text-right whitespace-nowrap">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              <BarisAngkaGrosir label="Omset" nilai={[...dataBulanan.omset.bulan, dataBulanan.omset.total]} bold tint="text-amber-400" />
              <BarisAngkaGrosir label="Jumlah Pesanan" nilai={[...dataBulanan.jumlahPesanan.bulan, dataBulanan.jumlahPesanan.total]} isRupiah={false} />
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-800/70 text-slate-300">
                <th className="px-3 py-2 text-left min-w-[150px] sticky left-0 bg-slate-800/70">Tahun</th>
                {dataTahunan.tahunList.map((th) => (
                  <th key={th} className="px-3 py-2 text-right whitespace-nowrap">{th}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              <BarisAngkaGrosir label="Omset" nilai={dataTahunan.perTahun.map((t) => t.omset)} bold tint="text-amber-400" />
              <BarisAngkaGrosir label="Jumlah Pesanan" nilai={dataTahunan.perTahun.map((t) => t.jumlahPesanan)} isRupiah={false} />
              <BarisAngkaGrosir label="Rata-rata / Pesanan" nilai={dataTahunan.perTahun.map((t) => t.rataRata)} />
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LaporanGrosir({ pesananGrosir, pelangganGrosir, pembayaranGrosir }) {
  const [dari, setDari] = useState(awalBulanIniGrosir());
  const [sampai, setSampai] = useState(hariIniIsoGrosir());

  // Sama seperti di SemuaPesanan: laporan ini cuma untuk transaksi Grosir
  // asli, bukan Reseller Toko/Cekout (yang sudah punya laporan/riwayat
  // sendiri di menu Reseller).
  const pesananGrosirSaja = (pesananGrosir || []).filter(
    (p) => !p.jenis_transaksi || p.jenis_transaksi === "grosir"
  );

  const { omset, jumlahPesanan, rataRata, list } = ringkasanGrosir(pesananGrosirSaja, dari || null, sampai || null);
  const totalPiutangRange = list.reduce((a, p) => a + sisaHutangPesanan(p, pembayaranGrosir), 0);
  const { mode, data } = omsetGrosirPerPeriode(list);

  const namaPelanggan = (id) => pelangganGrosir.find((p) => p.id === id)?.nama || "—";
  const terbaru = [...list].sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));

  const unduhCsv = () => {
    downloadCsv(
      `laporan-grosir-${dari || "awal"}_${sampai || "sekarang"}.csv`,
      [
        { key: "nomor_pesanan", label: "Nomor Pesanan" },
        { key: "tanggal", label: "Tanggal" },
        { key: "namaPelanggan", label: "Pelanggan" },
        { key: "total", label: "Total" },
        { key: "status_bayar", label: "Status Bayar" },
      ],
      terbaru.map((p) => ({ ...p, namaPelanggan: namaPelanggan(p.pelanggan_id) }))
    );
  };

  return (
    <div>
      <PageHeader
        title="Laporan Grosir"
        description="Ringkasan omset & jumlah pesanan grosir — harian (rentang tanggal bebas), bulanan, dan tahunan. Pesanan berstatus Batal tidak dihitung."
        action={
          <button
            onClick={unduhCsv}
            disabled={terbaru.length === 0}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-semibold px-3 py-2 rounded-lg"
          >
            <Download size={14} /> Unduh CSV
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2">
          <InputTanggal className={`${inputClass} w-auto`} value={dari} onChange={setDari} />
          <span className="text-slate-500 text-xs">s/d</span>
          <InputTanggal className={`${inputClass} w-auto`} value={sampai} onChange={setSampai} />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <StatCard label="Omset" value={fmtRp(omset)} accent="text-amber-400" icon={TrendingUp} iconColor="text-amber-500" />
        <StatCard label="Jumlah Pesanan" value={jumlahPesanan} icon={ShoppingCart} />
        <StatCard label="Rata-rata / Pesanan" value={fmtRp(rataRata)} icon={Receipt} />
        <StatCard label="Piutang (rentang ini)" value={fmtRp(totalPiutangRange)} accent="text-red-400" icon={Wallet} iconColor="text-red-500" />
      </div>

      <GrafikOmsetGrosir mode={mode} data={data} />

      <LaporanGrosirPerPelanggan terbaru={terbaru} namaPelanggan={namaPelanggan} pelangganGrosir={pelangganGrosir} />

      <LaporanBulananTahunanGrosir pesananGrosir={pesananGrosirSaja} />
    </div>
  );
}

// Daftar pesanan pada rentang tanggal dikelompokkan per pelanggan (bukan
// list pesanan mentah) — tiap baris pelanggan menampilkan ringkasan (jumlah
// pesanan & total omset dari pelanggan itu di rentang ini), diklik untuk
// membuka/menutup rincian semua pesanannya.
function LaporanGrosirPerPelanggan({ terbaru, namaPelanggan, pelangganGrosir }) {
  const [expanded, setExpanded] = useState(() => new Set());

  const toggle = (pelangganId) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(pelangganId)) next.delete(pelangganId);
      else next.add(pelangganId);
      return next;
    });

  // Kelompokkan pesanan per pelanggan_id. Pelanggan tanpa id (mis. data lama
  // yang idnya kosong/null) tetap dikelompokkan jadi satu baris "—" supaya
  // tidak hilang dari laporan.
  const perPelangganMap = new Map();
  (terbaru || []).forEach((p) => {
    const key = p.pelanggan_id || "__tanpa_pelanggan__";
    if (!perPelangganMap.has(key)) {
      perPelangganMap.set(key, { pelangganId: p.pelanggan_id, pesanan: [], total: 0 });
    }
    const grup = perPelangganMap.get(key);
    grup.pesanan.push(p);
    grup.total += Number(p.total) || 0;
  });

  // Urutkan dari total omset terbesar supaya pelanggan paling kontributif
  // langsung kelihatan di atas.
  const perPelanggan = [...perPelangganMap.values()].sort((a, b) => b.total - a.total);

  return (
    <div className="rounded-xl border border-slate-800 overflow-hidden mb-5">
      <div className="px-4 py-3 border-b border-slate-800 text-sm font-semibold">
        Pesanan pada Rentang Ini — per Pelanggan ({perPelanggan.length} pelanggan, {terbaru.length} pesanan)
      </div>
      {perPelanggan.length === 0 ? (
        <div className="p-6"><EmptyState label="Belum ada pesanan pada rentang tanggal ini." /></div>
      ) : (
        <div className="max-h-[420px] overflow-y-auto">
          <table className="w-full text-sm">
            <tbody>
              {perPelanggan.map((grup) => {
                const key = grup.pelangganId || "__tanpa_pelanggan__";
                const isOpen = expanded.has(key);
                return (
                  <Fragment key={key}>
                    <tr
                      onClick={() => toggle(key)}
                      className="border-b border-slate-800/60 last:border-0 cursor-pointer hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-2.5">
                        <ChevronDown
                          size={14}
                          className={`inline-block mr-1.5 -mt-0.5 text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`}
                        />
                        <span className="text-slate-200 font-medium">{namaPelanggan(grup.pelangganId)}</span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-400 text-xs whitespace-nowrap">
                        {grup.pesanan.length} pesanan
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-200">{fmtRp(grup.total)}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-900/40">
                        <td colSpan={3} className="px-4 pb-3 pt-0">
                          <table className="w-full text-sm">
                            <tbody>
                              {[...grup.pesanan]
                                .sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""))
                                .map((p) => (
                                  <tr key={p.id} className="border-b border-slate-800/40 last:border-0">
                                    <td className="py-2 pr-3 text-slate-400 text-xs whitespace-nowrap">{p.tanggal}</td>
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
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Diekspor terpisah (bukan lagi lewat sub === "toko" di atas) — sekarang jadi
// menu sendiri di sidebar, sejajar dengan "Grosir", "Pelanggan" & "Toko
// Offline" (lihat NAV di lib/constants.js, dirender App.jsx saat
// nav.menu === "toko"). Isi/logic-nya sendiri TIDAK berubah sama sekali,
// cuma cara motretnya — pola sama persis seperti PelangganList di atas.
export function TokoList({ tokoGrosir, setModal }) {
  const [q, setQ] = useState("");
  const filtered = (tokoGrosir || []).filter((t) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return (
      t.nama_toko?.toLowerCase().includes(s) ||
      t.kode?.toLowerCase().includes(s) ||
      t.jenis_toko?.toLowerCase().includes(s)
    );
  });

  return (
    <div>
      <PageHeader
        title="Toko Pengirim"
        description="Daftar toko/reseller pengirim untuk transaksi grosir."
        action={
          <button
            onClick={() => setModal({ type: "grosir-toko-form", item: null })}
            className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs px-3 py-2 rounded-lg"
          >
            <Plus size={14} /> Tambah Toko
          </button>
        }
      />

      <div className="flex items-center gap-2 mb-4 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm">
        <Search size={14} className="text-slate-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari nama toko, kode, atau jenis…"
          className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState label={q ? "Tidak ada toko yang cocok." : "Belum ada toko pengirim."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {filtered.map((t, i) => (
            <div
              key={t.id}
              className={`flex items-center justify-between px-4 py-2.5 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-amber-400">{t.kode}</span>
                  <span className="text-sm text-slate-200 truncate">{t.nama_toko}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {[t.jenis_toko, t.telepon].filter(Boolean).join(" · ") || "—"}
                </div>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => setModal({ type: "grosir-toko-form", item: t })}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-amber-400 hover:bg-slate-800"
                  title="Edit"
                >
                  <Pencil size={14} />
                </button>
                <button
                  onClick={() => setModal({ type: "hapus-grosir-toko", item: t })}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800"
                  title="Hapus"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================
// PRODUK MANUAL GROSIR (nama+harga yang diketik langsung saat Buat Pesanan,
// tersimpan di grosir_produk_manual biar bisa dipakai lagi tanpa ketik ulang)
// =========================================================
function ProdukManualList({ produkManualGrosir, setModal }) {
  const [q, setQ] = useState("");
  // Set berisi id produk yang dicentang — dipakai buat hapus banyak sekaligus.
  // Dibersihkan (reset) tiap kali pencarian berubah, supaya tidak ada id yang
  // "kecentang tapi nyasar" begitu daftar yang ditampilkan berubah.
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const filtered = (produkManualGrosir || []).filter((p) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return p.nama_produk?.toLowerCase().includes(s) || p.kode?.toLowerCase().includes(s);
  });

  const semuaTercentang = filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id));

  const toggleSatu = (id) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleSemua = () =>
    setSelectedIds((prev) => {
      if (semuaTercentang) {
        // Uncheck semua yang lagi tampil (biarkan centang di luar hasil
        // pencarian saat ini tetap ada, kalau kebetulan ada).
        const next = new Set(prev);
        filtered.forEach((p) => next.delete(p.id));
        return next;
      }
      const next = new Set(prev);
      filtered.forEach((p) => next.add(p.id));
      return next;
    });

  const selectedItems = (produkManualGrosir || []).filter((p) => selectedIds.has(p.id));

  return (
    <div>
      <PageHeader
        title="Produk Manual"
        description="Produk yang diketik langsung (bukan dari Data Barang) saat Buat Pesanan Grosir. Hapus di sini kalau sudah tidak dipakai."
      />

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[220px]">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama produk atau kode…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
        {selectedIds.size > 0 && (
          <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            <span className="text-xs text-red-300">{selectedIds.size} dipilih</span>
            <button
              onClick={() => setModal({ type: "hapus-bulk-grosir-produk-manual", item: selectedItems, onDone: () => setSelectedIds(new Set()) })}
              className="flex items-center gap-1.5 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white px-3 py-1.5 rounded-lg"
            >
              <Trash2 size={13} /> Hapus Terpilih
            </button>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="text-xs text-slate-400 hover:text-slate-200 px-1"
            >
              Batal
            </button>
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState label={q ? "Tidak ada produk yang cocok." : "Belum ada produk manual."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-2 bg-slate-950 border-b border-slate-800">
            <input
              type="checkbox"
              checked={semuaTercentang}
              onChange={toggleSemua}
              className="accent-amber-500 w-3.5 h-3.5"
            />
            <span className="text-[11px] text-slate-500">Pilih semua yang tampil ({filtered.length})</span>
          </div>
          {filtered.map((p, i) => (
            <div
              key={p.id}
              className={`flex items-center gap-3 px-4 py-2.5 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}
            >
              <input
                type="checkbox"
                checked={selectedIds.has(p.id)}
                onChange={() => toggleSatu(p.id)}
                className="accent-amber-500 w-3.5 h-3.5 flex-shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-amber-400">{p.kode}</span>
                  <span className="text-sm text-slate-200 truncate">{p.nama_produk}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{fmtRp(p.harga)}</div>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => setModal({ type: "hapus-grosir-produk-manual", item: p })}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800"
                  title="Hapus"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


let _itemRowSeq = 0;
export const newItemRow = (sumberProduk) => ({
  _key: `row-${++_itemRowSeq}`,
  sumber_produk: sumberProduk, // 'sku' | 'manual'
  sku: "",
  produk_manual_id: "",
  nama_produk: "",
  qty: 1,
  harga: 0,
  stokTersedia: null, // null = tidak relevan (item manual)
});

// Pencatatan otomatis pesanan grosir yang langsung dibayar ke Keuangan —
// pola sama persis dengan Toko Offline (lihat pages/Tokooffline.jsx):
// dicocokkan by LABEL kategori pemasukan yang persis (whitespace & besar/
// kecil huruf diabaikan), bukan disimpan manual. Kalau kategorinya belum ada
// di Keuangan > Rekening & Kategori, pilihan "Langsung Bayar" akan menampilkan
// peringatan dan pesanan cuma bisa disimpan sebagai draf dulu.
const LABEL_KATEGORI_GROSIR_CASH = "GROSIR CASH";
const LABEL_KATEGORI_GROSIR_TRANSFER = "GROSIR TRANSFER";
const PENANDA_GROSIR = "Grosir ·";

function normalisasiLabelGrosir(s) {
  return (s || "").toLowerCase().replace(/\s+/g, "").trim();
}
function cariKategoriByLabelGrosir(daftarKategori, label) {
  const target = normalisasiLabelGrosir(label);
  return (daftarKategori || []).find((k) => normalisasiLabelGrosir(k.label) === target) || null;
}

export function BuatPesanan({ pelangganGrosir, produkManualGrosir, skuMaster, penempatan, master, reload, showToast, onClose }) {
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [pelangganId, setPelangganId] = useState("");
  const [pelangganNamaBaru, setPelangganNamaBaru] = useState(""); // dipakai kalau pelanggan belum ada di daftar
  const [pelangganWaBaru, setPelangganWaBaru] = useState("");
  const [pelangganAlamatBaru, setPelangganAlamatBaru] = useState("");
  const [pelangganKotaBaru, setPelangganKotaBaru] = useState("");
  const [pelangganKategoriBaru, setPelangganKategoriBaru] = useState("grosir"); // kategori utk pelanggan yang diketik baru
  // Toko Pengirim dihilangkan dari form ini (2024) — pesanan baru selalu
  // dibuat tanpa toko_id. Field & kolomnya masih ada di database dan di
  // TokoList (menu Toko Pengirim) untuk pesanan lama yang sudah pakai ini.
  // Pesanan grosir sekarang bisa disimpan sebagai draf (belum dibayar) atau
  // langsung dibayar Cash/Transfer saat itu juga — kalau langsung dibayar,
  // otomatis tercatat sebagai pemasukan di Keuangan (lihat submit() di bawah).
  const [caraSimpan, setCaraSimpan] = useState("bayar"); // 'bayar' | 'draft'
  const [metodeBayar, setMetodeBayar] = useState("Cash");
  const [fotoBukti, setFotoBukti] = useState([]);
  const [rekening, setRekening] = useState("");
  const [catatan, setCatatan] = useState("");
  // Ongkir: kosong = tidak ada ongkir (mis. pelanggan bayar langsung ke ekspedisi).
  // "tagih" = ditagihkan ke pelanggan (masuk total tagihan), "toko" = ditanggung toko.
  const [ongkir, setOngkir] = useState("");
  const [ongkirTagih, setOngkirTagih] = useState("tagih");
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);

  // Draf otomatis: pesanan yang sedang diisi tersimpan di browser & dipulihkan kalau form dibuka lagi (lib/draftForm.js).
  const adaIsi = rows.length > 0 || !!(pelangganId || pelangganNamaBaru.trim() || pelangganWaBaru.trim() || catatan.trim());
  const draf = useDraftForm(
    "pesanan-grosir",
    { pelangganId, pelangganNamaBaru, pelangganWaBaru, pelangganAlamatBaru, pelangganKotaBaru, pelangganKategoriBaru, caraSimpan, metodeBayar, rekening, catatan, ongkir, ongkirTagih, rows },
    adaIsi,
    (d) => {
      setPelangganId(d.pelangganId || "");
      setPelangganNamaBaru(d.pelangganNamaBaru || "");
      setPelangganWaBaru(d.pelangganWaBaru || "");
      setPelangganAlamatBaru(d.pelangganAlamatBaru || "");
      setPelangganKotaBaru(d.pelangganKotaBaru || "");
      setPelangganKategoriBaru(d.pelangganKategoriBaru || "grosir");
      setCaraSimpan(d.caraSimpan || "bayar");
      setMetodeBayar(d.metodeBayar || "Cash");
      setRekening(d.rekening || "");
      setCatatan(d.catatan || "");
      setOngkir(d.ongkir || "");
      setOngkirTagih(d.ongkirTagih === "toko" ? "toko" : "tagih");
      setRows(Array.isArray(d.rows) ? d.rows : []);
    }
  );

  const pelangganOptions = pelangganGrosir.map((p) => ({ value: p.id, label: `${p.nama} (${p.kode})` }));

  // Kategori harga mengikuti pelanggan: dipilih dari daftar -> kategori pelanggan itu;
  // ketik nama baru -> kategori yang dipilih di bawah kolom nama; belum ada -> grosir.
  const kategoriHarga = pelangganId
    ? kunciKategoriHarga(kategoriPelanggan(pelangganGrosir.find((p) => p.id === pelangganId)))
    : pelangganNamaBaru.trim()
    ? kunciKategoriHarga(pelangganKategoriBaru)
    : "grosir";
  const gantiKategoriHarga = (kBaru) => {
    if (kBaru === kategoriHarga) return;
    setRows(terapkanKategoriHarga(rows, skuMaster, kBaru)); // bukan lewat updater: ada window.confirm di dalamnya
  };

  const daftarRekening = rekeningEntitasSesi(master);
  const daftarKategoriMasuk = master?.kategori_masuk || [];
  const rekeningOptions = daftarRekening.map((r) => ({ value: r.kode, label: `${r.label} (${r.kode})` }));
  const kategoriGrosirObj =
    metodeBayar === "Transfer"
      ? cariKategoriByLabelGrosir(daftarKategoriMasuk, LABEL_KATEGORI_GROSIR_TRANSFER)
      : cariKategoriByLabelGrosir(daftarKategoriMasuk, LABEL_KATEGORI_GROSIR_CASH);

  // Kalau user ketik nama pelanggan baru + WA yang ternyata sudah dipakai
  // pelanggan lain, tampilkan peringatan dan cegah simpan pesanan supaya
  // tidak kebentuk data pelanggan dobel untuk WA yang sama.
  const pelangganBaruBentrok = pelangganNamaBaru.trim() && pelangganWaBaru.trim()
    ? pelangganDenganWa(pelangganWaBaru, pelangganGrosir)
    : null;

  const addRow = (sumberProduk) => setRows((prev) => [...prev, newItemRow(sumberProduk)]);
  const removeRow = (key) => setRows((prev) => prev.filter((r) => r._key !== key));
  const updateRow = (key, patch) =>
    setRows((prev) => prev.map((r) => (r._key === key ? { ...r, ...patch } : r)));

  // Tambah cepat: cari SKU sekali, langsung masuk daftar dengan qty 1 (harga
  // grosir otomatis terisi dari Master Barang) — kalau SKU itu sudah ada di
  // daftar, qty-nya tinggal ditambah 1, tidak bikin baris baru dobel. Jauh
  // lebih cepat daripada klik "+ Dari Data Barang" lalu cari SKU tiap kali.
  const quickAddSku = (sku) => {
    if (!sku) return;
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.sumber_produk === "sku" && r.sku === sku);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: (Number(next[idx].qty) || 0) + 1 };
        return next;
      }
      const s = skuMaster.find((x) => x.sku === sku);
      return [
        ...prev,
        { ...newItemRow("sku"), sku, nama_produk: sku, harga: hargaSkuUntuk(s, kategoriHarga), stokTersedia: s?.stok || 0, qty: 1 },
      ];
    });
  };
  // Hanya SKU yang alur barangnya sudah tahap "Selesai" (= sudah diupload ke
  // marketplace) DAN harga kategori pelanggan ini sudah terisi (>0) yang boleh
  // dipilih untuk pesanan grosir baru.
  const quickAddSkuOptions = useMemo(
    () =>
      skuMaster
        .filter((s) => !s.nonaktif && s.siapGrosir && hargaSkuUntuk(s, kategoriHarga) > 0)
        .map((s) => ({ value: s.sku, label: `${s.sku} · stok ${s.stok || 0} · ${fmtRp(hargaSkuUntuk(s, kategoriHarga))}` })),
    [skuMaster, kategoriHarga]
  );

  // Total qty per SKU yang sudah dipakai di baris lain — supaya validasi stok
  // benar walau SKU yang sama dipilih di lebih dari satu baris.
  const qtyTerpakaiPerSku = (skuKey, kecualiKey) =>
    rows
      .filter((r) => r.sumber_produk === "sku" && r.sku === skuKey && r._key !== kecualiKey)
      .reduce((a, r) => a + (Number(r.qty) || 0), 0);

  // Pelanggan ecer + total qty mencapai batas -> barang dari Data Barang memakai harga grosir.
  // `rows` tetap menyimpan harga ecer (supaya bisa kembali kalau qty turun); yang tampil & disimpan = rowsHarga.
  // Harga yang diubah manual dan barang tanpa harga grosir tidak diganti.
  const { minQty: minQtyEcer, siap: minEcerSiap } = useMinQtyEcer();
  const qtyTotal = rows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const ecerBisaGrosir = kategoriHarga === "ecer" && minQtyEcer > 0;
  const grosirEcerAktif = ecerBisaGrosir && qtyTotal >= minQtyEcer;
  const rowsHarga = grosirEcerAktif
    ? rows.map((r) => {
        if (r.sumber_produk !== "sku" || !r.sku || r.hargaManual) return r;
        const hg = hargaSkuUntuk(skuMaster.find((s) => s.sku === r.sku), "grosir");
        return hg > 0 && hg < Number(r.harga) ? { ...r, harga: hg } : r;
      })
    : rows;
  const subtotalBarang = rowsHarga.reduce((a, r) => a + (Number(r.qty) || 0) * (Number(r.harga) || 0), 0);
  // Promo grosir otomatis (aturan diatur di Semua Pesanan > Promo Grosir): potongan dari subtotal barang.
  const { rules: promoRules } = usePromoGrosir();
  const promo = hitungPromoGrosir(promoRules, { subtotal: subtotalBarang, qty: qtyTotal, tanggal });
  const potonganPromo = promo?.potongan || 0;
  const ongkirNum = Number(ongkir) || 0;
  const ongkirDitagihkan = ongkirNum > 0 && ongkirTagih === "tagih";
  // Total tagihan = barang - potongan promo + ongkir kalau ditagihkan ke pelanggan.
  const total = subtotalBarang - potonganPromo + (ongkirDitagihkan ? ongkirNum : 0);

  const rowError = (r) => {
    if (r.sumber_produk === "sku") {
      if (!r.sku) return "Pilih SKU dulu";
      if (!(Number(r.harga) > 0)) return `Harga ${labelKategoriHarga(kategoriHarga)} belum diisi`;
      if (!r.qty || r.qty <= 0) return "Qty harus > 0";
      const stokSaatIni = skuMaster.find((s) => s.sku === r.sku)?.stok || 0;
      const sudahDipakai = qtyTerpakaiPerSku(r.sku, r._key);
      if (r.qty + sudahDipakai > stokSaatIni) return `Stok tidak cukup (sisa ${stokSaatIni - sudahDipakai})`;
    } else {
      if (!r.nama_produk.trim()) return "Nama produk wajib diisi";
      if (!r.qty || r.qty <= 0) return "Qty harus > 0";
    }
    return null;
  };

  const errors = rowsHarga.map(rowError);
  const butuhBukti = caraSimpan === "bayar" && metodeBayar === "Transfer";
  const bayarSiapDicatat = caraSimpan !== "bayar" || (rekening && kategoriGrosirObj && !(butuhBukti && fotoBukti.length === 0));
  const canSubmit =
    (pelangganId || pelangganNamaBaru.trim()) &&
    !pelangganBaruBentrok &&
    rows.length > 0 &&
    errors.every((e) => !e) &&
    bayarSiapDicatat &&
    !saving &&
    (kategoriHarga !== "ecer" || minEcerSiap);

  const resetForm = () => {
    setTanggal(new Date().toISOString().slice(0, 10));
    setPelangganId("");
    setPelangganNamaBaru("");
    setPelangganWaBaru("");
    setPelangganAlamatBaru("");
    setPelangganKotaBaru("");
    setPelangganKategoriBaru("grosir");
    setCaraSimpan("bayar");
    setMetodeBayar("Cash");
    setFotoBukti([]);
    setRekening("");
    setCatatan("");
    setOngkir("");
    setOngkirTagih("tagih");
    setRows([]);
    draf.hapus();
  };

  const submit = async () => {
    if (pelangganBaruBentrok) {
      showToast(`No. WA ini sudah terdaftar atas nama ${pelangganBaruBentrok.nama}`, "err");
      return;
    }
    setSaving(true);
    try {
      // 0. Kalau pelanggan dipilih dari daftar, pakai id-nya. Kalau tidak (user
      //    ketik nama baru), buat dulu pelanggan baru di grosir_pelanggan —
      //    sekali dibuat, langsung bisa dipilih dari daftar juga di pesanan berikutnya.
      let pelangganIdFinal = pelangganId;
      if (!pelangganIdFinal && pelangganNamaBaru.trim()) {
        // Ambil daftar kode pelanggan TERBARU langsung dari database (bukan
        // dari state lokal yang bisa basi kalau ada pesanan lain baru saja
        // dibuat tapi halaman belum sempat reload) — supaya kode PLG-xxxx
        // yang dihasilkan tidak pernah tabrakan dengan yang baru saja dibuat.
        // sbAll (bukan sb) — sb() cuma balikin 1000 baris pertama dari
        // PostgREST, jadi kalau pelanggan sudah lewat 1000, kode PLG-
        // terbesar bisa nggak kebaca -> nextKode() bisa ngasih kode yang
        // sudah dipakai (sama seperti bug kode PRM- di grosir_produk_manual).
        const pelangganTerbaru = await sbAll("grosir_pelanggan?select=kode");
        const kodeBaru = nextKode(pelangganTerbaru, "kode", "PLG-");
        const [pelangganBaru] = await sb("grosir_pelanggan", {
          method: "POST",
          body: JSON.stringify({
            kode: kodeBaru,
            nama: pelangganNamaBaru.trim(),
            wa: pelangganWaBaru.trim() || null,
            alamat: pelangganAlamatBaru.trim() || null,
            kota: pelangganKotaBaru.trim() || null,
            kategori: kunciKategoriHarga(pelangganKategoriBaru),
          }),
        });
        pelangganIdFinal = pelangganBaru.id;
      }

      // 1. Nomor pesanan harian: GSR + ddMMyyyy + urut 3 digit, reset tiap hari.
      const prefix = `GSR${todayDDMMYYYY()}`;
      const existing = await sb(
        `grosir_pesanan?nomor_pesanan=like.${encodeURIComponent(prefix)}*&select=nomor_pesanan`
      );
      let maxSeq = 0;
      (existing || []).forEach((p) => {
        const num = parseInt(p.nomor_pesanan.slice(prefix.length), 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      });
      const nomorPesanan = prefix + String(maxSeq + 1).padStart(3, "0");

      // 2. Simpan header pesanan. Kalau caraSimpan === "draft", pesanan
      //    disimpan dulu tanpa pembayaran (status "Belum Bayar") — bisa
      //    dibayar belakangan lewat "Catat Pembayaran" di Semua Pesanan.
      const bayarSekarang = caraSimpan === "bayar";
      const [pesanan] = await sb("grosir_pesanan", {
        method: "POST",
        body: JSON.stringify({
          nomor_pesanan: nomorPesanan,
          tanggal,
          pelanggan_id: pelangganIdFinal,
          toko_id: null,
          status_bayar: bayarSekarang ? "Lunas" : "Belum Bayar",
          metode_bayar: bayarSekarang ? metodeBayar : null,
          total,
          status: "Aktif",
          catatan: catatan.trim() || null,
          // Kolom ongkir hanya dikirim kalau ada ongkirnya, jadi pesanan tanpa ongkir
          // tetap bisa disimpan walau migrasi_ongkir_grosir.sql belum dijalankan.
          ...(ongkirNum > 0 ? { ongkir_jumlah: ongkirNum, ongkir_ditagihkan: ongkirDitagihkan } : {}),
          // Kolom promo hanya dikirim kalau ada potongannya (butuh migrasi_promo_grosir.sql), jadi pesanan
          // tanpa promo tetap bisa disimpan walau migrasinya belum dijalankan.
          ...(potonganPromo > 0 ? { potongan_promo: potonganPromo, promo_nama: promo.rule.nama || "Promo Grosir" } : {}),
        }),
      });

      // 2b. Kalau dipilih "Langsung Bayar": catat pembayaran penuh saat itu
      // juga (bukan cuma label status_bayar) — supaya sisa hutang yang
      // dihitung dari grosir_pembayaran (dipakai di badge, Dashboard, dan
      // Laporan) selalu konsisten dengan status "Lunas" di atas. Ditambah
      // satu baris pemasukan di keuangan_transaksi (kategori GROSIR CASH /
      // GROSIR TRANSFER, sama seperti pola Toko Offline) supaya langsung
      // kelihatan di menu Keuangan tanpa harus dicatat manual lagi. Hanya
      // insert kalau totalnya > 0 (menghindari baris 0 rupiah).
      if (bayarSekarang && total > 0.0001) {
        await sb("grosir_pembayaran", {
          method: "POST",
          body: JSON.stringify({
            nomor_bayar: `BYR-${todayDDMMYYYY()}-${Date.now().toString().slice(-5)}`,
            pesanan_id: pesanan.id,
            pelanggan_id: pelangganIdFinal,
            jumlah: total,
            metode_bayar: metodeBayar,
            catatan: "Dibayar penuh saat transaksi",
          }),
        });

        if (rekening && kategoriGrosirObj) {
          const namaPelangganFinal = pelangganIdFinal
            ? pelangganGrosir.find((p) => p.id === pelangganIdFinal)?.nama || pelangganNamaBaru.trim()
            : pelangganNamaBaru.trim();
          const buktiBayar = butuhBukti && fotoBukti.length ? await unggahBuktiBanyak(fotoBukti, `grosir-${pesanan.id}`) : [];
          await sb("keuangan_transaksi", {
            method: "POST",
            body: JSON.stringify({
              tanggal,
              ...(buktiBayar.length ? { bukti_urls: buktiBayar, bukti_url: buktiBayar[0] } : {}),
              tipe: "masuk",
              rekening,
              kategori: kategoriGrosirObj.kode,
              jumlah: total,
              keterangan: `${PENANDA_GROSIR} ${nomorPesanan} — ${namaPelangganFinal || "Pelanggan"}`,
            }),
          });
        }
      }

      // 3. Simpan tiap item + potong stok — versi cepat (batch), lihat
      // simpanItemPesananGrosir() di pages/Rak.jsx untuk detail lengkap:
      // detail pesanan disimpan sekaligus (bukan satu-satu), dan potongan
      // stok/rak dikelompokkan per SKU lalu dijalankan paralel.
      await simpanItemPesananGrosir({
        pesananId: pesanan.id,
        rows: rowsHarga,
        skuMaster,
        penempatan,
        catatanStok: `Pesanan grosir ${nomorPesanan}`,
      });

      // 4. Ongkir -> otomatis jadi Pengeluaran "Ongkir Grosir" di Keuangan. Dilakukan setelah
      //    pesanan & stok tersimpan; kalau gagal, pesanan tetap aman dan catatannya bisa
      //    dibuat lewat Edit Pesanan > Simpan (tidak akan dobel karena ditautkan lewat id).
      let ongkirGagal = "";
      if (ongkirNum > 0) {
        try {
          const namaOngkir = pelangganIdFinal
            ? pelangganGrosir.find((p) => p.id === pelangganIdFinal)?.nama || pelangganNamaBaru.trim()
            : pelangganNamaBaru.trim();
          const idKeuangan = await sinkronCatatanOngkirGrosir({
            master,
            pesanan: { ...pesanan, keuangan_ongkir_id: null },
            namaPelanggan: namaOngkir,
            ongkir: ongkirNum,
          });
          if (idKeuangan) {
            await sb(`grosir_pesanan?id=eq.${pesanan.id}`, {
              method: "PATCH",
              body: JSON.stringify({ keuangan_ongkir_id: idKeuangan }),
            });
          }
        } catch (e) {
          ongkirGagal = e?.message || "gagal";
        }
      }

      await reload();
      if (ongkirGagal) {
        showToast(`Pesanan ${nomorPesanan} tersimpan, tapi ongkir belum tercatat di Keuangan (${ongkirGagal}). Buka Edit Pesanan lalu Simpan untuk mencoba lagi.`, "err");
      } else {
        showToast(`Pesanan ${nomorPesanan} tersimpan, stok diperbarui`);
      }
      resetForm();
      onClose();
    } catch (e) {
      showToast(e.message || "Gagal menyimpan pesanan", "err");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Buat Pesanan Grosir"
      onClose={onClose}
      konfirmasiTutup="Pesanan belum disimpan. Isiannya tersimpan otomatis sebagai draf dan akan dipulihkan saat Anda membuka form ini lagi. Tutup form?"
      kotor={adaIsi}
    >
      <BannerDraf
        draf={draf}
        onBuang={() => {
          resetForm();
        }}
      />
      <Field label="Tanggal">
        <InputTanggal value={tanggal} onChange={setTanggal} />
      </Field>

      <div className="mb-4">
        <Field label="Pelanggan *">
          <SearchableSelect
            value={pelangganId}
            onChange={(id) => {
              // Kategori harga ikut pelanggan yang dipilih -> harga baris SKU dihitung ulang.
              const kBaru = id ? kunciKategoriHarga(kategoriPelanggan(pelangganGrosir.find((p) => p.id === id))) : "grosir";
              setPelangganId(id);
              setPelangganNamaBaru("");
              gantiKategoriHarga(kBaru);
            }}
            options={pelangganOptions}
            placeholder="Cari pelanggan…"
          />
          <input
            className={`${inputClass} mt-1.5`}
            value={pelangganNamaBaru}
            onChange={(e) => {
              const v = e.target.value;
              const kBaru = v.trim() ? kunciKategoriHarga(pelangganKategoriBaru) : "grosir";
              setPelangganNamaBaru(v);
              setPelangganId("");
              gantiKategoriHarga(kBaru);
            }}
            placeholder="Atau ketik nama pelanggan baru"
          />
          {pelangganNamaBaru.trim() && (
            <div className="grid grid-cols-2 gap-1.5 mt-1.5">
              <div className="col-span-2">
                <span className="block text-[11px] text-slate-500 mb-1">Kategori pelanggan baru (menentukan harga)</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {OPSI_KATEGORI_HARGA.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => {
                        setPelangganKategoriBaru(o.value);
                        gantiKategoriHarga(o.value);
                      }}
                      className={`text-xs font-medium py-2 rounded-lg border ${
                        pelangganKategoriBaru === o.value
                          ? "bg-amber-500/15 border-amber-500 text-amber-400"
                          : "border-slate-800 text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                className={`${inputClass} ${pelangganBaruBentrok ? "border-red-500/60 focus:border-red-500" : ""}`}
                value={pelangganWaBaru}
                onChange={(e) => setPelangganWaBaru(e.target.value)}
                placeholder="No. WA (opsional)"
              />
              <input
                className={inputClass}
                value={pelangganKotaBaru}
                onChange={(e) => setPelangganKotaBaru(e.target.value)}
                placeholder="Kota (opsional)"
              />
              <input
                className={`${inputClass} col-span-2`}
                value={pelangganAlamatBaru}
                onChange={(e) => setPelangganAlamatBaru(e.target.value)}
                placeholder="Alamat (opsional)"
              />
              {pelangganBaruBentrok && (
                <div className="col-span-2 text-[11px] text-red-400">
                  No. WA ini sudah terdaftar atas nama {pelangganBaruBentrok.nama} ({pelangganBaruBentrok.kode}).
                  Pilih pelanggan itu dari daftar di atas, bukan buat yang baru.
                </div>
              )}
            </div>
          )}
        </Field>
      </div>

      <div className="mb-3 max-w-md">
        <Field label="Tambah Cepat dari Data Barang">
          <SearchableSelect
            value=""
            onChange={quickAddSku}
            options={quickAddSkuOptions}
            placeholder="Ketik SKU, langsung masuk ke daftar…"
          />
        </Field>
        <div className="text-[11px] text-slate-500 -mt-2">
          Harga mengikuti kategori pelanggan: <span className="text-amber-400 font-medium">{labelKategoriHarga(kategoriHarga)}</span>.
          Barang yang harga {labelKategoriHarga(kategoriHarga)}-nya belum diisi tidak muncul di daftar.
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState label="Belum ada item. Tambahkan dari Data Barang atau input manual." />
      ) : (
        <div className="space-y-2 mb-3">
          {rowsHarga.map((r, i) => (
            <ItemRow
              key={r._key}
              row={r}
              nomor={i + 1}
              error={errors[i]}
              kategoriHarga={kategoriHarga}
              skuMaster={skuMaster}
              produkManualGrosir={produkManualGrosir}
              onChange={(patch) => updateRow(r._key, patch)}
              onRemove={() => removeRow(r._key)}
            />
          ))}
        </div>
      )}

      {/* Tombol tambah baris ditaruh di bawah daftar (bukan cuma di atas) supaya
          kalau lagi ngisi item paling bawah, tidak perlu scroll ke atas lagi
          buat nambah baris berikutnya. */}
      <div className="mb-4 flex items-center gap-2">
        <button
          onClick={() => addRow("sku")}
          className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-slate-800 text-slate-300 hover:border-amber-500/50 hover:text-amber-400"
        >
          <Plus size={14} /> Baris Kosong dari Data Barang
        </button>
        <button
          onClick={() => addRow("manual")}
          className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-slate-800 text-slate-300 hover:border-amber-500/50 hover:text-amber-400"
        >
          <Plus size={14} /> Item Manual
        </button>
      </div>

      {rows.length > 0 && (
        <div>
          <Field label="Cara Simpan">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCaraSimpan("draft")}
                className={`flex items-center justify-center gap-1.5 text-xs font-medium py-2.5 rounded-lg border ${
                  caraSimpan === "draft"
                    ? "bg-amber-500/15 border-amber-500 text-amber-400"
                    : "border-slate-800 text-slate-400 hover:border-slate-700"
                }`}
              >
                <FileClock size={14} /> Simpan sebagai Draf
              </button>
              <button
                type="button"
                onClick={() => setCaraSimpan("bayar")}
                className={`flex items-center justify-center gap-1.5 text-xs font-medium py-2.5 rounded-lg border ${
                  caraSimpan === "bayar"
                    ? "bg-emerald-500/15 border-emerald-500 text-emerald-400"
                    : "border-slate-800 text-slate-400 hover:border-slate-700"
                }`}
              >
                <Wallet size={14} /> Langsung Bayar
              </button>
            </div>
          </Field>

          {caraSimpan === "draft" ? (
            <div className="text-[11px] text-slate-500 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 mb-4">
              Pesanan disimpan dengan status <span className="text-amber-400 font-medium">Belum Bayar</span>, stok tetap
              langsung terpotong. Pembayarannya bisa dicatat belakangan lewat "Catat Pembayaran" di Semua Pesanan — nanti
              otomatis tercatat juga di Keuangan.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3 mb-4">
              <Field label="Metode Bayar">
                <select
                  value={metodeBayar}
                  onChange={(e) => { setMetodeBayar(e.target.value); setRekening(""); }}
                  className={inputClass}
                >
                  <option value="Cash">Cash</option>
                  <option value="Transfer">Transfer</option>
                </select>
              </Field>
              <Field label="Rekening Penampung">
                <SearchableSelect
                  value={rekening}
                  onChange={setRekening}
                  options={rekeningOptions}
                  placeholder={metodeBayar === "Transfer" ? "Pilih rekening tujuan…" : "Pilih rekening kas…"}
                />
              </Field>
              {butuhBukti && (
                <div className="sm:col-span-2">
                  <BuktiBayarInput files={fotoBukti} setFiles={setFotoBukti} wajib />
                </div>
              )}
              <div className="sm:col-span-2">
                {kategoriGrosirObj ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Landmark size={12} />
                    Tercatat di Keuangan sebagai pemasukan kategori{" "}
                    <span className="text-slate-300 font-medium">{kategoriGrosirObj.label}</span>.
                  </div>
                ) : (
                  <div className="flex items-start gap-1.5 text-[11px] text-amber-400">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    Kategori pemasukan "{metodeBayar === "Transfer" ? LABEL_KATEGORI_GROSIR_TRANSFER : LABEL_KATEGORI_GROSIR_CASH}"
                    belum ada. Buat dulu di Keuangan {">"} Rekening & Kategori dengan nama persis ini, atau simpan sebagai draf dulu.
                  </div>
                )}
              </div>
            </div>
          )}

          <Field label="Catatan (opsional)">
            <input className={inputClass} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
          </Field>

          <BlokOngkir
            ongkir={ongkir}
            setOngkir={setOngkir}
            ongkirTagih={ongkirTagih}
            setOngkirTagih={setOngkirTagih}
          />

          <RingkasanTotalPesanan subtotalBarang={subtotalBarang} ongkirNum={ongkirNum} ongkirDitagihkan={ongkirDitagihkan} total={total} promo={promo} />

          <div className="flex gap-2">
            <button
              onClick={onClose}
              disabled={saving}
              className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              disabled={!canSubmit}
              onClick={submit}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950"
            >
              <ShoppingCart size={16} />
              {saving ? "Menyimpan…" : caraSimpan === "draft" ? "Simpan sebagai Draf" : "Simpan & Catat Pembayaran"}
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}

// Kolom Ongkir + pilihan Ditagihkan / Ditanggung toko — dipakai Buat & Edit Pesanan Grosir.
function BlokOngkir({ ongkir, setOngkir, ongkirTagih, setOngkirTagih }) {
  const adaOngkir = Number(ongkir) > 0;
  const pilihan = [
    { value: "tagih", label: "Ditagihkan ke pelanggan" },
    { value: "toko", label: "Ditanggung toko" },
  ];
  return (
    <div className="mb-4">
      <Field label="Ongkir (opsional)">
        <InputRupiah value={ongkir} onChange={setOngkir} placeholder="0" />
      </Field>
      <div className="grid grid-cols-2 gap-2 -mt-1">
        {pilihan.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => setOngkirTagih(o.value)}
            className={`text-xs font-medium py-2 rounded-lg border ${
              ongkirTagih === o.value
                ? "bg-amber-500/15 border-amber-500 text-amber-400"
                : "border-slate-800 text-slate-400 hover:border-slate-700"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="text-[11px] text-slate-500 mt-1.5">
        {adaOngkir
          ? ongkirTagih === "tagih"
            ? "Ongkir ditambahkan ke total tagihan dan tampil sebagai baris \"Ongkir\" terpisah di nota. Ongkirnya juga tercatat otomatis sebagai Pengeluaran \"Ongkir Grosir\" di Keuangan."
            : "Total tagihan tidak berubah. Ongkirnya tercatat otomatis sebagai Pengeluaran \"Ongkir Grosir\" di Keuangan."
          : "Kalau pelanggan bayar langsung ke ekspedisi, kosongkan kolom ongkir."}
      </div>
    </div>
  );
}

// Ringkasan total: barang, ongkir (kalau ditagihkan), lalu total tagihan.
function RingkasanTotalPesanan({ subtotalBarang, ongkirNum, ongkirDitagihkan, total, promo, promoHilang }) {
  const potongan = promo?.potongan || 0;
  const rincian = ongkirDitagihkan || potongan > 0;
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-lg px-4 py-3 mb-4">
      {rincian && (
        <div className="mb-2 pb-2 border-b border-slate-800 space-y-1 text-xs text-slate-400">
          <div className="flex items-center justify-between">
            <span>Subtotal barang</span>
            <span className="text-slate-300">{fmtRp(subtotalBarang)}</span>
          </div>
          {potongan > 0 && (
            <div className="flex items-center justify-between text-emerald-400">
              <span>
                Promo: {promo.rule.nama || "Promo Grosir"} ({labelPromo(promo.rule)})
              </span>
              <span>− {fmtRp(potongan)}</span>
            </div>
          )}
          {ongkirDitagihkan && (
            <div className="flex items-center justify-between">
              <span>Ongkir</span>
              <span className="text-slate-300">{fmtRp(ongkirNum)}</span>
            </div>
          )}
        </div>
      )}
      {promoHilang && (
        <div className="mb-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-md px-2.5 py-1.5">
          Pesanan ini sebelumnya dapat promo, tapi dengan isi sekarang promo itu tidak berlaku lagi (syarat belum terpenuhi atau promo sudah dinonaktifkan), jadi potongannya dilepas dari total.
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-400">Total Pesanan</span>
        <span className="text-lg font-bold text-amber-400">{fmtRp(total)}</span>
      </div>
    </div>
  );
}

// Baris item dipakai di 5 form (Grosir & Reseller: buat + edit). Dibungkus memo supaya
// mengetik di satu baris TIDAK menggambar ulang semua baris lain. onChange/onRemove
// sengaja diabaikan di pembanding: di semua pemakai keduanya hanya memanggil
// updateRow/removeRow(key) yang memakai setRows(prev => ...), jadi versi lama aman dipakai.
export const ItemRow = memo(
  ItemRowImpl,
  (a, b) =>
    a.row === b.row &&
    a.nomor === b.nomor &&
    a.error === b.error &&
    a.skuMaster === b.skuMaster &&
    a.kategoriHarga === b.kategoriHarga &&
    a.produkManualGrosir === b.produkManualGrosir
);

// nomor: nomor urut baris di daftar item (opsional; kalau kosong tidak ditampilkan).
// kategoriHarga: "grosir" | "tengah" | "ecer" — dipakai Buat/Edit Pesanan Grosir supaya harga SKU
// mengikuti kategori pelanggan. Kalau TIDAK diisi (Reseller) perilaku lama: selalu harga grosir.
function ItemRowImpl({ row, nomor, error, skuMaster, produkManualGrosir, kategoriHarga, onChange, onRemove }) {
  const pakaiKategori = !!kategoriHarga;
  const hargaDariMaster = (s) => (pakaiKategori ? hargaSkuUntuk(s, kategoriHarga) : s?.grosir || 0);
  // SKU nonaktif (bekas "dihapus") atau yang alur barangnya belum "Selesai"
  // (belum diupload ke marketplace) tidak boleh dipilih buat pesanan baru,
  // tapi baris pesanan lama yang sudah pakai SKU itu tetap tampil apa adanya.
  const skuOptions = useMemo(
    () =>
      skuMaster
        .filter(
          (s) =>
            s.sku === row.sku ||
            (!s.nonaktif && s.siapGrosir && (!pakaiKategori || hargaSkuUntuk(s, kategoriHarga) > 0))
        )
        .map((s) => ({
          value: s.sku,
          label: `${s.sku} · stok ${s.stok || 0} · ${fmtRp(hargaDariMaster(s))}${s.nonaktif ? " · (nonaktif)" : ""}`,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [skuMaster, row.sku, kategoriHarga]
  );
  const manualOptions = useMemo(
    () =>
      produkManualGrosir.map((p) => ({
        value: p.id,
        label: `${p.nama_produk} · ${fmtRp(p.harga || 0)}`,
      })),
    [produkManualGrosir]
  );

  const pickSku = (sku) => {
    const s = skuMaster.find((x) => x.sku === sku);
    onChange({
      sku,
      nama_produk: sku,
      harga: hargaDariMaster(s),
      hargaManual: false,
      stokTersedia: s?.stok || 0,
    });
  };

  const pickManual = (id) => {
    const p = produkManualGrosir.find((x) => x.id === id);
    if (p) {
      onChange({ produk_manual_id: id, nama_produk: p.nama_produk, harga: p.harga });
    } else {
      // id kosong berarti user mengetik nama baru (bukan pilih dari daftar).
      onChange({ produk_manual_id: "" });
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
      <div className="flex items-start gap-2">
        {nomor ? (
          <div className="w-6 h-6 mt-2 flex-shrink-0 rounded-full bg-slate-800 text-slate-300 text-[11px] font-semibold flex items-center justify-center tabular-nums">
            {nomor}
          </div>
        ) : null}
        <div className="flex-1">
          {row.sumber_produk === "sku" ? (
            <SearchableSelect value={row.sku} onChange={pickSku} options={skuOptions} placeholder="Cari SKU…" compact />
          ) : (
            <div>
              <SearchableSelect
                value={row.produk_manual_id}
                onChange={pickManual}
                options={manualOptions}
                placeholder="Cari produk manual tersimpan…"
                compact
              />
              <input
                className={`${inputClass} mt-1.5`}
                value={row.nama_produk}
                onChange={(e) => onChange({ nama_produk: e.target.value, produk_manual_id: "" })}
                placeholder="Atau ketik nama produk baru"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 mt-2">
            <div>
              <span className="block text-[11px] text-slate-500 mb-1">Qty</span>
              <div className="flex items-stretch border border-slate-800 rounded-lg overflow-hidden h-11">
                <button
                  type="button"
                  onClick={() => onChange({ qty: Math.max(1, (Number(row.qty) || 0) - 1) })}
                  className="w-10 flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 flex-shrink-0"
                  tabIndex={-1}
                >
                  <Minus size={16} />
                </button>
                <input
                  type="number"
                  min="1"
                  className="w-full min-w-0 bg-slate-950 text-center text-base font-semibold outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  value={row.qty}
                  onChange={(e) => onChange({ qty: e.target.value === "" ? "" : Number(e.target.value) })}
                  onWheel={(e) => e.target.blur()}
                  placeholder="Qty"
                />
                <button
                  type="button"
                  onClick={() => onChange({ qty: (Number(row.qty) || 0) + 1 })}
                  className="w-10 flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 flex-shrink-0"
                  tabIndex={-1}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500 mb-1">Harga satuan</span>
              <InputRupiah
                value={row.harga}
                onChange={(v) => onChange({ harga: v, hargaManual: true })}
                className="w-full h-11 bg-slate-950 border border-slate-800 rounded-lg px-3 text-base font-semibold text-right outline-none focus:border-amber-500"
                placeholder="0"
              />
            </div>
          </div>
        </div>
        <button
          onClick={onRemove}
          className="p-2 text-slate-600 hover:text-red-400 flex-shrink-0"
          title="Hapus item"
        >
          <X size={16} />
        </button>
      </div>
      <div className="flex items-center justify-between mt-2">
        <span className="text-[11px] text-slate-500">
          {row.sumber_produk === "sku" ? "Dari Data Barang" : "Item manual"}
          {row.qty && row.harga ? ` · Subtotal ${fmtRp(Number(row.qty) * Number(row.harga))}` : ""}
        </span>
        {error && <span className="text-[11px] text-red-400">{error}</span>}
      </div>
    </div>
  );
}

// =========================================================
// EDIT ITEM PESANAN
// Form terkontrol (presentational) — semua penyimpanan/penyesuaian stok
// dilakukan di ModalRouter lewat prop onSubmit, supaya konsisten dengan
// pola form lain (mis. BayarHutangForm di forms.jsx).
// =========================================================
export function EditPesananForm({
  pesanan, detailItems, tokoGrosir, skuMaster, produkManualGrosir, pelangganGrosir, onClose, saving, onSubmit,
}) {
  // Kategori harga = kategori pelanggan pesanan ini. Harga item LAMA tidak diubah (itu harga saat
  // transaksi); hanya item yang baru ditambahkan/diganti SKU-nya yang memakai harga kategori ini.
  const kategoriHarga = kunciKategoriHarga(
    kategoriPelanggan((pelangganGrosir || []).find((p) => p.id === pesanan.pelanggan_id))
  );
  // Toko Pengirim dihilangkan dari form ini juga — field-nya tidak dirender
  // lagi, tapi nilai toko_id pesanan lama (kalau ada) tetap dipertahankan
  // apa adanya lewat state ini (bukan ikut kehapus/ke-null-kan tiap edit).
  const [tokoId] = useState(pesanan.toko_id || "");
  // Metode Bayar SENGAJA tidak ada di form edit ini (dulu ada, dihapus lagi
  // 2026-09) — field itu di header pesanan cuma valid buat kasus "lunas
  // langsung saat pesanan dibuat"; begitu ada pembayaran cicil/parsial,
  // satu field ini nggak bisa mewakili kenyataan (riwayat pembayaran per-
  // transaksi ada sendiri di grosir_pembayaran, bisa beda2 metode). Dulu
  // form ini selalu nampilin & nge-save field ini walau pesanan belum
  // dibayar sama sekali, jadi metode_bayar ke-set "Cash" begitu aja padahal
  // belum ada duit masuk — nilai lama pesanan.metode_bayar tetap
  // dipertahankan apa adanya (tidak ikut ke-null-kan/ke-overwrite).
  const [catatan, setCatatan] = useState(pesanan.catatan || "");
  const [ongkir, setOngkir] = useState(() => ongkirPesanan(pesanan) || "");
  const [ongkirTagih, setOngkirTagih] = useState(pesanan.ongkir_ditagihkan === false ? "toko" : "tagih");
  const [rows, setRows] = useState(() =>
    (detailItems || []).map((d) => ({
      _key: `row-${++_itemRowSeq}`,
      sumber_produk: d.sumber_produk,
      sku: d.sumber_produk === "sku" ? d.sku : "",
      produk_manual_id: d.sumber_produk === "manual" ? d.produk_manual_id || "" : "",
      nama_produk: d.nama_produk,
      qty: d.qty,
      harga: d.harga,
      stokTersedia: null,
    }))
  );

  // Stok "seolah pesanan ini belum ada" — qty asli pesanan ini dikembalikan
  // dulu secara virtual ke stok saat ini, supaya validasi qty di form edit
  // tidak salah anggap stok kurang gara-gara qty lama sudah kepotong.
  // Di-memo supaya referensinya stabil antar render (kalau tidak, memo ItemRow & daftar
  // pilihan SKU ikut dihitung ulang tiap ketukan).
  const originalQtyPerSku = useMemo(() => {
    const m = {};
    (detailItems || []).forEach((d) => {
      if (d.sumber_produk === "sku" && d.sku) {
        m[d.sku] = (m[d.sku] || 0) + Number(d.qty || 0);
      }
    });
    return m;
  }, [detailItems]);
  const editableSkuMaster = useMemo(
    () =>
      (skuMaster || []).map((s) =>
        originalQtyPerSku[s.sku] ? { ...s, stok: (Number(s.stok) || 0) + originalQtyPerSku[s.sku] } : s
      ),
    [skuMaster, originalQtyPerSku]
  );

  // Tambah cepat: sama seperti di Buat Pesanan — cari SKU sekali langsung
  // masuk daftar, kalau sudah ada tinggal qty-nya ditambah.
  const quickAddSku = (sku) => {
    if (!sku) return;
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.sumber_produk === "sku" && r.sku === sku);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: (Number(next[idx].qty) || 0) + 1 };
        return next;
      }
      const s = editableSkuMaster.find((x) => x.sku === sku);
      return [
        ...prev,
        { ...newItemRow("sku"), sku, nama_produk: sku, harga: hargaSkuUntuk(s, kategoriHarga), stokTersedia: s?.stok || 0, qty: 1 },
      ];
    });
  };
  const quickAddSkuOptions = useMemo(
    () =>
      editableSkuMaster
        .filter((s) => !s.nonaktif && s.siapGrosir && hargaSkuUntuk(s, kategoriHarga) > 0)
        .map((s) => ({ value: s.sku, label: `${s.sku} · stok ${s.stok || 0} · ${fmtRp(hargaSkuUntuk(s, kategoriHarga))}` })),
    [editableSkuMaster, kategoriHarga]
  );

  const addRow = (sumberProduk) => setRows((prev) => [...prev, newItemRow(sumberProduk)]);
  const removeRow = (key) => setRows((prev) => prev.filter((r) => r._key !== key));
  const updateRow = (key, patch) =>
    setRows((prev) => prev.map((r) => (r._key === key ? { ...r, ...patch } : r)));

  const qtyTerpakaiPerSku = (skuKey, kecualiKey) =>
    rows
      .filter((r) => r.sumber_produk === "sku" && r.sku === skuKey && r._key !== kecualiKey)
      .reduce((a, r) => a + (Number(r.qty) || 0), 0);

  const subtotalBarang = rows.reduce((a, r) => a + (Number(r.qty) || 0) * (Number(r.harga) || 0), 0);
  const qtyTotal = rows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  // Promo hanya dihitung ulang untuk pesanan yang SUDAH punya promo (edit tidak menambah promo baru ke pesanan
  // lama). Dievaluasi dengan tanggal pesanan aslinya. Kalau syaratnya tidak terpenuhi lagi, potongan dilepas.
  const promoLama = potonganPromoPesanan(pesanan) > 0;
  const { rules: promoRules, siap: promoSiap } = usePromoGrosir();
  const promo = promoLama ? hitungPromoGrosir(promoRules, { subtotal: subtotalBarang, qty: qtyTotal, tanggal: pesanan.tanggal }) : null;
  const promoHilang = promoLama && promoSiap && !promo;
  const potonganPromo = promo?.potongan || 0;
  const ongkirNum = Number(ongkir) || 0;
  const ongkirDitagihkan = ongkirNum > 0 && ongkirTagih === "tagih";
  // Total tagihan = barang - potongan promo + ongkir kalau ditagihkan ke pelanggan.
  const total = subtotalBarang - potonganPromo + (ongkirDitagihkan ? ongkirNum : 0);

  const rowError = (r) => {
    if (r.sumber_produk === "sku") {
      if (!r.sku) return "Pilih SKU dulu";
      if (!(Number(r.harga) > 0)) return `Harga ${labelKategoriHarga(kategoriHarga)} belum diisi`;
      if (!r.qty || r.qty <= 0) return "Qty harus > 0";
      const stokSaatIni = editableSkuMaster.find((s) => s.sku === r.sku)?.stok || 0;
      const sudahDipakai = qtyTerpakaiPerSku(r.sku, r._key);
      if (r.qty + sudahDipakai > stokSaatIni) return `Stok tidak cukup (sisa ${stokSaatIni - sudahDipakai})`;
    } else {
      if (!r.nama_produk.trim()) return "Nama produk wajib diisi";
      if (!r.qty || r.qty <= 0) return "Qty harus > 0";
    }
    return null;
  };

  const errors = rows.map(rowError);
  const canSubmit = rows.length > 0 && errors.every((e) => !e) && !saving && (!promoLama || promoSiap);

  const toko = tokoGrosir.find((t) => t.id === tokoId);

  const submit = () => {
    onSubmit({
      tokoId: tokoId || null,
      namaToko: toko ? toko.nama_toko : null,
      catatan: catatan.trim() || null,
      total,
      potonganPromo,
      promoNama: promo ? promo.rule.nama || "Promo Grosir" : null,
      ongkir: ongkirNum,
      ongkirDitagihkan,
      items: rows.map((r) => ({
        sumber_produk: r.sumber_produk,
        sku: r.sumber_produk === "sku" ? r.sku : null,
        produk_manual_id: r.sumber_produk === "manual" ? r.produk_manual_id || null : null,
        nama_produk: r.nama_produk,
        qty: Number(r.qty),
        harga: Number(r.harga),
      })),
    });
  };

  return (
    <ModalShell
      title={`Edit Pesanan ${pesanan.nomor_pesanan}`}
      onClose={onClose}
      konfirmasiTutup="Perubahan pesanan belum disimpan. Tutup tanpa menyimpan?"
    >
      <Field label="Catatan (opsional)">
        <input className={inputClass} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </Field>

      <div className="my-3">
        <Field label="Tambah Cepat dari Data Barang">
          <SearchableSelect
            value=""
            onChange={quickAddSku}
            options={quickAddSkuOptions}
            placeholder="Ketik SKU, langsung masuk ke daftar…"
          />
        </Field>
        <div className="text-[11px] text-slate-500 -mt-2">
          Pelanggan kategori <span className="text-amber-400 font-medium">{labelKategoriHarga(kategoriHarga)}</span>: barang baru memakai harga {labelKategoriHarga(kategoriHarga)}.
          Harga item yang sudah ada di pesanan ini tidak diubah otomatis.
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState label="Belum ada item. Tambahkan dari Data Barang atau input manual." />
      ) : (
        <div className="space-y-2 mb-3">
          {rows.map((r, i) => (
            <ItemRow
              key={r._key}
              row={r}
              nomor={i + 1}
              error={errors[i]}
              kategoriHarga={kategoriHarga}
              skuMaster={editableSkuMaster}
              produkManualGrosir={produkManualGrosir}
              onChange={(patch) => updateRow(r._key, patch)}
              onRemove={() => removeRow(r._key)}
            />
          ))}
        </div>
      )}

      {/* Tombol tambah baris ditaruh di bawah daftar supaya tidak perlu
          scroll ke atas lagi saat lagi ngisi item paling bawah. */}
      <div className="mb-4 flex items-center gap-2">
        <button
          onClick={() => addRow("sku")}
          className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-slate-800 text-slate-300 hover:border-amber-500/50 hover:text-amber-400"
        >
          <Plus size={14} /> Baris Kosong dari Data Barang
        </button>
        <button
          onClick={() => addRow("manual")}
          className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-slate-800 text-slate-300 hover:border-amber-500/50 hover:text-amber-400"
        >
          <Plus size={14} /> Item Manual
        </button>
      </div>

      <BlokOngkir
        ongkir={ongkir}
        setOngkir={setOngkir}
        ongkirTagih={ongkirTagih}
        setOngkirTagih={setOngkirTagih}
      />

      <RingkasanTotalPesanan subtotalBarang={subtotalBarang} ongkirNum={ongkirNum} ongkirDitagihkan={ongkirDitagihkan} total={total} promo={promo} promoHilang={promoHilang} />

      <div className="flex gap-2">
        <button
          onClick={onClose}
          disabled={saving}
          className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50"
        >
          Batal
        </button>
        <button
          disabled={!canSubmit}
          onClick={submit}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950"
        >
          {saving ? "Menyimpan…" : "Simpan Perubahan"}
        </button>
      </div>
    </ModalShell>
  );
}
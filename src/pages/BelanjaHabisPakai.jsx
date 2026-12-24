import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Plus, Pencil, Trash2, Search, AlertTriangle, PackageCheck, Wallet, Minus, ClipboardCheck, X, Paperclip } from "lucide-react";
import {
  ModalShell,
  Field,
  PageHeader,
  EmptyState,
  Badge,
  StatCard,
  InputRupiah,
  InputTanggal,
  SearchableSelectOrNew,
  inputClass,
  formatTanggalID,
  suggestKode,
} from "../components/ui";
import { sb, sbAll, fmtRp, nextKode, petaKasRekening, kasDariRekening, LABEL_KAS, KAS_KECIL, KAS_BANK, lingkupEntitas, entitasSesi } from "../lib/api";
import { isSuperadminLike, bisa } from "../lib/constants";
import { BUKTI_ACCEPT, daftarBukti } from "../lib/bukti";
import { unggahBuktiBanyak, fileCls } from "./AlurKas";

// =========================================================
// BELANJA BARANG HABIS PAKAI (sub-menu Pengadaan Barang)
// Pembelian keperluan usaha yang BUKAN barang dagangan: bubble wrap, lakban,
// ATK, kertas thermal, dst. Tidak masuk SKU / Alur Barang.
//
// Tabel (lihat sql/belanja_habis_pakai.sql):
//   perlengkapan / perlengkapan_stok (view)  -> master barang + stok saat ini
//   belanja_habis_pakai (+ _item)            -> pembelian
//   perlengkapan_mutasi                      -> riwayat stok: masuk(+) pakai(-) koreksi(+/-)
// Stok dihitung dari mutasi (bukan angka tunggal) supaya aman dipakai banyak staff.
// Saat pembelian DIBAYAR, otomatis tercatat sebagai pengeluaran di Keuangan
// (kategori "Barang Habis Pakai"); rekening default-nya Kas Kecil.
// Total pembelian (belanja_habis_pakai.total) = uang yang DIBAYAR; boleh beda dari jumlah × harga satuan.
//   - POTONGAN (total < jumlah × harga satuan): harga beli persediaan ikut turun (dibagi proporsional).
//   - LEBIH BAYAR (total > jumlah × harga satuan, mis. admin / ongkir / biaya lain): TIDAK masuk harga beli. Harga beli tetap = harga satuan;
//     selisihnya dicatat dengan keterangan (selisih_ket) dan saat dibayar jadi transaksi Keuangan TERPISAH (keuangan_selisih_id)
//     dengan kategori yang dipilih (bukan "Barang Habis Pakai"). Kolom baru: sql/2026-11-27_belanja_selisih.sql.
// PERSEDIAAN: tiap mutasi punya kolom `hpp` (isinya harga BELI per satuan; barang habis pakai tidak punya HPP). Pembelian/stok awal mencatat harga
// belinya, pemakaian/koreksi/transfer mencatat HPP rata-rata saat itu (view perlengkapan_nilai).
// Kategori "Barang Habis Pakai" di Keuangan diarahkan ke Neraca; bebannya masuk Laba Rugi
// saat DIPAKAI = jumlah dipakai x hpp (dihitung di lib/api.js, bukan dari uang pembelian).
// Data dimuat sendiri oleh halaman ini tiap dibuka / setelah tiap aksi.
// =========================================================

const KATEGORI_KEUANGAN = "Barang Habis Pakai";
// Nilai khusus pilihan kategori: "Barang Habis Pakai" belum ada di master -> dibuat saat simpan.
const KATEGORI_BARU = "__baru__";

import { daftarSatuan, isiSatuan, fmtBertingkat } from "../lib/satuan";

const todayIso = () => new Date().toISOString().slice(0, 10);

function statusStok(p) {
  const stok = Number(p.stok) || 0;
  const min = Number(p.stok_minimum) || 0;
  if (stok <= 0) return { key: "habis", label: "Habis", color: "red" };
  if (min > 0 && stok <= min) return { key: "menipis", label: "Menipis", color: "amber" };
  return { key: "aman", label: "Aman", color: "emerald" };
}

// Pilih bukti (foto / PDF, boleh banyak) — dipakai di form Terima Barang & Catat Pembayaran.
function BuktiUpload({ files, setFiles, disabled, catatan }) {
  return (
    <div>
      <input
        type="file"
        accept={BUKTI_ACCEPT}
        multiple
        disabled={disabled}
        onChange={(e) => {
          const baru = Array.from(e.target.files || []);
          setFiles((f) => [...f, ...baru]);
          e.target.value = "";
        }}
        className={fileCls}
      />
      {files.length > 0 && (
        <div className="mt-2 space-y-1">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-slate-300">
              <span className="truncate">{f.name}</span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setFiles((arr) => arr.filter((_, j) => j !== i))}
                aria-label="Hapus bukti"
                className="text-slate-500 hover:text-red-400 flex-shrink-0"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="text-[10px] text-slate-500 mt-1">{catatan}</div>
    </div>
  );
}

const fmtJumlah = (n) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });

export default function BelanjaHabisPakai({ suppliers = [], master = {}, reload, showToast, session }) {
  const [tab, setTab] = useState("stok");
  const [stok, setStok] = useState([]);
  const [belanja, setBelanja] = useState([]);
  const [item, setItem] = useState([]);
  const [mutasi, setMutasi] = useState([]);
  const [buktiMap, setBuktiMap] = useState({}); // keuangan_transaksi_id -> [url bukti]
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  // Edit/hapus riwayat stok hanya untuk superadmin / superappa.
  const bisaUbahRiwayat = bisa(session?.role, "belanja.ubah_riwayat");

  // showToast dari App dibuat ulang tiap render — disimpan di ref supaya muat()
  // stabil dan halaman tidak memuat ulang data terus-menerus.
  const toastRef = useRef(showToast);
  toastRef.current = showToast;

  const muat = useCallback(async () => {
    try {
      const [s, b, i, m, n] = await Promise.all([
        sbAll("perlengkapan_stok?select=*&order=nama"),
        sbAll("belanja_habis_pakai?select=*&order=tanggal.desc,id.desc"),
        sbAll("belanja_habis_pakai_item?select=*"),
        sb("perlengkapan_mutasi?select=*&order=tanggal.desc,id.desc&limit=100"),
        // Nilai persediaan dimuat terpisah: kalau view belum ada, stok tetap tampil (tanpa nilai).
        sbAll("perlengkapan_nilai?select=perlengkapan_id,hpp_rata,nilai,hpp_auto,hpp_manual&order=perlengkapan_id").catch(() => []),
      ]);
      const konv = await sbAll("perlengkapan?select=id,satuan_lain&order=id").catch(() => []);
      const petaSatuan = Object.fromEntries((konv || []).map((r) => [String(r.id), r.satuan_lain || []]));
      const petaNilai = Object.fromEntries((n || []).map((r) => [String(r.perlengkapan_id), r]));
      setStok(
        (s || []).map((p) => ({
          ...p,
          satuan_lain: petaSatuan[String(p.id)] || [],
          hpp_rata: Number(petaNilai[String(p.id)]?.hpp_rata) || 0, // harga yang dipakai (manual kalau diisi, kalau tidak rata-rata pembelian)
          hpp_auto: Number(petaNilai[String(p.id)]?.hpp_auto) || 0, // rata-rata tertimbang pembelian
          hpp_manual: Number(petaNilai[String(p.id)]?.hpp_manual) || 0, // harga yang diisi manual di Edit Barang (0 = tidak ada)
          nilai: Math.max(0, Number(petaNilai[String(p.id)]?.nilai) || 0),
        }))
      );
      setBelanja(b || []);
      setItem(i || []);
      setMutasi(m || []);
      // Bukti pembayaran disimpan di baris Keuangan-nya; ambil untuk pembelian yang sudah dibayar.
      const idKeu = (b || []).map((x) => x.keuangan_transaksi_id).filter(Boolean).slice(0, 100);
      const peta = {};
      if (idKeu.length) {
        try {
          const rows = await sb(`keuangan_transaksi?id=in.(${idKeu.join(",")})&select=id,bukti_url,bukti_urls`);
          (rows || []).forEach((r) => {
            const d = daftarBukti(r);
            if (d.length) peta[r.id] = d;
          });
        } catch (e) {
          console.error("Gagal memuat bukti pembayaran:", e);
        }
      }
      setBuktiMap(peta);
    } catch (e) {
      toastRef.current?.(e.message || "Gagal memuat data", "err");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    muat();
  }, [muat]);

  const tutupDanMuat = async (pesan) => {
    setModal(null);
    await muat();
    if (pesan) showToast?.(pesan);
  };

  const perluPerhatian = stok.filter((p) => statusStok(p).key !== "aman");

  return (
    <div>
      <PageHeader
        title="Barang Habis Pakai"
        description="Pembelian keperluan usaha (bubble wrap, lakban, ATK, dll) dan pemantauan sisa stoknya. Pembelian yang dibayar otomatis tercatat sebagai pengeluaran di Keuangan."
        action={
          tab === "stok" ? (
            <button
              onClick={() => setModal({ type: "barang", item: null })}
              className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs px-3 py-2 rounded-lg"
            >
              <Plus size={14} /> Tambah Barang
            </button>
          ) : (
            <button
              onClick={() => setModal({ type: "belanja", item: null })}
              className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs px-3 py-2 rounded-lg"
            >
              <Plus size={14} /> Belanja Baru
            </button>
          )
        }
      />

      {perluPerhatian.length > 0 && (
        <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs px-3 py-2.5 rounded-lg mb-4">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <div>
            {perluPerhatian.length} barang perlu dibeli:{" "}
            {perluPerhatian
              .slice(0, 6)
              .map((p) => `${p.nama} (${fmtJumlah(p.stok)} ${p.satuan})`)
              .join(", ")}
            {perluPerhatian.length > 6 ? ", …" : ""}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 mb-4 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
        {[
          { key: "stok", label: "Stok Perlengkapan" },
          { key: "belanja", label: "Pembelian" },
          { key: "riwayat", label: "Riwayat Stok" },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              tab === t.key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-sm text-slate-500 py-10 text-center">Memuat…</div>
      ) : tab === "stok" ? (
        <TabStok stok={stok} setModal={setModal} />
      ) : tab === "belanja" ? (
        <TabBelanja belanja={belanja} item={item} stok={stok} buktiMap={buktiMap} setModal={setModal} />
      ) : (
        <TabRiwayat mutasi={mutasi} stok={stok} bisaUbah={bisaUbahRiwayat} setModal={setModal} />
      )}

      {modal?.type === "barang" && (
        <FormBarang barang={modal.item} stok={stok} onClose={() => setModal(null)} onSaved={tutupDanMuat} showToast={showToast} />
      )}
      {modal?.type === "pakai" && (
        <FormPakai barang={modal.item} onClose={() => setModal(null)} onSaved={tutupDanMuat} showToast={showToast} />
      )}
      {modal?.type === "koreksi" && (
        <FormKoreksi barang={modal.item} onClose={() => setModal(null)} onSaved={tutupDanMuat} showToast={showToast} />
      )}
      {modal?.type === "belanja" && (
        <FormBelanja
          belanja={modal.item}
          itemBelanja={modal.item ? item.filter((x) => x.belanja_id === modal.item.id) : []}
          belanjaList={belanja}
          stok={stok}
          suppliers={suppliers}
          reload={reload}
          onClose={() => setModal(null)}
          onSaved={tutupDanMuat}
          showToast={showToast}
        />
      )}
      {modal?.type === "bayar" && (
        <FormBayar belanja={modal.item} itemBelanja={item.filter((x) => x.belanja_id === modal.item.id)} master={master} reload={reload} onClose={() => setModal(null)} onSaved={tutupDanMuat} showToast={showToast} />
      )}
      {modal?.type === "terima" && (
        <KonfirmasiTerima
          belanja={modal.item}
          itemBelanja={item.filter((x) => x.belanja_id === modal.item.id)}
          stok={stok}
          onClose={() => setModal(null)}
          onSaved={tutupDanMuat}
          showToast={showToast}
        />
      )}
      {modal?.type === "edit-mutasi" && bisaUbahRiwayat && (
        <FormEditMutasi
          mutasi={modal.item}
          barang={stok.find((p) => p.id === modal.item.perlengkapan_id)}
          onClose={() => setModal(null)}
          onSaved={tutupDanMuat}
          showToast={showToast}
        />
      )}
      {modal?.type === "hapus-mutasi" && bisaUbahRiwayat && (
        <KonfirmasiHapusMutasi
          mutasi={modal.item}
          barang={stok.find((p) => p.id === modal.item.perlengkapan_id)}
          onClose={() => setModal(null)}
          onSaved={tutupDanMuat}
          showToast={showToast}
        />
      )}
      {modal?.type === "hapus-belanja" && (
        <KonfirmasiHapusBelanja belanja={modal.item} reload={reload} onClose={() => setModal(null)} onSaved={tutupDanMuat} showToast={showToast} />
      )}
    </div>
  );
}

// ---------------------------------------------------------
// TAB: STOK PERLENGKAPAN
// ---------------------------------------------------------
function TabStok({ stok, setModal }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("semua");
  const [urut, setUrut] = useState("nama-az"); // nama-az | nama-za | stok-naik (sedikit -> banyak) | stok-turun (banyak -> sedikit)
  const bandingNama = (a, b) => String(a.nama || "").localeCompare(String(b.nama || ""), "id", { numeric: true, sensitivity: "base" });
  const filtered = stok
    .filter((p) => {
      if (filter !== "semua" && statusStok(p).key !== filter) return false;
      const s = q.trim().toLowerCase();
      return !s || p.nama.toLowerCase().includes(s) || p.kode.toLowerCase().includes(s);
    })
    .sort((a, b) => {
      if (urut === "nama-za") return bandingNama(b, a);
      if (urut === "stok-naik") return (Number(a.stok) || 0) - (Number(b.stok) || 0) || bandingNama(a, b);
      if (urut === "stok-turun") return (Number(b.stok) || 0) - (Number(a.stok) || 0) || bandingNama(a, b);
      return bandingNama(a, b);
    });
  const jml = (k) => stok.filter((p) => statusStok(p).key === k).length;
  const totalNilai = stok.reduce((a, p) => a + (Number(p.nilai) || 0), 0);

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 max-w-3xl">
        <StatCard label="Aman" value={String(jml("aman"))} accent="text-emerald-400" icon={PackageCheck} iconColor="text-emerald-500" />
        <StatCard label="Menipis" value={String(jml("menipis"))} accent="text-amber-400" icon={AlertTriangle} iconColor="text-amber-500" />
        <StatCard label="Habis" value={String(jml("habis"))} accent="text-red-400" icon={AlertTriangle} iconColor="text-red-500" />
        <StatCard label="Nilai Persediaan" value={fmtRp(totalNilai)} accent="text-sky-400" icon={Wallet} iconColor="text-sky-500" />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm flex-1 min-w-[180px]">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama atau kode barang…"
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="semua">Semua Status</option>
          <option value="menipis">Menipis</option>
          <option value="habis">Habis</option>
          <option value="aman">Aman</option>
        </select>
        <select value={urut} onChange={(e) => setUrut(e.target.value)} className={`${inputClass} w-auto`} title="Urutkan daftar">
          <option value="nama-az">Nama A-Z</option>
          <option value="nama-za">Nama Z-A</option>
          <option value="stok-naik">Stok sedikit ke banyak</option>
          <option value="stok-turun">Stok banyak ke sedikit</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState label={stok.length === 0 ? "Belum ada barang. Klik Tambah Barang, atau langsung buat Belanja Baru." : "Tidak ada barang yang cocok."} />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {filtered.map((p, i) => {
            const st = statusStok(p);
            return (
              <div key={p.id} className={`flex items-center justify-between gap-3 px-4 py-3 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm text-slate-200">{p.nama}</span>
                    <Badge color={st.color}>{st.label}</Badge>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {p.kode} · minimum {fmtJumlah(p.stok_minimum)} {p.satuan}
                    {Number(p.hpp_rata) > 0 ? ` · harga beli ${p.hpp_manual > 0 ? "(manual) " : "rata-rata "}${fmtRp(p.hpp_rata)}/${p.satuan} · nilai ${fmtRp(p.nilai)}` : " · harga beli belum ada"}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className={`text-sm font-semibold mr-1 ${st.key === "habis" ? "text-red-400" : st.key === "menipis" ? "text-amber-400" : "text-slate-100"}`}>
                    {fmtBertingkat(p.stok, p)}
                  </div>
                  <button
                    onClick={() => setModal({ type: "pakai", item: p })}
                    className="flex items-center gap-1 text-[11px] font-medium px-2 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:border-amber-500/50 hover:text-amber-300"
                    title="Catat pemakaian"
                  >
                    <Minus size={12} /> Pakai
                  </button>
                  <button
                    onClick={() => setModal({ type: "koreksi", item: p })}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-sky-400 hover:bg-slate-800"
                    title="Koreksi stok (hitung fisik)"
                  >
                    <ClipboardCheck size={14} />
                  </button>
                  <button
                    onClick={() => setModal({ type: "barang", item: p })}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800"
                    title="Edit barang"
                  >
                    <Pencil size={13} />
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

// ---------------------------------------------------------
// TAB: PEMBELIAN
// ---------------------------------------------------------
function TabBelanja({ belanja, item, stok, buktiMap = {}, setModal }) {
  const [q, setQ] = useState("");
  const nama = useMemo(() => Object.fromEntries(stok.map((p) => [p.id, p])), [stok]);
  const filtered = belanja.filter((b) => {
    const s = q.trim().toLowerCase();
    return !s || b.kode.toLowerCase().includes(s) || (b.supplier || "").toLowerCase().includes(s);
  });

  return (
    <div>
      <div className="flex items-center gap-2 mb-4 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm">
        <Search size={14} className="text-slate-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari kode atau supplier…"
          className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState label={belanja.length === 0 ? "Belum ada pembelian." : "Tidak ada pembelian yang cocok."} />
      ) : (
        <div className="space-y-3">
          {filtered.map((b) => {
            const rincian = item.filter((x) => x.belanja_id === b.id);
            const bolehEdit = b.status === "dipesan" && !b.dibayar;
            return (
              <div key={b.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-100">{b.kode}</span>
                      <Badge color={b.status === "diterima" ? "emerald" : "sky"}>{b.status === "diterima" ? "Diterima" : "Dipesan"}</Badge>
                      <Badge color={b.dibayar ? "emerald" : "amber"}>{b.dibayar ? "Sudah dibayar" : "Belum dibayar"}</Badge>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {formatTanggalID(b.tanggal)}
                      {b.supplier ? ` · ${b.supplier}` : ""}
                      {b.tanggal_terima ? ` · diterima ${formatTanggalID(b.tanggal_terima)}` : ""}
                    </div>
                  </div>
                  <div className="text-base font-semibold text-slate-100">{fmtRp(b.total)}</div>
                </div>

                <div className="mt-2 text-xs text-slate-400 space-y-0.5">
                  {rincian.map((r) => {
                    const p = nama[r.perlengkapan_id];
                    return (
                      <div key={r.id} className="flex justify-between gap-3">
                        <span>
                          {p?.nama || "Barang dihapus"} — {fmtJumlah(r.satuan_input ? r.jumlah / r.isi_input : r.jumlah)} {r.satuan_input || p?.satuan || ""} × {fmtRp(r.satuan_input ? r.harga_input : r.harga_satuan)}
                        </span>
                        <span>{fmtRp(r.satuan_input ? (r.jumlah / r.isi_input) * r.harga_input : r.jumlah * r.harga_satuan)}</span>
                      </div>
                    );
                  })}
                </div>
                {(() => {
                  // Uang yang dibayar (b.total) bisa beda dari jumlah × harga satuan (diskon, paket, pembulatan).
                  const sum = rincian.reduce((a, r) => a + (r.satuan_input ? (r.jumlah / r.isi_input) * r.harga_input : (Number(r.jumlah) || 0) * (Number(r.harga_satuan) || 0)), 0);
                  const sel = (Number(b.total) || 0) - sum;
                  return Math.abs(sel) >= 1 ? (
                    <div className="mt-1 text-[11px] text-amber-300">
                      Dibayar {fmtRp(b.total)} · {sel < 0 ? "potongan" : "lebih bayar"} {fmtRp(Math.abs(sel))} dari jumlah × harga satuan
                      {sel > 0 && (
                        <>
                          {" "}
                          · untuk: <span className="font-semibold">{b.selisih_ket || "(belum ada keterangan)"}</span> · tidak masuk harga beli
                        </>
                      )}
                    </div>
                  ) : null;
                })()}
                {b.catatan && <div className="text-[11px] text-slate-500 mt-2">Catatan: {b.catatan}</div>}

                <div className="flex flex-wrap items-center gap-2 mt-3">
                  {b.status === "dipesan" && (
                    <button
                      onClick={() => setModal({ type: "terima", item: b })}
                      className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25"
                    >
                      <PackageCheck size={12} /> Terima Barang
                    </button>
                  )}
                  {!b.dibayar && (
                    <button
                      onClick={() => setModal({ type: "bayar", item: b })}
                      className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-400 hover:bg-amber-500/25"
                    >
                      <Wallet size={12} /> Catat Pembayaran
                    </button>
                  )}
                  {(Array.isArray(b.bukti_terima_urls) ? b.bukti_terima_urls : []).filter(Boolean).map((u, i, arr) => (
                    <a
                      key={u}
                      href={u}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500"
                    >
                      <Paperclip size={12} /> Bukti terima{arr.length > 1 ? ` ${i + 1}` : ""}
                    </a>
                  ))}
                  {(buktiMap[b.keuangan_transaksi_id] || []).map((u, i, arr) => (
                    <a
                      key={u}
                      href={u}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500"
                    >
                      <Paperclip size={12} /> Bukti bayar{arr.length > 1 ? ` ${i + 1}` : ""}
                    </a>
                  ))}
                  {bolehEdit && (
                    <button
                      onClick={() => setModal({ type: "belanja", item: b })}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800"
                      title="Edit"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                  <button
                    onClick={() => setModal({ type: "hapus-belanja", item: b })}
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
    </div>
  );
}

// ---------------------------------------------------------
// TAB: RIWAYAT STOK (100 mutasi terakhir)
// ---------------------------------------------------------
function TabRiwayat({ mutasi, stok, bisaUbah, setModal }) {
  const nama = useMemo(() => Object.fromEntries(stok.map((p) => [p.id, p])), [stok]);
  const META = { masuk: { label: "Masuk", color: "emerald" }, pakai: { label: "Dipakai", color: "red" }, koreksi: { label: "Koreksi", color: "sky" } };
  if (mutasi.length === 0) return <EmptyState label="Belum ada pergerakan stok." />;
  return (
    <div className="rounded-xl border border-slate-800 overflow-hidden">
      {mutasi.map((m, i) => {
        const p = nama[m.perlengkapan_id];
        const meta = META[m.tipe] || META.koreksi;
        const j = Number(m.jumlah) || 0;
        return (
          <div key={m.id} className={`flex items-center justify-between gap-3 px-4 py-2.5 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge color={meta.color}>{meta.label}</Badge>
                <span className="text-sm text-slate-200">{p?.nama || "Barang dihapus"}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                {formatTanggalID(m.tanggal)}
                {m.keterangan ? ` · ${m.keterangan}` : ""}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <div className={`text-sm font-semibold ${j >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {j >= 0 ? "+" : ""}
                {fmtJumlah(j)} {p?.satuan || ""}
              </div>
              {bisaUbah &&
                (m.belanja_id ? (
                  // Stok masuk dari belanja terikat ke rincian & status belanjanya — diubah lewat tab Pembelian.
                  <span className="text-[10px] text-slate-600 w-[52px] text-right" title="Berasal dari pembelian. Ubah atau hapus lewat tab Pembelian.">
                    dari belanja
                  </span>
                ) : (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setModal({ type: "edit-mutasi", item: m })}
                      className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-slate-800"
                      title="Edit"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      onClick={() => setModal({ type: "hapus-mutasi", item: m })}
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-slate-800"
                      title="Hapus"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------
// FORM: EDIT RIWAYAT STOK (superadmin / superappa)
// Stok dihitung dari jumlah semua mutasi, jadi mengubah mutasi langsung
// mengubah sisa stok. Perubahan yang membuat stok negatif ditolak.
// ---------------------------------------------------------
const META_MUTASI = { masuk: "Masuk", pakai: "Dipakai", koreksi: "Koreksi" };

function FormEditMutasi({ mutasi, barang, onClose, onSaved, showToast }) {
  const lama = Number(mutasi.jumlah) || 0;
  const [jumlah, setJumlah] = useState(String(Math.abs(lama)));
  const [tanda, setTanda] = useState(lama < 0 ? "-" : "+"); // hanya dipakai untuk tipe koreksi
  const [tanggal, setTanggal] = useState(mutasi.tanggal ? String(mutasi.tanggal).slice(0, 10) : todayIso());
  const [ket, setKet] = useState(mutasi.keterangan || "");
  const [saving, setSaving] = useState(false);

  const abs = Number(String(jumlah).replace(",", ".")) || 0;
  const baru = mutasi.tipe === "pakai" ? -abs : mutasi.tipe === "masuk" ? abs : tanda === "-" ? -abs : abs;
  const stokSekarang = Number(barang?.stok) || 0;
  const stokSesudah = stokSekarang - lama + baru;
  const negatif = stokSesudah < 0;
  const valid = abs > 0 && !!tanggal && !negatif;

  const simpan = async () => {
    setSaving(true);
    try {
      await sb(`perlengkapan_mutasi?id=eq.${mutasi.id}`, {
        method: "PATCH",
        body: JSON.stringify({ jumlah: baru, tanggal, keterangan: ket.trim() || null }),
      });
      await onSaved("Riwayat stok diperbarui");
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Edit Riwayat: ${barang?.nama || "Barang dihapus"}`} onClose={onClose}>
      <div className="text-xs text-slate-500 -mt-1 mb-3">
        Jenis: {META_MUTASI[mutasi.tipe] || mutasi.tipe} · stok sekarang {fmtJumlah(stokSekarang)} {barang?.satuan || ""}
      </div>
      {mutasi.tipe === "koreksi" && (
        <Field label="Arah koreksi">
          <select className={inputClass} value={tanda} onChange={(e) => setTanda(e.target.value)}>
            <option value="+">Menambah stok (+)</option>
            <option value="-">Mengurangi stok (−)</option>
          </select>
        </Field>
      )}
      <Field label={`Jumlah${barang?.satuan ? ` (${barang.satuan})` : ""}`}>
        <input className={inputClass} inputMode="decimal" value={jumlah} onChange={(e) => setJumlah(e.target.value)} autoFocus />
      </Field>
      <Field label="Tanggal">
        <InputTanggal value={tanggal} onChange={setTanggal} />
      </Field>
      <Field label="Keterangan">
        <input className={inputClass} value={ket} onChange={(e) => setKet(e.target.value)} />
      </Field>
      {barang && abs > 0 && (
        <div className={`text-xs mb-3 ${negatif ? "text-red-400" : "text-slate-400"}`}>
          {negatif
            ? `Tidak bisa disimpan: stok akan menjadi ${fmtJumlah(stokSesudah)} ${barang.satuan}.`
            : `Stok setelah diubah: ${fmtJumlah(stokSesudah)} ${barang.satuan}`}
        </div>
      )}
      <button
        onClick={simpan}
        disabled={!valid || saving}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Simpan Perubahan"}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------
// KONFIRMASI: HAPUS RIWAYAT STOK (superadmin / superappa)
// ---------------------------------------------------------
function KonfirmasiHapusMutasi({ mutasi, barang, onClose, onSaved, showToast }) {
  const [saving, setSaving] = useState(false);
  const lama = Number(mutasi.jumlah) || 0;
  const stokSekarang = Number(barang?.stok) || 0;
  const stokSesudah = stokSekarang - lama;
  const negatif = stokSesudah < 0;

  const hapus = async () => {
    setSaving(true);
    try {
      await sb(`perlengkapan_mutasi?id=eq.${mutasi.id}`, { method: "DELETE" });
      await onSaved("Riwayat stok dihapus");
    } catch (e) {
      showToast?.(e.message || "Gagal menghapus", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Hapus Riwayat Stok" onClose={onClose}>
      <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
        <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
        <div>
          Catatan <span className="font-semibold">{META_MUTASI[mutasi.tipe] || mutasi.tipe}</span> {lama >= 0 ? "+" : ""}
          {fmtJumlah(lama)} {barang?.satuan || ""} pada {formatTanggalID(mutasi.tanggal)} akan dihapus permanen.
        </div>
      </div>
      {barang && (
        <div className={`text-xs mb-4 ${negatif ? "text-red-400" : "text-slate-400"}`}>
          {negatif
            ? `Tidak bisa dihapus: stok ${barang.nama} akan menjadi ${fmtJumlah(stokSesudah)} ${barang.satuan}.`
            : `Stok ${barang.nama}: ${fmtJumlah(stokSekarang)} → ${fmtJumlah(stokSesudah)} ${barang.satuan}`}
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={onClose} className="flex-1 border border-slate-700 text-slate-300 text-sm py-2.5 rounded-lg hover:bg-slate-800">
          Batal
        </button>
        <button
          onClick={hapus}
          disabled={saving || negatif}
          className="flex-1 bg-red-500 hover:bg-red-400 disabled:opacity-40 text-white font-semibold text-sm py-2.5 rounded-lg"
        >
          {saving ? "Menghapus…" : "Hapus"}
        </button>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------
// FORM: TAMBAH / EDIT BARANG
// ---------------------------------------------------------
function FormBarang({ barang, stok, onClose, onSaved, showToast }) {
  const [nama, setNama] = useState(barang?.nama || "");
  const [satuan, setSatuan] = useState(barang?.satuan || "pcs");
  const [minimum, setMinimum] = useState(barang?.stok_minimum ?? "");
  const [stokAwal, setStokAwal] = useState("");
  // Harga beli per satuan yang diisi manual (kolom perlengkapan.hpp_manual). Diisi = menggantikan rata-rata
  // pembelian untuk pemakaian, transfer, dan nilai persediaan berikutnya. Kosong = otomatis dari pembelian.
  const [harga, setHarga] = useState(Number(barang?.hpp_manual) > 0 ? Number(barang.hpp_manual) : "");
  const [saving, setSaving] = useState(false);
  const [lain, setLain] = useState(barang?.satuan_lain || []);
  const ubahLain = (i, patch) => setLain((l) => l.map((s, n) => (n === i ? { ...s, ...patch } : s)));

  const simpan = async () => {
    const namaTrim = nama.trim();
    if (!namaTrim) return;
    if (stok.some((p) => p.id !== barang?.id && p.nama.trim().toLowerCase() === namaTrim.toLowerCase())) {
      showToast?.(`Barang "${namaTrim}" sudah ada`, "err");
      return;
    }
    setSaving(true);
    try {
      const data = { nama: namaTrim, satuan: satuan.trim() || "pcs", stok_minimum: Number(minimum) || 0, hpp_manual: Number(harga) > 0 ? Number(harga) : null };
      const satuanLain = lain.filter((s) => s.nama.trim() && Number(s.isi) > 1).map((s) => ({ nama: s.nama.trim(), isi: Number(s.isi) }));
      // Hanya dikirim kalau dipakai, supaya simpan biasa tetap jalan sebelum file SQL dijalankan.
      if (satuanLain.length || barang?.satuan_lain?.length) data.satuan_lain = satuanLain;
      if (barang) {
        await sb(`perlengkapan?id=eq.${barang.id}`, { method: "PATCH", body: JSON.stringify(data) });
        await onSaved("Barang diperbarui");
      } else {
        const res = await sb("perlengkapan", { method: "POST", body: JSON.stringify({ ...data, kode: nextKode(stok, "kode", "PLK-") }) });
        const baru = Array.isArray(res) ? res[0] : res;
        if (Number(stokAwal) > 0 && baru?.id) {
          await sb("perlengkapan_mutasi", {
            method: "POST",
            body: JSON.stringify({ perlengkapan_id: baru.id, tipe: "koreksi", jumlah: Number(stokAwal), tanggal: todayIso(), keterangan: "Stok awal", hpp: Number(harga) || null }),
          });
        }
        await onSaved("Barang ditambahkan");
      }
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan", "err");
      setSaving(false);
    }
  };

  const hapus = async () => {
    setSaving(true);
    try {
      await sb(`perlengkapan?id=eq.${barang.id}`, { method: "DELETE" });
      await onSaved("Barang dihapus");
    } catch (e) {
      showToast?.("Barang tidak bisa dihapus karena sudah punya riwayat pembelian/stok.", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title={barang ? "Edit Barang" : "Tambah Barang Habis Pakai"} onClose={onClose}>
      <Field label="Nama Barang">
        <input className={inputClass} value={nama} onChange={(e) => setNama(e.target.value)} placeholder="Cth: Bubble wrap 50cm" autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Satuan terkecil">
          <input className={inputClass} value={satuan} onChange={(e) => setSatuan(e.target.value)} placeholder="roll / pak / pcs / rim" />
        </Field>
        <Field label="Stok Minimum">
          <input
            className={inputClass}
            inputMode="decimal"
            value={minimum}
            onChange={(e) => setMinimum(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="Peringatan jika ≤ ini"
          />
        </Field>
      </div>
      <div className="mb-3">
        <div className="text-xs text-slate-400 mb-1.5">Satuan besar (opsional)</div>
        {lain.map((s, i) => (
          <div key={i} className="flex items-center gap-2 mb-2 text-xs text-slate-400">
            <span>1</span>
            <input className={inputClass} value={s.nama} onChange={(e) => ubahLain(i, { nama: e.target.value })} placeholder="dus / ball" />
            <span>=</span>
            <input className={inputClass} inputMode="numeric" value={s.isi} onChange={(e) => ubahLain(i, { isi: e.target.value.replace(/\D/g, "") })} placeholder="isi" />
            <span className="whitespace-nowrap">{satuan || "pcs"}</span>
            <button type="button" onClick={() => setLain((l) => l.filter((_, n) => n !== i))} title="Hapus satuan"><X size={14} /></button>
          </div>
        ))}
        <button type="button" onClick={() => setLain((l) => [...l, { nama: "", isi: "" }])} className="text-[11px] font-medium text-amber-400">+ Tambah satuan</button>
      </div>
      <Field label={`Harga Beli per ${satuan.trim() || "satuan"} (isi manual, opsional)`}>
        <InputRupiah value={harga} onChange={setHarga} />
        <div className="text-[10px] text-slate-500 mt-1">
          Dipakai untuk nilai persediaan dan beban saat barang dipakai atau ditransfer. Kosong = otomatis dari rata-rata harga pembelian
          {barang && Number(barang.hpp_auto) > 0 ? ` (sekarang ${fmtRp(barang.hpp_auto)})` : ""}. Tidak mengubah pemakaian yang sudah tercatat.
        </div>
      </Field>
      {!barang && (
        <Field label="Stok Awal (opsional)">
          <input
            className={inputClass}
            inputMode="decimal"
            value={stokAwal}
            onChange={(e) => setStokAwal(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="Sisa yang ada sekarang"
          />
        </Field>
      )}

      <button
        disabled={!nama.trim() || saving}
        onClick={simpan}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Simpan"}
      </button>
      {barang && (
        <button disabled={saving} onClick={hapus} className="w-full mt-2 text-xs text-slate-500 hover:text-red-400 py-2">
          Hapus barang ini
        </button>
      )}
    </ModalShell>
  );
}

// ---------------------------------------------------------
// FORM: CATAT PEMAKAIAN
// ---------------------------------------------------------
function FormPakai({ barang, onClose, onSaved, showToast }) {
  const [jumlah, setJumlah] = useState("");
  const [tanggal, setTanggal] = useState(todayIso());
  const [ket, setKet] = useState("");
  const [saving, setSaving] = useState(false);
  const [unit, setUnit] = useState(barang.satuan);
  const j = (Number(jumlah) || 0) * isiSatuan(barang, unit); // dalam satuan dasar
  const melebihi = j > Number(barang.stok);
  const hppRata = Math.round((Number(barang.hpp_rata) || 0) * 100) / 100;

  const simpan = async () => {
    setSaving(true);
    try {
      // hpp = HPP rata-rata saat ini; jadi beban Laba Rugi = jumlah dipakai x hpp (tanggal pemakaian).
      await sb("perlengkapan_mutasi", {
        method: "POST",
        body: JSON.stringify({ perlengkapan_id: barang.id, tipe: "pakai", jumlah: -j, tanggal, keterangan: ket.trim() || null, hpp: hppRata }),
      });
      await onSaved(`${barang.nama} dipakai ${fmtJumlah(j)} ${barang.satuan}`);
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Pakai: ${barang.nama}`} onClose={onClose}>
      <div className="text-xs text-slate-500 -mt-1 mb-3">
        Stok saat ini {fmtBertingkat(barang.stok, barang)}
      </div>
      {daftarSatuan(barang).length > 1 && (
        <Field label="Satuan">
          <select className={inputClass} value={unit} onChange={(e) => setUnit(e.target.value)}>
            {daftarSatuan(barang).map((s) => <option key={s.nama} value={s.nama}>{s.nama}{s.isi > 1 ? ` (isi ${s.isi} ${barang.satuan})` : ""}</option>)}
          </select>
        </Field>
      )}
      <Field label={`Jumlah dipakai (${unit})`}>
        <input
          className={inputClass}
          inputMode="decimal"
          value={jumlah}
          onChange={(e) => setJumlah(e.target.value.replace(/[^\d.]/g, ""))}
          autoFocus
        />
        {melebihi && <div className="text-[11px] text-red-400 mt-1">Melebihi stok yang tercatat. Kalau stok fisik lebih banyak, koreksi stoknya dulu.</div>}
        {j > 0 && hppRata > 0 && (
          <div className="text-[11px] text-slate-400 mt-1">
            Menjadi beban {fmtRp(Math.round(j * hppRata))} ({fmtRp(hppRata)} per {barang.satuan})
          </div>
        )}
        {hppRata <= 0 && (
          <div className="text-[11px] text-amber-400 mt-1">
            Harga beli barang ini belum ada, jadi pemakaian dihitung Rp 0. Isi harga lewat Belanja atau Stok Awal dulu.
          </div>
        )}
      </Field>
      <Field label="Tanggal">
        <InputTanggal value={tanggal} onChange={setTanggal} />
      </Field>
      <Field label="Keterangan (opsional)">
        <input className={inputClass} value={ket} onChange={(e) => setKet(e.target.value)} placeholder="Cth: packing pesanan grosir" />
      </Field>
      <button
        disabled={j <= 0 || melebihi || saving}
        onClick={simpan}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Simpan"}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------
// FORM: KOREKSI STOK (hasil hitung fisik)
// ---------------------------------------------------------
function FormKoreksi({ barang, onClose, onSaved, showToast }) {
  const [fisik, setFisik] = useState("");
  const [ket, setKet] = useState("");
  const [saving, setSaving] = useState(false);
  const selisih = fisik === "" ? 0 : Number(fisik) - Number(barang.stok);

  const simpan = async () => {
    setSaving(true);
    try {
      // hpp = HPP rata-rata saat ini: koreksi minus (hilang/rusak) jadi beban, koreksi plus menambah nilai persediaan.
      await sb("perlengkapan_mutasi", {
        method: "POST",
        body: JSON.stringify({
          perlengkapan_id: barang.id,
          tipe: "koreksi",
          jumlah: selisih,
          tanggal: todayIso(),
          keterangan: ket.trim() || "Koreksi stok (hitung fisik)",
          hpp: Math.round((Number(barang.hpp_rata) || 0) * 100) / 100,
        }),
      });
      await onSaved("Stok dikoreksi");
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Koreksi Stok: ${barang.nama}`} onClose={onClose}>
      <div className="text-xs text-slate-500 -mt-1 mb-3">
        Stok di sistem {fmtJumlah(barang.stok)} {barang.satuan}
      </div>
      <Field label={`Hasil hitung fisik (${barang.satuan})`}>
        <input
          className={inputClass}
          inputMode="decimal"
          value={fisik}
          onChange={(e) => setFisik(e.target.value.replace(/[^\d.]/g, ""))}
          autoFocus
        />
        {fisik !== "" && (
          <div className={`text-[11px] mt-1 ${selisih === 0 ? "text-slate-500" : selisih > 0 ? "text-emerald-400" : "text-red-400"}`}>
            Selisih {selisih > 0 ? "+" : ""}
            {fmtJumlah(selisih)} {barang.satuan}
            {Number(barang.hpp_rata) > 0 && selisih !== 0 ? ` · nilai ${fmtRp(Math.round(Math.abs(selisih) * Number(barang.hpp_rata)))}` : ""}
          </div>
        )}
      </Field>
      <Field label="Keterangan (opsional)">
        <input className={inputClass} value={ket} onChange={(e) => setKet(e.target.value)} placeholder="Cth: hitung ulang akhir bulan" />
      </Field>
      <button
        disabled={fisik === "" || selisih === 0 || saving}
        onClick={simpan}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Simpan Koreksi"}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------
// FORM: BELANJA BARU / EDIT (selama masih Dipesan & belum dibayar)
// ---------------------------------------------------------
const barisKosong = () => ({ key: Math.random().toString(36).slice(2), perlengkapan_id: "", kodeBaru: "", namaBaru: "", satuanBaru: "pcs", jumlah: "", harga: "" });

function FormBelanja({ belanja, itemBelanja, belanjaList, stok, suppliers, reload, onClose, onSaved, showToast }) {
  const [tanggal, setTanggal] = useState(belanja?.tanggal || todayIso());
  const [supplier, setSupplier] = useState(belanja?.supplier || "");
  const [supplierBaruKode, setSupplierBaruKode] = useState("");
  const [supplierBaru, setSupplierBaru] = useState("");
  const [catatan, setCatatan] = useState(belanja?.catatan || "");
  const [baris, setBaris] = useState(
    itemBelanja.length
      ? itemBelanja.map((r) => ({ key: `r${r.id}`, perlengkapan_id: String(r.perlengkapan_id), kodeBaru: "", namaBaru: "", satuanBaru: "pcs", unit: r.satuan_input || "", jumlah: r.satuan_input ? r.jumlah / r.isi_input : r.jumlah, harga: r.satuan_input ? r.harga_input : r.harga_satuan }))
      : [barisKosong()]
  );
  const [saving, setSaving] = useState(false);

  // Total yang DIBAYAR boleh beda dari jumlah × harga satuan (diskon, paket, pembulatan). Kosong/tidak diubah = otomatis sama.
  const sumAwal = itemBelanja.reduce((a, r) => a + (r.satuan_input ? (r.jumlah / r.isi_input) * r.harga_input : (Number(r.jumlah) || 0) * (Number(r.harga_satuan) || 0)), 0);
  const [totalManual, setTotalManual] = useState(!!belanja && Math.round(Number(belanja.total) || 0) !== Math.round(sumAwal));
  const [totalBayar, setTotalBayar] = useState(belanja ? Number(belanja.total) || 0 : "");
  const [selisihKet, setSelisihKet] = useState(belanja?.selisih_ket || ""); // untuk apa lebih bayar (admin, ongkir, biaya lain)

  const barangOptions = stok.map((p) => ({ value: String(p.id), label: `${p.nama} (${p.satuan})` }));
  const supplierOptions = (suppliers || []).map((s) => ({ value: s.nama, label: s.nama }));

  const ubah = (key, patch) => setBaris((b) => b.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const barisValid = (r) => (r.perlengkapan_id || r.namaBaru.trim()) && Number(r.jumlah) > 0;
  const subtotal = baris.reduce((a, r) => a + (Number(r.jumlah) || 0) * (Number(r.harga) || 0), 0);
  const total = totalManual ? Math.max(0, Number(totalBayar) || 0) : subtotal;
  const bisaSimpan = baris.some(barisValid) && baris.filter((r) => r.perlengkapan_id || r.namaBaru.trim()).every(barisValid) && !saving;

  const simpan = async () => {
    setSaving(true);
    try {
      // 1. Supplier: kalau nama baru, daftarkan ke Data Supplier (best-effort, senyap).
      const namaSupplier = (supplier || supplierBaru).trim();
      if (supplierBaru.trim() && !supplier) {
        const ada = (suppliers || []).some((s) => (s.nama || "").trim().toLowerCase() === namaSupplier.toLowerCase());
        if (!ada) {
          try {
            await sb("suppliers", {
              method: "POST",
              body: JSON.stringify({ kode: nextKode(suppliers, "kode", "SUP-"), nama: namaSupplier, models: [] }),
            });
            reload?.();
          } catch (e) {
            console.error("Gagal mendaftarkan supplier baru:", e);
          }
        }
      }

      // 2. Barang baru -> buat di master perlengkapan dulu.
      let daftarStok = stok;
      const rincian = [];
      for (const r of baris.filter(barisValid)) {
        let pid = r.perlengkapan_id;
        if (!pid) {
          const nama = r.namaBaru.trim();
          const sudah = daftarStok.find((p) => p.nama.trim().toLowerCase() === nama.toLowerCase());
          if (sudah) {
            pid = String(sudah.id);
          } else {
            const res = await sb("perlengkapan", {
              method: "POST",
              body: JSON.stringify({ kode: nextKode(daftarStok, "kode", "PLK-"), nama, satuan: r.satuanBaru.trim() || "pcs", stok_minimum: 0 }),
            });
            const baru = Array.isArray(res) ? res[0] : res;
            pid = String(baru.id);
            daftarStok = [...daftarStok, { ...baru, stok: 0 }];
          }
        }
        const barang = daftarStok.find((p) => String(p.id) === String(pid));
        const isi = isiSatuan(barang, r.unit);
        // Disimpan dalam satuan dasar. Harga dibulatkan ke atas; selisihnya terhitung potongan, jadi nilai stok tetap pas.
        rincian.push({
          perlengkapan_id: Number(pid),
          jumlah: Number(r.jumlah) * isi,
          harga_satuan: isi > 1 ? Math.ceil((Number(r.harga) || 0) / isi) : Number(r.harga) || 0,
          ...(barang?.satuan_lain?.length ? { satuan_input: isi > 1 ? r.unit : null, isi_input: isi > 1 ? isi : null, harga_input: isi > 1 ? Number(r.harga) || 0 : null } : {}),
        });
      }
      const subtotalFinal = subtotal; // jumlah x harga dalam satuan yang dipilih
      const totalFinal = totalManual ? Math.max(0, Number(totalBayar) || 0) : subtotalFinal;

      // 3. Header + rincian.
      const lebihFinal = Math.max(0, Math.round(totalFinal - subtotalFinal));
      const header = {
        tanggal,
        supplier: namaSupplier || null,
        catatan: catatan.trim() || null,
        total: totalFinal,
        // Kolom selisih_ket hanya dikirim kalau perlu (butuh sql/2026-11-27_belanja_selisih.sql).
        ...(lebihFinal > 0 || belanja?.selisih_ket ? { selisih_ket: lebihFinal > 0 ? selisihKet.trim() || null : null } : {}),
      };
      let belanjaId = belanja?.id;
      if (belanja) {
        await sb(`belanja_habis_pakai?id=eq.${belanja.id}`, { method: "PATCH", body: JSON.stringify(header) });
        await sb(`belanja_habis_pakai_item?belanja_id=eq.${belanja.id}`, { method: "DELETE" });
      } else {
        const res = await sb("belanja_habis_pakai", {
          method: "POST",
          body: JSON.stringify({ ...header, kode: nextKode(belanjaList, "kode", "BHP-"), status: "dipesan" }),
        });
        belanjaId = (Array.isArray(res) ? res[0] : res).id;
      }
      await sb("belanja_habis_pakai_item", { method: "POST", body: JSON.stringify(rincian.map((r) => ({ ...(rincian.some((x) => "satuan_input" in x) ? { satuan_input: null, isi_input: null, harga_input: null } : {}), ...r, belanja_id: belanjaId }))) });
      await onSaved(belanja ? "Belanja diperbarui" : "Belanja dicatat");
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title={belanja ? `Edit ${belanja.kode}` : "Belanja Barang Habis Pakai"} onClose={onClose} maxWidth="max-w-xl">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tanggal">
          <InputTanggal value={tanggal} onChange={setTanggal} />
        </Field>
        <Field label="Supplier / Toko">
          <SearchableSelectOrNew
            value={supplier}
            onChange={setSupplier}
            newKode={supplierBaruKode}
            onNewKodeChange={setSupplierBaruKode}
            newLabel={supplierBaru}
            onNewLabelChange={setSupplierBaru}
            options={supplierOptions}
            placeholder="Cari supplier…"
            newPlaceholder="Nama supplier baru"
          />
        </Field>
      </div>

      <div className="text-xs text-slate-400 mb-1.5">Barang yang dibeli</div>
      <div className="space-y-2.5 mb-2">
        {baris.map((r) => (
          <div key={r.key} className="rounded-lg border border-slate-700 p-2.5">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <SearchableSelectOrNew
                  value={r.perlengkapan_id}
                  onChange={(v) => ubah(r.key, { perlengkapan_id: v, unit: "" })}
                  newKode={r.kodeBaru}
                  onNewKodeChange={(v) => ubah(r.key, { kodeBaru: v })}
                  newLabel={r.namaBaru}
                  onNewLabelChange={(v) => ubah(r.key, { namaBaru: v })}
                  options={barangOptions}
                  placeholder="Cari barang…"
                  newPlaceholder="Nama barang baru"
                />
              </div>
              {baris.length > 1 && (
                <button
                  type="button"
                  onClick={() => setBaris((b) => b.filter((x) => x.key !== r.key))}
                  className="p-2 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800 flex-shrink-0"
                  title="Hapus baris"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 mt-2">
              <div>
                <div className="text-[10px] text-slate-500 mb-1">Jumlah</div>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={r.jumlah}
                  onChange={(e) => ubah(r.key, { jumlah: e.target.value.replace(/[^\d.]/g, "") })}
                />
              </div>
              <div className="col-span-2">
                <div className="text-[10px] text-slate-500 mb-1">Harga per {r.unit || stok.find((p) => String(p.id) === r.perlengkapan_id)?.satuan || "satuan"} (Rp)</div>
                <InputRupiah value={r.harga} onChange={(v) => ubah(r.key, { harga: v })} />
              </div>
            </div>
            {(() => {
              const b = stok.find((p) => String(p.id) === r.perlengkapan_id);
              if (!b || daftarSatuan(b).length < 2) return null;
              const isi = isiSatuan(b, r.unit);
              return (
                <div className="mt-2">
                  <div className="text-[10px] text-slate-500 mb-1">Satuan beli</div>
                  <select className={inputClass} value={r.unit || b.satuan} onChange={(e) => ubah(r.key, { unit: e.target.value })}>
                    {daftarSatuan(b).map((s) => <option key={s.nama} value={s.nama}>{s.nama}{s.isi > 1 ? ` (isi ${s.isi} ${b.satuan})` : ""}</option>)}
                  </select>
                  {isi > 1 && Number(r.jumlah) > 0 && <div className="text-[11px] text-slate-400 mt-1">Masuk stok: {fmtJumlah(Number(r.jumlah) * isi)} {b.satuan}</div>}
                </div>
              );
            })()}
            {!r.perlengkapan_id && r.namaBaru.trim() && (
              <div className="mt-2">
                <div className="text-[10px] text-slate-500 mb-1">Barang baru — satuannya</div>
                <input
                  className={inputClass}
                  value={r.satuanBaru}
                  onChange={(e) => ubah(r.key, { satuanBaru: e.target.value })}
                  placeholder="roll / pak / pcs / rim"
                />
              </div>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setBaris((b) => [...b, barisKosong()])}
        className="flex items-center gap-1.5 text-[11px] font-medium text-amber-400 hover:text-amber-300 mb-3"
      >
        <Plus size={12} /> Tambah Barang
      </button>

      <Field label="Catatan (opsional)">
        <input className={inputClass} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </Field>

      <div className="flex items-center justify-between text-sm mb-2">
        <span className="text-slate-400">Jumlah × harga satuan</span>
        <span className="text-slate-200">{fmtRp(subtotal)}</span>
      </div>
      <Field label="Total yang dibayar (Rp)">
        <InputRupiah
          value={totalManual ? totalBayar : subtotal}
          onChange={(v) => {
            setTotalManual(true);
            setTotalBayar(v);
          }}
        />
        <div className="text-[10px] text-slate-500 mt-1">
          Ubah kalau uang yang dibayar tidak sama dengan jumlah × harga satuan. Potongan (diskon, paket) menurunkan harga beli. Lebih bayar (admin, ongkir, biaya lain) TIDAK masuk harga beli: cukup tulis untuk apa di bawah, nanti dicatat terpisah di Keuangan.
        </div>
      </Field>
      {totalManual && Math.round(total) !== Math.round(subtotal) && (
        <div className="flex items-center justify-between gap-2 text-xs mb-3">
          <span className="text-amber-300">
            {total < subtotal ? "Potongan" : "Lebih bayar"} {fmtRp(Math.abs(total - subtotal))}
          </span>
          <button
            type="button"
            onClick={() => {
              setTotalManual(false);
              setTotalBayar("");
            }}
            className="text-amber-400 hover:text-amber-300"
          >
            Samakan dengan harga satuan
          </button>
        </div>
      )}
      {totalManual && Math.round(total) > Math.round(subtotal) && (
        <Field label="Lebih bayar untuk apa?">
          <input
            className={inputClass}
            list="saran-selisih-belanja"
            value={selisihKet}
            onChange={(e) => setSelisihKet(e.target.value)}
            placeholder="mis. Biaya admin, Ongkir, Biaya lain"
          />
          <datalist id="saran-selisih-belanja">
            <option value="Biaya admin" />
            <option value="Ongkir" />
            <option value="Biaya lain" />
          </datalist>
        </Field>
      )}
      <button
        disabled={!bisaSimpan}
        onClick={simpan}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Simpan"}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------
// KONFIRMASI: TERIMA BARANG -> stok bertambah
// ---------------------------------------------------------
function KonfirmasiTerima({ belanja, itemBelanja, stok, onClose, onSaved, showToast }) {
  const [tanggal, setTanggal] = useState(todayIso());
  const [files, setFiles] = useState([]); // bukti terima barang (opsional): foto surat jalan / barang
  const [saving, setSaving] = useState(false);
  const nama = useMemo(() => Object.fromEntries(stok.map((p) => [p.id, p])), [stok]);

  // Harga beli persediaan = harga satuan. Kalau ada POTONGAN (total < jumlah × harga satuan), total dibagi ke tiap barang secara
  // proporsional. Kalau LEBIH BAYAR (admin, ongkir, dst.), selisihnya TIDAK ikut harga beli (dicatat terpisah di Keuangan).
  const sumHarga = itemBelanja.reduce((a, r) => a + (Number(r.jumlah) || 0) * (Number(r.harga_satuan) || 0), 0);
  const sumJumlah = itemBelanja.reduce((a, r) => a + (Number(r.jumlah) || 0), 0);
  const hppRow = (r) => {
    const totalBayar = Number(belanja.total) || 0;
    const tot = sumHarga > 0 ? Math.min(totalBayar, sumHarga) : totalBayar;
    const h = Number(r.harga_satuan) || 0;
    const v = sumHarga > 0 ? (h * tot) / sumHarga : sumJumlah > 0 ? tot / sumJumlah : 0;
    return Math.round(v * 100) / 100;
  };

  const terima = async () => {
    setSaving(true);
    try {
      // Unggah bukti DULU: kalau gagal, stok belum bertambah.
      const buktiUrls = files.length ? await unggahBuktiBanyak(files, `${belanja.kode}-terima`) : [];
      await sb("perlengkapan_mutasi", {
        method: "POST",
        body: JSON.stringify(
          itemBelanja.map((r) => ({
            perlengkapan_id: r.perlengkapan_id,
            tipe: "masuk",
            jumlah: Number(r.jumlah),
            tanggal,
            keterangan: `Belanja ${belanja.kode}`,
            belanja_id: belanja.id,
            hpp: hppRow(r), // harga beli per satuan (dari uang yang dibayar) = HPP masuk persediaan
          }))
        ),
      });
      await sb(`belanja_habis_pakai?id=eq.${belanja.id}`, { method: "PATCH", body: JSON.stringify({ status: "diterima", tanggal_terima: tanggal, ...(buktiUrls.length ? { bukti_terima_urls: buktiUrls } : {}) }) });
      await onSaved("Barang diterima, stok bertambah");
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Terima Barang ${belanja.kode}`} onClose={onClose}>
      <div className="text-xs text-slate-400 mb-3 space-y-0.5">
        {itemBelanja.map((r) => (
          <div key={r.id}>
            + {fmtJumlah(r.jumlah)} {nama[r.perlengkapan_id]?.satuan} {nama[r.perlengkapan_id]?.nama}
            {Math.round(hppRow(r)) !== Math.round(Number(r.harga_satuan) || 0) && ` — harga beli ${fmtRp(hppRow(r))}/${nama[r.perlengkapan_id]?.satuan || "satuan"} (sudah dipotong diskon)`}
          </div>
        ))}
      </div>
      {Math.round((Number(belanja.total) || 0) - sumHarga) > 0 && (
        <div className="text-[11px] text-amber-300 mb-3">
          Lebih bayar {fmtRp((Number(belanja.total) || 0) - sumHarga)}
          {belanja.selisih_ket ? ` (${belanja.selisih_ket})` : ""} tidak ikut harga beli; harga beli sesuai harga satuan.
        </div>
      )}
      <Field label="Tanggal diterima">
        <InputTanggal value={tanggal} onChange={setTanggal} />
      </Field>
      <Field label="Bukti terima barang (opsional)">
        <BuktiUpload files={files} setFiles={setFiles} disabled={saving} catatan="Foto barang / surat jalan / nota, atau PDF (maks 10 MB)." />
      </Field>
      <button
        disabled={saving || itemBelanja.length === 0}
        onClick={terima}
        className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Ya, Barang Sudah Diterima"}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------
// FORM: CATAT PEMBAYARAN -> pengeluaran di Keuangan
// ---------------------------------------------------------
function FormBayar({ belanja, itemBelanja = [], master, reload, onClose, onSaved, showToast }) {
  const [tanggal, setTanggal] = useState(todayIso());
  // Rekening pembayaran dibatasi ke PT akun yang login — transaksi mengikuti entitas rekeningnya,
  // jadi rekening PT lain tidak boleh bisa dipilih di sini.
  const rekeningList = lingkupEntitas([], master, entitasSesi()).master.rekening || [];
  const petaKas = petaKasRekening(master.kas_grup);
  const [rekening, setRekening] = useState("");
  const [files, setFiles] = useState([]); // bukti pembayaran (opsional): foto / PDF, boleh banyak
  const [saving, setSaving] = useState(false);

  // Kategori pengeluaran di Keuangan bisa dipilih (tidak semua belanja masuk
  // "Barang Habis Pakai"). Default-nya "Barang Habis Pakai" — kalau kategori itu
  // belum ada di master, pilihan default ini membuatnya otomatis saat disimpan.
  const kategoriList = master.kategori_keluar || [];
  const kategoriDefault = kategoriList.find((m) => (m.label || "").trim().toLowerCase() === KATEGORI_KEUANGAN.toLowerCase());
  const [kategoriPilih, setKategoriPilih] = useState(kategoriDefault ? kategoriDefault.kode : KATEGORI_BARU);
  const kategoriLain = kategoriList.filter((m) => m !== kategoriDefault);
  const labelKategori =
    kategoriPilih === KATEGORI_BARU
      ? KATEGORI_KEUANGAN
      : kategoriList.find((m) => m.kode === kategoriPilih)?.label || KATEGORI_KEUANGAN;

  // Lebih bayar (admin, ongkir, dst.) dicatat sebagai transaksi Keuangan TERPISAH dengan kategori sendiri, bukan "Barang Habis Pakai".
  const sumItem = itemBelanja.reduce((a, r) => a + (Number(r.jumlah) || 0) * (Number(r.harga_satuan) || 0), 0);
  const lebih = itemBelanja.length ? Math.max(0, Math.round((Number(belanja.total) || 0) - sumItem)) : 0;
  const ketSelisih = String(belanja.selisih_ket || "").trim();
  const [kategoriSelisih, setKategoriSelisih] = useState(
    () => kategoriLain.find((m) => ketSelisih && (m.label || "").toLowerCase().includes(ketSelisih.toLowerCase()))?.kode || ""
  );

  const grup = (k) => rekeningList.filter((r) => kasDariRekening(petaKas, r.kode) === k);

  // Kategori Keuangan "Barang Habis Pakai": pakai yang sudah ada, kalau belum ada dibuat otomatis.
  const cariAtauBuatKategori = async () => {
    const daftar = master.kategori_keluar || [];
    const cocok = daftar.find((m) => (m.label || "").trim().toLowerCase() === KATEGORI_KEUANGAN.toLowerCase());
    if (cocok) return cocok.kode;
    let kode = suggestKode(KATEGORI_KEUANGAN);
    if (daftar.some((m) => m.kode === kode)) kode = `${kode}${daftar.length + 1}`;
    await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "kategori_keluar", kode, label: KATEGORI_KEUANGAN }) });
    return kode;
  };

  // Penjaga klik ganda: state `saving` baru berlaku setelah render ulang, jadi dua ketukan cepat (mis. di HP) bisa lolos.
  const sedangBayar = useRef(false);

  const bayar = async () => {
    if (sedangBayar.current) return;
    sedangBayar.current = true;
    setSaving(true);
    let diklaim = false; // belanja sudah kita tandai "dibayar" (perlu dikembalikan kalau gagal)
    const dibuat = []; // id transaksi Keuangan yang sudah kita buat (perlu dihapus kalau gagal)
    try {
      // 1) Tolak kalau di Keuangan SUDAH ada transaksi untuk belanja INI yang belum tertaut — biasanya sisa dari pembayaran
      //    sebelumnya yang gagal di tengah jalan. Mencatat lagi hanya akan membuatnya dobel.
      //    Kode BHP dinomori per PT (tiap PT mulai dari BHP-0001), jadi kecocokan harus ketat: keterangan persis seperti yang
      //    ditulis aplikasi (kode + supplier) DAN rekening milik PT ini. Transaksi PT lain dengan kode sama tidak ikut terhitung.
      const supSufiks = belanja.supplier ? ` - ${belanja.supplier}` : "";
      const ketUtama = `Belanja ${belanja.kode}${supSufiks}`;
      const awalSelisih = `Selisih belanja ${belanja.kode}`;
      const rekeningPT = new Set(rekeningList.map((r) => r.kode));
      const mirip = await sb(
        `keuangan_transaksi?tipe=eq.keluar&keterangan=ilike.${encodeURIComponent(`*${belanja.kode}*`)}&select=id,tanggal,jumlah,keterangan,rekening`
      ).catch(() => []);
      const sisa = (mirip || []).filter((t) => {
        if (t.id === belanja.keuangan_transaksi_id || t.id === belanja.keuangan_selisih_id) return false;
        if (!rekeningPT.has(t.rekening)) return false;
        const k = t.keterangan || "";
        const selisihIni =
          k.startsWith(awalSelisih) && [undefined, ":", " "].includes(k[awalSelisih.length]) && (!supSufiks || k.endsWith(supSufiks));
        return k === ketUtama || selisihIni;
      });
      if (sisa.length) {
        throw new Error(
          `Di Keuangan sudah ada ${sisa.length} pengeluaran untuk ${belanja.kode} (${sisa
            .slice(0, 3)
            .map((t) => `${t.tanggal} ${fmtRp(t.jumlah)}`)
            .join("; ")}) yang belum tertaut ke belanja ini — kemungkinan sisa pembayaran yang gagal. Hapus dulu di Keuangan, lalu catat pembayaran lagi.`
        );
      }

      // 2) Unggah bukti DULU: kalau gagal, belum ada pengeluaran yang tercatat di Keuangan.
      const buktiUrls = files.length ? await unggahBuktiBanyak(files, belanja.kode) : [];
      const kategori = kategoriPilih === KATEGORI_BARU ? await cariAtauBuatKategori() : kategoriPilih;

      // 3) Klaim: tandai dibayar HANYA kalau masih belum. Klik ganda / perangkat lain yang membayar bersamaan akan mendapat
      //    hasil kosong di sini dan berhenti, sehingga transaksi Keuangan tidak terbuat dua kali.
      const klaim = await sb(`belanja_habis_pakai?id=eq.${belanja.id}&or=(dibayar.is.null,dibayar.eq.false)`, {
        method: "PATCH",
        body: JSON.stringify({ dibayar: true, rekening, tanggal_bayar: tanggal }),
      });
      if (!Array.isArray(klaim) || klaim.length === 0) {
        reload?.();
        throw new Error(`${belanja.kode} sudah tercatat dibayar (mungkin dari perangkat lain). Muat ulang halaman untuk melihat statusnya.`);
      }
      diklaim = true;

      // 4) Catat pengeluaran di Keuangan.
      const res = await sb("keuangan_transaksi", {
        method: "POST",
        body: JSON.stringify({
          tanggal,
          tipe: "keluar",
          rekening,
          kategori,
          jumlah: Number(belanja.total) - lebih,
          keterangan: `Belanja ${belanja.kode}${belanja.supplier ? ` - ${belanja.supplier}` : ""}`,
          ...(buktiUrls.length ? { bukti_urls: buktiUrls, bukti_url: buktiUrls[0] } : {}),
        }),
      });
      const trx = Array.isArray(res) ? res[0] : res;
      if (trx?.id) dibuat.push(trx.id);
      let trxSelisih = null;
      if (lebih > 0) {
        const r2 = await sb("keuangan_transaksi", {
          method: "POST",
          body: JSON.stringify({
            tanggal,
            tipe: "keluar",
            rekening,
            kategori: kategoriSelisih,
            jumlah: lebih,
            keterangan: `Selisih belanja ${belanja.kode}${ketSelisih ? `: ${ketSelisih}` : ""}${belanja.supplier ? ` - ${belanja.supplier}` : ""}`,
          }),
        });
        trxSelisih = Array.isArray(r2) ? r2[0] : r2;
        if (trxSelisih?.id) dibuat.push(trxSelisih.id);
      }

      // 5) Tautkan transaksi ke belanja.
      await sb(`belanja_habis_pakai?id=eq.${belanja.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          keuangan_transaksi_id: trx?.id ?? null,
          ...(trxSelisih?.id ? { keuangan_selisih_id: trxSelisih.id } : {}),
        }),
      });
      reload?.();
      await onSaved("Pembayaran dicatat di Keuangan");
    } catch (e) {
      // Batalkan semua yang sudah terlanjur dibuat supaya percobaan berikutnya tidak membuat transaksi dobel.
      let gagalBatal = false;
      for (const id of dibuat) {
        try {
          await sb(`keuangan_transaksi?id=eq.${id}`, { method: "DELETE" });
        } catch {
          gagalBatal = true;
        }
      }
      if (diklaim) {
        await sb(`belanja_habis_pakai?id=eq.${belanja.id}`, {
          method: "PATCH",
          body: JSON.stringify({ dibayar: false, tanggal_bayar: null, keuangan_transaksi_id: null, keuangan_selisih_id: null }),
        }).catch(() => {
          gagalBatal = true;
        });
      }
      const tambahan = gagalBatal
        ? ` PERHATIAN: pembatalan otomatis tidak sepenuhnya berhasil — periksa Keuangan dan status ${belanja.kode} sebelum mencoba lagi.`
        : "";
      showToast?.((e.message || "Gagal menyimpan") + tambahan, "err");
      sedangBayar.current = false;
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Bayar ${belanja.kode}`} onClose={onClose}>
      <div className="flex items-center justify-between text-sm mb-3">
        <span className="text-slate-400">Total</span>
        <span className="font-semibold text-slate-100">{fmtRp(belanja.total)}</span>
      </div>
      <Field label="Dibayar dari rekening">
        <select className={inputClass} value={rekening} onChange={(e) => setRekening(e.target.value)}>
          <option value="">Pilih rekening…</option>
          {[KAS_KECIL, KAS_BANK].map(
            (k) =>
              grup(k).length > 0 && (
                <optgroup key={k} label={LABEL_KAS[k]}>
                  {grup(k).map((r) => (
                    <option key={r.kode} value={r.kode}>
                      {r.label} ({r.kode})
                    </option>
                  ))}
                </optgroup>
              )
          )}
        </select>
        {rekeningList.length === 0 && (
          <div className="text-[11px] text-amber-400 mt-1">Belum ada rekening. Buat dulu di Keuangan → Rekening & Kategori.</div>
        )}
      </Field>
      <Field label="Kategori di Keuangan">
        <select className={inputClass} value={kategoriPilih} onChange={(e) => setKategoriPilih(e.target.value)}>
          <option value={kategoriDefault ? kategoriDefault.kode : KATEGORI_BARU}>{KATEGORI_KEUANGAN}</option>
          {kategoriLain.map((m) => (
            <option key={m.kode} value={m.kode}>
              {m.label}
            </option>
          ))}
        </select>
      </Field>
      {lebih > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 mb-3">
          <div className="text-xs text-amber-300 mb-2">
            Lebih bayar {fmtRp(lebih)}
            {ketSelisih ? ` (${ketSelisih})` : ""} dicatat sebagai pengeluaran terpisah di Keuangan, bukan bagian dari harga beli barang.
          </div>
          <Field label="Kategori di Keuangan untuk lebih bayar">
            <select className={inputClass} value={kategoriSelisih} onChange={(e) => setKategoriSelisih(e.target.value)}>
              <option value="">Pilih kategori…</option>
              {kategoriLain.map((m) => (
                <option key={m.kode} value={m.kode}>
                  {m.label}
                </option>
              ))}
            </select>
            {kategoriLain.length === 0 && <div className="text-[11px] text-amber-400 mt-1">Belum ada kategori lain. Buat dulu di Keuangan → Rekening & Kategori (mis. Biaya Admin).</div>}
          </Field>
        </div>
      )}
      <Field label="Tanggal bayar">
        <InputTanggal value={tanggal} onChange={setTanggal} />
      </Field>
      <Field label="Bukti pembayaran (opsional)">
        <BuktiUpload files={files} setFiles={setFiles} disabled={saving} catatan="Foto atau PDF (PDF maks 10 MB). Bukti ikut tersimpan di transaksi Keuangan." />
      </Field>
      <div className="text-[11px] text-slate-500 mb-3">
        Tercatat sebagai pengeluaran kategori "{labelKategori}" di Keuangan{lebih > 0 ? ` sebesar ${fmtRp(Number(belanja.total) - lebih)}` : ""}.
      </div>
      <button
        disabled={!rekening || Number(belanja.total) <= 0 || saving || (lebih > 0 && !kategoriSelisih)}
        onClick={bayar}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Catat Pembayaran"}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------
// KONFIRMASI: HAPUS BELANJA (ikut menghapus pengeluaran di Keuangan & stok masuknya)
// ---------------------------------------------------------
function KonfirmasiHapusBelanja({ belanja, reload, onClose, onSaved, showToast }) {
  const [saving, setSaving] = useState(false);
  const hapus = async () => {
    setSaving(true);
    try {
      if (belanja.keuangan_transaksi_id) {
        await sb(`keuangan_transaksi?id=eq.${belanja.keuangan_transaksi_id}`, { method: "DELETE" });
        reload?.();
      }
      if (belanja.keuangan_selisih_id) {
        await sb(`keuangan_transaksi?id=eq.${belanja.keuangan_selisih_id}`, { method: "DELETE" });
        reload?.();
      }
      // rincian & mutasi stok masuk ikut terhapus (on delete cascade)
      await sb(`belanja_habis_pakai?id=eq.${belanja.id}`, { method: "DELETE" });
      await onSaved("Belanja dihapus");
    } catch (e) {
      showToast?.(e.message || "Gagal menghapus", "err");
      setSaving(false);
    }
  };
  return (
    <ModalShell title="Hapus Belanja" onClose={onClose}>
      <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-300 text-sm px-4 py-3 rounded-lg mb-4">
        <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">{belanja.kode}</span> ({fmtRp(belanja.total)}) akan dihapus permanen.
          {belanja.status === "diterima" && " Stok yang sudah masuk dari belanja ini ikut dikurangi."}
          {belanja.dibayar && " Pengeluarannya di Keuangan juga ikut dihapus."}
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={onClose} disabled={saving} className="flex-1 py-2.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 disabled:opacity-50">
          Batal
        </button>
        <button
          onClick={hapus}
          disabled={saving}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-400 text-white disabled:opacity-50"
        >
          <Trash2 size={14} /> Ya, Hapus
        </button>
      </div>
    </ModalShell>
  );
}
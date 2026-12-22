import { useState, useMemo, useEffect } from "react";
import { Plus, Search, Trash2, ArrowRight, HandHelping, Send, XCircle, Ban } from "lucide-react";
import { Badge, EmptyState, ModalShell, Field, inputClass } from "../components/ui";
import { sb, bacaPerEntitas, kodeHoldingSaatIni } from "../lib/api";
import { fiturMatiEntitas, bisa } from "../lib/constants";

// =========================================================
// PERMINTAAN STOK ANTAR ENTITAS (tampil sebagai tab di pages/TransferEntitas.jsx)
// Alur: Peminta memilih SKU + qty dari PT lain -> status "menunggu"
//       -> Pemberi: Setujui & Kirim (membuka form transfer yang sudah terisi, qty boleh dikurangi)
//          atau Tolak (wajib alasan)
//       -> setelah disetujui, barang berjalan lewat TRANSFER biasa (surat jalan + kode terima);
//          status permintaan mengikuti status transfernya (dalam perjalanan / selesai).
// Tidak ada stok yang bergerak di sini — stok hanya berubah lewat transfer_barang.
// BARANG HABIS PAKAI ikut bisa diminta: item permintaan diberi penanda jenis: "habis_pakai" + nama + satuan
// (tanpa kolom/SQL baru). Pemberi mencocokkan lewat NAMA barang; peminta boleh memilih barang habis pakai
// miliknya sendiri atau mengetik nama barang baru (dibuat otomatis di PT peminta saat barang diterima).
// Tabel: permintaan_stok (supabase/migrations/20261111_permintaan_stok.sql).
// =========================================================

// ---- Barang habis pakai (sama dengan helper di TransferEntitas.jsx) ----
const adalahHP = (it) => it?.jenis === "habis_pakai";
const satuanItem = (it) => (adalahHP(it) ? it.satuan || "pcs" : "pcs");
const fmtQty = (n) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const bulat2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const kunciPilih = (p) => `${p.jenis === "habis_pakai" ? "hp" : "sku"}-${p.src.id}`;
function LabelItem({ it }) {
  return adalahHP(it) ? (
    <>
      {it.nama}
      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 ml-1.5 font-sans">Habis pakai</span>
    </>
  ) : (
    <span className="font-mono">{it.sku}</span>
  );
}

const fmtWaktu = (v) => (v ? new Date(v).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "");

export function kodePermintaan() {
  const d = new Date();
  const tgl = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `REQ-${tgl}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

// ---- Validasi Pusat (permintaan antar cabang) ----
// Cabang meminta ke cabang lain -> divalidasi Pusat dulu, baru masuk ke cabang yang dimintai.
// Kalau salah satu pihaknya Pusat, tidak perlu validasi. SQL: 20261222_validasi_pusat_permintaan.sql.
export const menungguPusat = (p) => p.status === "menunggu" && !!p.perlu_pusat && !p.pusat_disetujui_at;
// Belum (atau tidak pernah) lolos Pusat -> tidak ditampilkan ke cabang yang dimintai.
export const tertahanPusat = (p) => !!p.perlu_pusat && !p.pusat_disetujui_at;
export const bolehValidasiPusat = (role, entSaya) =>
  role === "superappa" || (entSaya === kodeHoldingSaatIni() && bisa(role, "stok.validasi_minta"));
export const perluTindakanPermintaan = (p, entSaya, role) =>
  menungguPusat(p) ? bolehValidasiPusat(role, entSaya) : p.status === "menunggu" && p.entitas_pemberi === entSaya;

// Status tampilan: permintaan yang sudah "diproses" mengikuti status transfernya.
export function statusPermintaan(p, transfers) {
  if (menungguPusat(p)) return { label: "Menunggu validasi Pusat", color: "amber", akhir: false };
  if (p.status === "menunggu") return { label: "Menunggu persetujuan", color: "amber", akhir: false };
  if (p.status === "ditolak") return { label: tertahanPusat(p) ? "Ditolak Pusat" : "Ditolak", color: "red", akhir: true };
  if (p.status === "dibatalkan") return { label: "Dibatalkan", color: "slate", akhir: true };
  const t = (transfers || []).find((x) => String(x.id) === String(p.transfer_id));
  if (!t) return { label: "Disetujui — barang dikirim", color: "sky", akhir: false };
  if (t.status === "diterima") return { label: "Selesai — barang diterima", color: "emerald", akhir: true };
  if (t.status === "ditolak") return { label: "Transfer ditolak penerima", color: "red", akhir: true };
  if (t.status === "dibatalkan") return { label: "Transfer dibatalkan pengirim", color: "slate", akhir: true };
  return { label: "Disetujui — dalam perjalanan", color: "sky", akhir: false };
}

// Isi baris permintaan_stok yang dikirim ke database (dipakai tab Permintaan Stok dan tombol "Minta ke Pusat" di Stok Menipis).
function bodyPermintaan({ entSaya, pemberi, daftar, catatan, session }) {
  const pusat = kodeHoldingSaatIni();
  return {
    ...(pusat && entSaya !== pusat && pemberi !== pusat ? { perlu_pusat: true } : {}),
    kode: kodePermintaan(),
    entitas_peminta: entSaya,
    entitas_pemberi: pemberi,
    items: daftar.map((d) =>
      d.jenis === "habis_pakai"
        ? { jenis: "habis_pakai", sku: `${d.nama} (habis pakai)`, nama: d.nama, satuan: d.satuan || "pcs", qty: d.jumlah, qty_dikirim: 0 }
        : { sku: d.sku, qty: d.jumlah, qty_dikirim: 0 }
    ),
    catatan: catatan || null,
    dibuat_oleh: session?.username || null,
    dibuat_oleh_nama: session?.nama || session?.username || null,
  };
}

// Stok milik entitas yang DIMINTAI, hanya angka stok (tanpa HPP/harga) supaya peminta tahu barangnya ada.
// Barang dagangan dibaca dari sku_stok untuk SKU yang sedang tampil saja; barang habis pakai dicocokkan
// lewat NAMA (sama seperti alur transfer). Hasil: fungsi (src, hp) -> angka, undefined (memuat), null (gagal).
function useStokPemberi(pemberi, daftarSku, perluHP) {
  const [dataSku, setDataSku] = useState({ pemberi: "", peta: {} });
  const [dataHP, setDataHP] = useState({ pemberi: "", rows: null });
  const kunciSku = JSON.stringify([...new Set(daftarSku)].sort());

  useEffect(() => {
    const daftar = JSON.parse(kunciSku);
    if (!pemberi || !daftar.length) return;
    let batal = false;
    const simpan = (nilai) =>
      !batal && setDataSku((d) => ({ pemberi, peta: { ...(d.pemberi === pemberi ? d.peta : {}), ...nilai } }));
    const kutip = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
    sb(`sku_stok?entitas=eq.${encodeURIComponent(pemberi)}&sku=in.(${encodeURIComponent(daftar.map(kutip).join(","))})&select=sku,stok`)
      .then((rows) => {
        const ada = new Map((rows || []).map((r) => [r.sku, Number(r.stok) || 0]));
        simpan(Object.fromEntries(daftar.map((k) => [k, ada.get(k) || 0])));
      })
      .catch(() => simpan(Object.fromEntries(daftar.map((k) => [k, null]))));
    return () => {
      batal = true;
    };
  }, [pemberi, kunciSku]);

  useEffect(() => {
    if (!pemberi || !perluHP) return;
    let batal = false;
    bacaPerEntitas(pemberi, () => sb("perlengkapan_stok?select=id,nama,stok&limit=1000"))
      .then((rows) => !batal && setDataHP({ pemberi, rows: rows || [] }))
      .catch(() => !batal && setDataHP({ pemberi, rows: false }));
    return () => {
      batal = true;
    };
  }, [pemberi, perluHP]);

  return (src, hp) => {
    if (!hp) return dataSku.pemberi === pemberi ? dataSku.peta[src.sku] : undefined;
    if (dataHP.pemberi !== pemberi || dataHP.rows === null) return undefined;
    if (dataHP.rows === false) return null;
    const k = (n) => String(n || "").trim().toLowerCase();
    return Number(dataHP.rows.find((r) => k(r.nama) === k(src.nama))?.stok) || 0;
  };
}

function StokPemberi({ nama, nilai, satuan }) {
  return (
    <span className={nilai > 0 ? "text-emerald-400" : "text-amber-400"}>
      stok di {nama}: {nilai === undefined ? "…" : nilai === null ? "gagal dimuat" : `${fmtQty(nilai)}${satuan ? ` ${satuan}` : ""}`}
    </span>
  );
}

// Dipakai dari Stok > Stok Menipis (akun cabang): form Minta Barang yang sudah terisi SKU-nya dan tujuan Pusat,
// tinggal isi qty. Mengirim ke tabel & alur yang sama dengan tab Permintaan Stok (Pusat: Setujui & Kirim / Tolak).
export function MintaKePusatModal({ sku, pusat, skuMaster, master, entSaya, session, onClose, onSelesai, showToast }) {
  const [saving, setSaving] = useState(false);
  const namaPusat = (master?.entitas || []).find((e) => e.kode === pusat)?.label || pusat;
  const kirim = async (pemberi, daftar, catatan) => {
    if (saving) return;
    setSaving(true);
    try {
      await sb("permintaan_stok", { method: "POST", body: JSON.stringify(bodyPermintaan({ entSaya, pemberi, daftar, catatan, session })) });
      showToast?.("Permintaan terkirim — menunggu persetujuan " + namaPusat);
      onSelesai?.();
      onClose();
    } catch (e) {
      showToast?.(e?.message || "Gagal mengirim permintaan", "err", 6000);
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormMinta
      skuMaster={skuMaster}
      master={master}
      entSaya={entSaya}
      saving={saving}
      awal={{ pemberi: pusat, pilih: [{ src: sku, jumlah: 1 }] }}
      onClose={onClose}
      onSubmit={kirim}
    />
  );
}

export default function PermintaanStok({
  rows, transfers, habisPakai = [], entSaya, namaEnt, skuMaster, master, session, bisaMinta, bisaKirim, bisaHapus = false, onHapus, proses, jalankan, muat, memuat, tabelAda, onSetujui,
}) {
  const [filter, setFilter] = useState("perlu");
  const [modal, setModal] = useState(null); // {jenis:"minta"} | {jenis:"tolak", p}

  const perluTindakan = (p) => perluTindakanPermintaan(p, entSaya, session?.role);
  const bolehValidasi = bolehValidasiPusat(session?.role, entSaya);
  const tampil = rows.filter((p) =>
    filter === "perlu"
      ? perluTindakan(p)
      : filter === "masuk"
      ? p.entitas_pemberi === entSaya
      : filter === "keluar"
      ? p.entitas_peminta === entSaya
      : true
  );

  // ---------- Peminta: buat permintaan ----------
  const minta = (pemberi, daftar, catatan) =>
    jalankan(async () => {
      await sb("permintaan_stok", { method: "POST", body: JSON.stringify(bodyPermintaan({ entSaya, pemberi, daftar, catatan, session })) });
    }, bodyPermintaan({ entSaya, pemberi, daftar, catatan, session }).perlu_pusat
      ? "Permintaan terkirim — menunggu validasi Pusat"
      : "Permintaan terkirim — menunggu persetujuan " + namaEnt(pemberi));

  // ---------- Pusat: setujui (qty boleh dikurangi, 0 = barang itu dicoret) ----------
  const validasi = (p, items) =>
    jalankan(async () => {
      const klaim = await sb(`permintaan_stok?id=eq.${p.id}&status=eq.menunggu&pusat_disetujui_at=is.null`, {
        method: "PATCH",
        body: JSON.stringify({
          items, pusat_disetujui_at: new Date().toISOString(), pusat_disetujui_oleh: session?.nama || session?.username || null,
        }),
      });
      if (!klaim?.length) throw new Error("Permintaan ini sudah dibatalkan peminta atau diproses. Muat ulang.");
    }, "Disetujui Pusat — diteruskan ke " + namaEnt(p.entitas_pemberi));

  // ---------- Peminta: batalkan (hanya selama masih menunggu) ----------
  const batalkan = (p) =>
    jalankan(async () => {
      const klaim = await sb(`permintaan_stok?id=eq.${p.id}&status=eq.menunggu`, { method: "PATCH", body: JSON.stringify({ status: "dibatalkan" }) });
      if (!klaim?.length) throw new Error("Permintaan ini sudah diproses pihak lain, tidak bisa dibatalkan. Muat ulang.");
    }, "Permintaan dibatalkan");

  // ---------- Pemberi: tolak ----------
  const tolak = (p, alasan) =>
    jalankan(async () => {
      if (!alasan.trim()) throw new Error("Isi alasan penolakan.");
      const klaim = await sb(`permintaan_stok?id=eq.${p.id}&status=eq.menunggu`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "ditolak", alasan_tolak: alasan.trim(),
          diproses_oleh_nama: session?.nama || session?.username || null, diproses_at: new Date().toISOString(),
        }),
      });
      if (!klaim?.length) throw new Error("Permintaan ini sudah dibatalkan peminta atau diproses. Muat ulang.");
    }, "Permintaan ditolak");

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {[
          ["perlu", `Perlu tindakan${rows.filter(perluTindakan).length ? ` (${rows.filter(perluTindakan).length})` : ""}`],
          ["masuk", "Diminta ke saya"],
          ["keluar", "Permintaan saya"],
          ["semua", "Semua"],
        ].map(([k, l]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`text-xs px-3 py-1.5 rounded-full border ${filter === k ? "bg-amber-500/15 border-amber-500/40 text-amber-300" : "border-slate-700 text-slate-400 hover:bg-slate-800"}`}
          >
            {l}
          </button>
        ))}
        {bisaMinta && (
          <button
            onClick={() => setModal({ jenis: "minta" })}
            className="ml-auto flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-md bg-amber-500 text-slate-900 hover:bg-amber-400"
          >
            <Plus size={14} /> Minta Barang
          </button>
        )}
      </div>

      {!tabelAda ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-sm p-4">
          Tabel permintaan_stok belum dibuat — jalankan SQL migrasi <span className="font-mono">20261111_permintaan_stok.sql</span> di Supabase dulu.
        </div>
      ) : memuat && !rows.length ? (
        <div className="text-sm text-slate-500 py-10 text-center">Memuat…</div>
      ) : tampil.length === 0 ? (
        <EmptyState label={filter === "perlu" ? "Tidak ada permintaan yang perlu Anda tanggapi." : "Belum ada permintaan stok."} />
      ) : (
        <div className="space-y-3">
          {tampil.map((p) => {
            const saya = p.entitas_peminta === entSaya;
            const st = statusPermintaan(p, transfers);
            const totalQty = (p.items || []).reduce((a, it) => a + (Number(it.qty) || 0), 0);
            return (
              <div key={p.id} className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-800">
                  <span className="font-mono text-xs text-slate-300">{p.kode}</span>
                  <Badge color={st.color}>{st.label}</Badge>
                  <span className="flex items-center gap-1.5 text-sm text-slate-200 ml-1">
                    {namaEnt(p.entitas_peminta)} <span className="text-[11px] text-slate-500">meminta dari</span> <ArrowRight size={13} className="text-slate-500" /> {namaEnt(p.entitas_pemberi)}
                  </span>
                  <span className="ml-auto text-[11px] text-slate-500">
                    {fmtWaktu(p.created_at)}
                    {p.dibuat_oleh_nama ? ` · ${p.dibuat_oleh_nama}` : ""}
                  </span>
                </div>
                <div className="px-4 py-2">
                  {(p.items || []).map((it) => (
                    <div key={it.sku} className="flex items-center justify-between py-1 text-xs">
                      <span className="text-slate-300 truncate">
                        <LabelItem it={it} />
                      </span>
                      <span className="text-slate-400 shrink-0 ml-3">
                        {it.qty_diminta > it.qty ? `(awalnya ${fmtQty(it.qty_diminta)}) ` : ""}
                        {p.status === "diproses" ? `dikirim ${fmtQty(it.qty_dikirim ?? 0)} dari diminta ${fmtQty(it.qty)} ${satuanItem(it)}` : `${fmtQty(it.qty)} ${satuanItem(it)}`}
                      </span>
                    </div>
                  ))}
                  <div className="text-[11px] text-slate-500 mt-1">
                    {(p.items || []).some(adalahHP) ? `${(p.items || []).length} barang · total qty ${fmtQty(totalQty)} diminta` : `${(p.items || []).length} SKU · ${totalQty} pcs diminta`}
                    {p.catatan ? ` · Catatan: ${p.catatan}` : ""}
                  </div>
                  {p.status === "ditolak" && p.alasan_tolak && (
                    <div className="text-[11px] text-red-300 mt-0.5">
                      Ditolak{p.diproses_oleh_nama ? ` oleh ${p.diproses_oleh_nama}` : ""}: {p.alasan_tolak}
                    </div>
                  )}
                  {p.pusat_disetujui_at && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Divalidasi Pusat{p.pusat_disetujui_oleh ? ` oleh ${p.pusat_disetujui_oleh}` : ""} {fmtWaktu(p.pusat_disetujui_at)}
                    </div>
                  )}
                  {p.status === "diproses" && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Disetujui{p.diproses_oleh_nama ? ` oleh ${p.diproses_oleh_nama}` : ""} {fmtWaktu(p.diproses_at)}
                      {p.transfer_kode ? ` · Transfer ${p.transfer_kode} (lihat tab Transfer)` : ""}
                    </div>
                  )}
                </div>
                {bisaHapus && p.status !== "menunggu" && (session?.role === "superappa" || !p.transfer_id || p.entitas_pemberi === entSaya) && (
                  <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-slate-800">
                    <button
                      disabled={proses}
                      onClick={() => onHapus?.(p)}
                      className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 disabled:opacity-40 ml-auto"
                    >
                      <Trash2 size={13} /> {p.transfer_id ? "Hapus dan kembalikan" : "Hapus riwayat"}
                    </button>
                  </div>
                )}
                {p.status === "menunggu" && (
                  <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-slate-800">
                    {menungguPusat(p) && bolehValidasi && (
                      <>
                        <button
                          disabled={proses}
                          onClick={() => setModal({ jenis: "validasi", p })}
                          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                        >
                          <Send size={13} /> Validasi & Teruskan
                        </button>
                        <button
                          disabled={proses}
                          onClick={() => setModal({ jenis: "tolak", p })}
                          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                        >
                          <XCircle size={13} /> Tolak
                        </button>
                      </>
                    )}
                    {!menungguPusat(p) && p.entitas_pemberi === entSaya && bisaKirim && (
                      <>
                        <button
                          disabled={proses}
                          onClick={() => onSetujui(p)}
                          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                        >
                          <Send size={13} /> Setujui & Kirim
                        </button>
                        <button
                          disabled={proses}
                          onClick={() => setModal({ jenis: "tolak", p })}
                          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                        >
                          <XCircle size={13} /> Tolak
                        </button>
                      </>
                    )}
                    {saya && bisaMinta && (
                      <button
                        disabled={proses}
                        onClick={() => window.confirm(`Batalkan permintaan ${p.kode}?`) && batalkan(p)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-slate-600 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                      >
                        <Ban size={13} /> Batalkan
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modal?.jenis === "minta" && (
        <FormMinta skuMaster={skuMaster} habisPakai={habisPakai} master={master} entSaya={entSaya} saving={proses} onClose={() => setModal(null)} onSubmit={(...a) => minta(...a).then((ok) => ok && setModal(null))} />
      )}
      {modal?.jenis === "validasi" && (
        <FormValidasiPusat
          p={modal.p}
          namaEnt={namaEnt}
          saving={proses}
          onClose={() => setModal(null)}
          onSubmit={(items) => validasi(modal.p, items).then((ok) => ok && setModal(null))}
        />
      )}
      {modal?.jenis === "tolak" && (
        <FormTolakPermintaan
          p={modal.p}
          namaEnt={namaEnt}
          saving={proses}
          onClose={() => setModal(null)}
          onSubmit={(p, alasan) => tolak(p, alasan).then((ok) => ok && setModal(null))}
        />
      )}
    </div>
  );
}

function FormValidasiPusat({ p, namaEnt, saving, onClose, onSubmit }) {
  const [qty, setQty] = useState(() => (p.items || []).map((it) => Number(it.qty) || 0));
  const skus = (p.items || []).filter((it) => !adalahHP(it)).map((it) => it.sku);
  const adaHP = (p.items || []).some(adalahHP);
  const stokAsal = useStokPemberi(p.entitas_pemberi, skus, adaHP);
  const stokPeminta = useStokPemberi(p.entitas_peminta, skus, adaHP);
  const ubah = (i, v) =>
    setQty((l) =>
      l.map((q, j) => {
        if (j !== i) return q;
        const it = p.items[i];
        const angka = adalahHP(it) ? bulat2(v) : Math.floor(Number(v) || 0);
        return Math.min(Math.max(angka, 0), Number(it.qty) || 0);
      })
    );
  const kirim = () =>
    onSubmit(
      p.items
        .map((it, i) => (qty[i] === Number(it.qty) ? it : { ...it, qty: qty[i], qty_diminta: Number(it.qty) }))
        .filter((it) => it.qty > 0)
    );

  return (
    <ModalShell title={`Validasi Pusat — ${p.kode}`} onClose={onClose} maxWidth="max-w-xl">
      <div className="text-xs text-slate-400 mb-3">
        {namaEnt(p.entitas_peminta)} meminta dari {namaEnt(p.entitas_pemberi)}
        {p.catatan ? ` · Catatan: ${p.catatan}` : ""}
      </div>
      <div className="rounded-lg border border-slate-700 mb-3">
        {(p.items || []).map((it, i) => (
          <div key={it.sku} className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 last:border-0">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-200 truncate">
                <LabelItem it={it} />
              </div>
              <div className="text-[11px] text-slate-500">
                <StokPemberi nama={namaEnt(p.entitas_pemberi)} nilai={stokAsal(it, adalahHP(it))} />
                {" · "}
                <StokPemberi nama={namaEnt(p.entitas_peminta)} nilai={stokPeminta(it, adalahHP(it))} />
              </div>
            </div>
            <input
              type="number" min={0} max={it.qty} step={adalahHP(it) ? "any" : 1} value={qty[i]}
              onChange={(e) => ubah(i, e.target.value)}
              className={`${inputClass} !w-20 text-center`}
            />
            <span className="text-[11px] text-slate-500 w-16 shrink-0">dari {fmtQty(it.qty)}</span>
          </div>
        ))}
      </div>
      <div className="text-[11px] text-slate-500 mb-3">Qty boleh dikurangi. Isi 0 untuk mencoret barang.</div>
      <button
        disabled={saving || !qty.some((q) => q > 0)}
        onClick={kirim}
        className="w-full text-sm font-medium py-2 rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40"
      >
        {saving ? "Menyimpan…" : "Setujui & Teruskan"}
      </button>
    </ModalShell>
  );
}

function FormMinta({ skuMaster, habisPakai = [], master, entSaya, saving, onClose, onSubmit, awal }) {
  const pilihanPemberi = (master?.entitas || []).filter(
    (e) => e.kode !== entSaya && !fiturMatiEntitas(master, e.kode).includes("stok")
  );
  const [pemberi, setPemberi] = useState(awal?.pemberi || "");
  const [catatan, setCatatan] = useState("");
  const [jenisCari, setJenisCari] = useState("sku"); // "sku" = barang dagangan | "habis_pakai"
  const [q, setQ] = useState("");
  const [pilih, setPilih] = useState(awal?.pilih || []); // [{src, jumlah, jenis?, satuan?}]
  const modeHP = jenisCari === "habis_pakai";

  // Peminta boleh memilih SKU apa pun di katalog (stok sendiri boleh 0 — justru itu alasan meminta).
  // Barang habis pakai: dari daftar barang di gudang sendiri (stok boleh 0), atau ketik nama barang baru.
  const hasil = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return [];
    const terpilih = new Set(pilih.map(kunciPilih));
    if (modeHP) {
      return habisPakai.filter((h) => !terpilih.has(`hp-${h.id}`) && String(h.nama || "").toLowerCase().includes(k)).slice(0, 8);
    }
    return skuMaster.filter((s) => !s.nonaktif && !terpilih.has(`sku-${s.id}`) && s.sku.toLowerCase().includes(k)).slice(0, 8);
  }, [q, skuMaster, habisPakai, pilih, modeHP]);

  // Tawarkan "barang baru" kalau nama yang diketik belum ada di daftar habis pakai gudang ini.
  const namaBaru = q.trim();
  const bisaBuatBaru =
    modeHP &&
    namaBaru.length > 0 &&
    !habisPakai.some((h) => String(h.nama || "").trim().toLowerCase() === namaBaru.toLowerCase()) &&
    !pilih.some((p) => p.jenis === "habis_pakai" && String(p.src.nama).trim().toLowerCase() === namaBaru.toLowerCase());

  const namaPemberi = (master?.entitas || []).find((e) => e.kode === pemberi)?.label || pemberi;
  const stokPemberi = useStokPemberi(
    pemberi,
    [...(modeHP ? [] : hasil), ...pilih.filter((p) => p.jenis !== "habis_pakai").map((p) => p.src)].map((s) => s.sku),
    modeHP || pilih.some((p) => p.jenis === "habis_pakai")
  );

  const ubahJumlah = (kunci, v) =>
    setPilih((l) =>
      l.map((p) => {
        if (kunciPilih(p) !== kunci) return p;
        const angka = p.jenis === "habis_pakai" ? bulat2(v) : Math.floor(Number(v) || 0);
        return { ...p, jumlah: Math.min(Math.max(angka, 0), 99999) };
      })
    );
  const ubahSatuan = (kunci, v) => setPilih((l) => l.map((p) => (kunciPilih(p) === kunci ? { ...p, satuan: v } : p)));

  const valid = pemberi && pilih.length > 0 && pilih.every((p) => p.jumlah > 0 && (p.jenis !== "habis_pakai" || String(p.satuan || "").trim()));

  return (
    <ModalShell title="Minta Barang dari Entitas Lain" onClose={onClose} maxWidth="max-w-xl">
      <Field label="Minta ke">
        <select value={pemberi} onChange={(e) => setPemberi(e.target.value)} className={inputClass}>
          <option value="">Pilih perusahaan yang dimintai…</option>
          {pilihanPemberi.map((e) => (
            <option key={e.kode} value={e.kode}>
              {e.label || e.kode}
            </option>
          ))}
        </select>
      </Field>

      <div className="flex gap-1 mb-2 bg-slate-900 border border-slate-800 rounded-lg p-1">
        {[
          ["sku", "Barang Dagangan (SKU)"],
          ["habis_pakai", "Barang Habis Pakai"],
        ].map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setJenisCari(k);
              setQ("");
            }}
            className={`flex-1 text-xs font-medium py-1.5 rounded-md transition ${jenisCari === k ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"}`}
          >
            {l}
          </button>
        ))}
      </div>

      <Field label={modeHP ? "Cari barang habis pakai yang dibutuhkan" : "Cari SKU yang dibutuhkan"}>
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={modeHP ? "Ketik nama barang, mis. lakban…" : "Ketik kode SKU…"}
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
      </Field>
      {(hasil.length > 0 || bisaBuatBaru) && (
        <div className="rounded-lg border border-slate-700 mb-3 overflow-hidden">
          {hasil.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setPilih((l) => [...l, modeHP ? { src: s, jumlah: 1, jenis: "habis_pakai", satuan: s.satuan || "pcs" } : { src: s, jumlah: 1 }]);
                setQ("");
              }}
              className="w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-800 border-b border-slate-800 last:border-0"
            >
              <span className={`text-slate-200 truncate ${modeHP ? "" : "font-mono"}`}>{modeHP ? s.nama : s.sku}</span>
              <span className="text-slate-500 shrink-0 ml-3 text-right">
                stok saya {modeHP ? `${fmtQty(s.stok)} ${s.satuan || "pcs"}` : Number(s.stok) || 0}
                {pemberi && (
                  <span className="block">
                    <StokPemberi nama={namaPemberi} nilai={stokPemberi(s, modeHP)} satuan={modeHP ? s.satuan || "pcs" : ""} />
                  </span>
                )}
              </span>
            </button>
          ))}
          {bisaBuatBaru && (
            <button
              type="button"
              onClick={() => {
                setPilih((l) => [
                  ...l,
                  { src: { id: `baru-${namaBaru.toLowerCase()}`, nama: namaBaru, satuan: "pcs", stok: 0, baru: true }, jumlah: 1, jenis: "habis_pakai", satuan: "pcs" },
                ]);
                setQ("");
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-sky-300 hover:bg-slate-800"
            >
              <Plus size={13} /> Tambah barang baru: “{namaBaru}”
            </button>
          )}
        </div>
      )}

      {pilih.length > 0 && (
        <div className="rounded-lg border border-slate-700 mb-3">
          {pilih.map((p) => {
            const hp = p.jenis === "habis_pakai";
            return (
              <div key={kunciPilih(p)} className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-slate-200 truncate">
                    {hp ? (
                      <>
                        {p.src.nama}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 ml-1.5">Habis pakai</span>
                        {p.src.baru && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 ml-1">Baru</span>}
                      </>
                    ) : (
                      <span className="font-mono">{p.src.sku}</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    stok saya sekarang {fmtQty(p.src.stok)} {hp ? p.satuan || "pcs" : ""}
                    {pemberi && (
                      <>
                        {" · "}
                        <StokPemberi nama={namaPemberi} nilai={stokPemberi(p.src, hp)} satuan={hp ? p.satuan || "pcs" : ""} />
                      </>
                    )}
                  </div>
                </div>
                <input
                  type="number" min={hp ? 0.01 : 1} step={hp ? "any" : 1} value={p.jumlah || ""}
                  onChange={(e) => ubahJumlah(kunciPilih(p), e.target.value)}
                  className={`${inputClass} !w-20 text-center`}
                />
                {hp &&
                  (p.src.baru ? (
                    <input
                      value={p.satuan || ""}
                      onChange={(e) => ubahSatuan(kunciPilih(p), e.target.value)}
                      placeholder="satuan"
                      className={`${inputClass} !w-20 text-center`}
                    />
                  ) : (
                    <span className="text-[11px] text-slate-500 w-12 shrink-0 truncate">{p.satuan || "pcs"}</span>
                  ))}
                <button onClick={() => setPilih((l) => l.filter((x) => kunciPilih(x) !== kunciPilih(p)))} className="p-1.5 text-slate-500 hover:text-red-400">
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Field label="Catatan (opsional)">
        <input value={catatan} onChange={(e) => setCatatan(e.target.value)} className={inputClass} placeholder="mis. untuk stok toko minggu depan" />
      </Field>

      <div className="text-[11px] text-slate-500 mb-3">
        Permintaan ini belum menggerakkan stok. Pihak yang dimintai bisa menyetujui (qty boleh dikurangi) lalu mengirim barang, atau menolak.
        Barang habis pakai dicocokkan lewat nama barang.
      </div>
      <button
        disabled={!valid || saving}
        onClick={() =>
          onSubmit(
            pemberi,
            pilih.map((p) =>
              p.jenis === "habis_pakai"
                ? { jenis: "habis_pakai", nama: p.src.nama, satuan: String(p.satuan || "pcs").trim(), jumlah: p.jumlah }
                : { sku: p.src.sku, jumlah: p.jumlah }
            ),
            catatan.trim()
          )
        }
        className="w-full flex items-center justify-center gap-2 text-sm font-medium py-2.5 rounded-lg bg-amber-500 text-slate-900 hover:bg-amber-400 disabled:opacity-40"
      >
        <HandHelping size={15} /> {saving ? "Memproses…" : "Kirim Permintaan"}
      </button>
    </ModalShell>
  );
}

function FormTolakPermintaan({ p, namaEnt, saving, onClose, onSubmit }) {
  const [alasan, setAlasan] = useState("");
  return (
    <ModalShell title={`Tolak ${p.kode}`} onClose={onClose}>
      <Field label="Alasan penolakan">
        <input value={alasan} onChange={(e) => setAlasan(e.target.value)} className={inputClass} placeholder="mis. stok sedang kosong / belum bisa dikirim minggu ini" />
      </Field>
      <div className="text-[11px] text-slate-500 mb-3">{namaEnt(p.entitas_peminta)} akan melihat alasan ini di daftar permintaannya.</div>
      <button
        disabled={saving || !alasan.trim()}
        onClick={() => onSubmit(p, alasan)}
        className="w-full text-sm font-medium py-2.5 rounded-lg bg-red-500 text-white hover:bg-red-400 disabled:opacity-40"
      >
        {saving ? "Memproses…" : "Tolak Permintaan"}
      </button>
    </ModalShell>
  );
}

import { useEffect, useState } from "react";
import { entitasBacaSaatIni } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";

// Keuangan > Pengaturan: ke rekening mana uang pesanan web (yang ditandai Lunas) dicatat.
// Pencatatannya sendiri dikerjakan database (keuangan_web.sql).
const KOSONG = { rekening_transfer: "", rekening_qris: "", kategori: "" };
const KOLOM = "w-64 max-w-full rounded-lg border border-slate-700 bg-slate-950 text-slate-200 px-2 py-1.5 text-sm";

export default function PengaturanUangWeb({ master, entitasKode, showToast }) {
  const ent = entitasKode || entitasBacaSaatIni();
  const [isi, setIsi] = useState(null);
  const [galat, setGalat] = useState("");
  const [proses, setProses] = useState(false);

  useEffect(() => {
    setIsi(null); setGalat("");
    if (!ent) return;
    panggil(`web_keuangan?entitas=eq.${encodeURIComponent(ent)}&select=*`)
      .then(([r]) => setIsi({ ...KOSONG, ...r }))
      .catch((e) => setGalat(e.message));
  }, [ent]);

  const simpan = async () => {
    setProses(true);
    try {
      const hasil = await panggil("web_keuangan?on_conflict=entitas", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ entitas: ent, rekening_transfer: isi.rekening_transfer, rekening_qris: isi.rekening_qris || null, kategori: isi.kategori }),
      });
      if (!hasil?.length) throw new Error("Tidak punya akses menyimpan.");
      showToast?.("Pengaturan uang web disimpan.");
    } catch (e) { showToast?.(e.message, "err"); } finally { setProses(false); }
  };

  const pilih = (label, desc, k, daftar, kosong) => (
    <label className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0">
        <span className="block text-sm text-slate-200">{label}</span>
        <span className="block text-[11px] text-slate-500">{desc}</span>
      </span>
      <select value={isi[k] || ""} onChange={(e) => setIsi({ ...isi, [k]: e.target.value })} className={KOLOM}>
        <option value="">{kosong}</option>
        {(daftar || []).map((r) => <option key={r.kode} value={r.kode}>{r.label}</option>)}
      </select>
    </label>
  );

  if (!ent) return null;
  // Dipasang di dalam kartu Penggunaan Rekening, jadi tidak punya kartu sendiri.
  return (
    <div className="px-4 py-3 space-y-3 border-t border-slate-800">
      {galat && <p className="text-xs text-red-400">{galat}</p>}
      {!galat && !isi && <p className="text-xs text-slate-400">Memuat pengaturan uang web…</p>}
      {isi && (
        <>
          {pilih("Pesanan web: transfer bank", "Uang pesanan web yang ditandai Lunas", "rekening_transfer", master.rekening, "Pilih rekening")}
          {pilih("Pesanan web: QRIS", "Pembayaran web lewat QRIS", "rekening_qris", master.rekening, "Sama dengan transfer")}
          {pilih("Pesanan web: kategori", "Kategori pemasukannya", "kategori", master.kategori_masuk, "Pilih kategori")}
          <div className="flex justify-end">
            <button type="button" onClick={simpan} disabled={proses || !isi.rekening_transfer || !isi.kategori} className="rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold px-4 py-2 disabled:opacity-50">{proses ? "Menyimpan…" : "Simpan pengaturan web"}</button>
          </div>
        </>
      )}
    </div>
  );
}

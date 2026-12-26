import { useEffect, useState } from "react";
import { entitasBacaSaatIni } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";

// Keuangan > Pengaturan: ke rekening mana uang pesanan web (yang ditandai Lunas) dicatat.
// Pencatatannya sendiri dikerjakan database (keuangan_web.sql).
const KOSONG = { rekening_transfer: "", rekening_qris: "", kategori: "" };
const KOLOM = "w-full rounded-lg border border-slate-700 bg-slate-950 text-slate-200 px-2 py-1.5 text-sm";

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

  const pilih = (label, k, daftar, kosong) => (
    <label className="block text-xs text-slate-400">{label}
      <select value={isi[k] || ""} onChange={(e) => setIsi({ ...isi, [k]: e.target.value })} className={KOLOM}>
        <option value="">{kosong}</option>
        {(daftar || []).map((r) => <option key={r.kode} value={r.kode}>{r.label}</option>)}
      </select>
    </label>
  );

  if (!ent) return null;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 mb-4 space-y-3 max-w-md">
      <p className="text-sm font-semibold text-slate-200">Uang dari Web ({ent})</p>
      {galat && <p className="text-xs text-red-400">{galat}</p>}
      {!galat && !isi && <p className="text-xs text-slate-400">Memuat…</p>}
      {isi && (
        <>
          {pilih("Rekening untuk transfer bank", "rekening_transfer", master.rekening, "Pilih rekening")}
          {pilih("Rekening untuk QRIS", "rekening_qris", master.rekening, "Sama dengan transfer")}
          {pilih("Kategori pemasukan", "kategori", master.kategori_masuk, "Pilih kategori")}
          <button type="button" onClick={simpan} disabled={proses || !isi.rekening_transfer || !isi.kategori} className="rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold px-4 py-2 disabled:opacity-50">{proses ? "Menyimpan…" : "Simpan"}</button>
        </>
      )}
    </div>
  );
}

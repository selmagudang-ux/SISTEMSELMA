import { useEffect, useState } from "react";
import { entitasBacaSaatIni } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";

// Keuangan > Pengaturan: ke rekening mana uang pesanan web (yang ditandai Lunas) dicatat.
// Pencatatannya sendiri dikerjakan database (keuangan_web.sql).
const KOSONG = { rekening_transfer: "", rekening_qris: "", kategori: "" };

export default function PengaturanUangWeb({ master, entitasKode, showToast, kelasPilihan }) {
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

  // Tersimpan otomatis seperti baris lain; database mewajibkan rekening transfer + kategori.
  const simpan = async (k, v) => {
    const baru = { ...isi, [k]: v };
    setIsi(baru);
    if (!baru.rekening_transfer || !baru.kategori) return;
    setProses(true);
    try {
      const hasil = await panggil("web_keuangan?on_conflict=entitas", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ entitas: ent, rekening_transfer: baru.rekening_transfer, rekening_qris: baru.rekening_qris || null, kategori: baru.kategori }),
      });
      if (!hasil?.length) throw new Error("Tidak punya akses menyimpan.");
      showToast?.("Pengaturan uang web disimpan.");
    } catch (e) { setIsi(isi); showToast?.(e.message, "err"); } finally { setProses(false); }
  };

  if (!ent) return null;
  if (galat || !isi) return <div className={`px-4 py-3 text-xs ${galat ? "text-red-400" : "text-slate-400"}`}>{galat || "Memuat pengaturan uang web…"}</div>;

  const belum = !isi.rekening_transfer || !isi.kategori;
  // Baris-baris ini jadi saudara baris Penggunaan Rekening, jadi warnanya ikut berselang-seling.
  const baris = (label, desc, k, daftar, kosong, pakaiKode) => (
    <div className="px-4 py-3 odd:bg-slate-900 even:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm text-slate-200">{label}</div>
          <div className="text-[11px] text-slate-500">{desc}</div>
        </div>
        <select value={isi[k] || ""} disabled={proses} onChange={(e) => simpan(k, e.target.value)} className={`${kelasPilihan} w-64 max-w-full disabled:opacity-50`}>
          <option value="">{kosong}</option>
          {(daftar || []).map((r) => <option key={r.kode} value={r.kode}>{pakaiKode ? `${r.label} (${r.kode})` : r.label}</option>)}
        </select>
      </div>
      {belum && k !== "rekening_qris" && !isi[k] && <div className="text-[11px] text-amber-400 mt-1.5">Belum tersimpan: rekening transfer dan kategori wajib dipilih.</div>}
    </div>
  );

  return (
    <>
      {baris("Pesanan web: transfer bank", "Uang pesanan web yang ditandai Lunas", "rekening_transfer", master.rekening, "Pilih rekening", true)}
      {baris("Pesanan web: QRIS", "Pembayaran web lewat QRIS", "rekening_qris", master.rekening, "Sama dengan transfer", true)}
      {baris("Pesanan web: kategori", "Kategori pemasukan pesanan web", "kategori", master.kategori_masuk, "Pilih kategori")}
    </>
  );
}

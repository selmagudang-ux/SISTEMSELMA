import { useEffect, useState } from "react";
import { entitasBacaSaatIni } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";
import { gambarKecil } from "../lib/gambarKecil";

const KOLOM = "w-full rounded-lg border border-slate-500 bg-transparent px-2 py-1.5";

// Cara bayar yang tampil ke pembeli di web jualan: rekening + gambar QRIS statis.
export default function PengaturanPesananWeb({ showToast }) {
  const entAktif = entitasBacaSaatIni() || "OPS";
  const [atur, setAtur] = useState(null);
  const [galat, setGalat] = useState("");

  useEffect(() => {
    panggil(`toko_pembayaran?entitas=eq.${encodeURIComponent(entAktif)}&select=*`)
      .then(([tp]) => setAtur({ wa: tp?.wa || "", rekening: (tp?.rekening || []).map((x) => `${x.bank} | ${x.nomor} | ${x.nama}`).join("\n"), qris: tp?.qris || null }))
      .catch((e) => setGalat(e.message));
  }, [entAktif]);

  const simpan = async () => {
    const rekening = atur.rekening.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((x) => x[0] && x[1]).map(([bank, nomor, nama]) => ({ bank, nomor, nama: nama || "" }));
    try {
      await panggil("toko_pembayaran?on_conflict=entitas", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify({ entitas: entAktif, rekening, qris: atur.qris, wa: atur.wa.replace(/[^\d+]/g, "") || null }) });
      showToast?.("Pengaturan pembayaran disimpan.");
    } catch (e) { showToast?.(e.message, "err"); }
  };
  const pilihQris = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    try { setAtur((a) => ({ ...a, qris: null })); const g = await gambarKecil(f, { sisi: 900, maksChar: 300000 }); setAtur((a) => ({ ...a, qris: g })); } catch (er) { showToast?.(er.message, "err"); }
  };

  if (galat) return <p className="text-sm text-red-500">{galat}</p>;
  if (!atur) return <p className="text-sm">Memuat…</p>;
  return (
    <div className="max-w-xl space-y-4 text-sm">
      <h2 className="text-lg font-bold">Pengaturan pembayaran</h2>
      <p>Ditampilkan ke pembeli di web jualan <b>{entAktif}</b> setelah memesan.</p>
      <label className="block">Nomor WhatsApp toko (kosongkan untuk memakai nomor telepon perusahaan)
        <input inputMode="tel" value={atur.wa} onChange={(e) => setAtur({ ...atur, wa: e.target.value })} className={KOLOM} placeholder="08123456789" />
      </label>
      <label className="block">Rekening (satu per baris: Bank | Nomor | Atas nama)
        <textarea rows={4} value={atur.rekening} onChange={(e) => setAtur({ ...atur, rekening: e.target.value })} className={KOLOM} placeholder="BCA | 1234567890 | Nama Pemilik" />
      </label>
      <div>
        <div>Gambar QRIS</div>
        {atur.qris && <img src={atur.qris} alt="QRIS" className="w-48 my-2 bg-white" />}
        <input type="file" accept="image/*" onChange={pilihQris} />
      </div>
      <button onClick={simpan} className="rounded-lg bg-blue-600 text-white px-4 py-2">Simpan</button>
    </div>
  );
}

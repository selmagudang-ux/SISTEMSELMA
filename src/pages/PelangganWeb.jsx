import { useCallback, useEffect, useState } from "react";
import { entitasBacaSaatIni } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";

const fmtRp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");

// Akun pembeli toko web (terpisah dari Data Pelanggan grosir/reseller).
export default function PelangganWeb() {
  const [daftar, setDaftar] = useState(null);
  const [cari, setCari] = useState("");
  const [galat, setGalat] = useState("");
  const ent = entitasBacaSaatIni();

  const muat = useCallback(() => {
    setGalat("");
    panggil("rpc/web_daftar_pelanggan", { method: "POST", body: JSON.stringify({ p_entitas: ent || null }) })
      .then(setDaftar)
      .catch((e) => setGalat(e.message));
  }, [ent]);
  useEffect(() => { muat(); }, [muat]);

  const q = cari.trim().toLowerCase();
  const tampil = (daftar || []).filter((p) => !q || p.nama.toLowerCase().includes(q) || p.wa.includes(q.replace(/^0/, "62")));

  return (
    <div className="max-w-2xl text-sm">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h1 className="text-lg font-bold">Pelanggan Web {daftar && <span className="text-slate-400 font-normal">({daftar.length})</span>}</h1>
        <button type="button" className="underline" onClick={muat}>Muat ulang</button>
      </div>
      <input className="w-full rounded-lg border border-slate-500 bg-transparent px-3 py-2 mb-3" value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari nama atau nomor WA" />
      {galat && <p className="text-red-400">{galat}</p>}
      {!galat && !daftar && <p>Memuat…</p>}
      {daftar && tampil.length === 0 && <p className="text-slate-400">Tidak ada pelanggan.</p>}
      {tampil.map((p) => (
        <div key={p.entitas + p.wa} className="border border-slate-700 rounded-lg p-3 mb-2">
          <div className="flex justify-between gap-3">
            <div>
              <p className="font-semibold">{p.nama} <span className="text-slate-400 font-normal">· {p.entitas}</span></p>
              <p className="text-slate-400">0{p.wa.slice(2)} · daftar {new Date(p.dibuat).toLocaleDateString("id-ID")}</p>
              <p>{p.pesanan} pesanan · {fmtRp(p.belanja)}</p>
            </div>
            <a className="self-start rounded-lg border border-slate-500 px-3 py-1.5 whitespace-nowrap" target="_blank" rel="noreferrer" href={`https://wa.me/${p.wa}`}>Chat WA</a>
          </div>
          {p.alamat.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer">Alamat ({p.alamat.length})</summary>
              {p.alamat.map((a, i) => (
                <p key={i} className="mt-1 text-slate-400"><b>{a.label}</b>{a.nama ? ` · ${a.nama} (${a.wa})` : ""}: {a.alamat}</p>
              ))}
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

import { useState } from "react";
import { Loader2, AlertTriangle } from "lucide-react";
import { ModalShell, inputClass } from "./ui";
import { panggil } from "../lib/pesananWebApi";
import { getSession } from "../lib/auth";

// Gabungkan SKU yang salah dibuat ke SKU yang benar. Pekerjaannya dilakukan fungsi database gabung_sku
// (gabung-sku.sql) dalam satu transaksi: gagal di tengah = tidak ada yang berubah.
const gabung = (salah, benar, jalankan) => {
  if (!getSession()?.jwtUser) throw new Error("Keluar lalu login lagi untuk menggabungkan SKU.");
  return panggil("rpc/gabung_sku", { method: "POST", body: JSON.stringify({ p_salah: salah, p_benar: benar, p_jalankan: jalankan }) });
};

export default function GabungSkuModal({ item, skuMaster, saving, onClose, onConfirm }) {
  const [benar, setBenar] = useState("");
  const [cek, setCek] = useState(null);
  const [galat, setGalat] = useState("");
  const [memuat, setMemuat] = useState(false);
  const tujuan = benar.trim();

  const periksa = async () => {
    setMemuat(true);
    setGalat("");
    try {
      setCek(await gabung(item.sku, tujuan, false));
    } catch (e) {
      setGalat(e.message || "Gagal memeriksa.");
    } finally {
      setMemuat(false);
    }
  };

  const { stok_dipindah: stok = {}, sku_baru: skuBaru, ...catatan } = cek || {};

  return (
    <ModalShell title="Gabungkan SKU" onClose={saving ? () => {} : onClose}>
      <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
        <div className="text-[11px] text-slate-500">SKU yang salah (akan dinonaktifkan)</div>
        <div className="font-mono text-sm text-amber-400 break-all">{item.sku}</div>
      </div>
      <label className="block text-xs text-slate-400 mb-1">SKU yang benar (tujuan)</label>
      <input
        list="daftar-sku-gabung"
        value={benar}
        onChange={(e) => { setBenar(e.target.value); setCek(null); setGalat(""); }}
        className={`${inputClass} font-mono mb-3`}
        autoFocus
      />
      <datalist id="daftar-sku-gabung">
        {(skuMaster || []).filter((s) => s.sku !== item.sku && !s.nonaktif && !s.komponen).map((s) => <option key={s.sku} value={s.sku} />)}
      </datalist>
      {galat && <div className="text-xs text-red-300 mb-3">{galat}</div>}
      {cek && (
        <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs px-3 py-2 rounded-lg mb-3">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <div>
            <div>Stok dipindahkan: {Object.entries(stok).map(([pt, n]) => `${pt} ${n}`).join(", ") || "tidak ada"}.</div>
            <div>Catatan dipindahkan: {Object.entries(catatan).map(([k, n]) => `${k.split(".")[0]} ${n}`).join(", ") || "tidak ada"}.</div>
            {skuBaru && <div className="font-semibold">SKU {tujuan} BELUM ADA, akan dibuat baru. Periksa ejaannya.</div>}
            <div>{skuBaru ? "Nama, harga, dan HPP disalin dari SKU lama." : "Harga/HPP memakai milik SKU tujuan."} Penggabungan tidak bisa dibatalkan dari sistem.</div>
          </div>
        </div>
      )}
      <button
        disabled={saving || memuat || !tujuan || tujuan === item.sku}
        onClick={() => (cek ? onConfirm(tujuan) : periksa())}
        className="w-full flex items-center justify-center gap-2 text-sm font-semibold py-2.5 rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
      >
        {(saving || memuat) && <Loader2 size={15} className="animate-spin" />}
        {cek ? "Gabungkan sekarang" : "Cek dulu"}
      </button>
    </ModalShell>
  );
}

export const jalankanGabungSku = (salah, benar) => gabung(salah, benar, true);

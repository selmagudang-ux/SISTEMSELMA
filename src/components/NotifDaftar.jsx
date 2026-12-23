import { useEffect, useRef, useState } from "react";
import { rippleEffect, iconBtnClass } from "./ui";

const PER_HALAMAN = 50;

// Ikon notifikasi di header: diklik membuka DAFTAR di tempat (tidak pindah menu).
// baris = [{ id, judul, ket, kanan }]
export default function NotifDaftar({ ikon: Ikon, jumlah, judul, baris, onBukaHalaman }) {
  const [buka, setBuka] = useState(false);
  const [cari, setCari] = useState("");
  const [batas, setBatas] = useState(PER_HALAMAN);
  const ref = useRef(null);

  useEffect(() => {
    if (!buka) return undefined;
    const luar = (e) => { if (!ref.current?.contains(e.target)) setBuka(false); };
    const esc = (e) => { if (e.key === "Escape") setBuka(false); };
    document.addEventListener("pointerdown", luar);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", luar);
      document.removeEventListener("keydown", esc);
    };
  }, [buka]);

  const kata = cari.trim().toLowerCase();
  const hasil = !buka ? [] : kata ? baris().filter((b) => `${b.judul} ${b.ket} ${b.kanan}`.toLowerCase().includes(kata)) : baris();

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => { setBuka((v) => !v); setCari(""); setBatas(PER_HALAMAN); }}
        onMouseDown={rippleEffect}
        className={`relative ${iconBtnClass}`}
        title={jumlah > 0 ? `${jumlah} ${judul.toLowerCase()}` : judul}
        aria-expanded={buka}
      >
        <Ikon size={17} />
        {jumlah > 0 && (
          <span className="absolute top-1 right-1 text-[10px] font-bold bg-md-error text-md-on-error rounded-full min-w-[16px] h-[16px] flex items-center justify-center px-1 leading-none">
            {jumlah}
          </span>
        )}
      </button>

      {buka && (
        <div className="fixed left-2 right-2 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:w-96 z-50 rounded-md-md border border-slate-700 bg-md-surface text-md-on-surface shadow-2xl">
          <div className="p-3 border-b border-slate-800">
            <div className="text-sm font-semibold mb-2">{judul} ({jumlah})</div>
            <input
              value={cari}
              onChange={(e) => { setCari(e.target.value); setBatas(PER_HALAMAN); }}
              placeholder="Cari SKU / keterangan…"
              className="w-full rounded-md border border-slate-700 bg-transparent px-3 py-1.5 text-sm outline-none"
            />
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {hasil.slice(0, batas).map((b) => (
              <div key={b.id} className="flex items-start justify-between gap-3 px-3 py-2 border-b border-slate-800">
                <div className="min-w-0">
                  <div className="text-xs font-mono break-all">{b.judul}</div>
                  <div className="text-[11px] text-md-on-surface-variant">{b.ket}</div>
                </div>
                <div className="text-xs whitespace-nowrap text-md-on-surface-variant">{b.kanan}</div>
              </div>
            ))}
            {hasil.length === 0 && <div className="px-3 py-6 text-center text-xs text-md-on-surface-variant">Tidak ada data.</div>}
            {hasil.length > batas && (
              <button onClick={() => setBatas((n) => n + PER_HALAMAN)} className="w-full py-2 text-xs font-medium text-md-primary">
                Tampilkan lebih banyak ({hasil.length - batas} lagi)
              </button>
            )}
          </div>
          <button onClick={() => { setBuka(false); onBukaHalaman(); }} className="w-full py-2 text-xs underline border-t border-slate-800">
            Buka halaman
          </button>
        </div>
      )}
    </div>
  );
}

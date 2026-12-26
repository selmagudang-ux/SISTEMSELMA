import { useState } from "react";
import { X } from "lucide-react";

const KOLOM = "mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-base";
const UTAMA = "w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3 disabled:opacity-50";

export default function AkunToko({ panggil, entitas, akun, alamat, onAlamat, onPesanan, onKeluar, onTutup }) {
  const [pin, setPin] = useState({ lama: "", baru: "" });
  const [pesan, setPesan] = useState("");
  const [proses, setProses] = useState(false);

  const ganti = async (e) => {
    e.preventDefault();
    setProses(true);
    try {
      const r = await panggil("web_ganti_pin", { p_entitas: entitas, p_wa: akun.wa, p_pin_lama: pin.lama, p_pin_baru: pin.baru });
      setPesan(r.galat || "PIN berhasil diganti.");
      if (r.ok) setPin({ lama: "", baru: "" });
    } catch {
      setPesan("Gagal terhubung. Coba lagi.");
    }
    setProses(false);
  };

  const isianPin = (k, label) => (
    <label className="block text-sm mb-2">
      {label}
      <input type="password" inputMode="numeric" required className={KOLOM} value={pin[k]}
        onChange={(e) => { setPin((x) => ({ ...x, [k]: e.target.value.replace(/\D/g, "").slice(0, 6) })); setPesan(""); }} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center">
      <div className="w-full sm:max-w-sm max-h-[90vh] overflow-y-auto bg-white text-stone-900 rounded-t-2xl sm:rounded-2xl p-5">
        <div className="flex justify-between items-center mb-3">
          <p className="text-lg font-bold">Akun Saya</p>
          <button type="button" onClick={onTutup} aria-label="Tutup"><X size={20} /></button>
        </div>
        <p className="font-semibold">{akun.nama}</p>
        <p className="text-sm text-stone-500 mb-4">{akun.wa}</p>
        <label className="block text-sm mb-4">
          Alamat tersimpan di HP ini
          <textarea rows={2} className={KOLOM} value={alamat} onChange={(e) => onAlamat(e.target.value)} />
        </label>
        <button type="button" onClick={onPesanan} className={UTAMA}>Riwayat pesanan</button>
        <details className="my-4">
          <summary className="cursor-pointer text-sm font-semibold">Ganti PIN</summary>
          <form onSubmit={ganti} className="mt-3">
            {isianPin("lama", "PIN lama")}
            {isianPin("baru", "PIN baru (6 angka)")}
            {pesan && <p className="text-sm mb-2">{pesan}</p>}
            <button disabled={proses} className={UTAMA}>{proses ? "Menyimpan…" : "Simpan PIN"}</button>
          </form>
        </details>
        <button type="button" onClick={onKeluar} className="w-full text-sm text-red-600 font-semibold">Keluar</button>
      </div>
    </div>
  );
}

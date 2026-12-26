import { useState } from "react";
import { X, Package, Lock, LogOut, ChevronRight } from "lucide-react";
import AlamatToko from "./AlamatToko";

const KOLOM = "mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-base";

export default function AkunToko({ panggil, entitas, akun, onPesanan, onKeluar, onTutup }) {
  const [bukaPin, setBukaPin] = useState(false);
  const [pin, setPin] = useState({ lama: "", baru: "" });
  const [pesan, setPesan] = useState("");
  const [proses, setProses] = useState(false);

  const ganti = async (e) => {
    e.preventDefault();
    setProses(true);
    try {
      const r = await panggil("web_ganti_pin", { p_entitas: entitas, p_wa: akun.wa, p_pin_lama: pin.lama, p_pin_baru: pin.baru });
      if (r.ok) { window.alert("PIN berhasil diganti. Silakan masuk lagi."); onKeluar(); return; }
      setPesan(r.galat);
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

  const menu = (Ikon, teks, onClick, merah = false) => (
    <button type="button" onClick={onClick} className={`w-full flex items-center gap-3 px-4 py-3.5 text-sm font-semibold ${merah ? "text-red-600" : ""}`}>
      <Ikon size={18} className={merah ? "" : "text-[color:var(--toko,#004aad)]"} />
      <span className="flex-1 text-left">{teks}</span>
      <ChevronRight size={16} className="text-stone-400" />
    </button>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center">
      <div className="w-full sm:max-w-sm max-h-[90vh] overflow-y-auto bg-stone-100 text-stone-900 rounded-t-3xl sm:rounded-3xl">
        <div className="bg-[color:var(--toko,#004aad)] text-white p-5 flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-white text-[color:var(--toko,#004aad)] text-2xl font-bold flex items-center justify-center shrink-0">
            {akun.nama.trim().charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-lg font-bold truncate">{akun.nama}</p>
            <p className="text-sm opacity-80">{akun.wa}</p>
          </div>
          <button type="button" onClick={onTutup} aria-label="Tutup" className="self-start"><X size={22} /></button>
        </div>

        <div className="p-4 space-y-3">
          <div className="bg-white rounded-2xl p-4">
            <p className="font-bold mb-3">Alamat saya</p>
            <AlamatToko panggil={panggil} token={akun.token} isian={{ nama: akun.nama, wa: akun.wa, alamat: "" }} kelola />
          </div>

          <div className="bg-white rounded-2xl divide-y divide-stone-100">
            {menu(Package, "Riwayat pesanan", onPesanan)}
            {menu(Lock, "Ganti PIN", () => setBukaPin((v) => !v))}
            {bukaPin && (
              <form onSubmit={ganti} className="px-4 py-3">
                {isianPin("lama", "PIN lama")}
                {isianPin("baru", "PIN baru (6 angka)")}
                {pesan && <p className="text-sm text-red-600 mb-2">{pesan}</p>}
                <button disabled={proses} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3 disabled:opacity-50">
                  {proses ? "Menyimpan…" : "Simpan PIN"}
                </button>
              </form>
            )}
            {menu(LogOut, "Keluar", onKeluar, true)}
          </div>
        </div>
      </div>
    </div>
  );
}

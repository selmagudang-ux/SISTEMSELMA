import { useState } from "react";
import { X } from "lucide-react";

// Masuk / daftar pelanggan web (nomor WA + PIN 6 angka). Muncul hanya saat mau memesan atau membayar.
export default function LoginToko({ panggil, entitas, awal, waToko, onMasuk, onTutup }) {
  const [daftar, setDaftar] = useState(false);
  const [f, setF] = useState({ nama: awal?.nama || "", wa: awal?.wa || "", pin: "" });
  const [galat, setGalat] = useState("");
  const [proses, setProses] = useState(false);

  const kirim = async (e) => {
    e.preventDefault();
    setProses(true);
    setGalat("");
    try {
      const r = await panggil("web_akun_masuk", { p_entitas: entitas, p_wa: f.wa, p_pin: f.pin, p_nama: daftar ? f.nama : null });
      if (r.galat) setGalat(r.galat);
      else onMasuk(r);
    } catch {
      setGalat("Gagal terhubung. Coba lagi.");
    }
    setProses(false);
  };

  const isian = (k, label, props) => (
    <label className="block text-sm mb-3">
      {label}
      <input className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-base" value={f[k]} required
        onChange={(e) => setF((x) => ({ ...x, [k]: k === "pin" ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value }))} {...props} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center">
      <form onSubmit={kirim} className="w-full sm:max-w-sm bg-white text-stone-900 rounded-t-2xl sm:rounded-2xl p-5">
        <div className="flex justify-between items-center mb-1">
          <p className="text-lg font-bold">{daftar ? "Daftar" : "Masuk"}</p>
          <button type="button" onClick={onTutup} aria-label="Tutup"><X size={20} /></button>
        </div>
        <p className="text-sm text-stone-500 mb-4">Untuk memesan dan membayar. Keranjang kamu tetap tersimpan.</p>
        {daftar && isian("nama", "Nama", { autoComplete: "name" })}
        {isian("wa", "Nomor WhatsApp", { type: "tel", autoComplete: "tel" })}
        {isian("pin", daftar ? "Buat PIN (6 angka)" : "PIN", { type: "password", inputMode: "numeric", autoComplete: daftar ? "new-password" : "current-password" })}
        {!daftar && waToko && (
          <a className="block text-sm text-[color:var(--toko,#004aad)] mb-3" target="_blank" rel="noreferrer"
            onClick={(e) => {
              if (f.wa.replace(/\D/g, "").length < 9) { e.preventDefault(); return setGalat("Isi nomor WhatsApp dulu, lalu tekan Lupa PIN."); }
              panggil("web_minta_reset", { p_entitas: entitas, p_wa: f.wa }).catch(() => {});
            }}
            href={`https://wa.me/${waToko}?text=${encodeURIComponent("Halo admin, saya lupa PIN akun toko. Mohon dibantu reset.")}`}>Lupa PIN?</a>
        )}
        {galat && <p className="text-sm text-red-600 mb-3">{galat}</p>}
        <button disabled={proses} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3 disabled:opacity-50">
          {proses ? "Memproses…" : daftar ? "Daftar" : "Masuk"}
        </button>
        <button type="button" onClick={() => { setDaftar(!daftar); setGalat(""); }} className="w-full mt-3 text-sm text-[color:var(--toko,#004aad)] font-semibold">
          {daftar ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}
        </button>
      </form>
    </div>
  );
}

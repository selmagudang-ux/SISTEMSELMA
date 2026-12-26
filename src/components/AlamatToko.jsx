import { useEffect, useState } from "react";

// Daftar alamat di akun: pilih untuk mengisi form, simpan alamat yang sedang diisi, atau hapus.
export default function AlamatToko({ panggil, token, isian, onPilih, bisaHapus = false }) {
  const [daftar, setDaftar] = useState(null);
  const [label, setLabel] = useState("");
  const [galat, setGalat] = useState("");

  useEffect(() => {
    panggil("web_alamat", { p_token: token })
      .then((d) => (d ? setDaftar(d) : setGalat("Sesi habis. Keluar lalu masuk lagi.")))
      .catch(() => setGalat("Alamat gagal dimuat."));
  }, [panggil, token]);

  const ganti = async (baru) => {
    try {
      const d = await panggil("web_alamat", { p_token: token, p_daftar: baru });
      if (!d) return setGalat("Sesi habis. Keluar lalu masuk lagi.");
      setDaftar(d);
      setLabel("");
      setGalat("");
    } catch {
      setGalat("Gagal menyimpan.");
    }
  };

  const alamat = isian.alamat.trim();
  const sudahAda = daftar?.some((a) => a.alamat === alamat);

  return (
    <div className="mb-3 text-sm">
      {daftar?.map((a, i) => (
        <div key={i} className={`flex items-start gap-2 rounded-xl border p-3 mb-2 ${a.alamat === alamat ? "border-[color:var(--toko,#004aad)]" : "border-stone-300"}`}>
          <button type="button" className="flex-1 text-left" onClick={() => onPilih({ nama: a.nama, wa: a.wa, alamat: a.alamat })}>
            <span className="font-semibold">{a.label}</span> · {a.nama} ({a.wa})
            <span className="block text-stone-500">{a.alamat}</span>
          </button>
          {bisaHapus && (
            <button type="button" className="text-red-600" onClick={() => window.confirm(`Hapus alamat ${a.label}?`) && ganti(daftar.filter((_, n) => n !== i))}>Hapus</button>
          )}
        </div>
      ))}
      {daftar && !sudahAda && alamat.length >= 10 && daftar.length < 10 && (
        <div className="flex gap-2">
          <input className="flex-1 min-w-0 rounded-xl border border-stone-300 px-3 py-2" value={label} maxLength={30} onChange={(e) => setLabel(e.target.value)} placeholder="Label: Rumah, Kantor" />
          <button type="button" className="font-semibold text-[color:var(--toko,#004aad)]"
            onClick={() => ganti([...daftar, { label: label.trim() || `Alamat ${daftar.length + 1}`, nama: isian.nama.trim(), wa: isian.wa.trim(), alamat }])}>
            Simpan alamat ini
          </button>
        </div>
      )}
      {galat && <p className="text-red-600">{galat}</p>}
    </div>
  );
}

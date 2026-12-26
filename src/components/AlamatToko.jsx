import { useEffect, useState } from "react";
import { MapPin, Plus } from "lucide-react";

// Daftar alamat di akun: pilih untuk mengisi form, simpan alamat yang sedang diisi, atau hapus.
export default function AlamatToko({ panggil, token, isian, onPilih, kelola = false }) {
  const [daftar, setDaftar] = useState(null);
  const [label, setLabel] = useState("");
  const [galat, setGalat] = useState("");
  const [form, setForm] = useState(null); // {i, label, nama, wa, alamat}; i = -1 berarti alamat baru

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
      setForm(null);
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
        <div key={i} className={`flex gap-3 rounded-xl border p-3 mb-2 ${a.alamat === alamat ? "border-[color:var(--toko,#004aad)] bg-blue-50" : "border-stone-200"}`}>
          <MapPin size={18} className="shrink-0 mt-0.5 text-[color:var(--toko,#004aad)]" />
          <div className="flex-1 min-w-0">
            <button type="button" className="w-full text-left" onClick={() => onPilih?.({ nama: a.nama, wa: a.wa, alamat: a.alamat })}>
              <span className="inline-block rounded-full bg-stone-100 px-2 py-0.5 text-xs font-bold mb-1">{a.label}</span>
              <span className="block font-semibold">{a.nama} <span className="font-normal text-stone-500">· {a.wa}</span></span>
              <span className="block text-stone-600">{a.alamat}</span>
            </button>
            {kelola && (
              <div className="flex gap-4 mt-2 text-xs font-semibold">
                <button type="button" className="text-[color:var(--toko,#004aad)]" onClick={() => setForm({ ...a, i })}>Ubah</button>
                <button type="button" className="text-red-600" onClick={() => window.confirm(`Hapus alamat ${a.label}?`) && ganti(daftar.filter((_, n) => n !== i))}>Hapus</button>
              </div>
            )}
          </div>
        </div>
      ))}
      {kelola && daftar && !form && daftar.length < 10 && (
        <button type="button" onClick={() => setForm({ i: -1, label: "", nama: isian.nama, wa: isian.wa, alamat: "" })}
          className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 py-3 font-semibold text-[color:var(--toko,#004aad)]">
          <Plus size={16} /> Tambah alamat
        </button>
      )}
      {form && (
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          const { i, ...a } = form;
          const baru = { ...a, label: a.label.trim() || `Alamat ${daftar.length + 1}` };
          ganti(i < 0 ? [...daftar, baru] : daftar.map((x, n) => (n === i ? baru : x)));
        }}>
          {[["label", "Label: Rumah, Kantor"], ["nama", "Nama penerima"], ["wa", "Nomor WA penerima"], ["alamat", "Jalan, kecamatan, kota"]].map(([k, l]) => (
            <input key={k} className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-base" placeholder={l} value={form[k]}
              required={k !== "label"} minLength={k === "alamat" ? 10 : undefined} onChange={(e) => setForm((x) => ({ ...x, [k]: e.target.value }))} />
          ))}
          <div className="flex gap-2">
            <button type="button" onClick={() => setForm(null)} className="flex-1 rounded-xl border border-stone-300 py-2.5 font-semibold">Batal</button>
            <button className="flex-1 rounded-xl bg-[color:var(--toko,#004aad)] text-white py-2.5 font-semibold">Simpan</button>
          </div>
        </form>
      )}
      {!kelola && daftar && !sudahAda && alamat.length >= 10 && daftar.length < 10 && (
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

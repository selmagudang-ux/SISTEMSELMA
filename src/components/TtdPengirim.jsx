import { useState, useEffect } from "react";
import { Save, Loader2, Trash2 } from "lucide-react";
import { inputClass, btnFilled } from "./ui";
import { sb } from "../lib/api";

// Tanda tangan "Pemberi gaji" untuk slip PDF, satu per PT. Disimpan di master_data (tipe entitas_set),
// kunci "<PT>:ttd_gaji" (gambar kecil JPEG) dan "<PT>:ttd_nama".
async function kecilkan(file) {
  const bmp = await createImageBitmap(file);
  const skala = Math.min(1, 360 / bmp.width, 180 / bmp.height);
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * skala);
  c.height = Math.round(bmp.height * skala);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}

const cari = (ent, kunci) => sb(`master_data?select=id,label&tipe=eq.entitas_set&kode=eq.${encodeURIComponent(`${ent}:${kunci}`)}`);

async function tulis(ent, kunci, isi) {
  const ada = (await cari(ent, kunci))?.[0];
  if (ada && isi) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: isi }) });
  else if (ada) await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
  else if (isi) await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "entitas_set", kode: `${ent}:${kunci}`, label: isi }) });
}

export default function TtdPengirim({ ent, showToast }) {
  const [ttd, setTtd] = useState("");
  const [nama, setNama] = useState("");
  const [sibuk, setSibuk] = useState(true);

  useEffect(() => {
    let batal = false;
    Promise.all([cari(ent, "ttd_gaji"), cari(ent, "ttd_nama")])
      .then(([a, b]) => {
        if (batal) return;
        setTtd(a?.[0]?.label || "");
        setNama(b?.[0]?.label || "");
      })
      .catch(() => showToast?.("Gagal memuat tanda tangan.", "err"))
      .finally(() => !batal && setSibuk(false));
    return () => {
      batal = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ent]);

  const pilih = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setTtd(await kecilkan(file));
    } catch {
      showToast?.("Gambar tidak bisa dibaca. Pakai JPG atau PNG.", "err");
    }
  };

  const simpan = async () => {
    setSibuk(true);
    try {
      await tulis(ent, "ttd_gaji", ttd);
      await tulis(ent, "ttd_nama", nama.trim());
      showToast?.("Tanda tangan disimpan. Muat ulang halaman supaya dipakai di slip.");
    } catch (e) {
      showToast?.(e?.message || "Gagal menyimpan tanda tangan.", "err");
    } finally {
      setSibuk(false);
    }
  };

  return (
    <div className="bg-md-container-high rounded-md-xl px-4 py-3 mb-4 space-y-2">
      <p className="text-sm font-medium text-md-on-surface">Tanda tangan pemberi gaji</p>
      <input className={inputClass} value={nama} onChange={(e) => setNama(e.target.value)} placeholder="Nama pemberi gaji" />
      <p className="text-xs text-md-on-surface-variant">Foto tanda tangan di kertas putih polos, potong pas, lalu pilih gambarnya.</p>
      <input type="file" accept="image/*" onChange={pilih} className="block text-xs text-md-on-surface-variant" />
      {ttd && (
        <div className="flex items-center gap-2">
          <img src={ttd} alt="Tanda tangan" className="h-16 rounded bg-white" />
          <button type="button" onClick={() => setTtd("")} title="Hapus" className="p-2 text-md-error">
            <Trash2 size={16} />
          </button>
        </div>
      )}
      <button type="button" className={btnFilled} disabled={sibuk} onClick={simpan}>
        {sibuk ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Simpan tanda tangan
      </button>
    </div>
  );
}

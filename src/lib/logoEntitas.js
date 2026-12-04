// =========================================================
// LOGO PERUSAHAAN (entitas) untuk kop PDF — diunggah di Perusahaan Grup > Kelola Perusahaan > Profil.
// Disimpan sebagai kunci "logo_url" di profil entitas_set (lihat pengaturanEntitas di lib/api.js),
// filenya di Storage. Dipakai surat retur, surat jalan antar entitas, dan PDF lain yang butuh kop.
// =========================================================
import { pengaturanEntitas, ENTITAS_DEFAULT } from "./api";

export const UKURAN_LOGO = 400; // px, sisi persegi hasil kompres

export function logoUrlEntitas(master, kode) {
  return String(pengaturanEntitas(master, kode || ENTITAS_DEFAULT).logo_url || "").trim();
}

// Kecilkan logo jadi PNG PERSEGI (transparansi dipertahankan, logo di tengah) maks 400x400 px,
// supaya muat di kop PDF tanpa melar dan file-nya kecil. Mengembalikan File PNG.
export async function kompresLogo(file) {
  if (!file || !file.type?.startsWith("image/")) throw new Error("File logo harus berupa gambar (PNG/JPG)");
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, gagal) => {
      const el = new Image();
      el.onload = () => ok(el);
      el.onerror = () => gagal(new Error("Gagal membaca gambar logo"));
      el.src = objectUrl;
    });
    const sisi = Math.min(UKURAN_LOGO, Math.max(img.naturalWidth, img.naturalHeight));
    const skala = Math.min(1, sisi / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * skala);
    const h = Math.round(img.naturalHeight * skala);
    const canvas = document.createElement("canvas");
    canvas.width = sisi;
    canvas.height = sisi;
    canvas.getContext("2d").drawImage(img, Math.round((sisi - w) / 2), Math.round((sisi - h) / 2), w, h);
    const blob = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
    if (!blob) throw new Error("Gagal memproses logo");
    return new File([blob], "logo.png", { type: "image/png" });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// Unduh gambar dari URL jadi data URL PNG (format yang dipakai jsPDF.addImage). null kalau gagal.
async function urlKeDataUrl(url) {
  try {
    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((ok) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.onerror = () => ok(null);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

// Logo siap pakai di PDF (data URL PNG) untuk satu perusahaan; null kalau tidak ada.
// Urutan: logo yang diunggah di profil -> (khusus PT Selma) logo bawaan lama di kode -> tanpa logo.
export async function ambilLogoPdf(master, kode) {
  const url = logoUrlEntitas(master, kode);
  if (url) {
    const d = await urlKeDataUrl(url);
    if (d) return d;
  }
  if ((kode || ENTITAS_DEFAULT) === ENTITAS_DEFAULT) {
    try {
      return (await import("./logoSelma")).LOGO_SELMA;
    } catch {
      return null;
    }
  }
  return null;
}

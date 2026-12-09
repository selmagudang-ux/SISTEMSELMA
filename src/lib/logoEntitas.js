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
// Sengaja TIDAK memakai cache browser: logo yang tadi sudah tampil sebagai <img> di Kelola Perusahaan bisa
// tersimpan di cache tanpa header CORS, sehingga fetch() ke URL yang sama gagal diam-diam dan PDF tercetak tanpa logo.
// Gambar apa pun formatnya (PNG/JPG/WebP) digambar ulang lewat canvas supaya selalu jadi PNG yang valid untuk jsPDF.
async function urlKeDataUrl(url) {
  const bust = `${url}${url.includes("?") ? "&" : "?"}_pdf=${Date.now()}`;
  let objectUrl = "";
  try {
    const res = await fetch(bust, { cache: "no-store", mode: "cors" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    objectUrl = URL.createObjectURL(blob);
    const img = await new Promise((ok, gagal) => {
      const el = new Image();
      el.onload = () => ok(el);
      el.onerror = () => gagal(new Error("gambar logo tidak bisa dibaca"));
      el.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 400;
    canvas.height = img.naturalHeight || 400;
    canvas.getContext("2d").drawImage(img, 0, 0);
    return canvas.toDataURL("image/png");
  } catch (err) {
    console.warn("[logo PDF] gagal memuat logo perusahaan:", url, err);
    // Cadangan: muat sebagai <img crossOrigin> (jalur lain dari fetch), tetap lewat canvas.
    try {
      return await new Promise((ok) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => {
          try {
            const c = document.createElement("canvas");
            c.width = el.naturalWidth || 400;
            c.height = el.naturalHeight || 400;
            c.getContext("2d").drawImage(el, 0, 0);
            ok(c.toDataURL("image/png"));
          } catch {
            ok(null);
          }
        };
        el.onerror = () => ok(null);
        el.src = bust;
      });
    } catch {
      return null;
    }
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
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

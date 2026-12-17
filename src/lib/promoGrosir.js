// PROMO GROSIR — potongan otomatis di pesanan grosir (Grosir > Buat Pesanan / Edit Pesanan).
//
// Aturan promo disimpan per perusahaan (PT) di master_data tipe "entitas_set", kode "<PT>:promo_grosir",
// kolom label = JSON daftar aturan (pola sama dengan pengaturan per PT lainnya, jadi TIDAK butuh tabel baru):
//   { id, nama, aktif, min_belanja, min_qty, jenis: "persen" | "nominal", nilai, mulai, selesai }
//
// Syarat promo (semua harus terpenuhi): subtotal barang >= min_belanja DAN total qty >= min_qty
// (0 = syarat itu tidak dipakai) DAN tanggal pesanan di antara mulai-selesai (kosong = tidak dibatasi).
// Potongan: "persen" = % dari subtotal barang (tidak termasuk ongkir), "nominal" = Rp tetap per pesanan.
// Kalau beberapa promo terpenuhi sekaligus, hanya SATU yang dipakai: yang potongannya paling besar.
//
// Hasilnya disimpan di grosir_pesanan.potongan_promo + promo_nama (lihat migrasi_promo_grosir.sql).
// grosir_pesanan.total = TOTAL TAGIHAN SETELAH POTONGAN (+ ongkir kalau ditagihkan), jadi sisa hutang,
// pembayaran, omset, dan laba otomatis memakai angka bersih.
import { useCallback, useEffect, useState } from "react";
import { sb, entitasSesi } from "./api";

const kodeSet = () => `${entitasSesi()}:promo_grosir`;
const angka = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

export const promoBaru = () => ({
  id: `promo-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
  nama: "",
  aktif: true,
  min_belanja: 0,
  min_qty: 0,
  jenis: "persen",
  nilai: 0,
  mulai: "",
  selesai: "",
});

function rapikan(r) {
  if (!r || typeof r !== "object") return null;
  return {
    id: String(r.id || promoBaru().id),
    nama: String(r.nama || "").trim(),
    aktif: r.aktif !== false,
    min_belanja: angka(r.min_belanja),
    min_qty: angka(r.min_qty),
    jenis: r.jenis === "nominal" ? "nominal" : "persen",
    nilai: angka(r.nilai),
    mulai: /^\d{4}-\d{2}-\d{2}$/.test(r.mulai || "") ? r.mulai : "",
    selesai: /^\d{4}-\d{2}-\d{2}$/.test(r.selesai || "") ? r.selesai : "",
  };
}

export function parsePromoGrosir(label) {
  try {
    const arr = JSON.parse(label);
    return Array.isArray(arr) ? arr.map(rapikan).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function bacaBaris() {
  const rows = (await sb(`master_data?tipe=eq.entitas_set&kode=eq.${encodeURIComponent(kodeSet())}&select=id,label&limit=1`)) || [];
  return rows[0] || null;
}

export async function muatPromoGrosir() {
  const baris = await bacaBaris();
  return baris ? parsePromoGrosir(baris.label) : [];
}

// Simpan SELURUH daftar aturan (menggantikan yang lama). Daftar kosong = baris dihapus.
export async function simpanPromoGrosir(daftar) {
  const bersih = (daftar || []).map(rapikan).filter(Boolean);
  const baris = await bacaBaris();
  if (bersih.length === 0) {
    if (baris) await sb(`master_data?id=eq.${baris.id}`, { method: "DELETE" });
    tulisCache([]);
    return;
  }
  const label = JSON.stringify(bersih);
  if (baris) await sb(`master_data?id=eq.${baris.id}`, { method: "PATCH", body: JSON.stringify({ label }) });
  else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "entitas_set", kode: kodeSet(), label }) });
  tulisCache(bersih);
}

// Salinan lokal aturan promo (per PT) supaya Kasir yang sedang offline tetap memberi promo yang sama.
const kunciCache = () => `promo_grosir_cache:${entitasSesi()}`;
function tulisCache(rules) {
  try {
    localStorage.setItem(kunciCache(), JSON.stringify(rules || []));
  } catch {
    /* penyimpanan penuh / diblokir: abaikan */
  }
}
function bacaCache() {
  try {
    return parsePromoGrosir(localStorage.getItem(kunciCache()));
  } catch {
    return [];
  }
}

// Dimuat sekali tiap form dibuka. `siap` false selama masih memuat (form Edit menunggu ini supaya
// promo lama tidak sempat "hilang" sesaat). Gagal memuat = anggap tidak ada promo (pesanan tetap bisa dibuat).
export function usePromoGrosir() {
  const [state, setState] = useState({ rules: [], siap: false });
  const muat = useCallback(async () => {
    try {
      const rules = await muatPromoGrosir();
      tulisCache(rules);
      setState({ rules, siap: true });
    } catch {
      // Gagal memuat (mis. Kasir sedang offline): pakai salinan terakhir yang pernah berhasil dimuat.
      setState({ rules: bacaCache(), siap: true });
    }
  }, []);
  useEffect(() => {
    muat();
  }, [muat]);
  return { ...state, muat };
}

const hariIni = () => {
  try {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};
const dalamRentang = (r, tanggal) => {
  const t = /^\d{4}-\d{2}-\d{2}/.test(tanggal || "") ? String(tanggal).slice(0, 10) : hariIni();
  return (!r.mulai || t >= r.mulai) && (!r.selesai || t <= r.selesai);
};
const aktifDipakai = (r) => r.aktif && r.nilai > 0 && (r.min_belanja > 0 || r.min_qty > 0);
const potonganAturan = (r, subtotal) => {
  const mentah = r.jenis === "persen" ? Math.round((subtotal * Math.min(r.nilai, 100)) / 100) : r.nilai;
  return Math.max(0, Math.min(mentah, subtotal));
};

// -> { rule, potongan } untuk promo terbaik yang terpenuhi, atau null.
export function hitungPromoGrosir(rules, { subtotal, qty, tanggal }) {
  const sub = Number(subtotal) || 0;
  const q = Number(qty) || 0;
  let terbaik = null;
  (rules || []).forEach((r) => {
    if (!aktifDipakai(r) || !dalamRentang(r, tanggal)) return;
    if (sub < r.min_belanja || q < r.min_qty) return;
    const potongan = potonganAturan(r, sub);
    if (potongan > 0 && (!terbaik || potongan > terbaik.potongan)) terbaik = { rule: r, potongan };
  });
  return terbaik;
}

// Promo yang BELUM terpenuhi tapi paling dekat — dipakai untuk petunjuk "tambah X pcs lagi untuk dapat promo".
export function promoBerikutnya(rules, { subtotal, qty, tanggal }) {
  const sub = Number(subtotal) || 0;
  const q = Number(qty) || 0;
  if (sub <= 0 && q <= 0) return null;
  let dekat = null;
  (rules || []).forEach((r) => {
    if (!aktifDipakai(r) || !dalamRentang(r, tanggal)) return;
    const kurangBelanja = Math.max(0, r.min_belanja - sub);
    const kurangQty = Math.max(0, r.min_qty - q);
    if (kurangBelanja === 0 && kurangQty === 0) return;
    // skor kedekatan: rata-rata persentase syarat yang masih kurang
    const skor = ((r.min_belanja ? kurangBelanja / r.min_belanja : 0) + (r.min_qty ? kurangQty / r.min_qty : 0)) / ((r.min_belanja ? 1 : 0) + (r.min_qty ? 1 : 0));
    if (!dekat || skor < dekat.skor) dekat = { rule: r, kurangBelanja, kurangQty, skor };
  });
  return dekat;
}

export const labelPromo = (r) => (r.jenis === "persen" ? `${r.nilai}%` : `Rp ${Number(r.nilai).toLocaleString("id-ID")}`);

export const potonganPromoPesanan = (p) => {
  const n = Number(p?.potongan_promo);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// HARGA GROSIR OTOMATIS UNTUK PELANGGAN ECER (Grosir > Buat Pesanan): kalau total qty >= batas ini,
// barang dari Data Barang dihitung harga grosir. Disimpan per PT di master_data. 0 = dimatikan.
export const MIN_QTY_ECER_BAWAAN = 24;
const kodeMinEcer = () => `${entitasSesi()}:grosir_min_qty_ecer`;

async function bacaBarisMinEcer() {
  const rows = (await sb(`master_data?tipe=eq.entitas_set&kode=eq.${encodeURIComponent(kodeMinEcer())}&select=id,label&limit=1`)) || [];
  return rows[0] || null;
}

export async function muatMinQtyEcer() {
  const baris = await bacaBarisMinEcer();
  return baris ? Math.floor(angka(baris.label)) : MIN_QTY_ECER_BAWAAN;
}

export async function simpanMinQtyEcer(nilai) {
  const label = String(Math.floor(angka(nilai)));
  const baris = await bacaBarisMinEcer();
  if (baris) await sb(`master_data?id=eq.${baris.id}`, { method: "PATCH", body: JSON.stringify({ label }) });
  else await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "entitas_set", kode: kodeMinEcer(), label }) });
}

export function useMinQtyEcer() {
  const [state, setState] = useState({ minQty: 0, siap: false });
  useEffect(() => {
    let batal = false;
    const kunci = `grosir_min_qty_ecer:${entitasSesi()}`;
    muatMinQtyEcer()
      .then((n) => {
        try {
          localStorage.setItem(kunci, String(n));
        } catch {
          /* diblokir: abaikan */
        }
        return n;
      })
      .catch(() => {
        try {
          const c = localStorage.getItem(kunci);
          return c === null ? MIN_QTY_ECER_BAWAAN : Math.floor(angka(c));
        } catch {
          return MIN_QTY_ECER_BAWAAN;
        }
      })
      .then((minQty) => !batal && setState({ minQty, siap: true }));
    return () => {
      batal = true;
    };
  }, []);
  return state;
}

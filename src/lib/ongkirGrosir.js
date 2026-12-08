// Ongkir pesanan GROSIR — dipakai Buat Pesanan (pages/Grosir.jsx), Edit/Batalkan/Hapus
// Pesanan (components/ModalRouter.jsx), nota, dan laporan omset.
//
// Kolom di grosir_pesanan (lihat migrasi_ongkir_grosir.sql):
//   ongkir_jumlah      nominal ongkir (kosong/null = tidak ada ongkir)
//   ongkir_ditagihkan  true = ditagihkan ke pelanggan (ikut total tagihan),
//                      false = ditanggung toko (total tagihan tidak berubah)
//   keuangan_ongkir_id id baris Pengeluaran "Ongkir Grosir" di keuangan_transaksi
//
// `total` di grosir_pesanan = TOTAL TAGIHAN (barang + ongkir kalau ditagihkan), jadi sisa
// hutang, status bayar, dan pembayaran tetap memakai satu angka yang sama. Omset & laba
// barang memakai totalBarangPesanan() supaya ongkir tidak tercampur ke harga barang.
import { sb, cariAtauBuatRekeningTetap } from "./api";
import { suggestKode } from "../components/ui";
import { KATEGORI_ONGKIR_GROSIR, REKENING_ONGKIR_GROSIR } from "./constants";

export const ongkirPesanan = (p) => {
  const n = Number(p?.ongkir_jumlah);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// Ongkir yang ditagihkan ke pelanggan (0 kalau ditanggung toko / tidak ada ongkir).
export const ongkirTertagih = (p) => (p?.ongkir_ditagihkan === true ? ongkirPesanan(p) : 0);

// Total tagihan tanpa ongkir = nilai barangnya saja (dasar omset & laba barang).
export const totalBarangPesanan = (p) => Math.max(0, (Number(p?.total) || 0) - ongkirTertagih(p));

const norm = (x) => String(x || "").trim().toLowerCase();

async function kodeKategoriOngkir(master) {
  const daftar = master?.kategori_keluar || [];
  const ada = daftar.find((m) => norm(m.label) === norm(KATEGORI_ONGKIR_GROSIR));
  if (ada) return ada.kode;
  let kode = suggestKode(KATEGORI_ONGKIR_GROSIR);
  if (daftar.some((m) => m.kode === kode)) kode = `${kode}${daftar.length + 1}`;
  await sb("master_data", {
    method: "POST",
    body: JSON.stringify({ tipe: "kategori_keluar", kode, label: KATEGORI_ONGKIR_GROSIR }),
  });
  return kode;
}

const tidakDitemukan = (e) => /tidak ditemukan/i.test(e?.message || "");

export async function hapusCatatanOngkirGrosir(keuanganId) {
  if (!keuanganId) return;
  try {
    await sb(`keuangan_transaksi?id=eq.${keuanganId}`, { method: "DELETE" });
  } catch (e) {
    if (!tidakDitemukan(e)) throw e;
  }
}

// Samakan catatan Pengeluaran "Ongkir Grosir" di Keuangan dengan nominal ongkir pesanan.
//  - ongkir > 0 & sudah punya catatan -> catatan yang SAMA diperbarui (tidak dobel)
//  - ongkir > 0 & belum punya        -> dibuat baru
//  - ongkir kosong/0                 -> catatan lama dihapus
// Mengembalikan id baris keuangan (atau null) untuk disimpan di keuangan_ongkir_id.
export async function sinkronCatatanOngkirGrosir({ master, pesanan, namaPelanggan, ongkir }) {
  const jumlah = Number(ongkir) || 0;
  if (!(jumlah > 0)) {
    await hapusCatatanOngkirGrosir(pesanan.keuangan_ongkir_id);
    return null;
  }
  const kategori = await kodeKategoriOngkir(master);
  const rekening = await cariAtauBuatRekeningTetap(master, REKENING_ONGKIR_GROSIR, suggestKode, "ongkir_grosir");
  const body = {
    tanggal: pesanan.tanggal,
    tipe: "keluar",
    rekening,
    kategori,
    jumlah,
    keterangan: `Ongkir Grosir · ${pesanan.nomor_pesanan} — ${namaPelanggan || "Pelanggan"}`,
  };
  if (pesanan.keuangan_ongkir_id) {
    try {
      const hasil = await sb(`keuangan_transaksi?id=eq.${pesanan.keuangan_ongkir_id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      if (Array.isArray(hasil) && hasil.length > 0) return hasil[0].id;
    } catch (e) {
      if (!tidakDitemukan(e)) throw e;
    }
    // Baris lamanya sudah tidak ada (mis. terhapus dari menu Keuangan) -> buat ulang di bawah.
  }
  const hasil = await sb("keuangan_transaksi", { method: "POST", body: JSON.stringify(body) });
  const baris = Array.isArray(hasil) ? hasil[0] : hasil;
  return baris?.id || null;
}

// =========================================================
// EKSPOR KE JUBELIO (tanpa API) — hanya menyusun baris untuk dua template Excel Jubelio:
//   1) "Import Produk"            (template_import_productv2)  -> SKU baru harus masuk Jubelio DULU
//   2) "Impor Pesanan Pembelian"  (Form Impor Pesanan Pembelian) -> baru barang datang/stok masuk
// File di-unduh lewat downloadXlsx (lib/exportData.js). Nama sheet & judul kolom SAMA PERSIS dengan
// template Jubelio. Kalau Jubelio menolak file ini, salin barisnya ke template asli (sheet yang sama).
// Fungsi di sini murni (tanpa akses database) supaya mudah dites.
// =========================================================

export const KOLOM_PRODUK = [
  "item_category_id", "category", "item_group_name", "description", "package_weight", "package_length",
  "package_width", "package_height", "brand", "item_code", "sell_price", "color_variant", "size_variant",
  "capacity_variant", "material_variant", "uom_variant", "barcode", "image_url1", "image_url2",
  "image_url3", "image_url4", "image_url5", "default_images",
].map((k) => ({ key: k, label: k }));

export const KOLOM_PEMBELIAN = [
  "No. Pesanan", "No. Ref Pemasok", "Tanggal", "Zona Waktu", "Nama Pemasok", "Email Pemasok",
  "No Telp. Pemasok", "Harga Termasuk Pajak", "Lokasi", "Keterangan", "SKU", "Harga", "Qty",
  "Nilai Diskon", "Pajak",
].map((k) => ({ key: k, label: k }));

export const SHEET_PRODUK = "Pengisian Import Produk";
export const SHEET_PEMBELIAN = "Pengisian Data Pembelian";

export const CONFIG_BAWAAN = {
  lokasi: "Pusat",          // nama lokasi gudang di Jubelio (harus persis sama)
  berat: 10,                // gram, kalau SKU belum punya berat
  brand: "",
  hargaJual: "ecer",        // kolom harga SELMA yang jadi sell_price: ecer | tengah | grosir | hpp
  pemasok: "SELMA Gudang",  // nama pemasok tetap di Jubelio
  telp: "081200000000",     // Jubelio mewajibkan no. telepon pemasok
  peta: {},                 // { [kode subkategori SELMA]: id kategori Jubelio }
};

const angka = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const digit = (s) => String(s ?? "").replace(/\D/g, "");
const rapikan = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// Label dari Master Data (kode -> label). master = { bahan:[{kode,label}], warna:[...], ... }
function label(master, tipe, kode) {
  if (!kode) return "";
  const f = (master?.[tipe] || []).find((m) => m.kode === kode);
  return rapikan(f?.label || kode);
}

// ---------------------------------------------------------
// PRODUK. skuList = baris sku_master. kategoriJubelio = [[id, "A -> B -> C"], ...]
// Mengembalikan { rows, bermasalah: [{ sku, alasan }] }. SKU tanpa kategori Jubelio TIDAK diekspor.
// ---------------------------------------------------------
export function susunProduk({ skuList, master, cfg, kategoriJubelio, fotoUntuk }) {
  const c = { ...CONFIG_BAWAAN, ...(cfg || {}) };
  const nama = new Map((kategoriJubelio || []).map(([id, t]) => [Number(id), t]));
  const rows = [];
  const bermasalah = [];
  const terpakai = new Set(); // kombinasi grup+varian harus unik di Jubelio
  const urut = [...(skuList || [])].sort((a, b) => String(a.sku).localeCompare(String(b.sku)));
  for (const s of urut) {
    const kode = String(s.sku || "").trim();
    if (!kode) continue;
    const idKat = Number(c.peta?.[s.subkategori]);
    if (!idKat || !nama.has(idKat)) {
      bermasalah.push({ sku: kode, alasan: `Subkategori "${s.subkategori || "-"}" belum dipetakan ke kategori Jubelio` });
      continue;
    }
    const harga = angka(s[c.hargaJual]) || angka(s.hpp);
    if (!harga) {
      bermasalah.push({ sku: kode, alasan: "Harga jual kosong" });
      continue;
    }
    const kat = label(master, "kategori", s.kategori);
    const sub = label(master, "subkategori", s.subkategori);
    const adaRincian = s.model && (s.warna || s.ukuran);
    // kategori dipakai hanya kalau belum tersirat di nama subkategori (hindari "Cincin Cincin Silver 305")
    const awal = sub.toLowerCase().includes(kat.toLowerCase()) ? sub : `${kat} ${sub}`;
    const grup = adaRincian ? rapikan(`${awal} ${s.model}`) : kode;
    const warna = adaRincian ? label(master, "warna", s.warna) : "";
    const ukuran = adaRincian ? label(master, "ukuran", s.ukuran) : "";
    const kunci = `${grup}|${warna}|${ukuran}`.toLowerCase();
    if (terpakai.has(kunci)) {
      // varian kembar (mis. dua SKU dengan warna & ukuran sama) -> jadikan grup sendiri supaya tidak ditolak
      bermasalah.push({ sku: kode, alasan: `Varian kembar dengan SKU lain di grup "${grup}"` });
      continue;
    }
    terpakai.add(kunci);
    rows.push({
      item_category_id: idKat,
      category: nama.get(idKat),
      item_group_name: grup,
      description: grup,
      package_weight: angka(s.berat_gram) || angka(c.berat, 10),
      package_length: null, package_width: null, package_height: null,
      brand: c.brand || null,
      item_code: kode,
      sell_price: harga,
      color_variant: warna || null,
      size_variant: ukuran || null,
      capacity_variant: null, material_variant: null, uom_variant: null,
      barcode: kode, // barcode Jubelio = kode SKU (bukan barcode supplier)
      image_url1: fotoUntuk ? fotoUntuk(kode) : null,
      image_url2: null, image_url3: null, image_url4: null, image_url5: null,
      default_images: null,
    });
  }
  return { rows, bermasalah };
}

// ---------------------------------------------------------
// PEMBELIAN. items = baris tabel items (barang datang yang SUDAH punya SKU),
// pesanan = pesanan_masuk, suppliers = tabel suppliers. Qty = jumlah - jumlah_rusak (yang benar-benar masuk stok).
// diskonKode = Map<No. Pesanan, persen diskon invoice sebagai pecahan (0.1 = 10%)>: diskon invoice = nilai barang - pembayaran.
// Kolom "Nilai Diskon" Jubelio diisi RUPIAH per baris (bilangan bulat tanpa pemisah) = qty x harga baris x persen invoice.
// hargaSku = Map<sku, harga beli> (sku_master.harga_asli): dipakai kalau items.harga kosong/0 (mis. item hasil "pecah ukuran").
// Satu pesanan = satu kode_pesanan; baris SKU yang sama di pesanan yang sama digabung (harga rata-rata tertimbang).
// ---------------------------------------------------------
export function susunPembelian({ items, pesanan, suppliers, cfg, hargaSku, diskonKode }) {
  const c = { ...CONFIG_BAWAAN, ...(cfg || {}) };
  const pesananByKode = new Map();
  (pesanan || []).forEach((p) => p.kode_pesanan && !pesananByKode.has(p.kode_pesanan) && pesananByKode.set(p.kode_pesanan, p));
  const supplierByNama = new Map((suppliers || []).map((s) => [String(s.nama || "").trim().toLowerCase(), s]));

  const grup = new Map(); // kunci pesanan -> { header, baris: Map<sku, {qty,total}> , itemIds }
  const bermasalah = [];
  for (const it of items || []) {
    const sku = String(it.sku || "").trim();
    const qty = angka(it.jumlah) - angka(it.jumlah_rusak);
    if (!sku) continue;
    if (qty <= 0) {
      bermasalah.push({ id: it.id, sku, alasan: "Qty masuk 0 (semua rusak/ditolak)" });
      continue;
    }
    const tgl = String(it.tanggal || "").slice(0, 10);
    const kode = it.kode_pesanan || `SELMA-${tgl}`;
    if (!grup.has(kode)) {
      const p = pesananByKode.get(it.kode_pesanan);
      const sup = supplierByNama.get(String(p?.supplier || "").trim().toLowerCase());
      grup.set(kode, {
        kode, tgl,
        supplier: rapikan(p?.supplier) || c.pemasok,
        telp: digit(sup?.telepon) || digit(c.telp),
        baris: new Map(), itemIds: [],
      });
    }
    const g = grup.get(kode);
    if (tgl && tgl < g.tgl) g.tgl = tgl;
    const b = g.baris.get(sku) || { qty: 0, total: 0 };
    b.qty += qty;
    b.total += qty * (angka(it.harga) || angka(hargaSku?.get?.(sku)));
    g.baris.set(sku, b);
    g.itemIds.push(it.id);
  }

  const rows = [];
  const idsDiekspor = [];
  const urut = [...grup.values()].sort((a, b) => (a.tgl + a.kode).localeCompare(b.tgl + b.kode));
  for (const g of urut) {
    let pertama = true;
    for (const [sku, b] of g.baris) {
      const harga = Math.round(b.total / b.qty);
      const persen = Number(diskonKode?.get?.(g.kode)) || 0;
      const diskon = persen > 0 ? Math.min(Math.round(b.total), Math.round(b.total * persen)) : 0;
      rows.push({
        "No. Pesanan": pertama ? g.kode : null,
        "No. Ref Pemasok": null,
        "Tanggal": pertama ? g.tgl : null,
        "Zona Waktu": pertama ? "WIB" : null,
        "Nama Pemasok": pertama ? g.supplier : null,
        "Email Pemasok": null,
        "No Telp. Pemasok": pertama ? g.telp : null,
        "Harga Termasuk Pajak": pertama ? false : null,
        "Lokasi": pertama ? c.lokasi : null,
        "Keterangan": null,
        "SKU": sku,
        "Harga": harga,
        "Qty": b.qty,
        "Nilai Diskon": diskon,
        "Pajak": "No Tax",
      });
      if (harga <= 0) bermasalah.push({ sku, alasan: `Harga 0 di pesanan ${g.kode}` });
      pertama = false;
    }
    idsDiekspor.push(...g.itemIds);
  }
  return { rows, bermasalah, jumlahPesanan: urut.length, itemIds: idsDiekspor };
}

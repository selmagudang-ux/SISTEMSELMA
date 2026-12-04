import { sbAll, entitasSesi } from "./api";

// Kredit retur supplier = jumlah di tabel supplier_kredit (dibuat saat retur "Potong tagihan / saldo"),
// dikurangi pemakaiannya di tabel supplier_kredit_pakai (dibuat saat Pesan Barang pakai kredit).
// Hanya baris milik PT akun yang login yang dihitung (baris tanpa entitas ikut dihitung).
const milikEntitas = (r) => !r.entitas || r.entitas === entitasSesi();
const jumlahTotal = (rows) => (rows || []).filter(milikEntitas).reduce((s, r) => s + (Number(r.jumlah) || 0), 0);

// Saldo kredit satu supplier (angka >= 0).
export async function ambilSaldoKreditSupplier(supplier) {
  const nama = String(supplier || "").trim();
  if (!nama) return 0;
  const q = encodeURIComponent(nama);
  const [kredit, pakai] = await Promise.all([
    sbAll(`supplier_kredit?supplier=eq.${q}&select=jumlah,entitas`).catch(() => []),
    sbAll(`supplier_kredit_pakai?supplier=eq.${q}&select=jumlah,entitas`).catch(() => []),
  ]);
  return Math.max(jumlahTotal(kredit) - jumlahTotal(pakai), 0);
}

// Saldo kredit semua supplier sekaligus: Map { nama supplier -> saldo > 0 }.
export async function ambilSaldoKreditSemua() {
  const [kredit, pakai] = await Promise.all([
    sbAll("supplier_kredit?select=supplier,jumlah,entitas").catch(() => []),
    sbAll("supplier_kredit_pakai?select=supplier,jumlah,entitas").catch(() => []),
  ]);
  const peta = new Map();
  (kredit || []).filter(milikEntitas).forEach((r) => peta.set(r.supplier, (peta.get(r.supplier) || 0) + (Number(r.jumlah) || 0)));
  (pakai || []).filter(milikEntitas).forEach((r) => peta.set(r.supplier, (peta.get(r.supplier) || 0) - (Number(r.jumlah) || 0)));
  [...peta].forEach(([k, v]) => v <= 0 && peta.delete(k));
  return peta;
}

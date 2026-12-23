// =========================================================
// NOTIFIKASI TRANSFER BARANG — dipakai versi web (App.jsx) & HP (useNotifHp.js).
// Aturannya sama dengan tab "Perlu tindakan" di pages/TransferEntitas.jsx:
//   1. masuk   : barang "Dalam perjalanan" ke PT akun ini (perlu Terima / Tolak)
//   2. kembali : transfer dari PT ini yang stoknya belum dikembalikan (ditolak / dibatalkan / selisih)
// =========================================================
import { sb, entitasSesi } from "./api";

function adaSisaKembali(t) {
  return (t.items || []).some(
    (it) => Number(it.qty) - (t.status === "diterima" ? Number(it.qty_diterima) || 0 : 0) > 0
  );
}

export async function muatNotifTransfer() {
  const ent = entitasSesi();
  const e = encodeURIComponent(ent);
  const rows =
    (await sb(
      `transfer_barang?or=(and(entitas_tujuan.eq.${e},status.eq.dikirim),and(entitas_asal.eq.${e},status.neq.dikirim,stok_dikembalikan.eq.false))&select=id,status,entitas_asal,entitas_tujuan,items,stok_dikembalikan&limit=300`
    )) || [];
  return {
    masuk: rows.filter((t) => t.status === "dikirim" && t.entitas_tujuan === ent).map((t) => t.id),
    kembali: rows.filter((t) => t.status !== "dikirim" && t.entitas_asal === ent && adaSisaKembali(t)).map((t) => t.id),
  };
}

// Permintaan stok yang menunggu tindakan akun ini (tab "Permintaan Stok"). Dipakai versi web;
// versi HP sudah menghitungnya sendiri di useNotifHp.js.
export async function muatPermintaanPerlu(role) {
  const { perluTindakanPermintaan, bolehValidasiPusat } = await import("../pages/PermintaanStok");
  const ent = entitasSesi();
  const e = encodeURIComponent(ent);
  const saring = bolehValidasiPusat(role, ent) ? `or=(entitas_pemberi.eq.${e},perlu_pusat.is.true)` : `entitas_pemberi=eq.${e}`;
  const rows = (await sb(`permintaan_stok?status=eq.menunggu&${saring}&select=*&limit=200`)) || [];
  return rows.filter((p) => perluTindakanPermintaan(p, ent, role)).map((p) => `minta-${p.id}`);
}

export function teksNotifTransfer({ masuk, kembali, minta = 0 }) {
  return [
    minta ? `${minta} permintaan stok menunggu persetujuan` : "",
    masuk ? `${masuk} transfer barang masuk menunggu diterima` : "",
    kembali ? `${kembali} transfer perlu dikembalikan stoknya` : "",
  ].filter(Boolean).join(" · ");
}

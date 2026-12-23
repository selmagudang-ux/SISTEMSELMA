import { useState, useEffect, useMemo, useCallback } from "react";
import { Plus, Search, Trash2, PackageCheck, PackageX, Undo2, Truck, ArrowRight, RefreshCw, FileText, Tag, X } from "lucide-react";
import { PageHeader, EmptyState, Badge, ModalShell, Field, inputClass } from "../components/ui";
import { sb, sbAll, bacaPerEntitas, nextKode, entitasSesi, namaUsahaEntitas, alamatEntitas, teleponEntitas, fmtRp, priceCode, ENTITAS_DEFAULT } from "../lib/api";
import { hariIniLokal } from "../lib/tanggalLokal";
import { bisa, fiturMatiEntitas } from "../lib/constants";
import { rencanaKurangiRak } from "./Rak";
import { TombolScanKamera } from "../components/ScanKamera";
import { kodeTerima } from "../lib/kodeTransfer";
import PermintaanStok, { perluTindakanPermintaan, tertahanPusat, bolehValidasiPusat } from "./PermintaanStok";

// =========================================================
// TRANSFER BARANG ANTAR ENTITAS (stok gudang / sku_master)
// Alur: Pengirim buat transfer -> stok pengirim langsung berkurang (status "dikirim")
//       -> Penerima konfirmasi (boleh qty lebih sedikit) -> stok penerima bertambah.
// Penulisan stok SELALU ke PT akun yang sedang login (sb() mengisi/menyaring kolom
// entitas otomatis), jadi stok yang tidak jadi pindah (batal / ditolak / selisih)
// dikembalikan oleh PENGIRIM sendiri lewat tombol "Kembalikan ke stok".
// Tabel: transfer_barang (supabase/migrations/20261110_transfer_antar_entitas.sql).
//
// BARANG HABIS PAKAI (bubble wrap, lakban, ATK, dst) ikut bisa ditransfer lewat tabel yang sama:
//   - item transfer diberi penanda jenis: "habis_pakai" + nama + satuan (tanpa kolom/SQL baru).
//   - stoknya bukan di sku_stok, tapi dihitung dari perlengkapan_mutasi (lihat BelanjaHabisPakai.jsx).
//   - PERSEDIAAN: item habis pakai ikut membawa `hpp` (HPP rata-rata per satuan saat transfer dibuat,
//     dari view perlengkapan_nilai). Mutasi pengirim & penerima mencatat hpp yang sama, jadi nilai
//     persediaan PT pengirim turun dan PT penerima naik sebesar qty x hpp.
//     Kirim = mutasi "koreksi" minus di gudang pengirim; terima / kembalikan = mutasi "koreksi" plus.
//   - barang habis pakai tidak sama antar PT (id & kode PLK- beda), jadi PT penerima mencocokkan
//     lewat NAMA barang; kalau belum ada, barangnya dibuat otomatis di PT penerima.
// =========================================================

const STATUS = {
  dikirim: { label: "Dalam perjalanan", color: "amber" },
  diterima: { label: "Diterima", color: "emerald" },
  ditolak: { label: "Ditolak penerima", color: "red" },
  dibatalkan: { label: "Dibatalkan", color: "slate" },
};

// Atribut kode SKU yang disimpan di transfer (untuk membuat kode Master Data di PT penerima).
const TIPE_KODE_SKU = ["bahan", "peruntukan", "kategori", "subkategori", "warna", "ukuran"];

// ---- Barang habis pakai ----
const adalahHP = (it) => it?.jenis === "habis_pakai";
const satuanItem = (it) => (adalahHP(it) ? it.satuan || "pcs" : "pcs");
const fmtQty = (n) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const bulat2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const tglHariIni = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
function LabelItem({ it }) {
  return adalahHP(it) ? (
    <>
      {it.nama}
      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 ml-1.5 font-sans">Habis pakai</span>
    </>
  ) : (
    <span className="font-mono">{it.sku}</span>
  );
}

const fmtWaktu = (v) => (v ? new Date(v).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "");

function kodeTransfer() {
  const d = new Date();
  const tgl = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `TRF-${tgl}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

// Nilai HPP satu transfer = HPP per barang (dicatat saat transfer dibuat) x qty. Transfer yang sudah
// diterima memakai qty diterima. null = transfer lama tanpa data HPP.
function nilaiHppTransfer(t) {
  const items = t.items || [];
  if (!items.some((it) => it.hpp != null)) return null;
  return items.reduce((a, it) => {
    const q = t.status === "diterima" ? Number(it.qty_diterima) || 0 : Number(it.qty) || 0;
    return a + (Number(it.hpp) || 0) * q;
  }, 0);
}

// Selisih yang belum kembali ke stok pengirim.
function qtyKembali(t) {
  if (t.stok_dikembalikan) return [];
  return (t.items || [])
    .map((it) => ({ ...it, kembali: Number(it.qty) - (t.status === "diterima" ? Number(it.qty_diterima) || 0 : 0) }))
    .filter((it) => it.kembali > 0);
}

// Tambah stok SKU ke PT akun sendiri lewat sku_stok (katalog sku_master bersama, kode SKU sama di
// semua PT). Baris stok PT dibuat kalau belum ada. Mengembalikan { riwayat, undo } — undo()
// membatalkan semua perubahan stok kalau langkah berikutnya gagal.
async function tambahStokBanyak(daftar, master) {
  const ent = entitasSesi();
  const e = encodeURIComponent(ent);
  const undoList = [];
  const riwayat = [];
  const skuBaru = []; // SKU yang belum ada di gudang PT ini (perlu difoto & diunggah ke marketplace)
  const undo = async () => {
    for (const u of undoList.reverse()) {
      try {
        const f = `sku_stok?sku=eq.${encodeURIComponent(u.sku)}&entitas=eq.${e}`;
        if (u.baru) await sb(f, { method: "DELETE" });
        else await sb(f, { method: "PATCH", body: JSON.stringify({ stok: u.stokSebelum }) });
      } catch {
        /* best effort */
      }
    }
  };
  try {
    // Kode Master Data (bahan, kategori, dst) yang belum ada di PT ini dibuat otomatis,
    // supaya labelnya tampil di Master Data PT ini.
    const sudahDibuat = new Set();
    for (const it of daftar) {
      for (const tipe of TIPE_KODE_SKU) {
        const kode = it[tipe];
        if (kode && !sudahDibuat.has(`${tipe}:${kode}`) && !(master?.[tipe] || []).some((m) => m.kode === kode)) {
          sudahDibuat.add(`${tipe}:${kode}`);
          try {
            await sb("master_data", { method: "POST", body: JSON.stringify({ tipe, kode, label: kode }) });
          } catch {
            /* kode bisa sudah ada; tidak fatal */
          }
        }
      }
    }
    const kutip = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
    const ada = await sb(`sku_stok?entitas=eq.${e}&sku=in.(${daftar.map((d) => kutip(d.sku)).join(",")})&select=sku,stok`);
    const petaAda = new Map((ada || []).map((r) => [r.sku, Number(r.stok) || 0]));
    for (const it of daftar) {
      const q = Number(it.jumlah);
      const f = `sku_stok?sku=eq.${encodeURIComponent(it.sku)}&entitas=eq.${e}`;
      if (petaAda.has(it.sku)) {
        const stokSebelum = petaAda.get(it.sku);
        const hasil = await sb(`${f}&stok=eq.${stokSebelum}`, { method: "PATCH", body: JSON.stringify({ stok: stokSebelum + q, updated_at: new Date().toISOString() }) });
        if (!hasil?.length) throw new Error(`Stok ${it.sku} berubah saat diproses. Muat ulang lalu coba lagi.`);
        undoList.push({ sku: it.sku, stokSebelum });
        riwayat.push({ sku: it.sku, type: "masuk", qty_before: stokSebelum, qty_change: q, qty_after: stokSebelum + q, note: it.catatan });
      } else {
        await sb("sku_stok", { method: "POST", body: JSON.stringify({ sku: it.sku, entitas: ent, stok: q }) });
        undoList.push({ sku: it.sku, baru: true });
        skuBaru.push({ sku: it.sku, jumlah: q });
        riwayat.push({ sku: it.sku, type: "masuk", qty_before: 0, qty_change: q, qty_after: q, note: `${it.catatan} (SKU baru di gudang ini)` });
      }
    }
  } catch (err) {
    await undo();
    throw err;
  }
  return { riwayat, undo, skuBaru };
}

// Ubah stok SKU di entitas MANA PUN (ent diisi eksplisit, bukan dari sesi). delta > 0 = tambah,
// delta < 0 = kurangi. Dipakai khusus untuk menghapus transfer (membalikkan ke kondisi semula).
// Pakai kunci optimis (stok=eq.<sebelum>) seperti fungsi lain; kalau ada langkah gagal, semua
// perubahan yang sudah masuk dibatalkan sendiri. Mengembalikan { riwayat, undo }.
async function terapkanDeltaStok(ent, daftar) {
  const e = encodeURIComponent(ent);
  const undoList = [];
  const riwayat = [];
  const undo = async () => {
    for (const u of [...undoList].reverse()) {
      try {
        const f = `sku_stok?sku=eq.${encodeURIComponent(u.sku)}&entitas=eq.${e}`;
        if (u.baru) await sb(f, { method: "DELETE" });
        else await sb(f, { method: "PATCH", body: JSON.stringify({ stok: u.stokSebelum }) });
      } catch {
        /* best effort */
      }
    }
  };
  try {
    const kutip = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
    const ada = await sb(`sku_stok?entitas=eq.${e}&sku=in.(${daftar.map((d) => kutip(d.sku)).join(",")})&select=sku,stok`);
    const petaAda = new Map((ada || []).map((r) => [r.sku, Number(r.stok) || 0]));
    for (const it of daftar) {
      const delta = Number(it.delta);
      const f = `sku_stok?sku=eq.${encodeURIComponent(it.sku)}&entitas=eq.${e}`;
      if (petaAda.has(it.sku)) {
        const sebelum = petaAda.get(it.sku);
        if (sebelum + delta < 0) throw new Error(`Stok ${it.sku} tidak cukup untuk ditarik kembali (tersisa ${sebelum}, perlu ${-delta}).`);
        const hasil = await sb(`${f}&stok=eq.${sebelum}`, { method: "PATCH", body: JSON.stringify({ stok: sebelum + delta, updated_at: new Date().toISOString() }) });
        if (!hasil?.length) throw new Error(`Stok ${it.sku} berubah saat diproses. Muat ulang lalu coba lagi.`);
        undoList.push({ sku: it.sku, stokSebelum: sebelum });
        // Pastikan database benar-benar menyimpan angka baru (bukan sekadar membalas sukses).
        if (Number(hasil[0]?.stok) !== sebelum + delta) throw new Error(`Stok ${it.sku} di ${ent} tidak berubah seperti seharusnya (database tidak menyimpannya). Dibatalkan.`);
        riwayat.push({ sku: it.sku, entitas: ent, type: delta > 0 ? "masuk" : "keluar", qty_before: sebelum, qty_change: delta, qty_after: sebelum + delta, note: it.catatan });
      } else {
        if (delta < 0) throw new Error(`Stok ${it.sku} tidak ditemukan di gudang tujuan.`);
        await sb("sku_stok", { method: "POST", body: JSON.stringify({ sku: it.sku, entitas: ent, stok: delta }) });
        undoList.push({ sku: it.sku, baru: true });
        riwayat.push({ sku: it.sku, entitas: ent, type: "masuk", qty_before: 0, qty_change: delta, qty_after: delta, note: it.catatan });
      }
    }
  } catch (err) {
    await undo();
    throw err;
  }
  return { riwayat, undo };
}

// Ubah stok barang habis pakai di PT MANA PUN (ent; bawaan = PT akun sendiri). daftar: [{ nama, satuan,
// jumlah, catatan, hpp }] — jumlah > 0 menambah, jumlah < 0 mengurangi; hpp = harga per satuan (nilai persediaan). Barang dicocokkan lewat NAMA (tidak
// peduli huruf besar/kecil); untuk penambahan, barang yang belum ada di PT itu dibuat otomatis (kode PLK-
// berikutnya); untuk pengurangan barangnya wajib sudah ada. Stok = mutasi "koreksi". Baris diberi kolom
// `entitas` eksplisit, jadi bisa menulis ke PT lain. Mengembalikan { undo } yang membatalkan perubahan
// kalau langkah berikutnya gagal (PT sendiri: mutasi dihapus; PT lain: ditutup mutasi lawan).
async function tambahHabisPakai(daftar, ent = entitasSesi()) {
  const lokal = ent === entitasSesi();
  const mutasiId = [];
  const barangBaruId = [];
  let barisTerkirim = [];
  const undo = async () => {
    if (lokal) {
      for (const id of mutasiId) await sb(`perlengkapan_mutasi?id=eq.${id}`, { method: "DELETE" }).catch(() => {});
      for (const id of barangBaruId) await sb(`perlengkapan?id=eq.${id}`, { method: "DELETE" }).catch(() => {});
    } else if (barisTerkirim.length) {
      await sb("perlengkapan_mutasi", {
        method: "POST",
        body: JSON.stringify(barisTerkirim.map((r) => ({ ...r, jumlah: -r.jumlah, keterangan: `Pembatalan: ${r.keterangan || "perubahan stok"}` }))),
      }).catch(() => {});
    }
  };
  try {
    // Dibaca dengan satu request (bukan sbAll) supaya filter PT pada bacaPerEntitas pasti terpasang.
    const ada = (await bacaPerEntitas(ent, () => sb("perlengkapan?select=id,kode,nama,satuan&limit=1000"))) || [];
    const kunci = (n) => String(n || "").trim().toLowerCase();
    const baris = [];
    for (const d of daftar) {
      let b = ada.find((x) => kunci(x.nama) === kunci(d.nama));
      if (!b) {
        if (Number(d.jumlah) < 0) throw new Error(`Barang habis pakai "${d.nama}" tidak ditemukan di gudang tujuan.`);
        const res = await sb("perlengkapan", {
          method: "POST",
          body: JSON.stringify({ kode: nextKode(ada, "kode", "PLK-"), nama: String(d.nama).trim(), satuan: d.satuan || "pcs", stok_minimum: 0, entitas: ent }),
        });
        b = Array.isArray(res) ? res[0] : res;
        if (!b?.id) throw new Error(`Gagal membuat barang habis pakai "${d.nama}" di gudang ini.`);
        ada.push(b);
        barangBaruId.push(b.id);
      }
      baris.push({
        perlengkapan_id: b.id,
        entitas: ent,
        tipe: "koreksi",
        jumlah: bulat2(d.jumlah),
        tanggal: tglHariIni(),
        keterangan: d.catatan || null,
        hpp: d.hpp != null ? bulat2(d.hpp) : null,
      });
    }
    const hasil = await sb("perlengkapan_mutasi", { method: "POST", body: JSON.stringify(baris) });
    barisTerkirim = baris;
    (Array.isArray(hasil) ? hasil : [hasil]).forEach((r) => r?.id && mutasiId.push(r.id));
  } catch (err) {
    await undo();
    throw err;
  }
  return { undo };
}

// Cek stok barang habis pakai di PT ent cukup untuk ditarik (dicocokkan lewat nama). Melempar error kalau kurang.
async function cekStokHabisPakai(ent, daftar, namaPT) {
  const rows = (await bacaPerEntitas(ent, () => sb("perlengkapan_stok?select=id,nama,satuan,stok&limit=1000"))) || [];
  const k = (n) => String(n || "").trim().toLowerCase();
  const sisa = (d) => Number(rows.find((x) => k(x.nama) === k(d.nama))?.stok) || 0;
  const kurang = daftar.filter((d) => Math.round(sisa(d) * 100) < Math.round(d.jumlah * 100));
  if (kurang.length) {
    throw new Error(
      `Tidak bisa dihapus: stok barang habis pakai di ${namaPT} sudah tidak cukup untuk ditarik kembali (${kurang
        .map((d) => `${d.nama}: perlu ${fmtQty(d.jumlah)}, tersisa ${fmtQty(sisa(d))}`)
        .join("; ")}). Minta penerima mengembalikan barangnya dulu.`
    );
  }
}

// Rencana membalikkan satu transfer ke kondisi semula (untuk tombol Hapus):
//   ambil   = stok yang harus DITARIK dari penerima (hanya kalau sudah diterima)
//   kembali = stok yang harus DIKEMBALIKAN ke pengirim (yang belum pernah dikembalikan)
function rencanaHapus(t) {
  const ambil = [];
  const kembali = [];
  for (const it of t.items || []) {
    const qty = Number(it.qty) || 0;
    const diterima = t.status === "diterima" ? Math.min(Number(it.qty_diterima) || 0, qty) : 0;
    const balik = t.stok_dikembalikan ? diterima : qty;
    const info = { sku: it.sku, hp: adalahHP(it), nama: it.nama, satuan: it.satuan, hpp: it.hpp };
    if (diterima > 0) ambil.push({ ...info, jumlah: diterima });
    if (balik > 0) kembali.push({ ...info, jumlah: balik });
  }
  return { ambil, kembali };
}

export default function TransferEntitas({ skuMaster = [], penempatan = [], master = {}, session, reload, showToast, halamanAwal = "transfer" }) {
  const entSaya = entitasSesi();
  const bisaTransfer = bisa(session?.role, "stok.transfer_entitas");
  const bisaHapus = bisa(session?.role, "stok.hapus_transfer_entitas");
  // Super Appa boleh menghapus transfer PT mana pun (bukan hanya yang dikirim PT akunnya).
  const superAppa = session?.role === "superappa";
  const bisaMinta = bisa(session?.role, "stok.minta_entitas");
  const [halaman, setHalaman] = useState(halamanAwal); // "transfer" | "permintaan"
  const [permintaan, setPermintaan] = useState([]);
  const [tabelPermintaanAda, setTabelPermintaanAda] = useState(true);
  const [rows, setRows] = useState([]);
  const [habisPakai, setHabisPakai] = useState([]); // stok barang habis pakai gudang ini (untuk form Buat Transfer)
  const [memuat, setMemuat] = useState(true);
  const [filter, setFilter] = useState("perlu");
  const [cari, setCari] = useState(""); // pencarian transfer (kode, entitas, SKU/nama barang, catatan, pembuat)
  const [modal, setModal] = useState(null); // {jenis: "buat"} | {jenis: "terima"|"tolak", t}
  const [proses, setProses] = useState(false);

  const namaEnt = useCallback(
    (kode) => (master?.entitas || []).find((e) => e.kode === kode)?.label || kode,
    [master]
  );

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      const e = encodeURIComponent(entSaya);
      const saring = superAppa ? "" : `or=(entitas_asal.eq.${e},entitas_tujuan.eq.${e})&`;
      setRows((await sb(`transfer_barang?${saring}order=created_at.desc&limit=300`)) || []);
      // Badge & banner notifikasi ikut disegarkan (setelah terima, tolak, kirim, dst).
      window.dispatchEvent(new Event("selma:transfer-berubah"));
    } catch (err) {
      showToast?.(err.message?.includes("transfer_barang") ? "Tabel transfer_barang belum dibuat — jalankan SQL migrasi dulu." : err.message, "err");
    }
    // Barang habis pakai dimuat terpisah: kalau gagal, transfer barang dagangan tetap jalan.
    try {
      setHabisPakai((await sbAll("perlengkapan_stok?select=id,kode,nama,satuan,stok&order=nama")) || []);
    } catch {
      setHabisPakai([]);
    }
    // Permintaan stok dimuat terpisah: kalau tabelnya belum dibuat, halaman Transfer tetap jalan.
    try {
      const e = encodeURIComponent(entSaya);
      const validator = bolehValidasiPusat(session?.role, entSaya);
      const saringP = superAppa ? "" : `or=(entitas_peminta.eq.${e},entitas_pemberi.eq.${e}${validator ? ",perlu_pusat.is.true" : ""})&`;
      const daftarP = (await sb(`permintaan_stok?${saringP}order=created_at.desc&limit=300`)) || [];
      // Yang belum lolos Pusat tidak ditampilkan ke cabang yang dimintai.
      setPermintaan(daftarP.filter((p) => validator || p.entitas_peminta === entSaya || !tertahanPusat(p)));
      setTabelPermintaanAda(true);
    } catch (err) {
      setTabelPermintaanAda(false);
      if (!/permintaan_stok/.test(err.message || "")) showToast?.(err.message, "err");
    } finally {
      setMemuat(false);
    }
  }, [entSaya, showToast, superAppa]);

  useEffect(() => {
    muat();
  }, [muat]);

  const perluTindakan = (t) =>
    (t.status === "dikirim" && t.entitas_tujuan === entSaya) ||
    (t.entitas_asal === entSaya && qtyKembali(t).length > 0 && t.status !== "dikirim");

  // Kalau kolom pencarian terisi, pencarian berlaku di SEMUA transfer (filter status diabaikan) supaya transfer lama
  // tidak "hilang" hanya karena tab-nya bukan "Perlu tindakan". Beberapa kata = semuanya harus cocok.
  const kataCari = cari.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const teksTransfer = (t) =>
    [
      t.kode,
      STATUS[t.status]?.label,
      namaEnt(t.entitas_asal),
      namaEnt(t.entitas_tujuan),
      t.catatan,
      t.dibuat_oleh_nama,
      ...(t.items || []).flatMap((it) => [it.sku, it.nama]),
    ]
      .filter((v) => v != null && v !== "")
      .join(" ")
      .toLowerCase();
  const tampil = rows.filter((t) =>
    kataCari.length > 0
      ? (() => {
          const teks = teksTransfer(t);
          return kataCari.every((k) => teks.includes(k));
        })()
      : filter === "perlu"
      ? perluTindakan(t)
      : filter === "masuk"
      ? t.entitas_tujuan === entSaya
      : filter === "keluar"
      ? t.entitas_asal === entSaya
      : true
  );
  const jumlahPerlu = rows.filter(perluTindakan).length;

  // Jalankan aksi dengan kunci "proses" + toast + muat ulang data stok & daftar.
  // Mengembalikan true kalau berhasil (dipakai PermintaanStok untuk menutup form-nya sendiri).
  const jalankan = async (fn, pesanSukses) => {
    if (proses) return false;
    setProses(true);
    try {
      await fn();
      showToast?.(pesanSukses);
      setModal(null);
      await Promise.all([muat(), reload?.()]);
      return true;
    } catch (e) {
      showToast?.(e.message || "Gagal memproses transfer", "err", 6000);
      return false;
    } finally {
      setProses(false);
    }
  };

  const jumlahPermintaanPerlu = permintaan.filter((p) => perluTindakanPermintaan(p, entSaya, session?.role)).length;

  const catatRiwayat = async (riwayat) => {
    if (!riwayat.length) return;
    try {
      await sb("stock_history", { method: "POST", body: JSON.stringify(riwayat) });
    } catch {
      showToast?.("Stok sudah benar, tapi riwayat stok gagal dicatat.", "warn", 5000);
    }
  };

  // ---------- Pengirim: buat transfer ----------
  // Inti pembuatan transfer (kurangi stok pengirim + catat transfer). Mengembalikan baris transfer.
  const buatInti = async (tujuan, daftar, catatan) => {
      const e = encodeURIComponent(entSaya);
      const kutip = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
      const daftarSku = daftar.filter((d) => !adalahHP(d));
      const daftarHP = daftar.filter(adalahHP);
      // Cek stok terbaru: barang dagangan (sku_stok) dan barang habis pakai (perlengkapan_stok).
      let petaStok = new Map();
      if (daftarSku.length) {
        const segar = await sb(`sku_stok?entitas=eq.${e}&sku=in.(${daftarSku.map((d) => kutip(d.sku)).join(",")})&select=sku,stok`);
        petaStok = new Map((segar || []).map((r) => [r.sku, Number(r.stok) || 0]));
        daftarSku.forEach((d) => {
          if ((petaStok.get(d.sku) ?? 0) < d.jumlah) throw new Error(`Stok ${d.sku} tidak cukup (tersisa ${petaStok.get(d.sku) ?? 0}).`);
        });
      }
      let petaHP = new Map();
      let petaHpp = new Map(); // id barang habis pakai -> HPP rata-rata per satuan (nilai persediaan)
      if (daftarHP.length) {
        const segarHP = await sbAll(`perlengkapan_stok?select=id,nama,satuan,stok&id=in.(${daftarHP.map((d) => d.id).join(",")})`);
        petaHP = new Map((segarHP || []).map((r) => [r.id, r]));
        // HPP dimuat terpisah: kalau view belum ada, transfer tetap jalan (hpp 0).
        const nilaiHP = await sbAll(`perlengkapan_nilai?select=perlengkapan_id,hpp_rata&order=perlengkapan_id&perlengkapan_id=in.(${daftarHP.map((d) => d.id).join(",")})`).catch(() => []);
        petaHpp = new Map((nilaiHP || []).map((r) => [r.perlengkapan_id, Number(r.hpp_rata) || 0]));
        daftarHP.forEach((d) => {
          const r = petaHP.get(d.id);
          if (!r) throw new Error(`Barang habis pakai "${d.nama}" tidak ditemukan di gudang Anda.`);
          if (Math.round((Number(r.stok) || 0) * 100) < Math.round(d.jumlah * 100)) {
            throw new Error(`Stok ${r.nama} tidak cukup (tersisa ${fmtQty(r.stok)} ${r.satuan || "pcs"}).`);
          }
        });
      }
      const items = daftar.map((d) => {
        if (adalahHP(d)) {
          const r = petaHP.get(d.id);
          return { jenis: "habis_pakai", sku: `${r.nama} (habis pakai)`, nama: r.nama, satuan: r.satuan || "pcs", qty: d.jumlah, qty_diterima: 0, hpp: bulat2(petaHpp.get(d.id)) };
        }
        // hpp = HPP per pcs saat transfer dibuat (dicatat supaya tidak ikut berubah kalau harga katalog berubah).
        const o = { sku: d.sku, qty: d.jumlah, qty_diterima: 0, hpp: Math.round(Number(d.src?.hpp) || 0) };
        // Kode harga label (grosir+tengah+ecer dalam ribuan) dicatat juga, untuk kolom Kode Harga di surat jalan.
        if (Number(d.src?.grosir) > 0) o.kode_harga = priceCode(d.src.grosir, d.src.tengah, d.src.ecer);
        TIPE_KODE_SKU.forEach((k) => {
          if (d.src[k]) o[k] = d.src[k];
        });
        return o;
      });
      // Catat transfernya dulu; kalau pengurangan stok gagal, dibatalkan lagi.
      const dibuat = await sb("transfer_barang", {
        method: "POST",
        body: JSON.stringify({
          kode: kodeTransfer(),
          entitas_asal: entSaya,
          entitas_tujuan: tujuan,
          items,
          catatan: catatan || null,
          dibuat_oleh: session?.username || null,
          dibuat_oleh_nama: session?.nama || session?.username || null,
        }),
      });
      const t = dibuat?.[0];
      const dikurangi = [];
      const riwayat = [];
      try {
        for (const d of daftarSku) {
          const sebelum = petaStok.get(d.sku);
          const hasil = await sb(`sku_stok?sku=eq.${encodeURIComponent(d.sku)}&entitas=eq.${e}&stok=eq.${sebelum}`, {
            method: "PATCH",
            body: JSON.stringify({ stok: sebelum - d.jumlah, updated_at: new Date().toISOString() }),
          });
          if (!hasil?.length) throw new Error(`Stok ${d.sku} berubah saat diproses. Muat ulang lalu coba lagi.`);
          dikurangi.push({ sku: d.sku, sebelum });
          riwayat.push({
            sku: d.sku, type: "keluar", qty_before: sebelum, qty_change: -d.jumlah, qty_after: sebelum - d.jumlah,
            note: `Transfer ke ${namaEnt(tujuan)} (${t.kode})`,
          });
        }
        // Barang habis pakai paling akhir: kalau langkah ini gagal tidak ada yang tersisa selain stok SKU (dibatalkan di bawah).
        if (daftarHP.length) {
          await sb("perlengkapan_mutasi", {
            method: "POST",
            body: JSON.stringify(
              daftarHP.map((d) => ({
                perlengkapan_id: d.id,
                tipe: "koreksi",
                jumlah: -bulat2(d.jumlah),
                tanggal: tglHariIni(),
                keterangan: `Transfer ke ${namaEnt(tujuan)} (${t.kode})`,
                hpp: bulat2(petaHpp.get(d.id)),
              }))
            ),
          });
        }
      } catch (err) {
        for (const u of dikurangi) {
          try {
            await sb(`sku_stok?sku=eq.${encodeURIComponent(u.sku)}&entitas=eq.${e}`, { method: "PATCH", body: JSON.stringify({ stok: u.sebelum }) });
          } catch {
            /* best effort */
          }
        }
        await sb(`transfer_barang?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ status: "dibatalkan", stok_dikembalikan: true }) }).catch(() => {});
        throw err;
      }
      await catatRiwayat(riwayat);
      // Samakan qty rak (FIFO) seperti Barang Keluar, supaya Peta Rak tidak menyimpang. (Hanya barang dagangan.)
      try {
        for (const d of daftarSku) {
          for (const r of rencanaKurangiRak(d.sku, d.jumlah, penempatan)) {
            await sb(`penempatan?id=eq.${r.id}`, { method: "PATCH", body: JSON.stringify({ qty: Math.max(r.qtyBaru, 0) }) });
            if (r.qtyBaru <= 0) {
              const baris = penempatan.find((p) => p.id === r.id);
              if (baris) await sb("rak_events", { method: "POST", body: JSON.stringify({ sku: d.sku, jenis: "keluar", rak_dari: baris.rak_code, rak_baru: null }) });
            }
          }
        }
      } catch {
        showToast?.("Stok sudah berkurang, tapi qty rak gagal disamakan. Cek Peta Rak.", "warn", 6000);
      }
      return t;
  };

  // Buat transfer. Kalau berasal dari PERMINTAAN stok (perm), permintaan "diklaim" dulu supaya
  // tidak bisa dipenuhi dua kali (klik ganda / dua perangkat), lalu ditautkan ke transfer yang jadi.
  // Kalau pembuatan transfer gagal, status permintaan dikembalikan ke "menunggu".
  // Surat jalan (PDF) otomatis terbuka begitu transfer jadi. Tab dibuka SEKARANG (masih di dalam klik
  // tombol) supaya tidak diblokir popup-blocker; PDF-nya diisi setelah transfer tersimpan.
  const buat = (tujuan, daftar, catatan, perm) => {
    const tab = window.open("", "_blank");
    const bukaSuratJalan = async (t) => {
      try {
        const { blob, nama } = await susunPdf("surat", t);
        tampilkanPdf(tab, blob, nama);
      } catch (err) {
        tab?.close();
        showToast?.(`Transfer ${t.kode} sudah dibuat, tapi surat jalan gagal dibuat otomatis. Klik tombol Surat Jalan di kartu transfer.`, "warn", 7000);
      }
    };
    return buatDanJalankan(tujuan, daftar, catatan, perm, bukaSuratJalan).then((ok) => {
      if (!ok) tab?.close(); // transfer gagal dibuat -> tutup tab kosong
      return ok;
    });
  };
  const buatDanJalankan = (tujuan, daftar, catatan, perm, setelahJadi) =>
    jalankan(async () => {
      if (!perm) {
        const baru = await buatInti(tujuan, daftar, catatan);
        if (baru) await setelahJadi(baru);
        return;
      }
      const klaim = await sb(`permintaan_stok?id=eq.${perm.id}&status=eq.menunggu`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "diproses",
          diproses_oleh_nama: session?.nama || session?.username || null,
          diproses_at: new Date().toISOString(),
        }),
      });
      if (!klaim?.length) throw new Error("Permintaan ini sudah dibatalkan peminta atau diproses. Muat ulang.");
      let t;
      try {
        t = await buatInti(tujuan, daftar, catatan);
      } catch (err) {
        await sb(`permintaan_stok?id=eq.${perm.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "menunggu", diproses_oleh_nama: null, diproses_at: null }),
        }).catch(() => {});
        throw err;
      }
      try {
        // permSku: nama item di permintaan (barang habis pakai dicocokkan lewat nama, penulisannya bisa beda dari gudang pengirim).
        const dikirim = new Map(daftar.map((d) => [d.permSku || d.sku, d.jumlah]));
        await sb(`permintaan_stok?id=eq.${perm.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            transfer_id: String(t.id),
            transfer_kode: t.kode,
            items: (perm.items || []).map((it) => ({ ...it, qty_dikirim: dikirim.get(it.sku) || 0 })),
          }),
        });
      } catch {
        showToast?.(`Transfer ${t.kode} sudah dibuat, tapi tautan ke permintaan ${perm.kode} gagal disimpan. Barang tetap terkirim normal.`, "warn", 7000);
      }
      if (t) await setelahJadi(t);
    }, perm ? "Permintaan disetujui — barang dikirim, menunggu konfirmasi penerima" : "Transfer dibuat — menunggu konfirmasi penerima");

  // ---------- Penerima: terima ----------
  const terima = (t, qtyMap, catatan, kodeInput) =>
    jalankan(async () => {
      // Penerimaan DITOLAK kalau kode terima (dari surat jalan) tidak ada / salah — dicek di sini,
      // bukan hanya di form, jadi tidak bisa dilewati.
      if (!samaKode(kodeInput, kodeTerima(t))) throw new Error("Kode terima dari surat jalan belum dimasukkan atau salah. Barang tidak bisa diterima.");
      // Qty diterima WAJIB diisi untuk setiap SKU (hasil hitung fisik penerima, tidak terisi otomatis).
      if (t.items.some((it) => qtyMap[it.sku] === "" || qtyMap[it.sku] === undefined)) throw new Error("Isi qty diterima untuk semua SKU (isi 0 kalau tidak ada yang datang).");
      const items = t.items.map((it) => ({ ...it, qty_diterima: Math.min(Math.max(Number(qtyMap[it.sku]) || 0, 0), Number(it.qty)) }));
      if (items.every((it) => !it.qty_diterima)) throw new Error("Isi qty diterima minimal satu barang, atau pakai Tolak.");
      const selisih = items.some((it) => it.qty_diterima < Number(it.qty));
      if (selisih && !String(catatan || "").trim()) throw new Error("Ada selisih qty — isi catatan alasan selisihnya.");
      // "Klaim" dulu supaya tidak bisa diterima dua kali (mis. klik ganda / dua perangkat).
      const klaim = await sb(`transfer_barang?id=eq.${t.id}&status=eq.dikirim`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "diterima", items, catatan_terima: catatan || null, stok_dikembalikan: !selisih,
          diterima_oleh_nama: session?.nama || session?.username || null, diterima_at: new Date().toISOString(),
        }),
      });
      if (!klaim?.length) throw new Error("Transfer ini sudah diproses atau dibatalkan pengirim. Muat ulang.");
      try {
        const diterima = items.filter((it) => it.qty_diterima > 0);
        const dSku = diterima.filter((it) => !adalahHP(it));
        const dHP = diterima.filter(adalahHP);
        const catatanStok = `Transfer dari ${namaEnt(t.entitas_asal)} (${t.kode})`;
        let hasilSku = null;
        if (dSku.length) hasilSku = await tambahStokBanyak(dSku.map((it) => ({ ...it, jumlah: it.qty_diterima, catatan: catatanStok })), master);
        if (dHP.length) {
          try {
            await tambahHabisPakai(dHP.map((it) => ({ nama: it.nama, satuan: it.satuan, jumlah: it.qty_diterima, catatan: catatanStok, hpp: it.hpp })));
          } catch (e2) {
            await hasilSku?.undo();
            throw e2;
          }
        }
        if (hasilSku) await catatRiwayat(hasilSku.riwayat);
        // SKU yang BARU di gudang penerima langsung masuk antrean Pemotretan (tab Foto Baru) supaya
        // difoto lalu diunggah ke marketplace. SKU yang sudah ada cukup bertambah stoknya (di atas).
        // Stok sudah ditambah di atas — baris ini hanya penanda tahap, tidak mengubah stok lagi.
        // Kalau gagal, penerimaan tetap sah (stok sudah masuk); cukup beri peringatan.
        if (hasilSku?.skuBaru?.length) {
          try {
            const tgl = hariIniLokal();
            await sb("items", {
              method: "POST",
              body: JSON.stringify(hasilSku.skuBaru.map((b) => ({ tanggal: tgl, gudang: "Transfer", jumlah: b.jumlah, sku: b.sku, stage: "verifikasi" }))),
            });
          } catch (e3) {
            showToast?.(`Barang diterima, tapi ${hasilSku.skuBaru.length} SKU baru gagal masuk antrean Pemotretan: ${e3.message || "gagal"}`, "warn", 8000);
          }
        }
      } catch (e) {
        await sb(`transfer_barang?id=eq.${t.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "dikirim", items: t.items, catatan_terima: null, stok_dikembalikan: false, diterima_oleh_nama: null, diterima_at: null }),
        }).catch(() => {});
        throw e;
      }
    }, "Barang diterima, stok bertambah. SKU baru masuk antrean Pemotretan.");

  const tolak = (t, alasan) =>
    jalankan(async () => {
      if (!alasan.trim()) throw new Error("Isi alasan penolakan.");
      const klaim = await sb(`transfer_barang?id=eq.${t.id}&status=eq.dikirim`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "ditolak", catatan_terima: alasan.trim(),
          diterima_oleh_nama: session?.nama || session?.username || null, diterima_at: new Date().toISOString(),
        }),
      });
      if (!klaim?.length) throw new Error("Transfer ini sudah diproses atau dibatalkan pengirim. Muat ulang.");
    }, "Transfer ditolak — pengirim perlu mengembalikan stok");

  // ---------- Pengirim: kembalikan stok (batal / ditolak / selisih) ----------
  const kembalikan = async (t) => {
    const daftar = qtyKembali(t);
    if (!daftar.length) return;
    const klaim = await sb(`transfer_barang?id=eq.${t.id}&stok_dikembalikan=eq.false`, {
      method: "PATCH",
      body: JSON.stringify({ stok_dikembalikan: true }),
    });
    if (!klaim?.length) throw new Error("Stok transfer ini sudah dikembalikan.");
    try {
      const catatanStok = `Pengembalian transfer ${t.kode} ke ${namaEnt(t.entitas_tujuan)} (${STATUS[t.status]?.label})`;
      const dSku = daftar.filter((it) => !adalahHP(it));
      const dHP = daftar.filter(adalahHP);
      let hasilSku = null;
      if (dSku.length) hasilSku = await tambahStokBanyak(dSku.map((it) => ({ ...it, jumlah: it.kembali, catatan: catatanStok })), master);
      if (dHP.length) {
        try {
          await tambahHabisPakai(dHP.map((it) => ({ nama: it.nama, satuan: it.satuan, jumlah: it.kembali, catatan: catatanStok, hpp: it.hpp })));
        } catch (e2) {
          await hasilSku?.undo();
          throw e2;
        }
      }
      if (hasilSku) await catatRiwayat(hasilSku.riwayat);
    } catch (e) {
      await sb(`transfer_barang?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ stok_dikembalikan: false }) }).catch(() => {});
      throw e;
    }
  };

  const batalkan = (t) =>
    jalankan(async () => {
      const klaim = await sb(`transfer_barang?id=eq.${t.id}&status=eq.dikirim`, { method: "PATCH", body: JSON.stringify({ status: "dibatalkan" }) });
      if (!klaim?.length) throw new Error("Transfer ini sudah diterima/ditolak penerima, tidak bisa dibatalkan.");
      await kembalikan({ ...t, status: "dibatalkan" });
    }, "Transfer dibatalkan, stok dikembalikan");

  const kembalikanStok = (t) => jalankan(() => kembalikan(t), "Stok dikembalikan ke gudang");

  // ---------- Pengirim: HAPUS transfer (stok dibalikkan ke kondisi semula) ----------
  // dikirim            -> stok pengirim dikembalikan penuh
  // ditolak/dibatalkan -> sisa stok yang belum dikembalikan dikembalikan
  // diterima           -> stok penerima ditarik lagi (qty_diterima) + stok pengirim dikembalikan
  // Baris transfer dihapus DULU (hanya satu perangkat yang bisa mendapat baris itu = kunci anti ganda);
  // kalau pembalikan stok gagal, stok dibatalkan dan baris transfer dimasukkan lagi.
  const hapusInti = async (t) => {
      if (!bisaHapus) throw new Error("Role Anda tidak punya akses menghapus transfer antar entitas.");
      if (t.entitas_asal !== entSaya && !superAppa) throw new Error("Transfer hanya bisa dihapus oleh pengirim.");
      const { ambil, kembali } = rencanaHapus(t);
      // Barang habis pakai ditarik / dikembalikan lewat mutasi "koreksi" di PT yang bersangkutan
      // (tambahHabisPakai menulis ke PT mana pun), jadi tidak lagi harus lewat akun PT itu sendiri.
      const ambilSku = ambil.filter((d) => !d.hp);
      const ambilHP = ambil.filter((d) => d.hp);
      const kembaliSku = kembali.filter((d) => !d.hp);
      const kembaliHP = kembali.filter((d) => d.hp);
      if (ambilHP.length) await cekStokHabisPakai(t.entitas_tujuan, ambilHP, namaEnt(t.entitas_tujuan));
      if (ambilSku.length) {
        const kutip = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
        const ada = await sb(`sku_stok?entitas=eq.${encodeURIComponent(t.entitas_tujuan)}&sku=in.(${ambilSku.map((d) => kutip(d.sku)).join(",")})&select=sku,stok`);
        const peta = new Map((ada || []).map((r) => [r.sku, Number(r.stok) || 0]));
        const kurang = ambilSku.filter((d) => (peta.get(d.sku) ?? 0) < d.jumlah);
        if (kurang.length) {
          throw new Error(
            `Tidak bisa dihapus: stok di ${namaEnt(t.entitas_tujuan)} sudah tidak cukup untuk ditarik kembali (${kurang
              .map((d) => `${d.sku}: perlu ${d.jumlah}, tersisa ${peta.get(d.sku) ?? 0}`)
              .join("; ")}). Minta penerima mengembalikan barangnya dulu.`
          );
        }
      }
      const dihapus = await sb(`transfer_barang?id=eq.${t.id}`, { method: "DELETE" });
      if (!dihapus?.length) throw new Error("Transfer sudah terhapus di perangkat lain, atau database menolak DELETE pada tabel transfer_barang (cek kebijakan RLS). Muat ulang.");
      const baris = dihapus[0];
      let penerima = null;
      let pengirim = null;
      let penerimaHP = null;
      let pengirimHP = null;
      try {
        if (ambilSku.length) {
          penerima = await terapkanDeltaStok(
            t.entitas_tujuan,
            ambilSku.map((d) => ({ sku: d.sku, delta: -d.jumlah, catatan: `Transfer ${t.kode} dari ${namaEnt(t.entitas_asal)} dihapus — barang ditarik kembali` }))
          );
        }
        if (kembaliSku.length) {
          pengirim = await terapkanDeltaStok(
            t.entitas_asal,
            kembaliSku.map((d) => ({ sku: d.sku, delta: d.jumlah, catatan: `Transfer ${t.kode} ke ${namaEnt(t.entitas_tujuan)} dihapus — stok dikembalikan` }))
          );
        }
        if (ambilHP.length) {
          penerimaHP = await tambahHabisPakai(
            ambilHP.map((d) => ({ nama: d.nama, satuan: d.satuan, jumlah: -d.jumlah, hpp: d.hpp, catatan: `Transfer ${t.kode} dari ${namaEnt(t.entitas_asal)} dihapus — barang ditarik kembali` })),
            t.entitas_tujuan
          );
        }
        if (kembaliHP.length) {
          pengirimHP = await tambahHabisPakai(
            kembaliHP.map((d) => ({ nama: d.nama, satuan: d.satuan, jumlah: d.jumlah, hpp: d.hpp, catatan: `Transfer ${t.kode} ke ${namaEnt(t.entitas_tujuan)} dihapus — stok dikembalikan` })),
            t.entitas_asal
          );
        }
      } catch (e) {
        await pengirimHP?.undo();
        await penerimaHP?.undo();
        await pengirim?.undo();
        await penerima?.undo();
        try {
          await sb("transfer_barang", { method: "POST", body: JSON.stringify(baris) });
        } catch {
          showToast?.(`Pembalikan stok gagal dan transfer ${t.kode} tidak bisa dipulihkan otomatis. Hubungi admin sebelum mencoba lagi.`, "err", 8000);
        }
        throw e;
      }
      await catatRiwayat([...(penerima?.riwayat || []), ...(pengirim?.riwayat || [])]);
  };
  const hapus = (t) => jalankan(() => hapusInti(t), "Transfer dihapus, stok dikembalikan ke semula");

  // ---------- HAPUS permintaan stok: transfer terkait ikut dihapus dan stoknya dibalikkan ----------
  // Permintaan yang belum punya transfer (ditolak / dibatalkan) hanya dihapus barisnya.
  const cariTransferPermintaan = async (p) => {
    if (!p.transfer_id) return null;
    const ada = rows.find((r) => String(r.id) === String(p.transfer_id));
    if (ada) return ada;
    const hasil = await sb(`transfer_barang?id=eq.${encodeURIComponent(p.transfer_id)}`);
    return hasil?.[0] || null;
  };
  const hapusPermintaan = (p) =>
    jalankan(async () => {
      if (!(superAppa || bisaHapus)) throw new Error("Role Anda tidak punya akses menghapus riwayat permintaan.");
      const t = await cariTransferPermintaan(p);
      if (t) await hapusInti(t); // gagal di sini -> permintaan tidak ikut terhapus
      const dihapus = await sb(`permintaan_stok?id=eq.${p.id}`, { method: "DELETE" });
      if (!dihapus?.length) throw new Error(`${t ? `Transfer ${t.kode} sudah dihapus dan stok dikembalikan, tapi ` : ""}permintaan tidak bisa dihapus: sudah terhapus di perangkat lain, atau database menolak DELETE pada tabel permintaan_stok (cek kebijakan RLS). Muat ulang.`);
    }, p.transfer_id ? "Permintaan dan transfernya dihapus, stok dikembalikan ke semula" : "Riwayat permintaan dihapus");
  const konfirmasiHapusPermintaan = async (p) => {
    let t = null;
    try {
      t = await cariTransferPermintaan(p);
    } catch (err) {
      showToast?.(err.message || "Gagal memeriksa transfer terkait", "err");
      return;
    }
    const baris = [`Hapus permintaan ${p.kode}?`];
    if (t) {
      const { ambil, kembali } = rencanaHapus(t);
      const tot = (l) => l.reduce((a, d) => a + d.jumlah, 0);
      baris.push(`• Transfer ${t.kode} ikut dihapus.`);
      if (ambil.length) baris.push(`• Stok di ${namaEnt(t.entitas_tujuan)} DITARIK kembali ${tot(ambil)}.`);
      if (kembali.length) baris.push(`• Stok ${t.entitas_asal === entSaya ? "gudang Anda" : namaEnt(t.entitas_asal)} dikembalikan ${tot(kembali)}.`);
      if (!ambil.length && !kembali.length) baris.push("• Tidak ada stok yang perlu diubah (sudah dikembalikan sebelumnya).");
      baris.push("Qty di Peta Rak tidak diubah otomatis.");
    } else {
      baris.push("• Belum ada transfer, stok tidak berubah.");
    }
    if (window.confirm(baris.join("\n"))) hapusPermintaan(p);
  };

  const konfirmasiHapus = (t) => {
    const { ambil, kembali } = rencanaHapus(t);
    const tot = (l) => l.reduce((a, d) => a + d.jumlah, 0);
    const baris = [`Hapus transfer ${t.kode}?`];
    if (ambil.length) baris.push(`• Stok di ${namaEnt(t.entitas_tujuan)} DITARIK kembali ${tot(ambil)} pcs.`);
    if (kembali.length) baris.push(`• Stok ${t.entitas_asal === entSaya ? "gudang Anda" : namaEnt(t.entitas_asal)} dikembalikan ${tot(kembali)} pcs.`);
    if (!ambil.length && !kembali.length) baris.push("• Tidak ada stok yang perlu diubah (sudah dikembalikan sebelumnya).");
    baris.push("Qty di Peta Rak tidak diubah otomatis. Riwayat transfer ini hilang dari daftar.");
    if (window.confirm(baris.join("\n"))) hapus(t);
  };

  // ---------- Cetak surat jalan / label paket (PDF, lib/PdfTransfer.js) ----------
  // Susun PDF surat jalan / label paket untuk satu transfer (dipakai tombol cetak & pembuatan otomatis).
  const susunPdf = async (jenis, t) => {
    const { buatSuratJalan, buatLabelPaket } = await import("../lib/PdfTransfer");
    // Transfer lama belum menyimpan kode_harga: ambil dari harga SKU saat ini (kalau gagal, kolom Kode Harga tidak tampil).
    if (jenis === "surat") {
      const tanpa = (t.items || []).filter((it) => it.kode_harga == null && it.jenis !== "habis_pakai" && it.sku);
      if (tanpa.length) {
        try {
          const kutip = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
          const rows = await sbAll(`sku_master?select=sku,grosir,tengah,ecer&sku=in.(${tanpa.map((it) => kutip(it.sku)).join(",")})`);
          const peta = new Map((rows || []).map((r) => [r.sku, r]));
          t = { ...t, items: t.items.map((it) => {
            const r = it.kode_harga == null ? peta.get(it.sku) : null;
            return r && Number(r.grosir) > 0 ? { ...it, kode_harga: priceCode(r.grosir, r.tengah, r.ecer) } : it;
          }) };
        } catch { /* abaikan: surat jalan tetap dicetak tanpa kode harga */ }
      }
    }
    // Logo pengirim: yang diunggah di profil perusahaan (PT Selma cadangannya logo bawaan di kode).
    const modLogo = jenis === "surat" ? await import("../lib/logoEntitas") : null;
    const logo = modLogo ? (await modLogo.ambilLogoPdf(master, t.entitas_asal)) || undefined : undefined;
    if (modLogo && !logo && modLogo.logoUrlEntitas(master, t.entitas_asal)) {
      showToast?.("Logo perusahaan pengirim gagal dimuat, surat jalan dicetak tanpa logo. Cek koneksi lalu cetak ulang.", "warn", 6000);
    }
    const pengirim = { nama: namaUsahaEntitas(master, t.entitas_asal), alamat: alamatEntitas(master, t.entitas_asal), telepon: teleponEntitas(master, t.entitas_asal), logo };
    const penerima = { nama: namaUsahaEntitas(master, t.entitas_tujuan), alamat: alamatEntitas(master, t.entitas_tujuan), telepon: teleponEntitas(master, t.entitas_tujuan) };
    return jenis === "surat" ? buatSuratJalan({ t, pengirim, penerima }) : buatLabelPaket({ t, pengirim, penerima });
  };
  // Tampilkan PDF di tab yang sudah dibuka; kalau popup diblokir browser, jatuh ke unduh biasa.
  const tampilkanPdf = (tab, blob, nama) => {
    const url = URL.createObjectURL(blob);
    if (tab) {
      tab.location.href = url; // langsung terbuka di tab baru (bisa dicetak / disimpan dari sana)
    } else {
      const a = document.createElement("a");
      a.href = url;
      a.download = nama;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const [cetakId, setCetakId] = useState(null);
  // Kartu transfer: daftar barang dilipat (hanya beberapa baris pertama) supaya transfer berisi puluhan SKU tidak memanjang.
  const [terbuka, setTerbuka] = useState(() => new Set());
  const JUMLAH_RINGKAS = 4;
  const toggleTerbuka = (id) =>
    setTerbuka((p) => {
      const n = new Set(p);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const cetak = async (jenis, t) => {
    if (cetakId) return;
    setCetakId(`${jenis}-${t.id}`);
    // Tab dibuka SEKARANG (saat klik) supaya tidak diblokir popup-blocker; PDF diisi setelah jadi.
    const tab = window.open("", "_blank");
    try {
      const { blob, nama } = await susunPdf(jenis, t);
      tampilkanPdf(tab, blob, nama);
    } catch (e) {
      tab?.close();
      showToast?.(e?.message || "Gagal membuat PDF", "err");
    } finally {
      setCetakId(null);
    }
  };

  return (
    <div>
      <div className="flex gap-2 mb-4 bg-slate-900 border border-slate-800 rounded-lg p-1 max-w-sm">
        {[
          ["transfer", "Transfer Barang", jumlahPerlu],
          ["permintaan", "Permintaan Stok", jumlahPermintaanPerlu],
        ].map(([k, l, n]) => (
          <button
            key={k}
            onClick={() => setHalaman(k)}
            className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-medium py-1.5 rounded-md transition ${
              halaman === k ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {l}
            {n > 0 && <span className={`text-[10px] px-1.5 rounded-full ${halaman === k ? "bg-slate-950/25" : "bg-amber-500/20 text-amber-300"}`}>{n}</span>}
          </button>
        ))}
      </div>

      {halaman === "permintaan" ? (
        <PermintaanStok
          rows={permintaan}
          transfers={rows}
          habisPakai={habisPakai}
          entSaya={entSaya}
          namaEnt={namaEnt}
          skuMaster={skuMaster}
          master={master}
          session={session}
          bisaMinta={bisaMinta}
          bisaKirim={bisaTransfer}
          bisaHapus={superAppa || bisaHapus}
          onHapus={konfirmasiHapusPermintaan}
          proses={proses}
          jalankan={jalankan}
          muat={muat}
          memuat={memuat}
          tabelAda={tabelPermintaanAda}
          onSetujui={(p) => setModal({ jenis: "buat", permintaan: p })}
        />
      ) : (
      <>
      <PageHeader
        title="Transfer Barang Antar Entitas"
        description="Kirim stok gudang (barang dagangan maupun barang habis pakai) ke Holding atau perusahaan lain di grup. Kode SKU sama di semua perusahaan. Stok pengirim berkurang saat dikirim; stok penerima bertambah setelah penerima mengonfirmasi."
        action={
          <div className="flex items-center gap-2">
            <button onClick={muat} title="Muat ulang" className="p-2 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800">
              <RefreshCw size={14} className={memuat ? "animate-spin" : ""} />
            </button>
            {bisaTransfer && (
              <button
                onClick={() => setModal({ jenis: "buat" })}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-md bg-amber-500 text-slate-900 hover:bg-amber-400"
              >
                <Plus size={14} /> Buat Transfer
              </button>
            )}
          </div>
        }
      />

      <div className="flex items-center gap-2 mb-3 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-md">
        <Search size={14} className="text-slate-500" />
        <input
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          placeholder="Cari transfer: kode, SKU / nama barang, entitas, catatan…"
          className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
        />
        {cari && (
          <button type="button" onClick={() => setCari("")} className="text-slate-500 hover:text-slate-300" title="Hapus pencarian">
            <X size={14} />
          </button>
        )}
      </div>
      {kataCari.length > 0 && (
        <p className="text-[11px] text-slate-500 mb-3 -mt-1">
          Mencari di semua transfer · {tampil.length} hasil
        </p>
      )}

      <div className={`flex flex-wrap gap-2 mb-4 ${kataCari.length > 0 ? "opacity-40 pointer-events-none" : ""}`}>
        {[
          ["perlu", `Perlu tindakan${jumlahPerlu ? ` (${jumlahPerlu})` : ""}`],
          ["masuk", "Masuk"],
          ["keluar", "Keluar"],
          ["semua", "Semua"],
        ].map(([k, l]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`text-xs px-3 py-1.5 rounded-full border ${filter === k ? "bg-amber-500/15 border-amber-500/40 text-amber-300" : "border-slate-700 text-slate-400 hover:bg-slate-800"}`}
          >
            {l}
          </button>
        ))}
      </div>

      {memuat && !rows.length ? (
        <div className="text-sm text-slate-500 py-10 text-center">Memuat…</div>
      ) : tampil.length === 0 ? (
        <EmptyState label={kataCari.length > 0 ? "Tidak ada transfer yang cocok dengan pencarian." : filter === "perlu" ? "Tidak ada transfer yang perlu ditindaklanjuti." : "Belum ada transfer."} />
      ) : (
        <div className="space-y-3">
          {tampil.map((t) => {
            const keluar = t.entitas_asal === entSaya;
            const kembali = keluar ? qtyKembali(t) : [];
            const totalQty = (t.items || []).reduce((a, it) => a + (Number(it.qty) || 0), 0);
            const nilaiHpp = nilaiHppTransfer(t);
            return (
              <div key={t.id} className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-800">
                  <span className="font-mono text-xs text-slate-300">{t.kode}</span>
                  <Badge color={STATUS[t.status]?.color}>{STATUS[t.status]?.label}</Badge>
                  <span className="flex items-center gap-1.5 text-sm text-slate-200 ml-1">
                    {namaEnt(t.entitas_asal)} <ArrowRight size={13} className="text-slate-500" /> {namaEnt(t.entitas_tujuan)}
                  </span>
                  <span className="ml-auto text-[11px] text-slate-500">
                    {fmtWaktu(t.created_at)}
                    {t.dibuat_oleh_nama ? ` · ${t.dibuat_oleh_nama}` : ""}
                  </span>
                </div>
                <div className="px-4 py-2">
                  {(terbuka.has(t.id) ? t.items || [] : (t.items || []).slice(0, JUMLAH_RINGKAS)).map((it) => (
                    <div key={it.sku} className="flex items-center justify-between py-1 text-xs">
                      <span className="text-slate-300 truncate">
                        <LabelItem it={it} />
                      </span>
                      <span className="text-slate-400 shrink-0 ml-3">
                        {t.status === "diterima" ? `${fmtQty(it.qty_diterima)} dari ${fmtQty(it.qty)} ${satuanItem(it)}` : `${fmtQty(it.qty)} ${satuanItem(it)}`}
                        {it.hpp != null ? ` · ${adalahHP(it) ? "Harga beli" : "HPP"} ${fmtRp(it.hpp)}` : ""}
                      </span>
                    </div>
                  ))}
                  {(t.items || []).length > JUMLAH_RINGKAS && (
                    <button
                      type="button"
                      onClick={() => toggleTerbuka(t.id)}
                      className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 py-1"
                    >
                      {terbuka.has(t.id) ? "Sembunyikan" : `Lihat ${(t.items || []).length - JUMLAH_RINGKAS} barang lainnya`}
                    </button>
                  )}
                  <div className="text-[11px] text-slate-500 mt-1">
                    {(t.items || []).some(adalahHP) ? `${(t.items || []).length} barang · total qty ${fmtQty(totalQty)}` : `${(t.items || []).length} SKU · ${totalQty} pcs`}
                    {nilaiHpp != null ? ` · ${(t.items || []).some(adalahHP) ? "Nilai" : "Nilai HPP"} ${fmtRp(nilaiHpp)}` : ""}
                    {t.catatan ? ` · Catatan: ${t.catatan}` : ""}
                  </div>
                  {t.diterima_at && (
                    <div className="text-[11px] text-slate-500">
                      {STATUS[t.status]?.label} {fmtWaktu(t.diterima_at)}
                      {t.diterima_oleh_nama ? ` oleh ${t.diterima_oleh_nama}` : ""}
                      {t.catatan_terima ? ` · ${t.catatan_terima}` : ""}
                    </div>
                  )}
                </div>
                {keluar && bisaTransfer && (
                <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-slate-800">
                  <button
                    disabled={!!cetakId}
                    onClick={() => cetak("surat", t)}
                    className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-slate-600 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    <FileText size={13} /> {cetakId === `surat-${t.id}` ? "Membuat…" : "Surat Jalan"}
                  </button>
                  <button
                    disabled={!!cetakId}
                    onClick={() => cetak("label", t)}
                    className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-slate-600 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    <Tag size={13} /> {cetakId === `label-${t.id}` ? "Membuat…" : "Label Paket"}
                  </button>
                </div>
                )}
                {bisaTransfer && (
                  <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-slate-800">
                    {t.status === "dikirim" && !keluar && (
                      <>
                        <button onClick={() => setModal({ jenis: "terima", t })} className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25">
                          <PackageCheck size={13} /> Terima Barang
                        </button>
                        <button onClick={() => setModal({ jenis: "tolak", t })} className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10">
                          <PackageX size={13} /> Tolak
                        </button>
                      </>
                    )}
                    {t.status === "dikirim" && keluar && (
                      <button
                        disabled={proses}
                        onClick={() => window.confirm(`Batalkan transfer ${t.kode}? Stok akan dikembalikan ke gudang Anda.`) && batalkan(t)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-slate-600 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                      >
                        <Trash2 size={13} /> Batalkan
                      </button>
                    )}
                    {keluar && t.status !== "dikirim" && kembali.length > 0 && (
                      <button
                        disabled={proses}
                        onClick={() => kembalikanStok(t)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        <Undo2 size={13} /> Kembalikan {kembali.reduce((a, it) => a + it.kembali, 0)} pcs ke stok
                      </button>
                    )}
                    {(keluar || superAppa) && bisaHapus && (
                      <button
                        disabled={proses}
                        onClick={() => konfirmasiHapus(t)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 disabled:opacity-40 ml-auto"
                      >
                        <Trash2 size={13} /> Hapus dan kembalikan
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      </>
      )}

      {modal?.jenis === "buat" && (
        <FormBuat
          skuMaster={skuMaster} habisPakai={habisPakai} master={master} entSaya={entSaya} saving={proses} onClose={() => setModal(null)}
          awal={modal.permintaan ? awalDariPermintaan(modal.permintaan, skuMaster, namaEnt, habisPakai) : null}
          onSubmit={(tujuan, daftar, catatan) => buat(tujuan, daftar, catatan, modal.permintaan)}
        />
      )}
      {modal?.jenis === "terima" && <FormTerima t={modal.t} namaEnt={namaEnt} saving={proses} onClose={() => setModal(null)} onSubmit={terima} />}
      {modal?.jenis === "tolak" && <FormTolak t={modal.t} saving={proses} onClose={() => setModal(null)} onSubmit={tolak} />}
    </div>
  );
}

// Isi awal form transfer saat menyetujui PERMINTAAN stok: tujuan terkunci ke peminta, qty = yang
// diminta (dibatasi stok yang ada, boleh dikurangi lagi). SKU yang stoknya kosong tidak ikut dan
// ditampilkan sebagai peringatan.
function awalDariPermintaan(p, skuMaster, namaEnt, habisPakai = []) {
  const pilih = [];
  const kosong = [];
  for (const it of p.items || []) {
    // Barang habis pakai: dicocokkan lewat NAMA dengan barang habis pakai di gudang ini.
    if (adalahHP(it)) {
      const k = (n) => String(n || "").trim().toLowerCase();
      const srcHP = habisPakai.find((h) => k(h.nama) === k(it.nama));
      const stokHP = Number(srcHP?.stok) || 0;
      if (!srcHP || stokHP <= 0) kosong.push(it.nama);
      else pilih.push({ jenis: "habis_pakai", permSku: it.sku, src: srcHP, jumlah: Math.min(Number(it.qty) || 0, stokHP), minta: Number(it.qty) || 0 });
      continue;
    }
    const src = skuMaster.find((s) => s.sku === it.sku);
    const stok = Number(src?.stok) || 0;
    if (!src || stok <= 0) kosong.push(it.sku);
    else pilih.push({ src, jumlah: Math.min(Number(it.qty) || 0, stok), minta: Number(it.qty) || 0 });
  }
  return { tujuan: p.entitas_peminta, pilih, kosong, catatan: `Permintaan ${p.kode} dari ${namaEnt(p.entitas_peminta)}${p.catatan ? ` — ${p.catatan}` : ""}`, kode: p.kode };
}

const kunciPilih = (p) => `${p.jenis === "habis_pakai" ? "hp" : "sku"}-${p.src.id}`;

function FormBuat({ skuMaster, habisPakai = [], master, entSaya, saving, onClose, onSubmit, awal }) {
  // Holding memegang stok (Master Barang), jadi Holding juga bisa jadi tujuan/pengirim transfer.
  const pilihanTujuan = (master?.entitas || []).filter(
    (e) => e.kode !== entSaya && !fiturMatiEntitas(master, e.kode).includes("stok")
  );
  const [tujuan, setTujuan] = useState(awal?.tujuan || "");
  const [catatan, setCatatan] = useState(awal?.catatan || "");
  const [jenisCari, setJenisCari] = useState("sku"); // "sku" = barang dagangan | "habis_pakai"
  const [q, setQ] = useState("");
  const [pilih, setPilih] = useState(awal?.pilih || []); // [{src, jumlah, minta?, jenis?}]
  const modeHP = jenisCari === "habis_pakai";

  const hasil = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return [];
    const terpilih = new Set(pilih.map(kunciPilih));
    if (modeHP) {
      return habisPakai
        .filter((h) => Number(h.stok) > 0 && !terpilih.has(`hp-${h.id}`) && String(h.nama || "").toLowerCase().includes(k))
        .slice(0, 8);
    }
    return skuMaster
      .filter((s) => !s.nonaktif && Number(s.stok) > 0 && !terpilih.has(`sku-${s.id}`) && s.sku.toLowerCase().includes(k))
      .slice(0, 8);
  }, [q, skuMaster, habisPakai, pilih, modeHP]);

  const ubahJumlah = (kunci, v) =>
    setPilih((l) =>
      l.map((p) => {
        if (kunciPilih(p) !== kunci) return p;
        const maks = Number(p.src.stok);
        const angka = p.jenis === "habis_pakai" ? bulat2(v) : Math.floor(Number(v) || 0);
        return { ...p, jumlah: Math.min(Math.max(angka, 0), maks) };
      })
    );

  const valid = tujuan && pilih.length > 0 && pilih.every((p) => p.jumlah > 0);

  return (
    <ModalShell title={awal ? `Setujui & Kirim — ${awal.kode}` : "Buat Transfer Antar Entitas"} onClose={onClose} maxWidth="max-w-xl">
      {awal && (
        <div className="text-xs text-slate-400 mb-3">
          Qty sudah terisi sesuai permintaan. Kurangi kalau stok tidak cukup; barang dikirim lewat transfer biasa (surat jalan + kode terima).
          {awal.kosong.length > 0 && (
            <div className="text-amber-400 mt-1">Stok kosong, tidak ikut dikirim: {awal.kosong.join(", ")}</div>
          )}
        </div>
      )}
      <Field label="Kirim ke">
        <select value={tujuan} onChange={(e) => setTujuan(e.target.value)} disabled={!!awal} className={inputClass}>
          <option value="">Pilih perusahaan tujuan…</option>
          {pilihanTujuan.map((e) => (
            <option key={e.kode} value={e.kode}>
              {e.label || e.kode}
            </option>
          ))}
        </select>
      </Field>

      {!awal && (
        <div className="flex gap-1 mb-2 bg-slate-900 border border-slate-800 rounded-lg p-1">
          {[
            ["sku", "Barang Dagangan (SKU)"],
            ["habis_pakai", "Barang Habis Pakai"],
          ].map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setJenisCari(k);
                setQ("");
              }}
              className={`flex-1 text-xs font-medium py-1.5 rounded-md transition ${jenisCari === k ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"}`}
            >
              {l}
            </button>
          ))}
        </div>
      )}

      <Field label={modeHP ? "Cari barang habis pakai (hanya yang stoknya ada)" : "Cari SKU (hanya yang stoknya ada)"}>
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2">
          <Search size={14} className="text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={modeHP ? "Ketik nama barang, mis. lakban…" : "Ketik kode SKU…"}
            className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
          />
        </div>
      </Field>
      {modeHP && habisPakai.length === 0 && (
        <div className="text-[11px] text-slate-500 mb-3">Belum ada barang habis pakai di gudang ini. Tambahkan dulu di Pengadaan Barang → Barang Habis Pakai.</div>
      )}
      {hasil.length > 0 && (
        <div className="rounded-lg border border-slate-700 mb-3 overflow-hidden">
          {hasil.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setPilih((l) => [...l, { src: s, jumlah: 1, jenis: modeHP ? "habis_pakai" : "sku" }]);
                setQ("");
              }}
              className="w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-800 border-b border-slate-800 last:border-0"
            >
              <span className={`text-slate-200 truncate ${modeHP ? "" : "font-mono"}`}>{modeHP ? s.nama : s.sku}</span>
              <span className="text-slate-500 shrink-0 ml-3">
                stok {modeHP ? `${fmtQty(s.stok)} ${s.satuan || "pcs"}` : s.stok}
              </span>
            </button>
          ))}
        </div>
      )}

      {pilih.length > 0 && (
        <div className="rounded-lg border border-slate-700 mb-3">
          {pilih.map((p) => {
            const hp = p.jenis === "habis_pakai";
            const satuan = hp ? p.src.satuan || "pcs" : "pcs";
            return (
              <div key={kunciPilih(p)} className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-slate-200 truncate">
                    {hp ? (
                      <>
                        {p.src.nama}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 ml-1.5">Habis pakai</span>
                      </>
                    ) : (
                      <span className="font-mono">{p.src.sku}</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    stok tersedia {fmtQty(p.src.stok)} {satuan}
                    {p.minta ? ` · diminta ${fmtQty(p.minta)}` : ""}
                  </div>
                </div>
                <input
                  type="number" min={hp ? 0.01 : 1} step={hp ? "any" : 1} max={p.src.stok} value={p.jumlah || ""}
                  onChange={(e) => ubahJumlah(kunciPilih(p), e.target.value)}
                  className={`${inputClass} !w-20 text-center`}
                />
                <span className="text-[11px] text-slate-500 w-8 shrink-0 truncate">{satuan}</span>
                <button onClick={() => setPilih((l) => l.filter((x) => kunciPilih(x) !== kunciPilih(p)))} className="p-1.5 text-slate-500 hover:text-red-400">
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Field label="Catatan (opsional)">
        <input value={catatan} onChange={(e) => setCatatan(e.target.value)} className={inputClass} placeholder="mis. kirim via kurir internal" />
      </Field>

      <div className="text-[11px] text-slate-500 mb-3">
        Stok gudang Anda langsung berkurang. Kode SKU sama di semua perusahaan; stok di perusahaan tujuan bertambah setelah barang diterima.
        Barang habis pakai yang belum ada di perusahaan tujuan dibuat otomatis (dicocokkan lewat nama barang).
      </div>
      <button
        disabled={!valid || saving}
        onClick={() =>
          onSubmit(
            tujuan,
            pilih.map((p) =>
              p.jenis === "habis_pakai"
                ? { jenis: "habis_pakai", id: p.src.id, sku: `${p.src.nama} (habis pakai)`, permSku: p.permSku, nama: p.src.nama, satuan: p.src.satuan || "pcs", jumlah: p.jumlah, src: p.src }
                : { id: p.src.id, sku: p.src.sku, jumlah: p.jumlah, src: p.src }
            ),
            catatan.trim()
          )
        }
        className="w-full flex items-center justify-center gap-2 text-sm font-medium py-2.5 rounded-lg bg-amber-500 text-slate-900 hover:bg-amber-400 disabled:opacity-40"
      >
        <Truck size={15} /> {saving ? "Memproses…" : "Kirim Barang"}
      </button>
    </ModalShell>
  );
}

// Terima barang: (1) penerima wajib memindai/mengetik KODE TERIMA yang hanya tercetak di surat jalan
// (tidak tampil di aplikasi) — bukti kertas dan barangnya sudah di tangan; (2) qty diterima TIDAK terisi otomatis, penerima
// mengisi hasil hitungannya sendiri per SKU; kalau ada selisih, catatan wajib diisi.
const samaKode = (a, b) => String(a || "").trim().toUpperCase() === String(b || "").trim().toUpperCase();

function FormTerima({ t, namaEnt, saving, onClose, onSubmit }) {
  const [terverifikasi, setTerverifikasi] = useState(false);
  const [kodeOk, setKodeOk] = useState("");
  const [kode, setKode] = useState("");
  const [salah, setSalah] = useState("");
  const [qty, setQty] = useState(() => Object.fromEntries((t.items || []).map((it) => [it.sku, ""])));
  const [catatan, setCatatan] = useState("");

  const cekKode = (v) => {
    if (samaKode(v, kodeTerima(t))) {
      setKodeOk(String(v).trim());
      setTerverifikasi(true);
      setSalah("");
    } else {
      setSalah("Kode terima tidak cocok. Pastikan surat jalan yang dipindai adalah milik transfer ini.");
    }
  };

  const semuaTerisi = (t.items || []).every((it) => qty[it.sku] !== "" && qty[it.sku] !== undefined);
  const adaSelisih = (t.items || []).some((it) => qty[it.sku] !== "" && Number(qty[it.sku]) !== Number(it.qty));
  const catatanKurang = adaSelisih && !catatan.trim();
  const bisaKonfirmasi = terverifikasi && semuaTerisi && !catatanKurang;

  if (!terverifikasi) {
    return (
      <ModalShell title={`Terima ${t.kode}`} onClose={onClose} maxWidth="max-w-lg">
        <div className="text-xs text-slate-400 mb-3">
          Dari {namaEnt(t.entitas_asal)}. Scan barcode KODE TERIMA di surat jalan, atau ketik 6 karakter kodenya, untuk membuka form penerimaan. Kode ini hanya ada di surat jalan yang dibawa bersama barang.
        </div>
        <div className="flex items-center gap-2 mb-2">
          <input
            value={kode}
            onChange={(e) => {
              setKode(e.target.value);
              setSalah("");
            }}
            onKeyDown={(e) => e.key === "Enter" && kode.trim() && cekKode(kode)}
            placeholder="KODE TERIMA (6 karakter)"
            className={`${inputClass} font-mono`}
            autoFocus
          />
          <TombolScanKamera label="Scan" judul="Scan Surat Jalan" onDetect={cekKode} />
        </div>
        {salah && <div className="text-[11px] text-red-400 mb-2">{salah}</div>}
        <button
          disabled={!kode.trim()}
          onClick={() => cekKode(kode)}
          className="w-full text-sm font-medium py-2.5 rounded-lg bg-emerald-500 text-slate-900 hover:bg-emerald-400 disabled:opacity-40"
        >
          Verifikasi Surat Jalan
        </button>
      </ModalShell>
    );
  }

  return (
    <ModalShell title={`Terima ${t.kode}`} onClose={onClose} maxWidth="max-w-lg">
      <div className="text-[11px] text-emerald-400 mb-2">✓ Surat jalan terverifikasi</div>
      <div className="text-xs text-slate-400 mb-3">
        Dari {namaEnt(t.entitas_asal)}. Hitung barangnya dan isi qty yang benar-benar diterima untuk setiap SKU; selisihnya dikembalikan ke stok pengirim.
      </div>
      <div className="rounded-lg border border-slate-700 mb-3">
        {(t.items || []).map((it) => {
          const sel = qty[it.sku] !== "" && Number(qty[it.sku]) !== Number(it.qty);
          return (
            <div key={it.sku} className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 last:border-0">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-slate-200 truncate">
                  <LabelItem it={it} />
                </div>
                <div className={`text-[11px] ${sel ? "text-amber-400" : "text-slate-500"}`}>
                  dikirim {fmtQty(it.qty)} {satuanItem(it)}
                  {sel ? ` · selisih ${fmtQty(bulat2(Number(qty[it.sku]) - Number(it.qty)))}` : ""}
                </div>
              </div>
              <input
                type="number" min={0} step={adalahHP(it) ? "any" : 1} max={it.qty} value={qty[it.sku] ?? ""} placeholder="qty"
                onChange={(e) => setQty((m) => ({ ...m, [it.sku]: e.target.value === "" ? "" : Math.min(Math.max(adalahHP(it) ? bulat2(e.target.value) : Math.floor(Number(e.target.value)), 0), Number(it.qty)) }))}
                className={`${inputClass} !w-20 text-center`}
              />
            </div>
          );
        })}
      </div>
      <Field label={adaSelisih ? "Catatan selisih (wajib)" : "Catatan (opsional)"}>
        <input value={catatan} onChange={(e) => setCatatan(e.target.value)} className={inputClass} placeholder={adaSelisih ? "mis. 2 pcs rusak di jalan" : ""} />
      </Field>
      {!semuaTerisi && <div className="text-[11px] text-slate-500 mb-2">Isi qty semua SKU dulu (isi 0 kalau tidak ada yang datang).</div>}
      {catatanKurang && <div className="text-[11px] text-amber-400 mb-2">Ada selisih qty — isi catatan alasannya.</div>}
      <button
        disabled={saving || !bisaKonfirmasi}
        onClick={() => onSubmit(t, qty, catatan.trim(), kodeOk)}
        className="w-full flex items-center justify-center gap-2 text-sm font-medium py-2.5 rounded-lg bg-emerald-500 text-slate-900 hover:bg-emerald-400 disabled:opacity-40"
      >
        <PackageCheck size={15} /> {saving ? "Memproses…" : "Konfirmasi Terima"}
      </button>
    </ModalShell>
  );
}

function FormTolak({ t, saving, onClose, onSubmit }) {
  const [alasan, setAlasan] = useState("");
  return (
    <ModalShell title={`Tolak ${t.kode}`} onClose={onClose}>
      <Field label="Alasan penolakan">
        <input value={alasan} onChange={(e) => setAlasan(e.target.value)} className={inputClass} placeholder="mis. barang tidak sesuai / tidak pernah tiba" />
      </Field>
      <div className="text-[11px] text-slate-500 mb-3">Stok belum masuk ke gudang Anda. Pengirim akan diminta mengembalikan stok ke gudangnya.</div>
      <button
        disabled={saving || !alasan.trim()}
        onClick={() => onSubmit(t, alasan)}
        className="w-full text-sm font-medium py-2.5 rounded-lg bg-red-500 text-white hover:bg-red-400 disabled:opacity-40"
      >
        {saving ? "Memproses…" : "Tolak Transfer"}
      </button>
    </ModalShell>
  );
}
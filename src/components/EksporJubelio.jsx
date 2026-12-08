import { useEffect, useMemo, useRef, useState } from "react";
import { FileDown, Loader2, AlertCircle, Check, Search } from "lucide-react";
import { ModalShell } from "./ui";
import { sb, sbAll, entitasSesi, detailModelPesanan } from "../lib/api";
import { hariIniLokal, tanggalLokal } from "../lib/tanggalLokal";
import { sbTulis } from "../lib/marketplaceImport";
import { fotoUntukSku } from "../lib/PdfKatalog";
import KATEGORI_JUBELIO from "../lib/jubelioKategori.json";
import {
  CONFIG_BAWAAN, KOLOM_PRODUK, KOLOM_PEMBELIAN, susunProduk, susunPembelian,
} from "../lib/jubelio";

// =========================================================
// EKSPOR KE JUBELIO (Master Barang > Unduh > Ekspor ke Jubelio). Tanpa API: SELMA hanya menghasilkan dua file CSV,
// lalu Anda mengunggahnya di Jubelio dengan URUTAN: (1) Produk, (2) Pembelian.
// BARANG YANG DIEKSPOR DIPILIH SENDIRI: tiap tab menampilkan daftar dengan kotak centang; hanya yang dicentang
// yang masuk ke file Excel. Tidak ada yang diekspor otomatis.
// Pengaturan (pemetaan kategori, lokasi, dst) dan penanda "sudah diekspor" disimpan di DATABASE (per perusahaan/entitas,
// dipakai bersama semua perangkat & akun) — tabel jubelio_pengaturan & jubelio_diekspor (sql/jubelio_pengaturan.sql).
// localStorage hanya jadi salinan cadangan: dipakai saat tabel belum ada / akun read-only / koneksi gagal, dan data lama di
// browser otomatis dinaikkan ke database sekali. Penanda hanya jadi label di daftar & bisa dipakai untuk menyembunyikan
// yang sudah pernah diekspor.
// =========================================================

const KUNCI = () => `selma_jubelio_${entitasSesi() || "x"}`;
const baca = () => {
  try {
    const j = JSON.parse(localStorage.getItem(KUNCI()) || "{}");
    return { cfg: { ...CONFIG_BAWAAN, ...(j.cfg || {}), peta: { ...(j.cfg?.peta || {}) } }, sku: j.sku || [], item: j.item || [] };
  } catch {
    return { cfg: { ...CONFIG_BAWAAN }, sku: [], item: [] };
  }
};
const simpan = (s) => {
  try {
    localStorage.setItem(KUNCI(), JSON.stringify(s));
  } catch {
    /* penyimpanan penuh/diblokir: ekspor tetap jalan, hanya penanda yang tidak tersimpan */
  }
};
const ENT = () => entitasSesi() || "x";
const enc = encodeURIComponent;
const potong = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};
const CFG_JSON = (c) => JSON.stringify({ ...c, peta: Object.fromEntries(Object.entries(c.peta || {}).filter(([, v]) => v)) });
const hariIni = () => hariIniLokal();
const bulanLalu = () => {
  const d = new Date();
  d.setDate(d.getDate() - 30);
  return tanggalLokal(d);
};
const rapikan = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
// Nomor yang dipakai sebagai "No. Pesanan" di Jubelio = nomor yang tampil di rincian Barang Dagang: no. invoice kalau ada,
// kalau tidak kode pesanan (yang sudah berganti jadi resi). Kode internal BON-xxxx / PSN-xxxx hanya jadi cadangan terakhir.
const nomorTampil = (p) => rapikan(p?.no_invoice) || p?.kode_pesanan || "";
// CSV polos UTF-8 TANPA BOM (fungsi CSV bawaan aplikasi menambah BOM, yang bisa membuat judul kolom pertama tidak dikenali
// importer Jubelio). Pemisah koma, baris CRLF.
function unduhCsv(namaFile, kolom, rows) {
  const esc = (v) => {
    const t = v === null || v === undefined ? "" : String(v);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const isi = [kolom.map((c) => esc(c.label)).join(","), ...rows.map((r) => kolom.map((c) => esc(r[c.key])).join(","))].join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([isi], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = namaFile;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// CSV tidak punya tipe boolean: tulis TRUE/FALSE seperti tampilan Excel, bukan "true"/"false".
const keCsv = (rows) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : v])));
// Satu bon = satu No. Pesanan (no. invoice / resi). Kuncinya harus sama dengan pengelompokan di susunPembelian.
const kunciBon = (i) => i.kode_pesanan || `SELMA-${String(i.tanggal || "").slice(0, 10)}`;
const BATAS = 200; // jumlah baris maksimal yang digambar sekaligus (pakai kolom cari untuk mempersempit)

export default function EksporJubelio({ skuMaster, items, master, onClose }) {
  const [tab, setTab] = useState("produk");
  const [st, setSt] = useState(baca);
  const [pesanan, setPesanan] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [penerimaan, setPenerimaan] = useState([]); // pesanan_penerimaan: item_id -> pesanan_id (penghubung barang datang ke pesanannya)
  const [error, setError] = useState("");
  const [dari, setDari] = useState(bulanLalu());
  const [sampai, setSampai] = useState(hariIni());
  const [sembunyiSudah, setSembunyiSudah] = useState(false);
  const [cariKat, setCariKat] = useState({});
  const [cariSku, setCariSku] = useState("");
  const [cariItem, setCariItem] = useState("");
  const [pilihSku, setPilihSku] = useState(() => new Set());
  const [pilihItem, setPilihItem] = useState(() => new Set());
  const [modeBeli, setModeBeli] = useState("bon"); // "bon": pilih per bon (semua barang bon ikut) | "barang": pilih per barang
  const [satuFilePerBon, setSatuFilePerBon] = useState(true);
  const [modeProduk, setModeProduk] = useState("bon"); // "bon": SKU dipilih lewat bon (semua SKU bon ikut) | "sku": pilih per SKU
  const [satuFileProduk, setSatuFileProduk] = useState(true);

  useEffect(() => {
    simpan(st);
  }, [st]);

  // ---------------- Sinkron ke database ----------------
  const [dbStatus, setDbStatus] = useState({ tahap: "memuat", pesan: "" }); // memuat | ok | gagal
  const cfgTerakhir = useRef(""); // isi cfg yang sudah sama dengan di database (supaya tidak menulis ulang)
  const stRef = useRef(st);
  stRef.current = st;

  // Naikkan penanda ke database (abaikan yang sudah ada). Gagal tidak mengganggu ekspor: tetap tersimpan lokal.
  const kirimPenanda = async (jenis, kunciList) => {
    if (!kunciList.length) return;
    const ent = ENT();
    for (const bagian of potong(kunciList, 500)) {
      await sbTulis("jubelio_diekspor?on_conflict=entitas,jenis,kunci", {
        method: "POST",
        prefer: "resolution=ignore-duplicates,return=minimal",
        body: JSON.stringify(bagian.map((k) => ({ entitas: ent, jenis, kunci: String(k) }))),
      });
    }
  };
  const tandai = (jenis, daftar) => {
    const kolom = jenis === "sku" ? "sku" : "item";
    setSt((s) => ({ ...s, [kolom]: [...new Set([...s[kolom], ...daftar])] }));
    kirimPenanda(jenis, daftar).catch((e) =>
      setDbStatus({ tahap: "gagal", pesan: `Penanda ekspor belum tersimpan di database (${e.message || "gagal"}); tersimpan di browser ini.` })
    );
  };

  useEffect(() => {
    let batal = false;
    (async () => {
      const ent = ENT();
      try {
        const [rowCfg, rowSku, rowItem] = await Promise.all([
          sb(`jubelio_pengaturan?select=cfg&entitas=eq.${enc(ent)}&limit=1`),
          sbAll(`jubelio_diekspor?select=kunci&entitas=eq.${enc(ent)}&jenis=eq.sku`),
          sbAll(`jubelio_diekspor?select=kunci&entitas=eq.${enc(ent)}&jenis=eq.item`),
        ]);
        if (batal) return;
        const lokal = stRef.current;
        const cfgDb = rowCfg?.[0]?.cfg;
        const skuDb = new Set((rowSku || []).map((r) => String(r.kunci)));
        const itemDb = new Set((rowItem || []).map((r) => String(r.kunci)));

        if (cfgDb && typeof cfgDb === "object") {
          const cfgBaru = { ...CONFIG_BAWAAN, ...cfgDb, peta: { ...(cfgDb.peta || {}) } };
          cfgTerakhir.current = CFG_JSON(cfgBaru);
          setSt((s) => ({
            cfg: cfgBaru,
            sku: [...new Set([...s.sku, ...skuDb])],
            item: [...new Set([...s.item.map(String), ...itemDb])],
          }));
        } else {
          // Belum ada di database: naikkan pengaturan dari browser ini (kalau sudah pernah diisi) supaya tidak hilang.
          setSt((s) => ({ ...s, sku: [...new Set([...s.sku, ...skuDb])], item: [...new Set([...s.item.map(String), ...itemDb])] }));
          if (CFG_JSON(lokal.cfg) !== CFG_JSON({ ...CONFIG_BAWAAN, peta: {} })) {
            await sbTulis("jubelio_pengaturan?on_conflict=entitas", {
              method: "POST",
              prefer: "resolution=merge-duplicates,return=minimal",
              body: JSON.stringify({ entitas: ent, cfg: JSON.parse(CFG_JSON(lokal.cfg)), diubah_pada: new Date().toISOString() }),
            }).catch(() => {});
          }
          cfgTerakhir.current = CFG_JSON(lokal.cfg);
        }
        // Penanda yang baru ada di browser ini -> naikkan ke database.
        const sku0 = lokal.sku.filter((k) => !skuDb.has(String(k)));
        const item0 = lokal.item.filter((k) => !itemDb.has(String(k)));
        if (sku0.length) await kirimPenanda("sku", sku0).catch(() => {});
        if (item0.length) await kirimPenanda("item", item0).catch(() => {});
        if (!batal) setDbStatus({ tahap: "ok", pesan: "" });
      } catch (e) {
        if (!batal) {
          setDbStatus({
            tahap: "gagal",
            pesan: /does not exist|schema cache|relation|PGRST20/i.test(e?.message || "")
              ? "Tabel database untuk pengaturan Jubelio belum ada — jalankan sql/jubelio_pengaturan.sql. Sementara tersimpan di browser ini saja."
              : `Pengaturan Jubelio belum bisa dimuat dari database (${e?.message || "gagal"}); memakai salinan di browser ini.`,
          });
        }
      }
    })();
    return () => {
      batal = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Simpan pengaturan ke database (ditunda 0,8 detik setelah perubahan terakhir).
  useEffect(() => {
    if (dbStatus.tahap !== "ok") return undefined;
    const j = CFG_JSON(st.cfg);
    if (j === cfgTerakhir.current) return undefined;
    const t = setTimeout(async () => {
      try {
        await sbTulis("jubelio_pengaturan?on_conflict=entitas", {
          method: "POST",
          prefer: "resolution=merge-duplicates,return=minimal",
          body: JSON.stringify({ entitas: ENT(), cfg: JSON.parse(j), diubah_pada: new Date().toISOString() }),
        });
        cfgTerakhir.current = j;
      } catch (e) {
        setDbStatus({ tahap: "gagal", pesan: `Pengaturan belum tersimpan di database (${e?.message || "gagal"}); tersimpan di browser ini.` });
      }
    }, 800);
    return () => clearTimeout(t);
  }, [st.cfg, dbStatus.tahap]);

  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const [p, s] = await Promise.all([
          sbAll("pesanan_masuk?select=id,kode_pesanan,supplier,no_invoice"),
          sbAll("suppliers?select=nama,telepon"),
        ]);
        if (!batal) {
          setPesanan(p || []);
          setSuppliers(s || []);
        }
        // Dimuat terpisah: kalau gagal, ekspor tetap jalan dengan pencocokan lewat kode_pesanan saja.
        try {
          const r = await sbAll("pesanan_penerimaan?select=item_id,pesanan_id");
          if (!batal) setPenerimaan(r || []);
        } catch (e2) {
          if (!batal) setError("Penghubung barang ke pesanan gagal dimuat — nama supplier dicari lewat kode pesanan saja.");
        }
      } catch (e) {
        if (!batal) {
          setPesanan([]);
          setError("Data supplier gagal dimuat — nama pemasok akan memakai nilai tetap dari Pengaturan.");
        }
      }
    })();
    return () => {
      batal = true;
    };
  }, []);

  const setCfg = (patch) => setSt((s) => ({ ...s, cfg: { ...s.cfg, ...patch } }));
  const setPeta = (sub, id) => setSt((s) => ({ ...s, cfg: { ...s.cfg, peta: { ...s.cfg.peta, [sub]: id ? Number(id) : undefined } } }));

  const aktif = useMemo(() => (skuMaster || []).filter((s) => !s.nonaktif), [skuMaster]);
  const subList = useMemo(() => {
    const m = new Map();
    aktif.forEach((s) => s.subkategori && m.set(s.subkategori, (m.get(s.subkategori) || 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [aktif]);
  const lbl = (tipe, kode) => (kode ? (master?.[tipe] || []).find((x) => x.kode === kode)?.label || kode : "");
  const labelSub = (kode) => lbl("subkategori", kode);

  const sudahSku = useMemo(() => new Set(st.sku), [st.sku]);
  const sudahItem = useMemo(() => new Set(st.item.map(String)), [st.item]);

  const toggle = (setter, key) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // ---------------- PRODUK: daftar pilihan ----------------
  const kandidatSku = useMemo(() => {
    const q = cariSku.trim().toLowerCase();
    return aktif
      .filter((s) => !sembunyiSudah || !sudahSku.has(s.sku))
      .filter((s) => {
        if (!q) return true;
        const teks = `${s.sku} ${s.model || ""} ${labelSub(s.subkategori)} ${lbl("warna", s.warna)} ${lbl("ukuran", s.ukuran)}`.toLowerCase();
        return teks.includes(q);
      })
      .sort((a, b) => String(a.sku).localeCompare(String(b.sku)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aktif, sembunyiSudah, sudahSku, cariSku, master]);

  const barisSku = kandidatSku.slice(0, BATAS).map((s) => ({
    key: s.sku,
    utama: s.sku,
    sub: [labelSub(s.subkategori), s.model, lbl("warna", s.warna), lbl("ukuran", s.ukuran)].filter(Boolean).join(" · "),
    badge: sudahSku.has(s.sku) ? "sudah diekspor" : null,
  }));

  const produk = useMemo(() => {
    const daftar = aktif.filter((s) => pilihSku.has(s.sku));
    return susunProduk({
      skuList: daftar, master, cfg: st.cfg, kategoriJubelio: KATEGORI_JUBELIO,
      fotoUntuk: (k) => fotoUntukSku(k, items),
    });
  }, [aktif, pilihSku, master, st.cfg, items]);

  // ---------------- PEMBELIAN: daftar pilihan ----------------
  // pesanan dengan kode_pesanan diganti nomor tampilnya (no. invoice / resi); aslinya tetap ikut sebagai cadangan pencocokan
  const pesananNomor = useMemo(() => (pesanan || []).map((p) => ({ ...p, kode_pesanan: nomorTampil(p) })), [pesanan]);
  const pesananGabung = useMemo(() => [...pesananNomor, ...(pesanan || [])], [pesananNomor, pesanan]);
  const supplierPerKode = useMemo(() => {
    const m = new Map();
    pesananGabung.forEach((p) => p.kode_pesanan && !m.has(p.kode_pesanan) && m.set(p.kode_pesanan, rapikan(p.supplier)));
    return m;
  }, [pesananGabung]);

  // Harga beli cadangan per SKU (Master Barang > Harga Asli) untuk barang yang harganya kosong di Alur Barang
  const hargaSku = useMemo(() => {
    const m = new Map();
    (skuMaster || []).forEach((s) => s.sku && Number(s.harga_asli) > 0 && m.set(s.sku, Number(s.harga_asli)));
    return m;
  }, [skuMaster]);

  // Barang datang dihubungkan ke pesanannya lewat pesanan_penerimaan (item_id -> pesanan_id), BUKAN lewat items.kode_pesanan:
  // kode_pesanan di pesanan_masuk bisa diganti jadi nomor resi setelah barangnya tercatat, sehingga kode lama di items
  // tidak ketemu lagi dan supplier jatuh ke nilai bawaan. Kalau ada hubungannya, kode_pesanan item diganti kode terbaru.
  const itemsLengkap = useMemo(() => {
    const pesananPerId = new Map(pesananNomor.map((p) => [p.id, p]));
    const pesananPerItem = new Map();
    (penerimaan || []).forEach((r) => {
      const p = pesananPerId.get(r.pesanan_id);
      if (r.item_id != null && p && !pesananPerItem.has(r.item_id)) pesananPerItem.set(r.item_id, p);
    });
    return (items || []).map((i) => {
      const p = pesananPerItem.get(i.id);
      return p?.kode_pesanan ? { ...i, kode_pesanan: p.kode_pesanan, _pesananId: p.id } : i;
    });
  }, [items, pesananNomor, penerimaan]);

  const kandidatItem = useMemo(() => {
    const q = cariItem.trim().toLowerCase();
    return itemsLengkap
      .filter((i) => {
        if (!i.sku) return false;
        const t = String(i.tanggal || "").slice(0, 10);
        if (dari && t < dari) return false;
        if (sampai && t > sampai) return false;
        if (sembunyiSudah && sudahItem.has(String(i.id))) return false;
        if (!q) return true;
        const teks = `${i.sku} ${i.kode_pesanan || ""} ${supplierPerKode.get(i.kode_pesanan) || ""}`.toLowerCase();
        return teks.includes(q);
      })
      .sort((a, b) => String(b.tanggal || "").localeCompare(String(a.tanggal || "")) || String(a.sku).localeCompare(String(b.sku)));
  }, [itemsLengkap, dari, sampai, sembunyiSudah, sudahItem, cariItem, supplierPerKode]);

  const barisItem = kandidatItem.slice(0, BATAS).map((i) => {
    const qty = (Number(i.jumlah) || 0) - (Number(i.jumlah_rusak) || 0);
    const sup = supplierPerKode.get(i.kode_pesanan);
    const hargaItem = Number(i.harga) || hargaSku.get(i.sku) || 0;
    return {
      key: i.id,
      utama: i.sku,
      sub: `${String(i.tanggal || "").slice(0, 10)} · qty ${qty}${i.jumlah_rusak ? ` (rusak ${i.jumlah_rusak})` : ""} · harga ${hargaItem || "KOSONG"} · ${i.kode_pesanan || "tanpa kode pesanan"} · ${sup || `pemasok: ${st.cfg.pemasok || "—"} (bawaan)`}`,
      badge: sudahItem.has(String(i.id)) ? "sudah diekspor" : null,
      peringatan: qty <= 0 || !hargaItem,
    };
  });

  // ---------------- PEMBELIAN: daftar per bon ----------------
  const bonKandidat = useMemo(() => {
    const m = new Map();
    kandidatItem.forEach((i) => {
      const tgl = String(i.tanggal || "").slice(0, 10);
      const kode = kunciBon(i);
      const g = m.get(kode) || { kode, tgl, ids: [], qty: 0 };
      if (tgl && (!g.tgl || tgl < g.tgl)) g.tgl = tgl;
      g.ids.push(i.id);
      g.qty += (Number(i.jumlah) || 0) - (Number(i.jumlah_rusak) || 0);
      m.set(kode, g);
    });
    return [...m.values()].sort((a, b) => String(b.tgl).localeCompare(String(a.tgl)) || String(a.kode).localeCompare(String(b.kode)));
  }, [kandidatItem]);
  const bonTerpilih = useMemo(
    () => new Set(bonKandidat.filter((b) => b.ids.every((id) => pilihItem.has(id))).map((b) => b.kode)),
    [bonKandidat, pilihItem]
  );
  const barisBon = bonKandidat.slice(0, BATAS).map((b) => {
    const sup = supplierPerKode.get(b.kode);
    const sebagian = !bonTerpilih.has(b.kode) && b.ids.some((id) => pilihItem.has(id));
    return {
      key: b.kode,
      utama: b.kode,
      sub: `${b.tgl} · ${sup || `pemasok: ${st.cfg.pemasok || "—"} (bawaan)`} · ${b.ids.length} barang · qty ${b.qty}`,
      badge: sebagian ? "sebagian dipilih" : null,
    };
  });
  const toggleBon = (kode) => {
    const b = bonKandidat.find((x) => x.kode === kode);
    if (!b) return;
    setPilihItem((prev) => {
      const next = new Set(prev);
      const semua = b.ids.every((id) => next.has(id));
      b.ids.forEach((id) => (semua ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  // ---------------- PRODUK: daftar per bon ----------------
  // SKU sebuah bon = SKU dari barang-barang bon itu (hanya yang aktif di Master Barang), dalam rentang tanggal datang.
  const bonProdukSemua = useMemo(() => {
    const aktifSet = new Set(aktif.map((x) => x.sku));
    const m = new Map();
    itemsLengkap.forEach((i) => {
      if (!i.sku || !aktifSet.has(i.sku)) return;
      const tgl = String(i.tanggal || "").slice(0, 10);
      if (dari && tgl < dari) return;
      if (sampai && tgl > sampai) return;
      const kode = kunciBon(i);
      const g = m.get(kode) || { kode, tgl, skus: new Set() };
      if (tgl && (!g.tgl || tgl < g.tgl)) g.tgl = tgl;
      g.skus.add(i.sku);
      m.set(kode, g);
    });
    return [...m.values()]
      .map((g) => ({ ...g, skus: [...g.skus].sort() }))
      .sort((a, b) => String(b.tgl).localeCompare(String(a.tgl)) || String(a.kode).localeCompare(String(b.kode)));
  }, [itemsLengkap, aktif, dari, sampai]);

  const bonProduk = useMemo(() => {
    const q = cariSku.trim().toLowerCase();
    return bonProdukSemua.filter((b) => {
      if (sembunyiSudah && b.skus.every((k) => sudahSku.has(k))) return false;
      if (!q) return true;
      return `${b.kode} ${supplierPerKode.get(b.kode) || ""} ${b.skus.join(" ")}`.toLowerCase().includes(q);
    });
  }, [bonProdukSemua, cariSku, sembunyiSudah, sudahSku, supplierPerKode]);

  const bonProdukTerpilih = useMemo(
    () => new Set(bonProduk.filter((b) => b.skus.every((k) => pilihSku.has(k))).map((b) => b.kode)),
    [bonProduk, pilihSku]
  );
  const barisBonProduk = bonProduk.slice(0, BATAS).map((b) => {
    const sup = supplierPerKode.get(b.kode);
    const sebagian = !bonProdukTerpilih.has(b.kode) && b.skus.some((k) => pilihSku.has(k));
    const baru = b.skus.filter((k) => !sudahSku.has(k)).length;
    return {
      key: b.kode,
      utama: b.kode,
      sub: `${b.tgl} · ${sup || `pemasok: ${st.cfg.pemasok || "—"} (bawaan)`} · ${b.skus.length} SKU${baru < b.skus.length ? ` (${b.skus.length - baru} sudah diekspor)` : ""}`,
      badge: sebagian ? "sebagian dipilih" : null,
    };
  });
  const toggleBonProduk = (kode) => {
    const b = bonProduk.find((x) => x.kode === kode);
    if (!b) return;
    setPilihSku((prev) => {
      const next = new Set(prev);
      const semua = b.skus.every((k) => next.has(k));
      b.skus.forEach((k) => (semua ? next.delete(k) : next.add(k)));
      return next;
    });
  };
  // Untuk "satu file per bon": tiap SKU terpilih masuk ke SATU bon saja (bon terbaru yang memuatnya), supaya SKU yang sama
  // tidak muncul di dua file. SKU terpilih yang tidak ada di bon mana pun (dipilih lewat mode per SKU) masuk file "tanpa-bon".
  const kelompokProduk = useMemo(() => {
    if (!pilihSku.size) return [];
    const dipakai = new Set();
    const out = [];
    for (const b of bonProdukSemua) {
      const skus = b.skus.filter((k) => pilihSku.has(k) && !dipakai.has(k));
      if (!skus.length) continue;
      skus.forEach((k) => dipakai.add(k));
      out.push({ kode: b.kode, skus });
    }
    const sisa = [...pilihSku].filter((k) => !dipakai.has(k));
    if (sisa.length) out.push({ kode: "tanpa-bon", skus: sisa });
    return out;
  }, [bonProdukSemua, pilihSku]);

  // Diskon per invoice (sama seperti badge "Diskon x%" di Barang Dagang): nilai barang = (qty baik + rusak) x harga/pcs,
  // diskon = nilai barang - harga pembayaran bila pembayaran lebih murah. Dimuat hanya untuk invoice yang barangnya dicentang.
  const [diskonKode, setDiskonKode] = useState(() => new Map());
  const [hitungDiskon, setHitungDiskon] = useState(false);
  const idPesananDipilih = useMemo(
    () => [...new Set(itemsLengkap.filter((i) => i.sku && pilihItem.has(i.id) && i._pesananId != null).map((i) => i._pesananId))].sort().join(","),
    [itemsLengkap, pilihItem]
  );
  useEffect(() => {
    let batal = false;
    if (!idPesananDipilih) {
      setDiskonKode(new Map());
      setHitungDiskon(false);
      return undefined;
    }
    setHitungDiskon(true);
    (async () => {
      try {
        const rows = await sbAll(
          `pesanan_masuk?select=id,kode_pesanan,no_invoice,harga_pembayaran,detail_model,versi_struktur,rincian_invoice,jumlah_pesan,jumlah_diterima&id=in.(${idPesananDipilih})`
        );
        const m = new Map();
        (rows || []).forEach((p) => {
          const nilai = detailModelPesanan(p).reduce(
            (sum, x) => sum + ((Number(x.jumlah) || 0) + (Number(x.rusak) || 0)) * (Number(x.harga) || 0),
            0
          );
          const bayar = Number(p.harga_pembayaran) || 0;
          const kode = nomorTampil(p);
          if (kode && nilai > 0 && bayar > 0 && bayar < nilai) m.set(kode, (nilai - bayar) / nilai);
        });
        if (!batal) setDiskonKode(m);
      } catch (e) {
        if (!batal) {
          setDiskonKode(new Map());
          setError("Diskon invoice gagal dimuat — kolom Nilai Diskon akan 0. Coba pilih ulang barangnya.");
        }
      } finally {
        if (!batal) setHitungDiskon(false);
      }
    })();
    return () => {
      batal = true;
    };
  }, [idPesananDipilih]);

  const pembelian = useMemo(() => {
    const dipilih = itemsLengkap.filter((i) => i.sku && pilihItem.has(i.id));
    return susunPembelian({ items: dipilih, pesanan: pesananGabung, suppliers, cfg: st.cfg, hargaSku, diskonKode });
  }, [itemsLengkap, pilihItem, pesananGabung, suppliers, st.cfg, hargaSku, diskonKode]);
  const totalDiskon = useMemo(() => pembelian.rows.reduce((s, r) => s + (Number(r["Nilai Diskon"]) || 0), 0), [pembelian.rows]);

  // SKU di pembelian yang belum pernah diekspor sebagai produk (dari sisi perangkat ini) -> Jubelio akan menolak barisnya
  const skuBelumProduk = useMemo(() => {
    const unik = new Set(pembelian.rows.map((r) => r.SKU));
    return [...unik].filter((k) => !sudahSku.has(k));
  }, [pembelian.rows, sudahSku]);

  const unduhProduk = () => {
    if (modeProduk === "bon" && satuFileProduk && kelompokProduk.length > 1) {
      // Satu file CSV per bon (jeda antar unduhan supaya tidak diblokir browser).
      const kodeOk = [];
      let n = 0;
      for (const g of kelompokProduk) {
        const pilihSet = new Set(g.skus);
        const r = susunProduk({
          skuList: aktif.filter((x) => pilihSet.has(x.sku)), master, cfg: st.cfg, kategoriJubelio: KATEGORI_JUBELIO,
          fotoUntuk: (k) => fotoUntukSku(k, items),
        });
        if (!r.rows.length) continue;
        kodeOk.push(...r.rows.map((x) => x.item_code));
        const aman = String(g.kode).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "bon";
        setTimeout(() => unduhCsv(`jubelio-1-produk-${hariIni()}-${aman}.csv`, KOLOM_PRODUK, keCsv(r.rows)), n * 500);
        n += 1;
      }
      tandai("sku", kodeOk);
    } else {
      unduhCsv(`jubelio-1-produk-${hariIni()}.csv`, KOLOM_PRODUK, keCsv(produk.rows));
      tandai("sku", produk.rows.map((r) => r.item_code));
    }
    setPilihSku(new Set());
  };
  const unduhPembelian = () => {
    const dipilih = itemsLengkap.filter((i) => i.sku && pilihItem.has(i.id));
    const perBon = new Map();
    dipilih.forEach((i) => {
      const k = kunciBon(i);
      if (!perBon.has(k)) perBon.set(k, []);
      perBon.get(k).push(i);
    });
    if (satuFilePerBon && perBon.size > 1) {
      // Satu file CSV per bon. Unduhan diberi jeda supaya browser tidak memblokir unduhan beruntun.
      const idsOk = [];
      let n = 0;
      for (const [kode, daftar] of perBon) {
        const r = susunPembelian({ items: daftar, pesanan: pesananGabung, suppliers, cfg: st.cfg, hargaSku, diskonKode });
        if (!r.rows.length) continue;
        idsOk.push(...r.itemIds);
        const aman = String(kode).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "bon";
        setTimeout(() => unduhCsv(`jubelio-2-pembelian-${hariIni()}-${aman}.csv`, KOLOM_PEMBELIAN, keCsv(r.rows)), n * 500);
        n += 1;
      }
      tandai("item", idsOk);
    } else {
      unduhCsv(`jubelio-2-pembelian-${hariIni()}.csv`, KOLOM_PEMBELIAN, keCsv(pembelian.rows));
      tandai("item", pembelian.itemIds);
    }
    setPilihItem(new Set());
  };

  const kolomTab = (k, teks) => (
    <button
      key={k}
      onClick={() => setTab(k)}
      className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${tab === k ? "border-amber-500 text-amber-400" : "border-slate-800 text-slate-400"}`}
    >
      {teks}
    </button>
  );
  const input = "bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 w-full";
  const sudahPetaSemua = subList.length > 0 && subList.every(([k]) => st.cfg.peta?.[k]);

  return (
    <ModalShell title="Ekspor ke Jubelio" onClose={onClose} maxWidth="max-w-3xl">
      <div className="px-5 pb-5 space-y-4">
        <p className="text-xs text-slate-400">
          Centang sendiri barang yang mau diekspor. Unggah ke Jubelio dengan urutan: <b>1) Produk</b> dulu, baru <b>2) Pembelian</b>. Tanpa API — SELMA hanya menghasilkan file CSV.
        </p>
        <div className="flex gap-2 flex-wrap">
          {kolomTab("produk", `1. Produk${pilihSku.size ? ` (${pilihSku.size})` : ""}`)}
          {kolomTab("pembelian", `2. Pembelian${pilihItem.size ? ` (${pilihItem.size})` : ""}`)}
          {kolomTab("atur", `Pengaturan${sudahPetaSemua ? "" : " ⚠"}`)}
        </div>
        {dbStatus.tahap === "gagal" && (
          <div className="flex gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
            <AlertCircle size={14} className="shrink-0 mt-0.5" /> {dbStatus.pesan}
          </div>
        )}
        {error && (
          <div className="flex gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
            <AlertCircle size={14} className="shrink-0 mt-0.5" /> {error}
          </div>
        )}

        {tab === "atur" && (
          <div className="space-y-4">
            <p className="text-[11px] text-slate-500">
              {dbStatus.tahap === "ok"
                ? "Pengaturan & pemetaan ini tersimpan di database dan dipakai bersama oleh semua perangkat/akun perusahaan ini."
                : dbStatus.tahap === "memuat"
                  ? "Memuat pengaturan dari database…"
                  : "Sementara tersimpan di browser ini saja."}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-400 space-y-1">Nama lokasi gudang di Jubelio
                <input className={input} value={st.cfg.lokasi} onChange={(e) => setCfg({ lokasi: e.target.value })} />
              </label>
              <label className="text-xs text-slate-400 space-y-1">Harga jual Jubelio diambil dari
                <select className={input} value={st.cfg.hargaJual} onChange={(e) => setCfg({ hargaJual: e.target.value })}>
                  <option value="ecer">Harga Ecer</option>
                  <option value="tengah">Harga Tengah</option>
                  <option value="grosir">Harga Grosir</option>
                  <option value="hpp">HPP</option>
                </select>
              </label>
              <label className="text-xs text-slate-400 space-y-1">Berat bawaan (gram)
                <input type="number" className={input} value={st.cfg.berat} onChange={(e) => setCfg({ berat: e.target.value })} />
              </label>
              <label className="text-xs text-slate-400 space-y-1">Brand (opsional)
                <input className={input} value={st.cfg.brand} onChange={(e) => setCfg({ brand: e.target.value })} />
              </label>
              <label className="text-xs text-slate-400 space-y-1">Nama pemasok bila pesanan tanpa supplier
                <input className={input} value={st.cfg.pemasok} onChange={(e) => setCfg({ pemasok: e.target.value })} />
              </label>
              <label className="text-xs text-slate-400 space-y-1">No. telepon pemasok bawaan (wajib di Jubelio)
                <input className={input} value={st.cfg.telp} onChange={(e) => setCfg({ telp: e.target.value })} />
              </label>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-1">Pemetaan Subkategori SELMA → Kategori Jubelio</div>
              <p className="text-[11px] text-slate-500 mb-2">Kategori Jubelio wajib. Ketik untuk mencari (mis. "cincin"), lalu pilih. Cukup diisi sekali per subkategori.</p>
              <div className="space-y-2">
                {subList.map(([kode, n]) => {
                  const terpilih = st.cfg.peta?.[kode];
                  const nama = KATEGORI_JUBELIO.find(([id]) => id === terpilih)?.[1];
                  const q = (cariKat[kode] || "").toLowerCase();
                  const opsi = q ? KATEGORI_JUBELIO.filter(([, t]) => t.toLowerCase().includes(q)).slice(0, 8) : [];
                  return (
                    <div key={kode} className="border border-slate-800 rounded-lg p-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-200">{labelSub(kode)} <span className="text-slate-500">({kode} · {n} SKU)</span></span>
                        {nama ? <span className="text-emerald-400 flex items-center gap-1"><Check size={12} />{nama}</span> : <span className="text-amber-400">belum dipetakan</span>}
                      </div>
                      <input
                        className={`${input} mt-1.5`} placeholder="Cari kategori Jubelio…" value={cariKat[kode] || ""}
                        onChange={(e) => setCariKat((c) => ({ ...c, [kode]: e.target.value }))}
                      />
                      {opsi.map(([id, t]) => (
                        <button key={id} onClick={() => { setPeta(kode, id); setCariKat((c) => ({ ...c, [kode]: "" })); }}
                          className="block w-full text-left text-[11px] text-slate-300 hover:bg-slate-800 rounded px-2 py-1">{t}</button>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {tab !== "atur" && (
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <input type="checkbox" checked={sembunyiSudah} onChange={(e) => setSembunyiSudah(e.target.checked)} />
            Sembunyikan yang sudah pernah diekspor dari perangkat ini
          </label>
        )}

        {tab === "produk" && (
          <div className="space-y-3">
            <div className="flex gap-2">
              {[["bon", "Pilih per bon"], ["sku", "Pilih per SKU"]].map(([k, t]) => (
                <button key={k} onClick={() => setModeProduk(k)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border ${modeProduk === k ? "border-amber-500 text-amber-400" : "border-slate-800 text-slate-400"}`}>{t}</button>
              ))}
            </div>
            {modeProduk === "bon" && (
              <div className="flex gap-2 items-center text-xs text-slate-400">
                Tanggal datang <input type="date" className={`${input} !w-36`} value={dari} onChange={(e) => setDari(e.target.value)} />
                s/d <input type="date" className={`${input} !w-36`} value={sampai} onChange={(e) => setSampai(e.target.value)} />
              </div>
            )}
            <KotakCari value={cariSku} onChange={setCariSku}
              placeholder={modeProduk === "bon" ? "Cari no. bon / supplier / SKU…" : "Cari SKU / model / subkategori / warna / ukuran…"} />
            {modeProduk === "bon" ? (
              <DaftarPilih
                baris={barisBonProduk} total={bonProduk.length} terpilih={bonProdukTerpilih}
                onToggle={toggleBonProduk}
                onPilihTampil={() => setPilihSku((p) => new Set([...p, ...bonProduk.flatMap((b) => b.skus)]))}
                onBatal={() => setPilihSku(new Set())}
                kosong="Tidak ada bon (barang datang yang SKU-nya aktif) pada rentang tanggal ini."
              />
            ) : (
              <DaftarPilih
                baris={barisSku} total={kandidatSku.length} terpilih={pilihSku}
                onToggle={(k) => toggle(setPilihSku, k)}
                onPilihTampil={() => setPilihSku((p) => new Set([...p, ...kandidatSku.map((s) => s.sku)]))}
                onBatal={() => setPilihSku(new Set())}
                kosong="Tidak ada SKU yang cocok."
              />
            )}
            <div className="text-xs text-slate-300">
              {pilihSku.size} SKU dipilih → {produk.rows.length} siap diekspor{produk.bermasalah.length ? `, ${produk.bermasalah.length} dilewati` : ""}.
            </div>
            <Masalah daftar={produk.bermasalah} />
            {modeProduk === "bon" && kelompokProduk.length > 1 && (
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={satuFileProduk} onChange={(e) => setSatuFileProduk(e.target.checked)} />
                Satu file CSV per bon ({kelompokProduk.length} file; SKU yang sama hanya masuk satu file). Kalau dimatikan: satu file gabungan.
              </label>
            )}
            <button onClick={unduhProduk} disabled={!produk.rows.length}
              className="flex items-center gap-1.5 bg-amber-500 disabled:opacity-40 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg">
              <FileDown size={14} /> {modeProduk === "bon" && satuFileProduk && kelompokProduk.length > 1 ? `Unduh 1 — Produk, ${kelompokProduk.length} file per bon (.csv)` : "Unduh 1 — Import Produk (.csv)"}
            </button>
          </div>
        )}

        {tab === "pembelian" && (
          <div className="space-y-3">
            <div className="flex gap-2 items-center text-xs text-slate-400">
              Tanggal datang <input type="date" className={`${input} !w-36`} value={dari} onChange={(e) => setDari(e.target.value)} />
              s/d <input type="date" className={`${input} !w-36`} value={sampai} onChange={(e) => setSampai(e.target.value)} />
            </div>
            <div className="flex gap-2">
              {[["bon", "Pilih per bon"], ["barang", "Pilih per barang"]].map(([k, t]) => (
                <button key={k} onClick={() => setModeBeli(k)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border ${modeBeli === k ? "border-amber-500 text-amber-400" : "border-slate-800 text-slate-400"}`}>{t}</button>
              ))}
            </div>
            <KotakCari value={cariItem} onChange={setCariItem} placeholder="Cari SKU / kode pesanan / supplier…" />
            {pesanan === null && <div className="text-xs text-slate-500 flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> Memuat data pesanan…</div>}
            {modeBeli === "bon" ? (
              <DaftarPilih
                baris={barisBon} total={bonKandidat.length} terpilih={bonTerpilih}
                onToggle={toggleBon}
                onPilihTampil={() => setPilihItem((p) => new Set([...p, ...kandidatItem.map((i) => i.id)]))}
                onBatal={() => setPilihItem(new Set())}
                kosong="Tidak ada bon (barang datang yang sudah punya SKU) pada rentang tanggal ini."
              />
            ) : (
              <DaftarPilih
                baris={barisItem} total={kandidatItem.length} terpilih={pilihItem}
                onToggle={(k) => toggle(setPilihItem, k)}
                onPilihTampil={() => setPilihItem((p) => new Set([...p, ...kandidatItem.map((i) => i.id)]))}
                onBatal={() => setPilihItem(new Set())}
                kosong="Tidak ada barang datang (yang sudah punya SKU) pada rentang tanggal ini."
              />
            )}
            <div className="text-xs text-slate-300">
              {pilihItem.size} barang dipilih → {pembelian.jumlahPesanan} pesanan, {pembelian.rows.length} baris (jumlah = diterima dikurangi rusak){totalDiskon > 0 ? `, diskon Rp ${totalDiskon.toLocaleString("id-ID")}` : ""}.
              {hitungDiskon && <span className="ml-2 text-slate-500">menghitung diskon…</span>}
            </div>
            {skuBelumProduk.length > 0 && (
              <div className="flex gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                {skuBelumProduk.length} SKU di pembelian ini belum pernah diekspor sebagai Produk dari perangkat ini. Kalau belum ada di Jubelio, ekspor & unggah Produk dulu.
              </div>
            )}
            <Masalah daftar={pembelian.bermasalah} />
            {pembelian.jumlahPesanan > 1 && (
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={satuFilePerBon} onChange={(e) => setSatuFilePerBon(e.target.checked)} />
                Satu file CSV per bon ({pembelian.jumlahPesanan} file). Kalau dimatikan: semua bon dalam satu file.
              </label>
            )}
            <button onClick={unduhPembelian} disabled={!pembelian.rows.length || hitungDiskon}
              className="flex items-center gap-1.5 bg-amber-500 disabled:opacity-40 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg">
              <FileDown size={14} /> {satuFilePerBon && pembelian.jumlahPesanan > 1 ? `Unduh 2 — Pembelian, ${pembelian.jumlahPesanan} file per bon (.csv)` : "Unduh 2 — Impor Pesanan Pembelian (.csv)"}
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}

function KotakCari({ value, onChange, placeholder }) {
  return (
    <div className="relative">
      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
      <input
        className="bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-200 w-full"
        placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// Daftar baris dengan kotak centang. `baris` sudah dipotong ke BATAS baris; `total` = jumlah sebelum dipotong.
function DaftarPilih({ baris, total, terpilih, onToggle, onPilihTampil, onBatal, kosong }) {
  return (
    <div className="border border-slate-800 rounded-lg">
      <div className="flex items-center justify-between gap-2 flex-wrap px-2.5 py-1.5 border-b border-slate-800 text-[11px] text-slate-400">
        <span>
          Menampilkan {baris.length} dari {total}
          {total > baris.length ? " — persempit dengan kolom cari" : ""}
        </span>
        <span className="flex gap-3">
          <button onClick={onPilihTampil} disabled={!total} className="text-amber-400 disabled:opacity-40">
            Pilih semua hasil ({total})
          </button>
          <button onClick={onBatal} disabled={!terpilih.size} className="text-slate-400 disabled:opacity-40">
            Batal pilih ({terpilih.size})
          </button>
        </span>
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/60">
        {baris.length === 0 && <div className="px-3 py-4 text-xs text-slate-500">{kosong}</div>}
        {baris.map((b) => {
          const on = terpilih.has(b.key);
          return (
            <label key={b.key} className={`flex items-start gap-2.5 px-2.5 py-1.5 cursor-pointer hover:bg-slate-900 ${on ? "bg-amber-500/5" : ""}`}>
              <input type="checkbox" className="mt-0.5" checked={on} onChange={() => onToggle(b.key)} />
              <span className="min-w-0 flex-1">
                <span className="text-xs text-slate-200 font-mono">{b.utama}</span>
                {b.badge && <span className="ml-2 text-[10px] text-emerald-400">{b.badge}</span>}
                {b.peringatan && <span className="ml-2 text-[10px] text-amber-400">cek qty/harga</span>}
                <span className="block text-[11px] text-slate-500 truncate">{b.sub}</span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function Masalah({ daftar }) {
  if (!daftar?.length) return null;
  return (
    <details className="text-[11px] text-slate-400 border border-slate-800 rounded-lg p-2">
      <summary className="cursor-pointer text-amber-400">{daftar.length} dilewati — lihat alasan</summary>
      <ul className="mt-1.5 space-y-0.5 max-h-40 overflow-y-auto">
        {daftar.slice(0, 200).map((m, i) => (
          <li key={i}><span className="text-slate-300">{m.sku}</span> — {m.alasan}</li>
        ))}
      </ul>
    </details>
  );
}

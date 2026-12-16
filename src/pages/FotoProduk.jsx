import { useMemo, useState } from "react";
import { ImageOff, RotateCcw, Camera, Search, CheckCircle2, Circle, X, Layers } from "lucide-react";
import { PageHeader, EmptyState } from "../components/ui";
import { calcHarga, fmtRp, labelFor } from "../lib/api";
import { olahSetMaster, adalahInduk, adalahKelompok } from "../lib/setMaster";

// Dua tab: "Foto Baru" (barang yang belum pernah difoto sama sekali) dan
// "Foto Ulang" (barang yang sudah pernah difoto tapi ditarik balik ke sini
// karena ada perubahan — harga SKU baru diganti, atau alasan lain — lihat
// resolveHargaSku di lib/api.js untuk pemicu "harga berubah"). Sebelum
// ini dua-duanya dicampur dalam satu grid dengan badge "Harga berubah";
// sekarang dipisah jadi dua tab supaya admin bisa fokus kerjakan satu per
// satu dan langsung kelihatan berapa banyak yang perlu difoto ulang.
const TABS = [
  { key: "baru", label: "Foto Baru", icon: Camera },
  { key: "ulang", label: "Foto Ulang", icon: RotateCcw },
];


// Satu kartu = satu "induk model": SKU yang bahan, peruntukan, kategori, subkategori, dan modelnya sama digabung,
// bedanya (warna/ukuran) tampil sebagai chip varian di dalam kartu (sama seperti Master Barang).
const kosong = (v) => v == null || String(v).trim() === "";
const kunciModel = (s) => [s.bahan, s.peruntukan, s.kategori, s.subkategori, s.model].join("|");
const bisaDigabung = (s) =>
  !!s &&
  !s.pelengkap &&
  !adalahKelompok(s) &&
  ![s.bahan, s.peruntukan, s.kategori, s.subkategori, s.model, s.warna, s.ukuran].some(kosong);

function PerbandinganHarga({ lama, baru }) {
  return (
    <div className="mt-1 mb-2 rounded-md border border-amber-500/30 overflow-hidden text-[10px]">
      <div className="grid grid-cols-3 uppercase text-slate-500 px-2 pt-1.5">
        <span></span>
        <span>Lama</span>
        <span>Baru</span>
      </div>
      {[
        ["Asli", lama.hargaDasar, baru.hargaDasar],
        ["HPP", lama.hpp, baru.hpp],
        ["Grosir", lama.grosir, baru.grosir],
        ["Tengah", lama.tengah, baru.tengah],
        ["Ecer", lama.ecer, baru.ecer],
      ].map(([label, l, b], i) => (
        <div key={label} className={`grid grid-cols-3 px-2 py-1 ${i % 2 ? "bg-slate-950" : "bg-slate-900/60"}`}>
          <span className="text-slate-500">{label}</span>
          <span className="text-slate-400">{fmtRp(l)}</span>
          <span className="text-amber-300 font-medium">{fmtRp(b)}</span>
        </div>
      ))}
    </div>
  );
}

export default function FotoProduk({ items, setModal, skuMaster, settings, master }) {
  // SKU Induk tidak punya stok/barang masuk, jadi tidak lewat alur Buat SKU -> Rak -> Verifikasi. Tapi induk WAJIB difoto
  // sendiri: induk yang belum punya baris barang sama sekali ditampilkan di sini (baris "virtual"), dan baris barangnya
  // baru dibuat waktu fotonya diupload (lihat "advance-verifikasi" di ModalRouter) lalu lanjut ke Marketplace.
  const skuOlah = useMemo(() => olahSetMaster(skuMaster || []), [skuMaster]);
  const indukVirtual = useMemo(() => {
    const punyaBaris = new Set((items || []).map((i) => i.sku));
    return skuOlah
      .filter((s) => adalahInduk(s) && !s.nonaktif && !punyaBaris.has(s.sku))
      .map((s) => ({ id: `induk:${s.sku}`, sku: s.sku, jumlah: 0, stage: "verifikasi", _virtualInduk: true }));
  }, [skuOlah, items]);
  const list = [...items.filter((i) => i.stage === "verifikasi"), ...indukVirtual];
  // Barang yang ditarik balik ke sini gara-gara ada perubahan (mis. harga
  // SKU-nya baru saja diganti — lihat resolveHargaSku di lib/api.js)
  // — fotonya masih foto lama dan wajib difoto ulang karena sudah tidak
  // akurat lagi (harga, atau perubahan lain).
  const fotoBaru = list.filter((i) => !i.perlu_foto_ulang);
  const fotoUlang = list.filter((i) => i.perlu_foto_ulang);

  const [tab, setTab] = useState("baru");
  const [q, setQ] = useState("");
  // SKU-SKU yang dicentang untuk dipotret sekaligus dalam SATU foto (lihat
  // "advance-verifikasi-banyak" di ModalRouter) — direset tiap pindah tab
  // supaya tidak kebawa nyasar milih SKU dari tab lain yang beda konteks.
  const [selected, setSelected] = useState(() => new Set());
  const toggleSelect = (id) =>
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  // Reset pencarian tiap pindah tab supaya tidak kebawa nyasar nyari SKU
  // yang cuma relevan di tab satunya.
  const gantiTab = (key) => {
    setTab(key);
    setQ("");
    setSelected(new Set());
  };
  const activeListMentah = tab === "ulang" ? fotoUlang : fotoBaru;
  const activeList = activeListMentah.filter((i) => i.sku.toLowerCase().includes(q.toLowerCase()));
  const itemsTerpilih = activeList.filter((i) => selected.has(i.id));

  // Gabung varian (default aktif, sama seperti Master Barang). Pilihan disimpan di browser.
  const [gabungVarian, setGabungVarian] = useState(() => {
    try { return localStorage.getItem("foto_gabung_varian") !== "0"; } catch { return true; }
  });
  const ubahGabung = (v) => {
    setGabungVarian(v);
    try { localStorage.setItem("foto_gabung_varian", v ? "1" : "0"); } catch { /* abaikan */ }
  };
  const skuPeta = useMemo(() => new Map(skuOlah.map((s) => [s.sku, s])), [skuOlah]);
  // Entri: { item } = kartu satu SKU, atau { kunci, varian: [item, ...] } = beberapa SKU satu model digabung.
  const entri = useMemo(() => {
    if (!gabungVarian) return activeList.map((item) => ({ item }));
    const peta = new Map();
    const hasil = [];
    activeList.forEach((item) => {
      const row = skuPeta.get(item.sku);
      if (item._virtualInduk || !bisaDigabung(row)) {
        hasil.push({ item });
        return;
      }
      const k = kunciModel(row);
      let e = peta.get(k);
      if (!e) {
        e = { kunci: k, varian: [] };
        peta.set(k, e);
        hasil.push(e);
      }
      e.varian.push(item);
    });
    return hasil.map((e) => (e.varian && e.varian.length === 1 ? { item: e.varian[0] } : e));
  }, [activeList, gabungVarian, skuPeta]);

  const togglePilihBanyak = (daftar) =>
    setSelected((s) => {
      const next = new Set(s);
      const semua = daftar.every((v) => next.has(v.id));
      daftar.forEach((v) => (semua ? next.delete(v.id) : next.add(v.id)));
      return next;
    });
  // Buka modal foto untuk sekumpulan varian: 1 SKU -> form biasa, >1 -> satu foto untuk semua.
  const fotoVarian = (daftar) =>
    setModal(
      daftar.length === 1
        ? { type: "advance-verifikasi", item: daftar[0] }
        : { type: "advance-verifikasi-banyak", items: daftar }
    );

  const kartuGabungan = (e) => {
    const { varian, kunci } = e;
    const pertama = skuPeta.get(varian[0].sku) || {};
    const kode = `${pertama.bahan}${pertama.peruntukan}${pertama.kategori}-${pertama.subkategori}-${pertama.model}`;
    const totalStok = varian.reduce((n, v) => n + (Number(skuPeta.get(v.sku)?.stok ?? v.jumlah) || 0), 0);
    const terpilih = varian.filter((v) => selected.has(v.id));
    const semua = terpilih.length === varian.length;
    const adaUlang = varian.some((v) => v.perlu_foto_ulang);
    // Foto acuan kartu: foto varian yang sudah ada, kalau tidak ada pakai foto terakhir SKU yang sama.
    const bukaFoto = varian.find((v) => v.foto_url);
    const refFoto = bukaFoto
      ? { url: bukaFoto.foto_url, item: bukaFoto, lama: false }
      : (() => {
          const kandidat = (items || [])
            .filter((i) => i.foto_url && varian.some((v) => v.sku === i.sku))
            .sort((a, b) => new Date(b.created_at || b.tanggal || 0) - new Date(a.created_at || a.tanggal || 0))[0];
          return kandidat ? { url: kandidat.foto_url, item: kandidat, lama: true } : null;
        })();
    // Perbandingan harga hanya ditampilkan kalau semua varian yang berubah harganya sama persis.
    const ubah = varian.filter((v) => v.perlu_foto_ulang && v.harga_lama_foto != null && v.harga_baru_foto != null);
    const samaHarga =
      settings &&
      ubah.length > 0 &&
      ubah.every((v) => v.harga_lama_foto === ubah[0].harga_lama_foto && v.harga_baru_foto === ubah[0].harga_baru_foto);
    const sasaran = terpilih.length > 0 ? terpilih : varian;

    return (
      <div
        key={`grup:${kunci}`}
        className={`bg-slate-900 border rounded-lg p-3 relative col-span-2 ${
          semua ? "border-amber-500 ring-1 ring-amber-500/50" : adaUlang ? "border-amber-500/40" : "border-slate-800"
        }`}
      >
        <button
          type="button"
          onClick={() => togglePilihBanyak(varian)}
          className={`absolute top-2 right-2 z-10 rounded-full ${
            semua ? "text-amber-400 bg-slate-950" : terpilih.length > 0 ? "text-amber-400/70 bg-slate-950" : "text-slate-500 bg-slate-950/80 hover:text-slate-300"
          }`}
          title="Pilih semua varian di kartu ini"
        >
          {semua ? <CheckCircle2 size={18} /> : <Circle size={18} />}
        </button>
        {adaUlang && (
          <div className="absolute -top-2 left-2 flex items-center gap-1 bg-amber-500 text-slate-950 text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
            <RotateCcw size={10} />
            Harga berubah
          </div>
        )}
        <div className="flex items-center gap-3 mb-2 pr-6">
          {refFoto ? (
            <div className="relative flex-shrink-0">
              <img
                src={refFoto.url}
                alt={kode}
                loading="lazy"
                decoding="async"
                onClick={() => setModal({ type: "lihat-foto", item: refFoto.item })}
                className={`w-16 h-16 rounded-lg object-cover border border-slate-800 cursor-pointer hover:opacity-80 ${refFoto.lama ? "opacity-70" : ""}`}
              />
              {refFoto.lama && (
                <span className="absolute bottom-0.5 right-0.5 bg-slate-950/80 text-slate-400 text-[8px] px-1 rounded">Terakhir</span>
              )}
            </div>
          ) : (
            <div className="w-16 h-16 rounded-lg border border-dashed border-slate-700 flex items-center justify-center text-slate-600 flex-shrink-0">
              <ImageOff size={16} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="font-mono text-xs text-slate-300 truncate" title={kode}>{kode}</div>
            <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-medium rounded-full bg-violet-500/15 text-violet-300 px-1.5 py-0.5">
                {varian.length} varian
              </span>
              <span className="text-[11px] text-slate-500">Stok {totalStok}</span>
            </div>
          </div>
        </div>
        {samaHarga && (
          <PerbandinganHarga lama={calcHarga(ubah[0].harga_lama_foto, settings)} baru={calcHarga(ubah[0].harga_baru_foto, settings)} />
        )}
        <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
          {varian.map((v) => {
            const dipilih = selected.has(v.id);
            const row = skuPeta.get(v.sku) || {};
            const stok = row.stok != null ? row.stok : v.jumlah;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => toggleSelect(v.id)}
                title={`${v.sku} — klik untuk pilih/batal pilih${v.perlu_foto_ulang ? " (perlu foto ulang)" : ""}`}
                className={`text-[11px] rounded-full border px-2 py-1 flex items-center gap-1 ${
                  dipilih
                    ? "border-amber-500 bg-amber-500/15 text-amber-200"
                    : "border-slate-700 text-slate-300 hover:border-amber-500/50"
                }`}
              >
                {dipilih && <CheckCircle2 size={11} className="text-amber-400" />}
                {labelFor(master || {}, "warna", row.warna)} · {labelFor(master || {}, "ukuran", row.ukuran)} ({stok})
                {v.perlu_foto_ulang && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                {v.foto_url && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Sudah ada foto" />}
              </button>
            );
          })}
        </div>
        <button
          onClick={() => fotoVarian(sasaran)}
          className="mt-2 w-full text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md py-1.5"
        >
          {terpilih.length > 0
            ? `Foto ${terpilih.length} varian terpilih →`
            : adaUlang
            ? `Foto ulang semua ${varian.length} varian →`
            : `Foto semua ${varian.length} varian (1 foto) →`}
        </button>
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        title="Pemotretan"
        description={
          tab === "ulang"
            ? "Barang yang sudah pernah difoto tapi perlu difoto ulang karena ada perubahan (mis. harga)."
            : "Barang yang belum pernah difoto dan siap difoto pertama kali."
        }
      />

      <div className="flex items-center gap-2 mb-5 bg-slate-900 border border-slate-800 rounded-lg p-1 max-w-sm">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          const count = t.key === "ulang" ? fotoUlang.length : fotoBaru.length;
          return (
            <button
              key={t.key}
              onClick={() => gantiTab(t.key)}
              className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-medium py-1.5 rounded-md transition ${
                active ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Icon size={13} /> {t.label}
              {count > 0 && (
                <span
                  className={`text-[10px] font-semibold px-1.5 rounded-full ${
                    active ? "bg-slate-950/20" : "bg-slate-800"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 mb-4 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 max-w-sm">
        <Search size={14} className="text-slate-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari SKU…"
          className="bg-transparent outline-none text-sm flex-1 placeholder:text-slate-600"
        />
      </div>
      <div className="flex items-center gap-3 mb-3 -mt-1 flex-wrap">
        <p className="text-[11px] text-slate-500 flex-1 min-w-[200px]">
          {gabungVarian
            ? "Varian satu model digabung dalam satu kartu. Klik chip varian untuk memilih sebagian, atau pakai tombol di kartu untuk motret satu foto bagi semua varian."
            : "Centang beberapa SKU sekaligus kalau mau motret satu foto untuk beberapa SKU (mis. beda varian tapi tampilannya sama)."}
        </p>
        <button
          type="button"
          onClick={() => ubahGabung(!gabungVarian)}
          className={`flex items-center gap-1.5 text-[11px] rounded-lg border px-2.5 py-1.5 ${
            gabungVarian ? "border-amber-500/60 text-amber-300 bg-amber-500/10" : "border-slate-700 text-slate-400 hover:text-slate-200"
          }`}
          title="Gabungkan SKU satu model jadi satu kartu bervarian"
        >
          <Layers size={13} /> Gabung varian
        </button>
      </div>

      {activeList.length === 0 ? (
        <EmptyState
          label={
            q
              ? "Tidak ada SKU yang cocok dengan pencarian."
              : tab === "ulang"
              ? "Tidak ada barang yang perlu difoto ulang."
              : "Tidak ada barang baru yang menunggu pemotretan."
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {entri.map((e) => {
            if (e.varian) return kartuGabungan(e);
            const item = e.item;
            // Perbandingan harga dibaca langsung dari SNAPSHOT di barangnya
            // sendiri (harga_lama_foto/harga_baru_foto, diisi waktu keputusan
            // harga dibuat — lihat resolveHargaSku di lib/api.js). TIDAK lagi
            // mengandalkan sku_master.harga_asli_baru, karena kolom itu sudah
            // di-null-kan begitu keputusan dibuat — begitu halaman ini reload,
            // datanya sudah hilang duluan kalau masih pakai cara lama.
            const adaPerbandingan =
              item.perlu_foto_ulang && item.harga_lama_foto != null && item.harga_baru_foto != null && settings;
            const previewLama = adaPerbandingan ? calcHarga(item.harga_lama_foto, settings) : null;
            const previewBaru = adaPerbandingan ? calcHarga(item.harga_baru_foto, settings) : null;

            // Kartu ini cuma mewakili SATU baris item (biasanya batch restock
            // paling baru — lihat resolveHargaSku di lib/api.js yang menarik
            // hanya baris terbaru ke Verifikasi Foto). Tapi qty yang wajar
            // ditampilkan ke admin adalah TOTAL stok SKU ini di gudang, bukan
            // cuma qty batch itu sendiri — makanya diambil dari sku_master.stok
            // (sumber kebenaran stok per SKU), dengan fallback ke item.jumlah
            // kalau SKU-nya entah kenapa tidak ketemu di skuMaster.
            const skuRow = skuOlah.find((s) => s.sku === item.sku);
            const induk = adalahInduk(skuRow);
            const totalStok = skuRow?.stok != null ? skuRow.stok : item.jumlah;

            // Barang di tab "Foto Ulang" biasanya BELUM punya foto_url sendiri
            // (ditarik dari batch baru yang memang belum pernah difoto — lihat
            // resolveHargaSku di lib/api.js). Supaya admin tetap ada acuan foto
            // lama waktu motret ulang, cari foto TERAKHIR dari barang lain yang
            // SKU-nya sama (pola yang sama dipakai di modal "detail-sku" —
            // ModalRouter.jsx). Ini murni referensi, bukan foto barang ini
            // sendiri, jadi ditandai beda (label "Foto terakhir" + agak transparan).
            const fotoTerakhir = !item.foto_url
              ? (items || [])
                  .filter((i) => i.sku === item.sku && i.foto_url && i.id !== item.id)
                  .sort(
                    (a, b) =>
                      new Date(b.created_at || b.tanggal || 0) - new Date(a.created_at || a.tanggal || 0)
                  )[0]
              : null;

            return (
            <div
              key={item.id}
              className={`bg-slate-900 border rounded-lg p-3 relative ${
                selected.has(item.id)
                  ? "border-amber-500 ring-1 ring-amber-500/50"
                  : item.perlu_foto_ulang
                  ? "border-amber-500/40"
                  : "border-slate-800"
              }`}
            >
              {!induk && (
              <button
                type="button"
                onClick={() => toggleSelect(item.id)}
                className={`absolute top-2 right-2 z-10 rounded-full ${
                  selected.has(item.id) ? "text-amber-400 bg-slate-950" : "text-slate-500 bg-slate-950/80 hover:text-slate-300"
                }`}
                title={selected.has(item.id) ? "Batalkan pilih SKU ini" : "Pilih SKU ini untuk difoto sekaligus"}
              >
                {selected.has(item.id) ? <CheckCircle2 size={18} /> : <Circle size={18} />}
              </button>
              )}
              {item.perlu_foto_ulang && (
                <div className="absolute -top-2 left-2 flex items-center gap-1 bg-amber-500 text-slate-950 text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
                  <RotateCcw size={10} />
                  Harga berubah
                </div>
              )}
              {adaPerbandingan && <PerbandinganHarga lama={previewLama} baru={previewBaru} />}
              {item.foto_url ? (
                <img
                  src={item.foto_url}
                  alt={item.sku}
                  loading="lazy"
                  decoding="async"
                  onClick={() => setModal({ type: "lihat-foto", item })}
                  className="w-full h-24 object-cover rounded-md mb-2 border border-slate-800 cursor-pointer hover:opacity-80"
                />
              ) : fotoTerakhir ? (
                <div className="relative mb-2">
                  <img
                    src={fotoTerakhir.foto_url}
                    alt={item.sku}
                    loading="lazy"
                    decoding="async"
                    onClick={() => setModal({ type: "lihat-foto", item: fotoTerakhir })}
                    className="w-full h-24 object-cover rounded-md border border-slate-800 cursor-pointer opacity-70 hover:opacity-90"
                  />
                  <span className="absolute bottom-1 right-1 bg-slate-950/80 text-slate-400 text-[9px] px-1.5 py-0.5 rounded">
                    Foto terakhir
                  </span>
                </div>
              ) : (
                <div className="w-full h-24 rounded-md mb-2 border border-dashed border-slate-700 flex items-center justify-center text-slate-600">
                  <ImageOff size={18} />
                </div>
              )}
              <div className="text-xs font-mono text-slate-300 truncate">{item.sku}</div>
              {induk ? (
                <div className="text-[11px] text-violet-300 mt-0.5">
                  Induk · {skuRow.komponen.length} SKU · total stok {totalStok}
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {totalStok}x {item.rak_code ? `· ${item.rak_code}` : ""}
                </div>
              )}
              <button
                onClick={() =>
                  setModal(
                    induk
                      ? {
                          type: "advance-verifikasi-induk",
                          item,
                          // SKU isi induk yang masih menunggu foto di tahap verifikasi
                          anak: (items || []).filter(
                            (i) => i.stage === "verifikasi" && skuRow.komponen.some((k) => k.sku === i.sku)
                          ),
                        }
                      : { type: "advance-verifikasi", item }
                  )
                }
                className="mt-2 w-full text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md py-1.5"
              >
                {item.perlu_foto_ulang
                  ? "Foto ulang →"
                  : item.foto_url
                  ? "Ganti foto verifikasi →"
                  : induk
                  ? "Foto induk + SKU isi →"
                  : "Upload foto verifikasi →"}
              </button>
            </div>
            );
          })}
        </div>
      )}

      {itemsTerpilih.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 bg-slate-900 border border-amber-500/40 rounded-xl shadow-lg px-4 py-2.5">
          <span className="text-xs text-slate-300">
            <span className="text-amber-400 font-semibold">{itemsTerpilih.length}</span> SKU dipilih
          </span>
          <button
            onClick={() => setModal({ type: "advance-verifikasi-banyak", items: itemsTerpilih })}
            className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-1.5 rounded-lg"
          >
            <Camera size={13} /> Upload 1 Foto untuk Semua
          </button>
          <button
            onClick={() => setSelected(new Set())}
            className="text-slate-500 hover:text-red-400"
            title="Batal pilih"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
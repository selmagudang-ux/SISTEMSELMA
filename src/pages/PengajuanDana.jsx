import { useState, useEffect, useCallback, useMemo } from "react";
import { Plus, HandCoins, XCircle, Ban, ArrowRight, Paperclip, Send, X, Trash2, Loader2 } from "lucide-react";
import { Badge, EmptyState, ModalShell, Field, inputClass, InputRupiah, InputTanggal, formatTanggalID } from "../components/ui";
import { sb, fmtRp, PENANDA_ANTAR_ENTITAS, penandaUntukArah, daftarGaji, tandaiGajiDiterimaAdmin, labelPeriodeGaji, tandaiKeuanganGajiHostLive, sandiDariSesi, PAKAI_SESI } from "../lib/api";
import { daftarPengaturanGaji, buktiLiveHost } from "../lib/gajiOtomatis";
import { listKaryawan } from "../lib/absensi";
import { tandaiKepalaDivisi } from "../lib/divisi";
import { bisa } from "../lib/constants";
import { BUKTI_ACCEPT, fileAdalahPdf, daftarBukti, urlAdalahPdf } from "../lib/bukti";
import PratinjauBerkas from "../components/PratinjauBerkas";
import { unggahBuktiBanyak, unggahBukti, fileCls } from "./AlurKas";
import { simpanBuktiGaji, sinkronBuktiKeKeuangan } from "../lib/buktiGaji";

// =========================================================
// PENGAJUAN DANA ANTAR ENTITAS (tab di Keuangan > Perusahaan Grup > Antar Entitas, lihat Holding.jsx)
// Alur: Peminta (perusahaan) mengajukan dana ke Holding / perusahaan lain  -> status "menunggu"
//   -> Pemberi: "Setujui & Transfer" (Holding.jsx membuka form Transfer Antar Entitas yang sudah terisi;
//      setelah transfer tersimpan, pengajuan ditandai "disetujui" + transaksi_id) atau "Tolak" (wajib alasan)
//   -> Peminta boleh "Batalkan" selama masih menunggu.
// JENIS "GAJI" (jenis = "gaji", rincian_gaji = [{id, nama, nominal, periode, selesai}]): cabang mengajukan
//   gaji karyawan yang sudah disiapkan (draft) di Penggajian. Saat Pusat "Setujui & Bayar Gaji", setiap gaji dicatat
//   "Dibayar Pusat" lewat edge function gaji-admin: pengeluaran gaji dari rekening Pusat, TANPA transaksi di cabang.
//   Migrasi: supabase/migrations/20261121_pengajuan_dana_gaji.sql
// Tabel ini tidak menggerakkan uang — uang hanya bergerak lewat keuangan_transaksi (transfer biasa).
// Tabel: pengajuan_dana (supabase/migrations/20261119_pengajuan_dana.sql).
// =========================================================

const fmtWaktu = (v) => (v ? new Date(v).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "");

export function kodePengajuanDana() {
  const d = new Date();
  const tgl = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `DANA-${tgl}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export const STATUS_DANA = {
  menunggu: { label: "Menunggu persetujuan", color: "amber" },
  disetujui: { label: "Disetujui — dana ditransfer", color: "emerald" },
  ditolak: { label: "Ditolak", color: "red" },
  dibatalkan: { label: "Dibatalkan", color: "slate" },
};

// Memuat pengajuan. kodeTerikat = akun terikat satu PT: hanya pengajuan yang melibatkan PT-nya.
export function usePengajuanDana(kodeTerikat) {
  const [rows, setRows] = useState([]);
  const [memuat, setMemuat] = useState(true);
  const [tabelAda, setTabelAda] = useState(true);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      const saring = kodeTerikat ? `or=(entitas_peminta.eq.${encodeURIComponent(kodeTerikat)},entitas_pemberi.eq.${encodeURIComponent(kodeTerikat)})&` : "";
      setRows((await sb(`pengajuan_dana?${saring}order=created_at.desc&limit=300`)) || []);
      setTabelAda(true);
    } catch (e) {
      // Tabel belum dibuat: tampilkan petunjuk, bukan error merah.
      if (/pengajuan_dana|schema cache|does not exist|42P01|PGRST205/i.test(`${e.message} ${e.pgCode || ""}`)) setTabelAda(false);
    } finally {
      setMemuat(false);
      // Beri tahu App.jsx supaya badge sidebar langsung ikut berubah (setelah setuju / tolak / batal / ajukan).
      try { window.dispatchEvent(new Event("selma:dana-berubah")); } catch { /* abaikan */ }
    }
  }, [kodeTerikat]);

  useEffect(() => {
    muat();
  }, [muat]);

  return { rows, setRows, memuat, tabelAda, muat };
}

// Pengajuan gaji yang semua isinya host live (tipe per_jam) = kategori tersendiri, terpisah dari gaji harian + bulanan.
const isGajiHostLive = (p) => p?.jenis === "gaji" && Array.isArray(p.rincian_gaji) && p.rincian_gaji.length > 0 && p.rincian_gaji.every((x) => x.tipe === "per_jam");

// Bukti live (foto/PDF durasi & GMV sesi live) yang dilampirkan di pengajuan gaji host live; dilipat supaya daftar tidak penuh.
function BuktiLive({ urls }) {
  const daftar = Array.isArray(urls) ? urls.filter(Boolean) : [];
  if (!daftar.length) return null;
  return (
    <details className="w-full text-[11px] text-slate-400">
      <summary className="cursor-pointer text-amber-400/90 hover:text-amber-300">Bukti live ({daftar.length})</summary>
      <div className="flex flex-wrap gap-2 mt-1.5">
        {daftar.map((u, i) => (
          <a key={u} href={u} target="_blank" rel="noreferrer" title={`Bukti live ${i + 1} — klik untuk memperbesar`} className="block w-14 h-14 rounded-md border border-amber-500/30 overflow-hidden bg-slate-500/10">
            {urlAdalahPdf(u) ? <div className="w-full h-full flex items-center justify-center text-[10px]">PDF {i + 1}</div> : <img src={u} alt={`Bukti live ${i + 1}`} loading="lazy" className="w-full h-full object-cover" />}
          </a>
        ))}
      </div>
    </details>
  );
}

export default function PengajuanDana({
  rows, memuat, tabelAda, muat, namaEnt, entitasList, kodeHolding,
  entPemintaBoleh, bisaAjukan, bolehTanggapi, bolehBatalkan, onSetujui, opsiRekeningPenerima, session, showToast, reloadKeuangan,
}) {
  const [filter, setFilter] = useState("perlu");
  const [modal, setModal] = useState(null); // {jenis:"ajukan"} | {jenis:"tolak", p}
  const [proses, setProses] = useState(false);

  const perluTindakan = (p) => p.status === "menunggu" && bolehTanggapi(p);
  const jumlahPerlu = rows.filter(perluTindakan).length;
  const tampil = rows.filter((p) => (filter === "perlu" ? perluTindakan(p) : filter === "menunggu" ? p.status === "menunggu" : true));

  const jalankan = async (fn, pesanSukses) => {
    setProses(true);
    try {
      await fn();
      showToast?.(pesanSukses);
      await muat();
      return true;
    } catch (e) {
      showToast?.(e.message || "Gagal memproses", "err");
      return false;
    } finally {
      setProses(false);
    }
  };

  const ajukan = (d) =>
    jalankan(async () => {
      await sb("pengajuan_dana", {
        method: "POST",
        body: JSON.stringify({
          kode: kodePengajuanDana(),
          entitas_peminta: d.peminta,
          entitas_pemberi: d.pemberi,
          jenis_usulan: d.jenis,
          ...(d.rincianGaji ? { jenis: "gaji", rincian_gaji: d.rincianGaji } : {}),
          jumlah: d.jumlah,
          keperluan: d.keperluan,
          tanggal_dibutuhkan: d.tanggalDibutuhkan || null,
          rekening_tujuan: d.rekening || null,
          catatan: d.catatan || null,
          bukti_url: d.bukti[0] || null,
          bukti_urls: d.bukti,
          dibuat_oleh: session?.username || null,
          dibuat_oleh_nama: session?.nama || session?.username || null,
        }),
      });
    }, `Pengajuan terkirim — menunggu persetujuan ${namaEnt(d.pemberi)}`);

  const batalkan = (p) =>
    jalankan(async () => {
      const klaim = await sb(`pengajuan_dana?id=eq.${p.id}&status=eq.menunggu`, { method: "PATCH", body: JSON.stringify({ status: "dibatalkan" }) });
      if (!klaim?.length) throw new Error("Pengajuan ini sudah diproses pihak lain, tidak bisa dibatalkan. Muat ulang.");
    }, "Pengajuan dibatalkan");

  // Hapus pengajuan yang sudah selesai. Kalau sudah disetujui, TRANSFER-nya ikut dihapus (saldo kembali ke semula).
  // Transfer dicari lewat transaksi_id; untuk data lama tanpa transaksi_id dicari lewat keterangan "Pengajuan dana <kode>".
  const hapus = (p) =>
    jalankan(async () => {
      if (p.status === "disetujui") {
        let idTrx = p.transaksi_id;
        if (!idTrx) {
          const cari = await sb(`keuangan_transaksi?tipe=eq.transfer&keterangan=like.${encodeURIComponent(`Pengajuan dana ${p.kode}*`)}&select=id`);
          if (cari?.length > 1) throw new Error("Ditemukan lebih dari satu transfer untuk pengajuan ini. Hapus transfernya manual di tab Transfer.");
          idTrx = cari?.[0]?.id;
        }
        if (idTrx) {
          const ada = await sb(`keuangan_transaksi?id=eq.${encodeURIComponent(idTrx)}&select=id`);
          if (ada?.length) await sb(`keuangan_transaksi?id=eq.${encodeURIComponent(idTrx)}`, { method: "DELETE" });
        }
      }
      const hasil = await sb(`pengajuan_dana?id=eq.${p.id}&status=neq.menunggu`, { method: "DELETE" });
      if (!hasil?.length) throw new Error("Pengajuan tidak terhapus: sudah terhapus di perangkat lain atau database menolak. Muat ulang.");
      await reloadKeuangan?.();
    }, p.status === "disetujui" ? "Pengajuan dan transfernya dihapus" : "Riwayat pengajuan dihapus");

  const tolak = (p, alasan) =>
    jalankan(async () => {
      if (!alasan.trim()) throw new Error("Isi alasan penolakan.");
      const klaim = await sb(`pengajuan_dana?id=eq.${p.id}&status=eq.menunggu`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "ditolak",
          alasan_tolak: alasan.trim(),
          diproses_oleh_nama: session?.nama || session?.username || null,
          diproses_at: new Date().toISOString(),
        }),
      });
      if (!klaim?.length) throw new Error("Pengajuan ini sudah dibatalkan peminta atau sudah diproses. Muat ulang.");
    }, "Pengajuan ditolak");

  // Setujui pengajuan jenis gaji: periksa dulu masih "menunggu", lalu buka form (password admin + rekening Pusat).
  const mulaiSetujuiGaji = async (p) => {
    await muat();
    try {
      const ada = await sb(`pengajuan_dana?id=eq.${p.id}&select=status,rincian_gaji`);
      if (ada?.[0]?.status !== "menunggu") {
        showToast?.("Pengajuan ini sudah diproses atau dibatalkan. Daftar dimuat ulang.", "err");
        return;
      }
      setModal({ jenis: "setujuiGaji", p: { ...p, rincian_gaji: ada[0].rincian_gaji ?? p.rincian_gaji } });
    } catch (e) {
      showToast?.(e.message || "Gagal memeriksa pengajuan", "err");
    }
  };

  // Jalankan "Dibayar Pusat" untuk tiap gaji. Gaji yang sudah berhasil ditandai (selesai) dan dilewati saat dicoba lagi,
  // jadi aman diulang kalau ada yang gagal di tengah (mis. password salah / gaji sudah diubah).
  const setujuiGaji = async (p, pw, rekPusat, rekBaris = {}, buktiBaris = {}) => {
    setProses(true);
    try {
      const daftar = (Array.isArray(p.rincian_gaji) ? p.rincian_gaji : []).map((x) => ({ ...x }));
      const gagal = [];
      const gagalBukti = [];
      const dilepas = []; // gaji yang sudah dibatalkan/dihapus di Penggajian: dikeluarkan dari pengajuan ini
      for (const it of daftar) {
        if (it.selesai) continue;
        try {
          // Bukti transfer karyawan ini diunggah DULU: kalau gagal, gajinya belum dicatat sehingga aman diulang.
          // URL-nya disimpan di it.bukti (ikut tersimpan di rincian_gaji), jadi percobaan ulang tidak mengunggah dobel.
          const berkas = buktiBaris[it.id] || [];
          if (!(it.bukti || []).length && berkas.length) it.bukti = await unggahBuktiBanyak(berkas, `gaji-${it.id}`);
          const hasil = await tandaiGajiDiterimaAdmin(pw, it.id, { dibayarPusat: true, rekeningPusat: rekBaris[it.id] || rekPusat });
          it.selesai = true;
          // Host live: tandai transaksi Keuangan-nya supaya masuk kategori "Gaji Host Live ..." (gagal tidak membatalkan pencatatan).
          if (it.tipe === "per_jam") await tandaiKeuanganGajiHostLive(hasil).catch(() => {});
          if ((it.bukti || []).length) {
            // Simpan ke tabel gaji_bukti (tombol Bukti di Penggajian) lalu tempel ke transaksi gaji di Keuangan.
            // Gagal di sini tidak membatalkan pencatatan gaji; Penggajian menempelkan sisanya otomatis saat dibuka.
            try {
              await simpanBuktiGaji(it.id, it.bukti, { tersinkron: false });
              await sinkronBuktiKeKeuangan(
                { keuangan_transaksi_id: hasil?.keuangan_transaksi_id, keuangan_transaksi_ids: hasil?.keuangan_transaksi_ids },
                { tambah: it.bukti }
              );
              await simpanBuktiGaji(it.id, it.bukti, { tersinkron: true });
            } catch {
              gagalBukti.push(it.nama || "gaji");
            }
          }
        } catch (e) {
          // Gajinya sudah dibatalkan / dihapus di Penggajian (mis. pengajuan lama sebelum ada sinkronisasi): lepas dari pengajuan.
          if (/berstatus batal|tidak ditemukan/i.test(e.message || "")) {
            it.dilepas = true;
            dilepas.push(it.nama || "gaji");
          } else {
            gagal.push(`${it.nama || "gaji"}: ${e.message}`);
          }
        }
      }
      const aktif = daftar.filter((x) => !x.dilepas);
      const totalAktif = aktif.reduce((a, x) => a + (Number(x.nominal) || 0), 0);
      const infoDilepas = dilepas.length ? ` (${dilepas.join(", ")} sudah dibatalkan/dihapus di Penggajian, dikeluarkan dari pengajuan)` : "";
      if (aktif.length === 0 && dilepas.length) {
        await sb(`pengajuan_dana?id=eq.${p.id}&status=eq.menunggu`, { method: "PATCH", body: JSON.stringify({ status: "dibatalkan", rincian_gaji: [] }) });
        showToast?.(`Semua gaji di pengajuan ini sudah dibatalkan/dihapus di Penggajian, pengajuan dibatalkan.`);
        setModal(null);
      } else if (aktif.length && aktif.every((x) => x.selesai)) {
        const klaim = await sb(`pengajuan_dana?id=eq.${p.id}&status=eq.menunggu`, {
          method: "PATCH",
          body: JSON.stringify({
            status: "disetujui",
            rincian_gaji: aktif,
            ...(dilepas.length ? { jumlah: totalAktif } : {}),
            jumlah_disetujui: (dilepas.length ? totalAktif : Number(p.jumlah)) || null,
            diproses_oleh_nama: session?.nama || session?.username || null,
            diproses_at: new Date().toISOString(),
          }),
        });
        if (!klaim?.length) throw new Error("Gaji sudah tercatat dibayar Pusat, tetapi status pengajuan tidak berubah. Muat ulang.");
        showToast?.(
          `Gaji ${aktif.length} karyawan dicatat dibayar Pusat${infoDilepas}` +
            (gagalBukti.length ? `. Bukti transfer ${gagalBukti.join(", ")} belum menempel di Keuangan (dicoba lagi otomatis saat Penggajian dibuka).` : ""),
          gagalBukti.length ? "err" : undefined
        );
        setModal(null);
      } else {
        try { await sb(`pengajuan_dana?id=eq.${p.id}&status=eq.menunggu`, { method: "PATCH", body: JSON.stringify({ rincian_gaji: aktif, ...(dilepas.length ? { jumlah: totalAktif } : {}) }) }); } catch { /* abaikan */ }
        setModal({ jenis: "setujuiGaji", p: { ...p, rincian_gaji: aktif, ...(dilepas.length ? { jumlah: totalAktif } : {}) } });
        showToast?.(`Sebagian belum berhasil — ${gagal.join("; ")}${infoDilepas}`, "err");
      }
      await muat();
      await reloadKeuangan?.();
    } catch (e) {
      showToast?.(e.message || "Gagal memproses", "err");
    } finally {
      setProses(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {[
          ["perlu", `Perlu tindakan${jumlahPerlu ? ` (${jumlahPerlu})` : ""}`],
          ["menunggu", "Menunggu"],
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
        {bisaAjukan && (
          <button
            onClick={() => setModal({ jenis: "ajukan" })}
            className="ml-auto flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400"
          >
            <Plus size={14} /> Ajukan Dana
          </button>
        )}
      </div>

      {!tabelAda ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-sm p-4">
          Tabel pengajuan_dana belum dibuat — jalankan SQL migrasi <span className="font-mono">20261119_pengajuan_dana.sql</span> di Supabase dulu.
        </div>
      ) : memuat && !rows.length ? (
        <div className="text-sm text-slate-500 py-10 text-center">Memuat…</div>
      ) : tampil.length === 0 ? (
        <EmptyState label={filter === "perlu" ? "Tidak ada pengajuan dana yang perlu Anda tanggapi." : "Belum ada pengajuan dana."} />
      ) : (
        <div className="space-y-3">
          {tampil.map((p) => {
            const st = STATUS_DANA[p.status] || STATUS_DANA.menunggu;
            const lampiran = daftarBukti(p);
            return (
              <div key={p.id} className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-800">
                  <span className="font-mono text-xs text-slate-300">{p.kode}</span>
                  <Badge color={st.color}>{st.label}</Badge>
                  <span className="flex items-center gap-1.5 text-sm text-slate-200 ml-1">
                    {namaEnt(p.entitas_peminta)} <span className="text-[11px] text-slate-500">meminta dana dari</span> <ArrowRight size={13} className="text-slate-500" /> {namaEnt(p.entitas_pemberi)}
                  </span>
                  <span className="ml-auto text-[11px] text-slate-500">
                    {fmtWaktu(p.created_at)}
                    {p.dibuat_oleh_nama ? ` · ${p.dibuat_oleh_nama}` : ""}
                  </span>
                </div>
                <div className="px-4 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <div className="text-lg font-semibold text-sky-400">{fmtRp(p.jumlah)}</div>
                    {p.jenis === "gaji" ? (
                      isGajiHostLive(p) ? <Badge color="amber">Gaji host live — dibayar langsung oleh Pusat</Badge> : <Badge color="violet">Gaji karyawan — dibayar langsung oleh Pusat</Badge>
                    ) : (
                      <Badge color={p.jenis_usulan === "pinjaman" ? "amber" : "sky"}>Usulan: {PENANDA_ANTAR_ENTITAS[p.jenis_usulan] || p.jenis_usulan}</Badge>
                    )}
                    {p.status === "disetujui" && p.jumlah_disetujui != null && Number(p.jumlah_disetujui) !== Number(p.jumlah) && (
                      <span className="text-xs text-emerald-400">disetujui {fmtRp(p.jumlah_disetujui)}</span>
                    )}
                  </div>
                  <div className="text-sm text-slate-200 mt-1.5">{p.keperluan}</div>
                  {p.jenis === "gaji" && Array.isArray(p.rincian_gaji) && (
                    <div className="mt-1.5 rounded-lg border border-slate-800 bg-slate-950/60 divide-y divide-slate-800">
                      {p.rincian_gaji.map((it) => (
                        <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs">
                          <span className="text-slate-200">{it.nama}{it.periode ? <span className="text-slate-500"> · {labelPeriodeGaji(it.periode)}</span> : null}{it.jumlah_sesi ? <span className="text-slate-500"> · {it.jumlah_sesi} sesi</span> : null}</span>
                          <span className="flex items-center gap-2 text-slate-300">
                            {(Array.isArray(it.bukti) ? it.bukti : []).map((u, i) =>
                              urlAdalahPdf(u) ? (
                                <a key={u} href={u} target="_blank" rel="noreferrer" className="flex items-center gap-0.5 text-[11px] text-emerald-400/90 hover:text-emerald-300" title="Bukti transfer (PDF)">
                                  <Paperclip size={11} /> Bukti PDF{it.bukti.length > 1 ? ` ${i + 1}` : ""}
                                </a>
                              ) : (
                                <a key={u} href={u} target="_blank" rel="noreferrer" title="Bukti transfer — klik untuk memperbesar">
                                  <img src={u} alt={`Bukti ${i + 1}`} className="w-8 h-8 rounded object-cover border border-slate-700" />
                                </a>
                              )
                            )}
                            {fmtRp(it.nominal)}{it.selesai ? " ✓" : ""}
                          </span>
                          <BuktiLive urls={it.bukti_live} />
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500 mt-1">
                    {p.tanggal_dibutuhkan ? `Dibutuhkan ${formatTanggalID(p.tanggal_dibutuhkan)}` : "Tanggal dibutuhkan tidak ditentukan"}
                    {p.rekening_tujuan ? ` · ke rekening ${p.rekening_tujuan}` : ""}
                    {p.catatan ? ` · Catatan: ${p.catatan}` : ""}
                  </div>
                  {lampiran.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-1.5">
                      {lampiran.map((u, i) => (
                        <a key={u} href={u} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] text-emerald-400/90 hover:text-emerald-300">
                          <Paperclip size={12} /> Lampiran {i + 1}
                        </a>
                      ))}
                    </div>
                  )}
                  {p.status === "ditolak" && (
                    <div className="text-[11px] text-red-300 mt-1.5">
                      Ditolak{p.diproses_oleh_nama ? ` oleh ${p.diproses_oleh_nama}` : ""}: {p.alasan_tolak}
                    </div>
                  )}
                  {p.status === "disetujui" && (
                    <div className="text-[11px] text-slate-500 mt-1.5">
                      Disetujui{p.diproses_oleh_nama ? ` oleh ${p.diproses_oleh_nama}` : ""} {fmtWaktu(p.diproses_at)} · {p.jenis === "gaji" ? "gaji dicatat dibayar Pusat (lihat Penggajian & tab Transfer)" : "transfer tercatat di tab Transfer"}
                    </div>
                  )}
                </div>
                {p.status !== "menunggu" && (p.status === "disetujui" ? bolehTanggapi(p) : bolehTanggapi(p) || bolehBatalkan(p)) && (
                  <div className="flex px-4 py-3 border-t border-slate-800">
                    <button
                      disabled={proses}
                      onClick={() =>
                        window.confirm(
                          p.status === "disetujui" && p.jenis === "gaji"
                            ? `Hapus riwayat pengajuan ${p.kode}?\n\nGajinya TIDAK ikut terhapus — kelola di menu Penggajian.`
                            : p.status === "disetujui"
                            ? `Hapus pengajuan ${p.kode} BESERTA transfer ${fmtRp(p.jumlah_disetujui ?? p.jumlah)} yang sudah tercatat?\n\nSaldo rekening kembali seperti sebelum transfer. Tidak bisa dibatalkan.`
                            : `Hapus riwayat pengajuan ${p.kode}?`
                        ) && hapus(p)
                      }
                      className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 disabled:opacity-40 ml-auto"
                    >
                      <Trash2 size={13} /> {p.status === "disetujui" && p.jenis !== "gaji" ? "Hapus + transfernya" : "Hapus riwayat"}
                    </button>
                  </div>
                )}
                {p.status === "menunggu" && (bolehTanggapi(p) || bolehBatalkan(p)) && (
                  <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-slate-800">
                    {bolehTanggapi(p) && (
                      <>
                        <button
                          disabled={proses}
                          onClick={() => (p.jenis === "gaji" ? mulaiSetujuiGaji(p) : onSetujui(p))}
                          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                        >
                          <Send size={13} /> {p.jenis === "gaji" ? "Setujui & Bayar Gaji" : "Setujui & Transfer"}
                        </button>
                        <button
                          disabled={proses}
                          onClick={() => setModal({ jenis: "tolak", p })}
                          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                        >
                          <XCircle size={13} /> Tolak
                        </button>
                      </>
                    )}
                    {bolehBatalkan(p) && (
                      <button
                        disabled={proses}
                        onClick={() => window.confirm(`Batalkan pengajuan ${p.kode}?`) && batalkan(p)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-slate-600 text-slate-300 hover:bg-slate-800 disabled:opacity-40 ml-auto"
                      >
                        <Ban size={13} /> Batalkan
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modal?.jenis === "ajukan" && (
        <FormAjukan
          entitasList={entitasList}
          kodeHolding={kodeHolding}
          entPemintaBoleh={entPemintaBoleh}
          opsiRekeningPenerima={opsiRekeningPenerima}
          saving={proses}
          onClose={() => setModal(null)}
          onSubmit={(d) => ajukan(d).then((ok) => ok && setModal(null))}
        />
      )}
      {modal?.jenis === "setujuiGaji" && (
        <FormSetujuiGaji
          p={modal.p}
          namaEnt={namaEnt}
          rekeningList={opsiRekeningPenerima(kodeHolding)}
          bolehBayar={bisa(session?.role, "holding.bayar_gaji_pusat")}
          saving={proses}
          onClose={() => setModal(null)}
          onSubmit={(pw, rek, rekBaris, buktiBaris) => setujuiGaji(modal.p, pw, rek, rekBaris, buktiBaris)}
        />
      )}
      {modal?.jenis === "tolak" && (
        <FormTolak p={modal.p} namaEnt={namaEnt} saving={proses} onClose={() => setModal(null)} onSubmit={(p, alasan) => tolak(p, alasan).then((ok) => ok && setModal(null))} />
      )}
    </div>
  );
}

function FormAjukan({ entitasList, kodeHolding, entPemintaBoleh: entPemintaSemua, opsiRekeningPenerima, saving, onClose, onSubmit }) {
  // Holding tidak pernah jadi PEMINTA: pengajuan dana = perusahaan yang butuh dana meminta ke Holding / perusahaan lain.
  // (Holding sebagai peminta berarti arah perusahaan -> Holding, yang tidak punya jenis Pemberian Modal / Pinjaman.)
  // Holding yang memberi dana mencatatnya lewat tab Transfer, atau menyetujui pengajuan dari perusahaan.
  const entPemintaBoleh = entPemintaSemua.filter((k) => !kodeHolding || k !== kodeHolding);
  const [peminta, setPeminta] = useState(entPemintaBoleh.length === 1 ? entPemintaBoleh[0] : "");
  const [pemberi, setPemberi] = useState("");
  const [jenis, setJenis] = useState("modal");
  const [jumlah, setJumlah] = useState("");
  const [keperluan, setKeperluan] = useState("");
  const [tanggalDibutuhkan, setTanggalDibutuhkan] = useState("");
  const [rekening, setRekening] = useState("");
  const [catatan, setCatatan] = useState("");
  const [fileList, setFileList] = useState([]);
  const [mengunggah, setMengunggah] = useState(false);
  // Mode "gaji": pilih gaji berstatus draft dari Penggajian (butuh password admin untuk membacanya).
  const [mode, setMode] = useState("dana");
  const [pwGaji, setPwGaji] = useState(sandiDariSesi);
  const [draftGaji, setDraftGaji] = useState(null); // null = belum dimuat
  const [muatGaji, setMuatGaji] = useState(false);
  const [pilihGaji, setPilihGaji] = useState({}); // id -> true
  const [galatGaji, setGalatGaji] = useState("");

  const labelEnt = (kode) => entitasList.find((e) => e.kode === kode)?.label || kode;
  const pilihanPemberi = entitasList.filter((e) => e.kode !== peminta);

  // Pemberi default = Holding (kalau ada & bukan peminta sendiri).
  useEffect(() => {
    if (peminta && !pemberi && kodeHolding && kodeHolding !== peminta) setPemberi(kodeHolding);
    if (pemberi && pemberi === peminta) setPemberi("");
  }, [peminta]); // eslint-disable-line react-hooks/exhaustive-deps

  // Jenis yang masuk akal menurut arah: Holding -> perusahaan = modal / pinjaman; antar perusahaan = pinjaman saja.
  const jenisBoleh = useMemo(
    () => (pemberi && peminta ? penandaUntukArah(pemberi, peminta, kodeHolding).filter((v) => v === "modal" || v === "pinjaman") : ["modal", "pinjaman"]),
    [pemberi, peminta, kodeHolding]
  );
  useEffect(() => {
    if (!jenisBoleh.includes(jenis)) setJenis(jenisBoleh[0] || "pinjaman");
  }, [jenisBoleh]); // eslint-disable-line react-hooks/exhaustive-deps

  const rekeningPilihan = peminta ? opsiRekeningPenerima(peminta) : [];
  useEffect(() => {
    setRekening("");
  }, [peminta]);

  const pratinjau = useMemo(() => fileList.map((f) => URL.createObjectURL(f)), [fileList]);
  useEffect(() => () => pratinjau.forEach((u) => URL.revokeObjectURL(u)), [pratinjau]);

  const muatDraftGaji = async () => {
    if (!peminta || !pwGaji) return;
    setMuatGaji(true);
    setGalatGaji("");
    try {
      const [baris, kar, pg] = await Promise.all([
        daftarGaji(pwGaji, { status: "draft", entitas: peminta }),
        listKaryawan(false, peminta),
        daftarPengaturanGaji(pwGaji, peminta).catch(() => []), // gagal = semua dianggap gaji biasa
      ]);
      const dataKar = new Map((kar || []).map((k) => [k.id, k]));
      const tipe = new Map((pg || []).map((r) => [r.karyawan_id, r.tipe_gaji]));
      setDraftGaji((baris || []).map((g) => ({ ...g, nama: dataKar.get(g.karyawan_id)?.nama || "—", id_karyawan: dataKar.get(g.karyawan_id)?.id_karyawan, divisi: dataKar.get(g.karyawan_id)?.divisi, bagian: dataKar.get(g.karyawan_id)?.bagian, tipe: tipe.get(g.karyawan_id) || null })));
      setPilihGaji({});
    } catch (e) {
      setGalatGaji(e.message || "Gagal membaca gaji.");
      if (/^(Username atau password|Username, password|Sesi login)/i.test(e.message || "")) setPwGaji("");
      setDraftGaji(null);
    } finally {
      setMuatGaji(false);
    }
  };
  useEffect(() => {
    setDraftGaji(null);
    setPilihGaji({});
  }, [peminta, mode]);
  const gajiTerpilih = (draftGaji || []).filter((g) => pilihGaji[g.id]);
  const totalGaji = gajiTerpilih.reduce((a, g) => a + (Number(g.nominal) || 0), 0);

  const jumlahNum = mode === "gaji" ? totalGaji : Number(jumlah) || 0;
  const valid = mode === "gaji"
    ? !!(peminta && pemberi && peminta !== pemberi && gajiTerpilih.length > 0)
    : peminta && pemberi && peminta !== pemberi && jumlahNum > 0 && keperluan.trim().length >= 3;

  const kirim = async () => {
    if (!valid || saving || mengunggah) return;
    let bukti = [];
    if (fileList.length) {
      setMengunggah(true);
      try {
        bukti = await unggahBuktiBanyak(fileList, `dana-${peminta}`);
      } catch (e) {
        setMengunggah(false);
        window.alert(e.message || "Gagal mengunggah lampiran");
        return;
      }
      setMengunggah(false);
    }
    if (mode === "gaji") {
      // Host live (tipe per_jam) dikirim sebagai pengajuan terpisah dari gaji harian + bulanan.
      const kelompok = [
        { label: "Gaji karyawan", daftar: gajiTerpilih.filter((g) => g.tipe !== "per_jam") },
        { label: "Gaji host live", daftar: gajiTerpilih.filter((g) => g.tipe === "per_jam") },
      ].filter((k) => k.daftar.length > 0);
      for (const k of kelompok) {
        // Lampirkan slip gaji karyawan yang dipilih (satu PDF per pengajuan) di samping lampiran yang diunggah manual.
        let buktiK = bukti;
        try {
          const { slipGajiSebagaiFile } = await import("../lib/PdfGaji");
          const file = slipGajiSebagaiFile({
            daftar: await tandaiKepalaDivisi(k.daftar.map((g) => ({ gaji: g, karyawan: { id: g.karyawan_id, nama: g.nama, id_karyawan: g.id_karyawan, divisi: g.divisi, bagian: g.bagian } }))),
            identitas: { nama: labelEnt(peminta), alamat: [] },
          });
          buktiK = [await unggahBukti(file, `slip-gaji-${peminta}`), ...bukti];
        } catch {
          window.alert("Slip gaji gagal dilampirkan otomatis. Pengajuan tetap dikirim tanpa slip.");
        }
        const rincianGaji = [];
        for (const g of k.daftar) {
          const item = { id: g.id, nama: g.nama, nominal: Number(g.nominal) || 0, periode: g.periode, tipe: g.tipe || null };
          if (g.tipe === "per_jam") {
            // Host live: lampirkan bukti live (sesi disetujui) per karyawan; gagal dimuat = tetap dikirim tanpa bukti live.
            try {
              const { urls, jumlahSesi } = await buktiLiveHost(pwGaji, peminta, g.karyawan_id, g.periode);
              item.bukti_live = urls;
              item.jumlah_sesi = jumlahSesi;
            } catch { /* abaikan */ }
          }
          rincianGaji.push(item);
        }
        const total = rincianGaji.reduce((a, x) => a + x.nominal, 0);
        const ringkas = rincianGaji.slice(0, 3).map((x) => x.nama).join(", ") + (rincianGaji.length > 3 ? ` +${rincianGaji.length - 3} lainnya` : "");
        const ok = await onSubmit({ peminta, pemberi, jenis: "modal", jumlah: total, keperluan: `${k.label}: ${ringkas}`, tanggalDibutuhkan, rekening: "", catatan: catatan.trim(), bukti: buktiK, rincianGaji });
        if (ok === false) return; // gagal: berhenti, jangan kirim kelompok berikutnya
      }
      return;
    }
    onSubmit({ peminta, pemberi, jenis, jumlah: jumlahNum, keperluan: keperluan.trim(), tanggalDibutuhkan, rekening, catatan: catatan.trim(), bukti });
  };

  return (
    <ModalShell title="Ajukan Dana" onClose={onClose} maxWidth="max-w-xl">
      {entPemintaBoleh.length > 1 ? (
        <Field label="Atas nama perusahaan">
          <select className={inputClass} value={peminta} onChange={(e) => setPeminta(e.target.value)}>
            <option value="">Pilih perusahaan yang butuh dana…</option>
            {entitasList.filter((e) => entPemintaBoleh.includes(e.kode)).map((e) => (
              <option key={e.kode} value={e.kode}>{e.label || e.kode}</option>
            ))}
          </select>
        </Field>
      ) : (
        <div className="text-xs text-slate-400 mb-3">Diajukan atas nama <span className="text-slate-100 font-medium">{labelEnt(peminta)}</span></div>
      )}

      <div className="flex gap-2 mb-3">
        {[["dana", "Dana biasa"], ["gaji", "Gaji karyawan (dibayar Pusat)"]].map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMode(k)}
            className={`text-xs px-3 py-1.5 rounded-full border ${mode === k ? "bg-amber-500/15 border-amber-500/40 text-amber-300" : "border-slate-700 text-slate-400 hover:bg-slate-800"}`}
          >
            {l}
          </button>
        ))}
      </div>

      <Field label="Minta ke">
        <select className={inputClass} value={pemberi} onChange={(e) => setPemberi(e.target.value)} disabled={!peminta}>
          <option value="">{peminta ? "Pilih pihak yang dimintai dana…" : "Pilih perusahaan dulu…"}</option>
          {pilihanPemberi.map((e) => (
            <option key={e.kode} value={e.kode}>{e.label || e.kode}{e.kode === kodeHolding ? " (Holding)" : ""}</option>
          ))}
        </select>
      </Field>

      {mode === "gaji" ? (
        <div className="mb-3">
          <div className="text-[11px] text-slate-500 mb-2">
            Pusat membayar gaji langsung ke karyawan dan mencatatnya di pembukuan Pusat. Di cabang tidak ada transaksi.
            Siapkan dulu gajinya sebagai <b>draft</b> di menu Penggajian.
          </div>
          <Field label={pwGaji === PAKAI_SESI ? "Data gaji" : "Password akun Anda (untuk membaca data gaji)"}>
            <div className="flex gap-2">
              {pwGaji !== PAKAI_SESI && <input type="password" className={inputClass} value={pwGaji} onChange={(e) => setPwGaji(e.target.value)} autoComplete="current-password" />}
              <button type="button" disabled={!peminta || !pwGaji || muatGaji} onClick={muatDraftGaji} className="text-xs px-3 rounded-lg border border-slate-600 text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap">
                {muatGaji ? "Memuat…" : "Muat gaji draft"}
              </button>
            </div>
          </Field>
          {galatGaji && <div className="text-xs text-red-300 mb-2">{galatGaji}</div>}
          {draftGaji && draftGaji.length === 0 && <div className="text-xs text-slate-400 mb-2">Tidak ada gaji berstatus draft untuk {labelEnt(peminta)}. Siapkan dulu di menu Penggajian.</div>}
          {draftGaji && draftGaji.length > 0 && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 divide-y divide-slate-800">
              {draftGaji.map((g) => (
                <label key={g.id} className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={!!pilihGaji[g.id]} onChange={(e) => setPilihGaji((m) => ({ ...m, [g.id]: e.target.checked }))} />
                  <span className="text-slate-200 flex-1">{g.nama} <span className="text-slate-500">· {labelPeriodeGaji(g.periode)}</span></span>
                  <span className="text-slate-300">{fmtRp(g.nominal)}</span>
                </label>
              ))}
            </div>
          )}
          <div className="text-sm text-slate-200 mt-2">Total diajukan: <b className="text-sky-400">{fmtRp(totalGaji)}</b> ({gajiTerpilih.length} gaji)</div>
        </div>
      ) : (<>
      <Field label="Jenis dana yang diusulkan">
        <select className={inputClass} value={jenis} onChange={(e) => setJenis(e.target.value)}>
          {jenisBoleh.map((v) => (
            <option key={v} value={v}>{PENANDA_ANTAR_ENTITAS[v]}</option>
          ))}
        </select>
        <div className="text-[11px] text-slate-500 mt-1">
          {jenis === "modal" ? "Pemberian modal: bukan pemasukan bagi perusahaan Anda dan tidak perlu dikembalikan." : "Pinjaman: tercatat sebagai utang perusahaan Anda dan harus dibayar kembali."} Pihak pemberi boleh mengubah jenis & jumlah saat menyetujui.
        </div>
      </Field>

      <Field label="Jumlah yang dibutuhkan (Rp)">
        <InputRupiah value={jumlah} onChange={setJumlah} />
      </Field>

      <Field label="Untuk keperluan apa">
        <textarea className={inputClass} rows={3} value={keperluan} onChange={(e) => setKeperluan(e.target.value)} placeholder="mis. bayar supplier kain bulan ini / gaji karyawan / beli stok" />
      </Field>

      </>)}

      <Field label="Dibutuhkan tanggal (opsional)">
        <InputTanggal className={inputClass} value={tanggalDibutuhkan} onChange={setTanggalDibutuhkan} />
      </Field>

      {mode === "dana" && (
      <Field label="Dikirim ke rekening (opsional)">
        <select className={inputClass} value={rekening} onChange={(e) => setRekening(e.target.value)} disabled={!peminta}>
          <option value="">Belum ditentukan — pemberi yang memilih</option>
          {rekeningPilihan.map((r) => (
            <option key={r.kode} value={r.kode}>{r.label}</option>
          ))}
        </select>
      </Field>
      )}

      <Field label="Catatan (opsional)">
        <input className={inputClass} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </Field>

      <Field label="Lampiran pendukung (opsional — tagihan, invoice, foto/PDF)">
        <input type="file" accept={BUKTI_ACCEPT} multiple onChange={(e) => { const berkas = Array.from(e.target.files || []); setFileList((l) => [...l, ...berkas]); e.target.value = ""; }} className={fileCls} />
        {fileList.map((f, i) => (
          <div key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 mt-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5">
            <a href={pratinjau[i]} target="_blank" rel="noreferrer" className="text-xs text-emerald-400 truncate">
              {fileAdalahPdf(f) ? "📄 " : "🖼 "}{f.name}
            </a>
            <button type="button" onClick={() => setFileList((l) => l.filter((_, k) => k !== i))} aria-label="Hapus file" className="text-slate-500 hover:text-red-400">
              <X size={14} />
            </button>
          </div>
        ))}
      </Field>

      <button
        disabled={!valid || saving || mengunggah}
        onClick={kirim}
        className="w-full flex items-center justify-center gap-2 text-sm font-semibold py-2.5 rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40"
      >
        <HandCoins size={15} /> {mengunggah ? "Mengunggah lampiran…" : saving ? "Mengirim…" : "Kirim Pengajuan"}
      </button>
    </ModalShell>
  );
}

function FormTolak({ p, namaEnt, saving, onClose, onSubmit }) {
  const [alasan, setAlasan] = useState("");
  return (
    <ModalShell title={`Tolak ${p.kode}`} onClose={onClose}>
      <Field label="Alasan penolakan">
        <input className={inputClass} value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="mis. kas Holding belum cukup / ajukan ulang bulan depan" />
      </Field>
      <div className="text-[11px] text-slate-500 mb-3">{namaEnt(p.entitas_peminta)} akan melihat alasan ini di daftar pengajuannya.</div>
      <button
        disabled={saving || !alasan.trim()}
        onClick={() => onSubmit(p, alasan)}
        className="w-full text-sm font-medium py-2.5 rounded-lg bg-red-500 text-white hover:bg-red-400 disabled:opacity-40"
      >
        {saving ? "Memproses…" : "Tolak Pengajuan"}
      </button>
    </ModalShell>
  );
}

// Persetujuan pengajuan jenis gaji: Pusat membayar gaji langsung ke karyawan, sistem mencatat pembukuannya.
function FormSetujuiGaji({ p, namaEnt, rekeningList, bolehBayar, saving, onClose, onSubmit }) {
  const [pw, setPw] = useState(sandiDariSesi);
  const [rek, setRek] = useState("");
  const [buktiBaris, setBuktiBaris] = useState({}); // id gaji -> [File] bukti transfer karyawan itu (opsional)
  const [rekBaris, setRekBaris] = useState({}); // id gaji -> rekening khusus karyawan itu (mis. sebagian cash, sebagian transfer)
  const daftar = Array.isArray(p.rincian_gaji) ? p.rincian_gaji : [];
  // Rekening tujuan tiap karyawan (data diri di Absensi > Data Karyawan), dicocokkan lewat nama.
  const [petaKaryawan, setPetaKaryawan] = useState(null);
  useEffect(() => {
    let batal = false;
    listKaryawan(false, p.entitas_peminta)
      .then((l) => { if (!batal) setPetaKaryawan(new Map((l || []).map((k) => [String(k.nama || "").trim().toLowerCase(), k]))); })
      .catch(() => { if (!batal) setPetaKaryawan(new Map()); });
    return () => { batal = true; };
  }, [p.entitas_peminta]);
  const salin = (teks) => { try { navigator.clipboard?.writeText(String(teks)); } catch { /* abaikan */ } };
  const sisa = daftar.filter((x) => !x.selesai);
  const rekDipakai = (it) => rekBaris[it.id] || rek;
  const semuaAdaRek = sisa.length > 0 && sisa.every((x) => !!rekDipakai(x));
  const total = sisa.reduce((a, x) => a + (Number(x.nominal) || 0), 0);
  return (
    <ModalShell title={`Bayar ${isGajiHostLive(p) ? "gaji host live" : "gaji"} ${p.kode}`} onClose={onClose} maxWidth="max-w-xl">
      <div className="text-xs text-slate-400 mb-2">
        Gaji karyawan {namaEnt(p.entitas_peminta)} yang dibayar langsung oleh Pusat. Pastikan pembayaran ke karyawan sudah dilakukan.
      </div>
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 divide-y divide-slate-800 mb-3">
        {daftar.map((it) => (
          <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs">
            <span className="text-slate-200">{it.nama}{it.periode ? <span className="text-slate-500"> · {labelPeriodeGaji(it.periode)}</span> : null}</span>
            <span className="flex items-center gap-2 text-slate-300">
              {fmtRp(it.nominal)}
              {it.selesai ? " ✓ sudah dicatat" : (
                <select
                  className="bg-slate-900 border border-slate-700 rounded-md text-[11px] text-slate-200 px-1.5 py-1 max-w-[11rem]"
                  value={rekBaris[it.id] || ""}
                  onChange={(e) => setRekBaris((m) => ({ ...m, [it.id]: e.target.value }))}
                  title="Rekening untuk karyawan ini (kosong = ikut rekening bawaan di bawah)"
                >
                  <option value="">Rekening bawaan</option>
                  {rekeningList.map((r) => <option key={r.kode} value={r.kode}>{r.label}</option>)}
                </select>
              )}
            </span>
            <BuktiLive urls={it.bukti_live} />
            {!it.selesai && petaKaryawan && (() => {
              const k = petaKaryawan.get(String(it.nama || "").trim().toLowerCase());
              const adaRek = k && (k.no_rekening || k.nama_bank);
              const cash = k?.cara_bayar_gaji === "cash";
              return (
                <div className="w-full text-[11px]">
                  {cash ? (
                    <span className="inline-block rounded-md bg-amber-500/15 text-amber-300 px-2 py-0.5 font-medium">
                      Dibayar CASH — pilih rekening Pusat berjenis Uang Cash
                    </span>
                  ) : adaRek ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-300">
                      <span className="text-slate-500">Rekening:</span>
                      <b>{k.nama_bank || "—"}</b>
                      <span className="font-mono">{k.no_rekening || "—"}</span>
                      {k.atas_nama_rekening ? <span className="text-slate-400">a.n. {k.atas_nama_rekening}</span> : null}
                      {k.no_rekening ? (
                        <button type="button" onClick={() => salin(k.no_rekening)} className="text-sky-400 hover:text-sky-300 underline">Salin</button>
                      ) : null}
                    </div>
                  ) : (
                    <span className="text-slate-500">Rekening karyawan belum diisi (Absensi → Data Karyawan → Data diri)</span>
                  )}
                </div>
              );
            })()}
            {!it.selesai && (
              <div className="w-full flex items-start gap-2 text-[11px] text-slate-400">
                <Paperclip size={12} className="flex-shrink-0 mt-1" />
                <div className="flex-1 min-w-0 space-y-1.5">
                  {(it.bukti || []).length ? (
                    <>
                      <span className="text-emerald-400">Bukti transfer sudah terunggah ({it.bukti.length})</span>
                      <div className="flex flex-wrap gap-2">
                        {it.bukti.map((u, i) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer" className="block w-16 h-16 rounded-md border border-slate-500/40 overflow-hidden bg-slate-500/10">
                            {urlAdalahPdf(u) ? <div className="w-full h-full flex items-center justify-center text-[10px]">PDF {i + 1}</div> : <img src={u} alt={`Bukti ${i + 1}`} className="w-full h-full object-cover" />}
                          </a>
                        ))}
                      </div>
                    </>
                  ) : (buktiBaris[it.id] || []).length ? (
                    <PratinjauBerkas
                      files={buktiBaris[it.id]}
                      onHapus={(idx) => setBuktiBaris((m) => ({ ...m, [it.id]: (m[it.id] || []).filter((_, k) => k !== idx) }))}
                    />
                  ) : (
                    <input
                      type="file"
                      multiple
                      accept={BUKTI_ACCEPT}
                      className={fileCls}
                      onChange={(e) => setBuktiBaris((m) => ({ ...m, [it.id]: Array.from(e.target.files || []) }))}
                      title="Bukti transfer ke karyawan ini (foto/PDF, opsional)"
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="text-sm text-slate-200 mb-3">Dicatat sekarang: <b className="text-sky-400">{fmtRp(total)}</b> ({sisa.length} gaji). Nominal mengikuti data gaji di Penggajian saat ini.</div>
      <Field label="Rekening Pusat bawaan (dipakai untuk karyawan yang rekeningnya tidak diganti di atas)">
        <select className={inputClass} value={rek} onChange={(e) => setRek(e.target.value)}>
          <option value="">— pilih rekening Pusat —</option>
          {rekeningList.map((r) => <option key={r.kode} value={r.kode}>{r.label}</option>)}
        </select>
      </Field>
      {pw !== PAKAI_SESI ? (
        <Field label="Password akun Anda">
          <input type="password" className={inputClass} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
        </Field>
      ) : (
        <button type="button" onClick={() => setPw("")} className="text-[11px] text-slate-500 underline mb-2">Sesi login bermasalah? Pakai password</button>
      )}
      <div className="text-[11px] text-slate-500 mb-3">
        Pusat: pengeluaran gaji dari rekening Pusat (kas Pusat berkurang), ditandai untuk {namaEnt(p.entitas_peminta)}. {namaEnt(p.entitas_peminta)}: tidak ada transaksi.
      </div>
      <button
        disabled={!bolehBayar || !semuaAdaRek || !pw || saving}
        onClick={() => onSubmit(pw, rek, rekBaris, buktiBaris)}
        className="w-full flex items-center justify-center gap-2 text-sm font-semibold py-2.5 rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
      >
        {saving ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {saving ? "Memproses / mengunggah bukti…" : "Setujui & catat dibayar Pusat"}
      </button>
    </ModalShell>
  );
}

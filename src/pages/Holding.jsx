import { useState, useMemo, useEffect, Fragment } from "react";
import { Plus, ArrowRightLeft, Landmark, Paperclip, AlertTriangle, Pencil, Trash2, TrendingUp, TrendingDown, Building2, ChevronDown, ChevronUp, Wallet, Lightbulb, X } from "lucide-react";
import { PageHeader, StatCard, EmptyState, inputClass, Badge, InputTanggal, formatTanggalID, ModalShell, Field, InputRupiah } from "../components/ui";
import { sb, sbAll, sbUploadFoto, fmtRp, kodeRekeningPeran, LABEL_KAS, KAS_KECIL, KAS_BANK, URUTAN_KAS, PENANDA_ANTAR_ENTITAS, penandaUntukArah, kodeEntitasHolding, kodeHoldingPasti, ENTITAS_DEFAULT, bukanLabaRugi, pengaturanEntitas, breakdownPengeluaranKategori, breakdownPemasukanKategori } from "../lib/api";
import { bolehTransferAntarEntitas, bisaTransferAntarEntitas, fiturTersediaEntitas, fiturMatiEntitas, bisa } from "../lib/constants";
import { kompresLogo } from "../lib/logoEntitas";
import PengajuanDana, { usePengajuanDana } from "./PengajuanDana";
import { useKeuanganRentang } from "../lib/useKeuanganRentang";
import { useDataKas, hariIniLokal, awalBulanIni, unggahBuktiBanyak, fileCls } from "./AlurKas";
import { BUKTI_ACCEPT, fileAdalahPdf, daftarBukti } from "../lib/bukti";
import TombolGabungBukti from "../components/GabungBukti";

// =========================================================
// FASE 4 — HOLDING
//   Antar Entitas : transfer uang antar perusahaan (modal, dividen, pinjaman,
//                   pelunasan pinjaman), plus posisi pinjaman yang belum lunas.
//   Konsolidasi   : ringkasan tiap entitas + gabungan, HANYA BACA.
// Entitas & pemetaan rekening: lihat ENTITAS di lib/api.js. Transfer antar
// rekening beda entitas bukan pemasukan/pengeluaran — jadi otomatis "terhapus"
// (eliminasi) saat digabung di Konsolidasi.
// =========================================================

const WARNA_PENANDA = { modal: "sky", dividen: "emerald", setoran_penghasilan: "emerald", pinjaman: "amber", pelunasan_pinjaman: "amber", biaya_antar: "violet" };
const nilai = (t) => Number(t.jumlah) || 0;

// Transfer yang melintasi dua entitas -> { asal, tujuan } (kode entitas), selain itu null.
// Role lintas-entitas (boleh melihat semua PT). Harus sama dengan ROLE_LINTAS_ENTITAS di lib/constants.js.
const ROLE_LINTAS_ENTITAS_LIHAT = ["superappa", "owner", "pemegang_saham"];

function lintasEntitas(t, k) {
  if (t.tipe !== "transfer") return null;
  const asal = k.entDari(t.rekening);
  const tujuan = k.entDari(t.rekening_tujuan);
  return asal === tujuan ? null : { asal, tujuan };
}

// Dua jenis transfer antar-entitas ikut masuk laba rugi tiap entitas, lalu dieliminasi di Konsolidasi:
//   setoran_penghasilan (dan dividen lama) : pemasukan bagi penerima (cabang -> Pusat). Bagi pengirim BUKAN beban.
//   biaya_antar : pengeluaran bagi pembayar + pemasukan bagi penerima (management fee, sewa, royalti).
// Keduanya tidak boleh dihitung di angka gabungan (sudah dihitung di sisi perusahaan asalnya).
const efekLaba = (t, k) => {
  const x = lintasEntitas(t, k);
  if (!x) return null;
  const j = nilai(t);
  if (t.penanda === "dividen" || t.penanda === "setoran_penghasilan") return { tujuan: x.tujuan, dividen: j };
  if (t.penanda === "biaya_antar") return { asal: x.asal, tujuan: x.tujuan, biaya: j };
  return null;
};

// Posisi pinjaman antar-entitas per entitas (+ piutang, - utang), dari SELURUH riwayat.
function posisiPinjaman(semua, k) {
  const hasil = {};
  k.entitasList.forEach((e) => {
    hasil[e.kode] = 0;
  });
  semua.forEach((t) => {
    const x = lintasEntitas(t, k);
    if (!x) return;
    const j = nilai(t);
    if (t.penanda === "pinjaman") {
      hasil[x.asal] = (hasil[x.asal] || 0) + j; // pemberi pinjaman: piutang naik
      hasil[x.tujuan] = (hasil[x.tujuan] || 0) - j; // penerima: utang naik
    } else if (t.penanda === "pelunasan_pinjaman") {
      hasil[x.asal] = (hasil[x.asal] || 0) + j; // yang melunasi: utang turun
      hasil[x.tujuan] = (hasil[x.tujuan] || 0) - j; // yang dilunasi: piutang turun
    }
  });
  return hasil;
}

const PesanSetup = () => (
  <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 text-amber-400 text-xs px-4 py-3">
    Entitas belum diatur. Jalankan <span className="font-mono">fase4_holding.sql</span> di database, lalu muat ulang halaman.
  </div>
);

// =========================================================
// RINGKASAN GRUP — halaman awal menu Holding.
// Kartu per perusahaan (saldo kas, pemasukan, pengeluaran, laba bulan ini),
// kartu gabungan, dan tren laba 6 bulan terakhir. HANYA BACA.
// Transfer antar rekening (termasuk antar entitas) tidak dihitung sebagai
// pemasukan/pengeluaran, jadi tidak ada hitung ganda di angka gabungan.
// =========================================================
const NAMA_BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const labelBulan = (ym) => {
  const [y, m] = ym.split("-");
  return `${NAMA_BULAN[Number(m) - 1]} ${y}`;
};
// Angka ringkas untuk baris/grafik ("Rp 12,3 jt"); angka lengkap tetap tampil di kartu utama & rincian.
const fmtSingkat = (n) => {
  const v = Number(n) || 0;
  const a = Math.abs(v);
  const s = v < 0 ? "-" : "";
  const dua = (x) => x.toLocaleString("id-ID", { maximumFractionDigits: 1 });
  if (a >= 1e9) return `${s}Rp ${dua(a / 1e9)} M`;
  if (a >= 1e6) return `${s}Rp ${dua(a / 1e6)} jt`;
  return fmtRp(v);
};
const KOSONG = { masuk: 0, keluar: 0, dividen: 0, antarMasuk: 0, antarKeluar: 0, trx: [] };

const WARNA_DONAT = ["#10b981", "#0ea5e9", "#f59e0b", "#8b5cf6", "#f43f5e", "#06b6d4"];
const WARNA_DONAT_LAIN = "#64748b";

// Donat kecil per entitas: potongan 5 teratas + "Lainnya", total di tengah, 4 kategori teratas di bawahnya.
function DonatMini({ judul, sorot, total, data, ringkas }) {
  if (!total || data.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 flex flex-col">
        <div className="text-xs font-semibold text-slate-200 mb-2 truncate">{judul}</div>
        <div className="flex-1 flex items-center justify-center text-[11px] text-slate-500 py-8">Belum ada data bulan ini.</div>
      </div>
    );
  }
  const utama = data.slice(0, 5);
  const sisa = data.slice(5).reduce((a, d) => a + d.jumlah, 0);
  const irisan = sisa > 0 ? [...utama, { kode: "__lain", label: "Lainnya", jumlah: sisa, persen: (sisa / total) * 100 }] : utama;
  const R = 42, K = 2 * Math.PI * R;
  let geser = 0;
  return (
    <div className={`rounded-xl border p-3 ${sorot ? "border-amber-500/30 bg-amber-500/5" : "border-slate-800 bg-slate-900/40"}`}>
      <div className="text-xs font-semibold text-slate-200 mb-2 truncate">{judul}</div>
      <div className="relative mx-auto w-28 h-28">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          <circle cx="50" cy="50" r={R} fill="none" stroke="#1e293b" strokeWidth="14" />
          {irisan.map((d, i) => {
            const panjang = (d.persen / 100) * K;
            const el = (
              <circle
                key={d.kode || d.label}
                cx="50" cy="50" r={R} fill="none"
                stroke={d.kode === "__lain" ? WARNA_DONAT_LAIN : WARNA_DONAT[i % WARNA_DONAT.length]}
                strokeWidth="14"
                strokeDasharray={`${Math.max(0, panjang - 0.8)} ${K}`}
                strokeDashoffset={-geser}
              >
                <title>{`${d.label}: ${fmtRp(d.jumlah)} (${Math.round(d.persen)}%)`}</title>
              </circle>
            );
            geser += panjang;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="text-[10px] text-slate-500">Total</div>
          <div className="text-xs font-semibold text-slate-100">{fmtSingkat(total)}</div>
        </div>
      </div>
      <div className="mt-2.5 space-y-1">
        {irisan.slice(0, 4).map((d, i) => (
          <div key={d.kode || d.label} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: d.kode === "__lain" ? WARNA_DONAT_LAIN : WARNA_DONAT[i % WARNA_DONAT.length] }} />
              <span className="text-slate-300 truncate">{d.label}</span>
            </span>
            <span className="text-slate-400 shrink-0">{Math.round(d.persen)}%</span>
          </div>
        ))}
        {irisan.length > 4 && <div className="text-[10px] text-slate-600">+ {irisan.length - 4} kategori lain</div>}
      </div>
    </div>
  );
}

// Grafik batang laba (rugi) per bulan — sederhana: satu seri, batang merah kalau rugi.
function GrafikLaba({ bulanList, nilaiBulan, terpilih, onPilih }) {
  const vals = bulanList.map(nilaiBulan);
  const maks = Math.max(0, ...vals);
  const mins = Math.min(0, ...vals);
  const rentang = maks - mins || 1;
  const garisNol = (maks / rentang) * 100; // % dari atas
  return (
    <div>
      <div className="relative h-32">
        <div className="absolute left-0 right-0 border-t border-slate-700/70" style={{ top: `${garisNol}%` }} />
        <div className="absolute inset-0 flex gap-2 sm:gap-4">
          {bulanList.map((b, i) => {
            const v = vals[i];
            const tinggi = (Math.abs(v) / rentang) * 100;
            const aktif = b === terpilih;
            return (
              <button
                key={b}
                type="button"
                onClick={() => onPilih(b)}
                title={`${labelBulan(b)}: ${fmtRp(v)}`}
                className="relative flex-1 group"
                aria-label={`${labelBulan(b)} ${fmtRp(v)}`}
              >
                <div
                  className={`absolute left-1/4 right-1/4 rounded-sm transition ${v < 0 ? "bg-red-400" : "bg-emerald-400"} ${aktif ? "opacity-100" : "opacity-40 group-hover:opacity-70"}`}
                  style={v < 0 ? { top: `${garisNol}%`, height: `${tinggi}%` } : { bottom: `${100 - garisNol}%`, height: `${tinggi}%` }}
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex gap-2 sm:gap-4 mt-1.5">
        {bulanList.map((b, i) => (
          <div key={b} className={`flex-1 text-center leading-tight ${b === terpilih ? "text-slate-100" : "text-slate-500"}`}>
            <div className="text-[10px] sm:text-[11px]">{NAMA_BULAN[Number(b.split("-")[1]) - 1]}</div>
            <div className={`text-[10px] ${vals[i] < 0 ? "text-red-400" : ""}`}>{fmtSingkat(vals[i])}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RingkasanGrup({ keuanganTransaksi = [], master = {}, onBuka, tanpaHeader = false, labelBuka = "Lihat keuangan" }) {
  const k = useDataKas(master, keuanganTransaksi);
  const { data: semua, status: statusLama } = useKeuanganRentang(keuanganTransaksi, "");
  // Urutan tampil: Holding, lalu SELMA, lalu PT lainnya (mis. ALIVIA) sesuai urutan master.
  const ents = useMemo(() => {
    const kodeHold = kodeHoldingPasti(master.entitas, master.entitas_set);
    const rank = (kode) => (kode === kodeHold ? 0 : kode === ENTITAS_DEFAULT ? 1 : 2);
    return k.entitasList.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e.kode) - rank(b.e.kode) || a.i - b.i).map((x) => x.e);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.entitasList, master.entitas, master.entitas_set]);
  const bulanIni = hariIniLokal().slice(0, 7);
  const [bulanPilih, setBulanPilih] = useState(bulanIni);
  const [jenisDonat, setJenisDonat] = useState("masuk"); // donat: pemasukan atau pengeluaran
  const [lihatAngka, setLihatAngka] = useState(false);
  const [lihatCara, setLihatCara] = useState(false);

  const data = useMemo(() => {
    // 7 bulan: 6 yang ditampilkan + 1 bulan sebelumnya untuk pembanding "naik/turun".
    const daftarBulan = [];
    let [y, m] = bulanIni.split("-").map(Number);
    for (let i = 0; i < 7; i++) {
      daftarBulan.unshift(`${y}-${String(m).padStart(2, "0")}`);
      m -= 1;
      if (m === 0) {
        m = 12;
        y -= 1;
      }
    }
    const perEnt = {};
    ents.forEach((e) => {
      perEnt[e.kode] = {
        kas: 0,
        kasJenis: { [KAS_BANK]: 0, [KAS_KECIL]: 0 },
        bulan: Object.fromEntries(daftarBulan.map((b) => [b, { ...KOSONG, trx: [] }])),
      };
    });
    k.rekeningList.forEach((r) => {
      const e = perEnt[k.entDari(r.kode)];
      if (!e) return;
      const s = k.saldoMap.get(r.kode) || 0;
      e.kas += s;
      const jenis = k.kasDari(r.kode);
      e.kasJenis[jenis] = (e.kasJenis[jenis] || 0) + s;
    });
    const ember = (kode, tanggal) => perEnt[kode] && perEnt[kode].bulan[(tanggal || "").slice(0, 7)];
    // 5 transaksi terakhir per entitas (semua jenis, berdasarkan rekening asal), tidak terikat bulan yang dipilih.
    const terakhir = Object.fromEntries(ents.map((e) => [e.kode, []]));
    semua.forEach((t) => {
      const lst = terakhir[k.entDari(t.rekening)];
      if (lst) lst.push(t);
    });
    const urut = (a, b) => ((b.tanggal || "") + (b.created_at || "")).localeCompare((a.tanggal || "") + (a.created_at || ""));
    Object.keys(terakhir).forEach((kode) => {
      terakhir[kode] = terakhir[kode].sort(urut).slice(0, 5);
    });
    semua.forEach((t) => {
      if (bukanLabaRugi(t)) return; // prive/dividen & pinjaman pemilik bukan laba rugi
      if (t.tipe === "masuk" || t.tipe === "keluar") {
        const b = ember(k.entDari(t.rekening), t.tanggal);
        if (b) {
          b[t.tipe] += nilai(t);
          b.trx.push(t);
        }
        return;
      }
      const f = efekLaba(t, k);
      if (!f) return;
      if (f.dividen) {
        const b = ember(f.tujuan, t.tanggal);
        if (b) b.dividen += f.dividen;
      } else if (f.biaya) {
        const bm = ember(f.tujuan, t.tanggal);
        if (bm) {
          bm.masuk += f.biaya;
          bm.antarMasuk += f.biaya;
        }
        const bk = ember(f.asal, t.tanggal);
        if (bk) {
          bk.keluar += f.biaya;
          bk.antarKeluar += f.biaya;
        }
      }
    });
    return { perEnt, daftarBulan, terakhir, pinjaman: posisiPinjaman(semua, k) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semua, master.rekening, master.rekening_entitas, master.entitas, master.kas_grup, keuanganTransaksi]);

  if (ents.length < 2) return <PesanSetup />;

  const bulan6 = data.daftarBulan.slice(1);
  const bulanSebelum = data.daftarBulan[data.daftarBulan.indexOf(bulanPilih) - 1];
  const warna = (v) => (v < 0 ? "text-red-400" : "text-slate-100");

  // Laba entitas = pemasukan - pengeluaran + pendapatan dividen (dividen yang diterima dari perusahaan lain).
  const ringkas = (kode, b) => {
    const x = data.perEnt[kode].bulan[b] || KOSONG;
    return { masuk: x.masuk, keluar: x.keluar, dividen: x.dividen, antarMasuk: x.antarMasuk, antarKeluar: x.antarKeluar, laba: x.masuk - x.keluar + x.dividen };
  };
  // Gabungan: buang transaksi antar perusahaan (biaya antar perusahaan & dividen) supaya tidak dihitung ganda.
  const gabungan = (b) =>
    ents.reduce(
      (a, e) => {
        const r = ringkas(e.kode, b);
        const masuk = a.masuk + r.masuk - r.antarMasuk;
        const keluar = a.keluar + r.keluar - r.antarKeluar;
        return { masuk, keluar, laba: masuk - keluar };
      },
      { masuk: 0, keluar: 0, laba: 0 }
    );
  const kasGab = ents.reduce((a, e) => a + data.perEnt[e.kode].kas, 0);
  const kasBank = ents.reduce((a, e) => a + (data.perEnt[e.kode].kasJenis[KAS_BANK] || 0), 0);
  const kasKecil = ents.reduce((a, e) => a + (data.perEnt[e.kode].kasJenis[KAS_KECIL] || 0), 0);
  const gab = gabungan(bulanPilih);
  const gabLalu = bulanSebelum ? gabungan(bulanSebelum) : null;
  const selisih = gabLalu ? gab.laba - gabLalu.laba : null;
  const margin = gab.masuk > 0 ? (gab.laba / gab.masuk) * 100 : null;
  const labaBulan = (b) => gabungan(b).laba;
  const labaEnt = (kode, b) => ringkas(kode, b).laba;
  const semuaRingkas = ents.map((e) => ({ e, r: ringkas(e.kode, bulanPilih) }));

  // Donat per entitas (gabungan dulu), jenis mengikuti tombol Pemasukan / Pengeluaran.
  const donatUntuk = (kode, nama) => {
    const gab2 = kode === "GAB";
    const trx = gab2 ? ents.flatMap((e) => (data.perEnt[e.kode].bulan[bulanPilih] || KOSONG).trx) : (data.perEnt[kode].bulan[bulanPilih] || KOSONG).trx;
    const bd = jenisDonat === "masuk" ? breakdownPemasukanKategori(trx, master.kategori_masuk || []) : breakdownPengeluaranKategori(trx, master.kategori_keluar || []);
    return <DonatMini key={kode} judul={nama} sorot={gab2} total={bd.total} data={bd.data} />;
  };

  // Kalimat ringkas "sekilas" dari angka bulan terpilih (gabungan grup).
  const trxGab = ents.flatMap((e) => (data.perEnt[e.kode].bulan[bulanPilih] || KOSONG).trx);
  const bdKeluarGab = breakdownPengeluaranKategori(trxGab, master.kategori_keluar || []);
  const bdMasukGab = breakdownPemasukanKategori(trxGab, master.kategori_masuk || []);
  const maxBar = Math.max(1, ...semuaRingkas.flatMap(({ r }) => [r.masuk, r.keluar]));
  const wawasan = [];
  if (selisih !== null && selisih !== 0)
    wawasan.push(`Laba ${selisih > 0 ? "naik" : "turun"} ${fmtSingkat(Math.abs(selisih))} dibanding ${labelBulan(bulanSebelum)}.`);
  if (bdKeluarGab.data[0])
    wawasan.push(`Pengeluaran terbesar: ${bdKeluarGab.data[0].label} (${Math.round(bdKeluarGab.data[0].persen)}% dari semua pengeluaran).`);
  if (bdMasukGab.data[0])
    wawasan.push(`Pemasukan terbesar: ${bdMasukGab.data[0].label} (${Math.round(bdMasukGab.data[0].persen)}%).`);
  const rugi = semuaRingkas.filter(({ r }) => r.laba < 0);
  if (rugi.length > 0) wawasan.push(`Perlu perhatian: ${rugi.map(({ e }) => e.label).join(", ")} rugi bulan ini.`);
  else if (semuaRingkas.length > 1) {
    const top = [...semuaRingkas].sort((x, y) => y.r.laba - x.r.laba)[0];
    wawasan.push(`${top.e.label} menyumbang laba terbesar: ${fmtSingkat(top.r.laba)}.`);
  }

  // Pemasukan/pengeluaran/laba gabungan & per PT di tabel bawah.
  const th = "px-2.5 py-2 font-medium text-right whitespace-nowrap";
  const td = "px-2.5 py-1.5 text-right whitespace-nowrap";

  return (
    <div>
      {statusLama && <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">{statusLama}</div>}
      {!tanpaHeader && <PageHeader title="Ringkasan Grup" description="Keuangan seluruh perusahaan dalam grup, hanya untuk dilihat." sticky />}

      {/* Pilih bulan */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="text-xs text-slate-500">Gabungan grup · <span className="text-slate-300">{labelBulan(bulanPilih)}</span></div>
        <select value={bulanPilih} onChange={(ev) => setBulanPilih(ev.target.value)} className={`${inputClass} w-auto text-xs py-1.5`} aria-label="Pilih bulan">
          {[...bulan6].reverse().map((b) => (
            <option key={b} value={b}>{labelBulan(b)}</option>
          ))}
        </select>
      </div>

      {/* 1. Hero: laba bulan ini + total kas, lalu kalimat ringkas "sekilas" */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
        <div className="lg:col-span-2 rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/15 via-amber-500/5 to-transparent p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs text-amber-300/90">
            {gab.laba < 0 ? <TrendingDown size={14} /> : <TrendingUp size={14} />}
            Laba (rugi) {labelBulan(bulanPilih)} · seluruh grup
          </div>
          <div className="flex items-end flex-wrap gap-x-3 gap-y-1 mt-1">
            <div className={`text-3xl sm:text-4xl font-bold tracking-tight ${warna(gab.laba)}`}>{fmtRp(gab.laba)}</div>
            {selisih !== null && selisih !== 0 && (
              <span className={`mb-1 text-[11px] px-2 py-0.5 rounded-full ${selisih > 0 ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"}`}>
                {selisih > 0 ? "▲" : "▼"} {fmtSingkat(Math.abs(selisih))} vs {labelBulan(bulanSebelum)}
              </span>
            )}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] text-slate-500">Pemasukan</div>
              <div className="text-base sm:text-lg font-semibold text-emerald-400">{fmtRp(gab.masuk)}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Pengeluaran</div>
              <div className="text-base sm:text-lg font-semibold text-red-400">{fmtRp(gab.keluar)}</div>
            </div>
          </div>
          <div className="mt-3">
            <div className="h-2 rounded-full bg-emerald-400/30 overflow-hidden">
              <div className="h-full rounded-full bg-red-400/80" style={{ width: `${gab.masuk > 0 ? Math.min(100, (gab.keluar / gab.masuk) * 100) : 0}%` }} />
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {gab.masuk > 0 ? `Pengeluaran memakai ${Math.round((gab.keluar / gab.masuk) * 100)}% dari pemasukan` : "Belum ada pemasukan bulan ini"}
              {margin !== null ? ` · margin laba ${margin.toFixed(1)}%` : ""}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-sky-500/25 bg-gradient-to-br from-sky-500/10 via-sky-500/5 to-transparent p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs text-sky-300/90"><Wallet size={14} /> Total kas saat ini</div>
          <div className={`text-2xl sm:text-3xl font-bold tracking-tight mt-1 ${warna(kasGab)}`}>{fmtRp(kasGab)}</div>
          <div className="mt-4 flex h-2 rounded-full overflow-hidden bg-slate-800">
            <div className="bg-sky-400" style={{ width: `${kasGab > 0 ? Math.max(0, Math.min(100, (kasBank / kasGab) * 100)) : 0}%` }} />
            <div className="bg-violet-400 flex-1" />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
            <div><span className="inline-block w-2 h-2 rounded-sm bg-sky-400 mr-1.5" /><span className="text-slate-500">Saldo Bank</span><div className="text-slate-200 font-medium">{fmtRp(kasBank)}</div></div>
            <div><span className="inline-block w-2 h-2 rounded-sm bg-violet-400 mr-1.5" /><span className="text-slate-500">Uang Cash</span><div className="text-slate-200 font-medium">{fmtRp(kasKecil)}</div></div>
          </div>
        </div>
      </div>

      {wawasan.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 mb-3">
          {wawasan.map((w, i) => (
            <div key={i} className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-900/40 px-3 py-2.5">
              <Lightbulb size={14} className="shrink-0 mt-0.5 text-amber-400" />
              <div className="text-[11px] leading-snug text-slate-300">{w}</div>
            </div>
          ))}
        </div>
      )}

      {/* 2. Perbandingan antar perusahaan + grafik laba */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 mb-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-3">
          <div className="text-xs text-slate-400 mb-3">Perbandingan perusahaan · {labelBulan(bulanPilih)}</div>
          <div className="space-y-3.5">
            {semuaRingkas.map(({ e, r }) => {
              const kas = data.perEnt[e.kode].kas;
              const mrg = r.masuk > 0 ? (r.laba / r.masuk) * 100 : null;
              return (
                <div key={e.kode}>
                  <div className="flex items-baseline justify-between gap-2">
                    {onBuka ? (
                      <button type="button" onClick={() => onBuka(e.kode)} title={`${labelBuka} ${e.label}`} className="text-sm font-semibold text-slate-100 hover:text-amber-300 text-left truncate">{e.label} →</button>
                    ) : (
                      <div className="text-sm font-semibold text-slate-100 truncate">{e.label}</div>
                    )}
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${r.laba < 0 ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"}`}>{fmtSingkat(r.laba)}</span>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {[[r.masuk, "bg-emerald-400/80", "text-emerald-400"], [r.keluar, "bg-red-400/80", "text-red-400"]].map(([v, bar, tx], i) => (
                      <div key={i} className="flex items-center gap-2">
                        <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(v > 0 ? 2 : 0, (v / maxBar) * 100)}%` }} />
                        </div>
                        <span className={`w-20 text-right text-[11px] ${tx}`}>{fmtSingkat(v)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">Kas {fmtSingkat(kas)}{mrg !== null ? ` · margin ${mrg.toFixed(1)}%` : ""}</div>
                </div>
              );
            })}
          </div>
          {ents.some((e) => (data.pinjaman[e.kode] || 0) !== 0) && (
            <div className="mt-3 pt-2 border-t border-slate-800 text-[11px] text-slate-500">
              Pinjaman antar PT:{" "}
              {ents
                .filter((e) => (data.pinjaman[e.kode] || 0) !== 0)
                .map((e) => `${e.label} ${data.pinjaman[e.kode] > 0 ? "piutang" : "utang"} ${fmtRp(Math.abs(data.pinjaman[e.kode]))}`)
                .join(" · ")}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-3">
          <div className="text-xs text-slate-400 mb-2">Laba gabungan 6 bulan</div>
          <GrafikLaba bulanList={bulan6} nilaiBulan={labaBulan} terpilih={bulanPilih} onPilih={setBulanPilih} />
        </div>
      </div>

      {/* 3. Donat per kategori, semua entitas berdampingan */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-3 mb-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="text-xs text-slate-400">Per kategori · {labelBulan(bulanPilih)}</div>
          <div className="inline-flex rounded-full border border-slate-800 p-0.5 text-[11px]">
            {[["masuk", "Pemasukan"], ["keluar", "Pengeluaran"]].map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setJenisDonat(v)}
                className={`px-2.5 py-0.5 rounded-full transition ${jenisDonat === v ? (v === "masuk" ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300") : "text-slate-500 hover:text-slate-300"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          {donatUntuk("GAB", "Gabungan grup")}
          {ents.map((e) => donatUntuk(e.kode, e.label))}
        </div>
      </div>

      {/* 4. Dua tabel padat sejajar: per perusahaan & transaksi terakhir */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 mb-3">
      <div className="space-y-3 min-w-0">
        <div className="rounded-xl border border-slate-800 bg-slate-900/30 overflow-hidden">
          <div className="text-xs text-slate-400 px-3 pt-3 pb-2">Saldo per rekening · saat ini</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[340px]">
              <thead>
                <tr className="text-[11px] text-slate-500 border-y border-slate-800">
                  <th className="px-2.5 py-2 font-medium text-left">Rekening</th>
                  <th className="px-2.5 py-2 font-medium text-left">Jenis</th>
                  <th className={th}>Saldo</th>
                </tr>
              </thead>
              <tbody>
                {ents.map((e) => {
                  const rek = k.rekeningList.filter((r) => k.entDari(r.kode) === e.kode).sort(k.urutKas);
                  return (
                    <Fragment key={e.kode}>
                      <tr className="bg-slate-800/30">
                        <td colSpan={2} className="px-2.5 py-1 text-[11px] font-semibold text-slate-300">{e.label}</td>
                        <td className={`${td} text-[11px] font-semibold ${warna(data.perEnt[e.kode].kas)}`}>{fmtRp(data.perEnt[e.kode].kas)}</td>
                      </tr>
                      {rek.length === 0 && (
                        <tr><td colSpan={3} className="px-2.5 py-1.5 text-slate-500">Belum ada rekening.</td></tr>
                      )}
                      {rek.map((r) => {
                        const sal = k.saldoMap.get(r.kode) || 0;
                        return (
                          <tr key={r.kode} className="border-b border-slate-800/60">
                            <td className="px-2.5 py-1.5 text-slate-200">{r.label || r.kode}</td>
                            <td className="px-2.5 py-1.5 text-slate-500">{LABEL_KAS[k.kasDari(r.kode)] || ""}</td>
                            <td className={`${td} ${warna(sal)}`}>{fmtRp(sal)}</td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/30 overflow-hidden">
          <div className="text-xs text-slate-400 px-3 pt-3 pb-2">5 transaksi terakhir per perusahaan</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[460px]">
              <thead>
                <tr className="text-[11px] text-slate-500 border-y border-slate-800">
                  <th className="px-2.5 py-2 font-medium text-left">Tanggal</th>
                  <th className="px-2.5 py-2 font-medium text-left">Keterangan</th>
                  <th className={th}>Nominal</th>
                </tr>
              </thead>
              <tbody>
                {ents.map((e) => {
                  const daftar = data.terakhir[e.kode] || [];
                  return (
                    <Fragment key={e.kode}>
                      <tr className="bg-slate-800/30">
                        <td colSpan={3} className="px-2.5 py-1 text-[11px] font-semibold text-slate-300">{e.label}</td>
                      </tr>
                      {daftar.length === 0 && (
                        <tr><td colSpan={3} className="px-2.5 py-1.5 text-slate-500">Belum ada transaksi.</td></tr>
                      )}
                      {daftar.map((t) => {
                        const masuk = t.tipe === "masuk";
                        const transfer = t.tipe === "transfer";
                        const kat = (master[masuk ? "kategori_masuk" : "kategori_keluar"] || []).find((x) => x.kode === t.kategori)?.label;
                        const judul = t.keterangan || (transfer ? `Transfer ke ${k.labelRek(t.rekening_tujuan)}` : kat || "—");
                        return (
                          <tr key={t.id} className="border-b border-slate-800/60">
                            <td className="px-2.5 py-1.5 text-slate-400 whitespace-nowrap">{formatTanggalID(t.tanggal)}</td>
                            <td className="px-2.5 py-1.5 text-slate-200 max-w-[220px] truncate" title={judul}>
                              {judul}
                              {transfer && <span className="ml-1.5 text-[10px] text-slate-500">Transfer</span>}
                            </td>
                            <td className={`${td} font-medium ${transfer ? "text-slate-300" : masuk ? "text-emerald-400" : "text-red-400"}`}>
                              {masuk ? "+" : transfer ? "" : "−"}{fmtRp(t.jumlah)}
                            </td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <button type="button" onClick={() => setLihatAngka((v) => !v)} className="text-xs text-amber-400 hover:text-amber-300 inline-flex items-center gap-1">
        <ChevronDown size={13} className={`transition-transform ${lihatAngka ? "rotate-180" : ""}`} />
        {lihatAngka ? "Sembunyikan" : "Lihat"} tabel laba per bulan
      </button>
      {lihatAngka && (
        <div className="rounded-xl border border-slate-800 overflow-x-auto mt-2">
          <table className="w-full text-xs min-w-[480px]">
            <thead>
              <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800">
                <th className="px-3 py-2 font-medium">Bulan</th>
                {ents.map((e) => (
                  <th key={e.kode} className={th}>{e.label}</th>
                ))}
                <th className={`${th} text-amber-400`}>Gabungan</th>
              </tr>
            </thead>
            <tbody>
              {[...bulan6].reverse().map((b) => {
                const total = labaBulan(b);
                return (
                  <tr key={b} className="border-b border-slate-800/60 last:border-0">
                    <td className="px-3 py-1.5 text-slate-300">{labelBulan(b)}</td>
                    {ents.map((e) => {
                      const v = labaEnt(e.kode, b);
                      return <td key={e.kode} className={`${td} ${v < 0 ? "text-red-400" : ""}`}>{fmtRp(v)}</td>;
                    })}
                    <td className={`${td} font-semibold ${total < 0 ? "text-red-400" : ""}`}>{fmtRp(total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <button type="button" onClick={() => setLihatCara((v) => !v)} className="mt-3 block text-[11px] text-slate-500 hover:text-slate-400">
        {lihatCara ? "Tutup" : "Cara hitung laba?"}
      </button>
      {lihatCara && (
        <div className="text-[11px] text-slate-500 mt-1">
          Laba per perusahaan = pemasukan − pengeluaran tercatat di Keuangan + setoran pemasukan yang diterima dari cabang + biaya antar perusahaan (sebagai pemasukan penerima / pengeluaran pembayar). Baris Gabungan membuang setoran pemasukan dan biaya antar perusahaan agar tidak dihitung ganda. Modal dan pinjaman tidak dihitung sebagai laba. Saldo kas selalu posisi saat ini, bukan posisi akhir bulan yang dipilih. Donat per kategori hanya memuat transaksi biasa (tanpa biaya antar perusahaan). Lihat tab Konsolidasi untuk rinciannya.
        </div>
      )}
    </div>
  );
}

// =========================================================
// ANTAR ENTITAS
// =========================================================
export function AntarEntitas({ keuanganTransaksi = [], master = {}, reload, showToast, setModal, role, entitasAkun, session }) {
  const k = useDataKas(master, keuanganTransaksi);
  // Hak per arah transfer (lihat ARAH_ANTAR_ENTITAS di lib/constants.js):
  // Pemilik = Holding -> perusahaan, Super Admin = perusahaan -> Holding, Super Appa = keduanya.
  const kodeHolding = kodeEntitasHolding(k.entitasList);
  const bisaTambah = bisaTransferAntarEntitas(role);
  const bolehKelola = (t) => {
    const x = lintasEntitas(t, k);
    return !!x && bolehTransferAntarEntitas(role, x.asal, x.tujuan, kodeHolding, entitasAkun);
  };
  // Akun terikat ke satu PT (mis. Super Admin Alivia) hanya boleh MELIHAT transfer yang melibatkan
  // PT-nya sendiri (mis. Alivia -> Holding). Transfer PT lain (mis. Selma -> Holding) disembunyikan.
  const kodeTerikat = entitasAkun && entitasAkun !== kodeHolding && !ROLE_LINTAS_ENTITAS_LIHAT.includes(role) ? entitasAkun : "";
  const melibatkanPT = (t) => {
    const x = lintasEntitas(t, k);
    return !!x && (!kodeTerikat || x.asal === kodeTerikat || x.tujuan === kodeTerikat);
  };
  // ---- Pengajuan Dana: hak akses ----
  // Menanggapi (setujui / tolak) = hak yang sama dengan mencatat transfer dari PEMBERI ke PEMINTA
  // (Holding -> perusahaan: Pemilik / Super Appa), jadi tidak ada aturan arah baru.
  const bolehTanggapiDana = (p) => bolehTransferAntarEntitas(role, p.entitas_pemberi, p.entitas_peminta, kodeHolding, entitasAkun);
  // Mengajukan: perlu izin "holding.ajukan_dana"; akun terikat satu PT hanya atas nama PT-nya.
  const entPemintaBoleh = !bisa(role, "holding.ajukan_dana")
    ? []
    : kodeTerikat
      ? [kodeTerikat]
      : entitasAkun && entitasAkun !== kodeHolding && !ROLE_LINTAS_ENTITAS_LIHAT.includes(role)
        ? [entitasAkun]
        : k.entitasList.map((e) => e.kode);
  // Membatalkan: pihak peminta (atau Super Appa) selama masih menunggu.
  const bolehBatalkanDana = (p) => role === "superappa" || (bisa(role, "holding.ajukan_dana") && entPemintaBoleh.includes(p.entitas_peminta));
  const opsiRekeningPenerima = (entKode) => {
    const rek = k.rekeningList.filter((r) => k.entDari(r.kode) === entKode);
    const khusus = ["penerima_dari_pusat_1", "penerima_dari_pusat_2"].map((pr) => kodeRekeningPeran(master, entKode, pr)).filter(Boolean);
    return (khusus.length ? rek.filter((r) => khusus.includes(r.kode)) : rek).sort(k.urutKas).map((r) => ({ kode: r.kode, label: r.label }));
  };
  // Setujui: buka form transfer yang sudah terisi. Cek dulu pengajuan masih "menunggu" (cegah dobel transfer).
  const mulaiSetujui = async (p) => {
    await dana.muat();
    try {
      const ada = await sb(`pengajuan_dana?id=eq.${p.id}&select=status`);
      if (ada?.[0]?.status !== "menunggu") {
        showToast?.("Pengajuan ini sudah diproses atau dibatalkan. Daftar dimuat ulang.", "err");
        return;
      }
    } catch (e) {
      showToast?.(e.message || "Gagal memeriksa pengajuan", "err");
      return;
    }
    setPengajuanAwal(p);
  };
  // Dipanggil setelah transfer tersimpan: tandai pengajuan "disetujui" + tautkan ke transaksi.
  const tandaiDisetujui = async (p, trx) => {
    try {
      const klaim = await sb(`pengajuan_dana?id=eq.${p.id}&status=eq.menunggu`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "disetujui",
          transaksi_id: trx?.id != null ? String(trx.id) : null,
          jumlah_disetujui: Number(trx?.jumlah) || null,
          diproses_oleh_nama: session?.nama || session?.username || null,
          diproses_at: new Date().toISOString(),
        }),
      });
      if (!klaim?.length) throw new Error("status pengajuan tidak berubah");
      // Langsung hilang dari daftar "perlu tindakan" tanpa menunggu muat ulang.
      dana.setRows((l) => l.map((x) => (x.id === p.id ? { ...x, ...klaim[0] } : x)));
    } catch (e) {
      showToast?.(`Transfer SUDAH tercatat, tetapi status pengajuan ${p.kode} gagal diperbarui (${e.message}). Jangan transfer ulang — beri tahu admin.`, "err");
    }
    dana.muat(); // sinkron ulang di belakang, tidak ditunggu
  };

  const [dari, setDari] = useState(awalBulanIni());
  const [sampai, setSampai] = useState(hariIniLokal());
  const [filterPenanda, setFilterPenanda] = useState("semua");
  const [formBuka, setFormBuka] = useState(false);
  // Tab "Transfer" (riwayat transfer uang) | "Pengajuan Dana" (perusahaan minta dana, lihat pages/PengajuanDana.jsx).
  const [tab, setTab] = useState("transfer");
  const [pengajuanAwal, setPengajuanAwal] = useState(null); // pengajuan yang sedang disetujui -> form transfer terisi otomatis
  const dana = usePengajuanDana(kodeTerikat);
  const jumlahDanaMenunggu = dana.rows.filter((p) => p.status === "menunggu" && bolehTanggapiDana(p)).length;
  const [menyimpanId, setMenyimpanId] = useState(null);
  const [bukaRincian, setBukaRincian] = useState(() => new Set());
  const [detailRincian, setDetailRincian] = useState(null); // { judul, subtitle, rows } — modal rincian satu sumber setoran
  const toggleRincian = (id) =>
    setBukaRincian((a) => {
      const n = new Set(a);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  // Seluruh riwayat dimuat (posisi pinjaman = akumulasi dari awal).
  const { data: semua, status: statusLama } = useKeuanganRentang(keuanganTransaksi, "");

  const daftar = useMemo(
    () =>
      semua
        .filter((t) => melibatkanPT(t))
        .filter((t) => (!dari || t.tanggal >= dari) && (!sampai || t.tanggal <= sampai))
        .filter((t) => filterPenanda === "semua" || (filterPenanda === "kosong" ? !t.penanda : t.penanda === filterPenanda))
        .sort((a, b) => ((b.tanggal || "") + (b.created_at || "")).localeCompare((a.tanggal || "") + (a.created_at || ""))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [semua, dari, sampai, filterPenanda, master.rekening_entitas, master.entitas, kodeTerikat]
  );
  const total = (p) => daftar.filter((t) => t.penanda === p).reduce((a, t) => a + nilai(t), 0);
  const belumDitandai = daftar.filter((t) => !t.penanda).length;
  const posisi = useMemo(() => posisiPinjaman(kodeTerikat ? semua.filter((t) => melibatkanPT(t)) : semua, k), [semua, master.rekening_entitas, master.entitas, kodeTerikat]); // eslint-disable-line react-hooks/exhaustive-deps

  const setPenanda = async (t, penanda) => {
    setMenyimpanId(t.id);
    try {
      await sb(`keuangan_transaksi?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ penanda: penanda || null }) });
      await reload?.();
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan penanda", "err");
    } finally {
      setMenyimpanId(null);
    }
  };

  // Buka daftar pemasukan cabang yang ikut disetor untuk satu sumber (mis. "Grosir Transfer").
  // Data terbaru dicari dari transaksi aslinya (by id); kalau sudah tidak ada, pakai salinan di rincian.
  const bukaDetailRincian = (setoran, namaKategori) => {
    const asal = k.entitasList.find((e) => e.kode === k.entDari(setoran.rekening))?.label || k.entDari(setoran.rekening);
    const peta = new Map((semua || []).map((x) => [String(x.id), x]));
    const rows = (setoran.rincian_setoran || [])
      .filter((r) => (r.kategori || "Tanpa kategori") === namaKategori)
      .map((r, i) => {
        const asli = peta.get(String(r.id));
        return {
          id: r.id ?? i,
          tanggal: asli?.tanggal || r.tanggal || "",
          keterangan: asli?.keterangan || r.keterangan || "",
          rekening: asli?.rekening ? (k.rekeningList.find((x) => x.kode === asli.rekening)?.label || asli.rekening) : "",
          jumlah: Number(r.jumlah) || 0,
        };
      })
      .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)));
    const tgl = rows.map((r) => r.tanggal).filter(Boolean).sort();
    const subtitle = tgl.length ? (tgl[0] === tgl[tgl.length - 1] ? formatTanggalID(tgl[0]) : `${formatTanggalID(tgl[0])} – ${formatTanggalID(tgl[tgl.length - 1])}`) : "";
    setDetailRincian({ judul: `Setoran dari ${asal} — ${namaKategori}`, subtitle, rows });
  };

  if (k.entitasList.length < 2) return <PesanSetup />;

  return (
    <div>
      {statusLama && <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">{statusLama}</div>}
      {detailRincian && <DetailRincianSetoranModal data={detailRincian} onClose={() => setDetailRincian(null)} />}
      <PageHeader
        title="Antar Entitas"
        description="Uang yang pindah antar perusahaan (mis. SELMA ↔ Holding): pemberian modal, pinjaman, setoran pemasukan, dan pembayaran pinjaman. Bukan pemasukan/pengeluaran cabang; setoran pemasukan menjadi pemasukan Pusat."
        sticky
        action={
          bisaTambah && tab === "transfer" ? (
            <button
              onClick={() => setFormBuka(true)}
              className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg"
            >
              <Plus size={14} /> Transfer Antar Entitas
            </button>
          ) : null
        }
      />
      <div className="flex items-center gap-1 mb-4 bg-slate-900 border border-slate-800 rounded-lg p-1 w-fit">
        {[
          ["transfer", "Transfer"],
          ["pengajuan", `Pengajuan Dana${jumlahDanaMenunggu ? ` (${jumlahDanaMenunggu})` : ""}`],
        ].map(([v, l]) => (
          <button
            key={v}
            type="button"
            onClick={() => setTab(v)}
            className={`text-xs font-medium px-3.5 py-1.5 rounded-md transition ${tab === v ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"}`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === "pengajuan" && (
        <PengajuanDana
          rows={dana.rows}
          memuat={dana.memuat}
          tabelAda={dana.tabelAda}
          muat={dana.muat}
          namaEnt={k.entNama}
          entitasList={k.entitasList}
          kodeHolding={kodeHolding}
          entPemintaBoleh={entPemintaBoleh}
          bisaAjukan={entPemintaBoleh.length > 0}
          bolehTanggapi={bolehTanggapiDana}
          bolehBatalkan={bolehBatalkanDana}
          onSetujui={mulaiSetujui}
          opsiRekeningPenerima={opsiRekeningPenerima}
          reloadKeuangan={reload}
          session={session}
          showToast={showToast}
        />
      )}

      {tab === "transfer" && (
      <>
      {role === "owner" && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-sky-300 bg-sky-500/5 border border-sky-500/20">
          Anda hanya bisa mencatat transfer <b>dari Holding ke perusahaan</b> (pemberian modal, pinjaman). Transfer dari perusahaan ke Holding dicatat oleh Admin.
        </div>
      )}
      {role === "superadmin" && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs text-sky-300 bg-sky-500/5 border border-sky-500/20">
          Anda hanya bisa mencatat transfer <b>dari perusahaan ke Holding</b> (setoran pemasukan, pembayaran pinjaman). Transfer dari Holding ke perusahaan dicatat oleh Pemilik.
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Pemberian Modal (periode)" value={fmtRp(total("modal"))} accent="text-sky-400" icon={Building2} iconColor="text-sky-500" />
        <StatCard label="Setoran Pemasukan (periode)" value={fmtRp(total("setoran_penghasilan") + total("dividen"))} accent="text-emerald-400" icon={TrendingUp} iconColor="text-emerald-500" />
        <StatCard label="Pinjaman (periode)" value={fmtRp(total("pinjaman"))} accent="text-amber-400" icon={TrendingDown} iconColor="text-amber-500" />
        <StatCard label="Belum ditandai" value={`${belumDitandai} transaksi`} accent={belumDitandai ? "text-amber-400" : "text-slate-100"} icon={Paperclip} iconColor="text-slate-400" />
      </div>

      <div className="rounded-xl border border-slate-800 p-3 bg-slate-900/50 mb-4">
        <div className="text-xs text-slate-300 mb-2">Posisi pinjaman antar entitas (dari awal, belum lunas)</div>
        <div className="flex flex-wrap gap-x-6 gap-y-1.5">
          {k.entitasList.filter((e) => !kodeTerikat || e.kode === kodeTerikat).map((e) => {
            const p = posisi[e.kode] || 0;
            return (
              <div key={e.kode} className="text-sm">
                <span className="text-slate-400">{e.label}: </span>
                <span className={`font-semibold ${p > 0 ? "text-emerald-400" : p < 0 ? "text-red-400" : "text-slate-100"}`}>
                  {p === 0 ? "Lunas / tidak ada" : p > 0 ? `Piutang ${fmtRp(p)}` : `Utang ${fmtRp(-p)}`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2">
          <InputTanggal className={`${inputClass} w-auto`} value={dari} onChange={setDari} />
          <span className="text-slate-500 text-xs">s/d</span>
          <InputTanggal className={`${inputClass} w-auto`} value={sampai} onChange={setSampai} />
        </div>
        <select value={filterPenanda} onChange={(e) => setFilterPenanda(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="semua">Semua Penanda</option>
          {Object.entries(PENANDA_ANTAR_ENTITAS).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
          <option value="kosong">Belum ditandai</option>
        </select>
      </div>

      {daftar.length === 0 ? (
        <EmptyState label="Belum ada transfer antar entitas di rentang ini." />
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          {daftar.map((t, i) => {
            const x = lintasEntitas(t, k);
            const kelola = bolehKelola(t);
            return (
              <div key={t.id} className={`flex items-center justify-between gap-3 px-4 py-2.5 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {t.penanda ? (
                      <Badge color={WARNA_PENANDA[t.penanda]}>{PENANDA_ANTAR_ENTITAS[t.penanda]}</Badge>
                    ) : !kelola ? (
                      <Badge color="amber">Belum ditandai</Badge>
                    ) : (
                      <select
                        value=""
                        disabled={menyimpanId === t.id}
                        onChange={(e) => setPenanda(t, e.target.value)}
                        className="bg-slate-900 border border-amber-500/40 text-amber-400 rounded-md px-2 py-1 text-[11px]"
                        aria-label="Beri penanda"
                      >
                        <option value="">Belum ditandai ▾</option>
                        {penandaUntukArah(x.asal, x.tujuan, kodeHolding).map((v) => (
                          <option key={v} value={v}>{PENANDA_ANTAR_ENTITAS[v]}</option>
                        ))}
                      </select>
                    )}
                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      {k.entNama(x.asal)} · {k.labelRek(t.rekening)} <ArrowRightLeft size={10} /> {k.entNama(x.tujuan)} · {k.labelRek(t.rekening_tujuan)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {formatTanggalID(t.tanggal)}
                    {t.keterangan ? ` · ${t.keterangan}` : ""}
                  </div>
                  {Array.isArray(t.rincian_setoran) && t.rincian_setoran.length > 0 && (
                    <div className="mt-1">
                      <button type="button" onClick={() => toggleRincian(t.id)} className="text-[11px] text-amber-400 hover:text-amber-300">
                        Rincian sumber ({t.rincian_setoran.length} pemasukan) {bukaRincian.has(t.id) ? "▴" : "▾"}
                      </button>
                      {bukaRincian.has(t.id) && (
                        <div className="mt-1 space-y-0.5">
                          {Object.entries(
                            t.rincian_setoran.reduce((a, r) => {
                              const n = r.kategori || "Tanpa kategori";
                              a[n] = a[n] || { jumlah: 0, banyak: 0 };
                              a[n].jumlah += Number(r.jumlah) || 0;
                              a[n].banyak += 1;
                              return a;
                            }, {})
                          ).map(([nama, v]) => (
                            <button
                              key={nama}
                              type="button"
                              onClick={() => bukaDetailRincian(t, nama)}
                              className="w-full flex items-center justify-between gap-3 text-[11px] text-slate-400 pr-2 hover:text-slate-200 text-left"
                              title="Lihat daftar transaksi"
                            >
                              <span>{nama} · {v.banyak} transaksi ›</span>
                              <span className="text-slate-300">{fmtRp(v.jumlah)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className="text-sm font-semibold text-sky-400">{fmtRp(t.jumlah)}</div>
                  {t.penanda && kelola && (
                    <button onClick={() => setPenanda(t, "")} disabled={menyimpanId === t.id} className="text-[10px] text-slate-500 hover:text-slate-300" title="Hapus penanda">
                      ubah
                    </button>
                  )}
                  {daftarBukti(t).map((u, i) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg text-emerald-400/80 hover:text-emerald-300 hover:bg-slate-800" title={`Lihat bukti transfer ${i + 1}`}>
                      <Paperclip size={13} />
                    </a>
                  ))}
                  {kelola && <TombolGabungBukti t={t} reload={reload} showToast={showToast} />}
                  {kelola && (
                    <>
                      <button onClick={() => setModal?.({ type: "keuangan-transaksi-form", item: t })} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800" title="Edit">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => setModal?.({ type: "hapus-keuangan-transaksi", item: t })} className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800" title="Hapus">
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      </>
      )}

      {pengajuanAwal && (
        <FormAntarEntitas
          k={k}
          semua={semua}
          master={master}
          role={role}
          entitasAkun={entitasAkun}
          kodeHolding={kodeHolding}
          awal={{
            penanda: pengajuanAwal.jenis_usulan,
            tujuan: pengajuanAwal.rekening_tujuan || "",
            jumlah: String(Number(pengajuanAwal.jumlah) || ""),
            keterangan: `Pengajuan dana ${pengajuanAwal.kode}: ${pengajuanAwal.keperluan}`.slice(0, 200),
            info: `${k.entNama(pengajuanAwal.entitas_peminta)} mengajukan ${fmtRp(pengajuanAwal.jumlah)} (${pengajuanAwal.kode}). Jumlah & jenis boleh diubah sebelum disimpan.`,
          }}
          cekSebelum={async () => {
            const ada = await sb(`pengajuan_dana?id=eq.${pengajuanAwal.id}&select=status`);
            if (ada?.[0]?.status !== "menunggu") throw new Error("Pengajuan ini sudah diproses atau dibatalkan pihak lain. Tutup form lalu muat ulang.");
          }}
          onTersimpan={(trx) => tandaiDisetujui(pengajuanAwal, trx)}
          onClose={() => setPengajuanAwal(null)}
          showToast={showToast}
          onSaved={async () => {
            setPengajuanAwal(null); // tutup form dulu; reload data keuangan berjalan di belakang
            reload?.();
          }}
        />
      )}

      {formBuka && (
        <FormAntarEntitas
          k={k}
          semua={semua}
          master={master}
          role={role}
          entitasAkun={entitasAkun}
          kodeHolding={kodeHolding}
          onClose={() => setFormBuka(false)}
          showToast={showToast}
          onSaved={async () => {
            await reload?.();
            setFormBuka(false);
          }}
        />
      )}
    </div>
  );
}

// Daftar pemasukan cabang di balik satu sumber setoran (tampilan sama dengan rincian kategori di Laporan).
function DetailRincianSetoranModal({ data, onClose }) {
  const total = data.rows.reduce((a, r) => a + r.jumlah, 0);
  return (
    <ModalShell title={data.judul} onClose={onClose}>
      {data.subtitle && <div className="text-[11px] text-slate-500 -mt-2 mb-3">{data.subtitle}</div>}
      <div className="rounded-lg border border-slate-800 overflow-hidden mb-3">
        <div className="max-h-[45vh] overflow-y-auto">
          {data.rows.length === 0 ? (
            <div className="px-4 py-6 text-center text-slate-500 text-sm">Tidak ada transaksi.</div>
          ) : (
            data.rows.map((r, i) => (
              <div key={r.id} className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${i % 2 ? "bg-slate-950" : "bg-slate-900"}`}>
                <div className="min-w-0">
                  <div className="text-xs text-slate-200 truncate">{r.keterangan || "—"}</div>
                  <div className="text-[11px] text-slate-500">
                    {formatTanggalID(r.tanggal)}{r.rekening ? ` · ${r.rekening}` : ""}
                  </div>
                </div>
                <div className="text-sm font-semibold text-emerald-400 shrink-0">{fmtRp(r.jumlah)}</div>
              </div>
            ))
          )}
        </div>
      </div>
      <div className="flex items-center justify-between px-1">
        <span className="text-xs text-slate-400">Total ({data.rows.length} transaksi)</span>
        <span className="text-sm font-semibold text-slate-100">{fmtRp(total)}</span>
      </div>
    </ModalShell>
  );
}

function FormAntarEntitas({ k, semua = [], master = {}, role, entitasAkun, kodeHolding, onClose, onSaved, showToast, awal = null, cekSebelum, onTersimpan }) {
  // `awal` (opsional) = isian awal dari Pengajuan Dana yang sedang disetujui; `cekSebelum` memastikan pengajuan
  // masih "menunggu" tepat sebelum menyimpan; `onTersimpan(trx)` menautkan pengajuan ke transaksi yang baru dibuat.
  const [tanggal, setTanggal] = useState(hariIniLokal());
  const [penanda, setPenanda] = useState(awal?.penanda || "");
  const [sumber, setSumber] = useState("");
  const [tujuan, setTujuan] = useState(awal?.tujuan || "");
  const [jumlah, setJumlah] = useState(awal?.jumlah || "");
  const [keterangan, setKeterangan] = useState(awal?.keterangan || "");
  const [fotoList, setFotoList] = useState([]); // bukti transfer (banyak file; foto atau PDF)
  const [saving, setSaving] = useState(false);

  // Pratinjau tiap file: URL sementara, dibebaskan lagi saat daftar berubah / form ditutup.
  const pratinjau = useMemo(() => fotoList.map((f) => URL.createObjectURL(f)), [fotoList]);
  useEffect(() => () => pratinjau.forEach((u) => URL.revokeObjectURL(u)), [pratinjau]);

  // Rincian sumber setoran: pemasukan cabang yang ikut disetor. Daftar HANYA memuat pemasukan yang
  // tercatat di rekening yang dipilih pada "Dari rekening" (cocok per kode rekening, bukan per entitas).
  // Pemasukan yang sudah pernah disetor tidak muncul lagi (dari rincian setoran sebelumnya, atau
  // sudah ditandai kolom sudah_disetor — dipakai untuk "mengnolkan" riwayat lama sekali jalan).
  const [pilih, setPilih] = useState(() => new Set());
  const [dariT, setDariT] = useState(awalBulanIni());
  const [sampaiT, setSampaiT] = useState(hariIniLokal());
  const entAsalForm = sumber ? k.entDari(sumber) : "";
  const modeRincian = penanda === "setoran_penghasilan" && !!entAsalForm;
  const sudahDisetor = useMemo(() => {
    const a = new Set();
    (semua || []).forEach((t) => Array.isArray(t.rincian_setoran) && t.rincian_setoran.forEach((r) => a.add(String(r.id))));
    return a;
  }, [semua]);
  const kandidat = useMemo(
    () =>
      !modeRincian
        ? []
        : (semua || [])
            .filter(
              (t) =>
                t.tipe === "masuk" && !bukanLabaRugi(t) && t.rekening === sumber && !t.sudah_disetor && !sudahDisetor.has(String(t.id)) &&
                (!dariT || t.tanggal >= dariT) && (!sampaiT || t.tanggal <= sampaiT)
            )
            .sort((a, b) => ((b.tanggal || "") + (b.created_at || "")).localeCompare((a.tanggal || "") + (a.created_at || ""))),
    [modeRincian, semua, sumber, sudahDisetor, dariT, sampaiT] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const terpilihList = (semua || []).filter((t) => pilih.has(String(t.id)));
  const totalTerpilih = terpilihList.reduce((a, t) => a + (Number(t.jumlah) || 0), 0);
  const labelKat = (kode) => (master.kategori_masuk || []).find((c) => c.kode === kode)?.label || kode || "Tanpa kategori";
  useEffect(() => {
    setPilih(new Set());
  }, [sumber, penanda]);
  const togglePilih = (id) =>
    setPilih((a) => {
      const n = new Set(a);
      const key = String(id);
      n.has(key) ? n.delete(key) : n.add(key);
      return n;
    });

  const jumlahNum = pilih.size ? totalTerpilih : Number(jumlah) || 0;
  const saldoSumber = sumber ? k.saldoMap.get(sumber) ?? 0 : null;
  const saldoKurang = sumber && jumlahNum > 0 && jumlahNum > (saldoSumber ?? 0);
  const sama = sumber && tujuan && k.entDari(sumber) === k.entDari(tujuan);
  const arahDilarang = !!(sumber && tujuan && !sama && !bolehTransferAntarEntitas(role, k.entDari(sumber), k.entDari(tujuan), kodeHolding, entitasAkun));
  // Jenis dipilih PERTAMA (sebelum rekening). Jenis menentukan arah yang boleh dipilih di rekening
  // sumber & tujuan (Pusat -> cabang / cabang -> Pusat / antar cabang), lihat penandaUntukArah.
  const JENIS_SEMUA = ["modal", "pinjaman", "setoran_penghasilan", "pelunasan_pinjaman"];
  // Jenis yang ditampilkan dibatasi menurut siapa yang mencatat:
  //   Pusat (Holding) mengirim      -> Pemberian Modal, Pinjaman
  //   Perusahaan mengirim ke Pusat  -> Setoran Pemasukan, Pembayaran Pinjaman
  // Akun terikat satu perusahaan hanya melihat jenis arah perusahaan -> Pusat; akun Pusat hanya arah Pusat -> perusahaan.
  // Role lintas perusahaan (Pemilik, Super Appa) mengikuti hak arah di ARAH_ANTAR_ENTITAS (lib/constants.js).
  const akunLintas = ROLE_LINTAS_ENTITAS_LIHAT.includes(role);
  const JENIS_PILIHAN = JENIS_SEMUA.filter((v) =>
    k.entitasList.some((a) =>
      k.entitasList.some((b) => {
        if (a.kode === b.kode) return false;
        if (!bolehTransferAntarEntitas(role, a.kode, b.kode, kodeHolding, entitasAkun)) return false;
        if (!penandaUntukArah(a.kode, b.kode, kodeHolding).includes(v)) return false;
        if (!akunLintas && entitasAkun) return entitasAkun === kodeHolding ? a.kode === kodeHolding : b.kode === kodeHolding;
        return true;
      })
    )
  );
  const jenisCocokArah = (entAsal, entTujuan) => !penanda || penandaUntukArah(entAsal, entTujuan, kodeHolding).includes(penanda);
  useEffect(() => {
    // Ganti jenis: kosongkan rekening yang arahnya tidak cocok lagi dengan jenis baru.
    if (!penanda) return;
    const eS = sumber ? k.entDari(sumber) : "";
    const eT = tujuan ? k.entDari(tujuan) : "";
    if (eS && eT && !jenisCocokArah(eS, eT)) {
      setSumber("");
      setTujuan("");
    } else {
      if (eS && !entCocok(eS, "sumber")) setSumber("");
      if (eT && !entCocok(eT, "tujuan")) setTujuan("");
    }
  }, [penanda]); // eslint-disable-line react-hooks/exhaustive-deps
  const validDasar = tanggal && penanda && sumber && tujuan && jumlahNum > 0 && !saldoKurang && !sama && !arahDilarang && jenisCocokArah(k.entDari(sumber), k.entDari(tujuan));

  // Perusahaan yang masih mungkin dipilih sebagai sumber / tujuan untuk role ini dan jenis yang dipilih
  // (mis. Pemilik: sumber hanya Pusat, tujuan hanya perusahaan lain; Setoran Pemasukan: tujuan hanya Pusat).
  const entCocok = (kode, peran) =>
    k.entitasList.some((e) =>
      e.kode !== kode &&
      (peran === "sumber"
        ? bolehTransferAntarEntitas(role, kode, e.kode, kodeHolding, entitasAkun) && jenisCocokArah(kode, e.kode)
        : bolehTransferAntarEntitas(role, e.kode, kode, kodeHolding, entitasAkun) && jenisCocokArah(e.kode, kode))
    );

  // Sumber dana Pusat TETAP: rekening bank yang diatur di Keuangan Holding > Pengaturan > Penggunaan Rekening.
  // Kalau Pusat satu-satunya perusahaan yang boleh jadi sumber (mis. Pemberian Modal, atau Pemilik), rekening
  // sumber otomatis terisi dan terkunci. Belum diatur = tetap pilih manual.
  const sumberPusat = kodeHolding ? kodeRekeningPeran(master, kodeHolding, "sumber_dana_antar_entitas") : null;
  const entSumberBoleh = penanda ? k.entitasList.filter((e) => entCocok(e.kode, "sumber")).map((e) => e.kode) : [];
  const sumberHanyaPusat = !!sumberPusat && entSumberBoleh.length === 1 && entSumberBoleh[0] === kodeHolding;
  useEffect(() => {
    if (sumberHanyaPusat && sumber !== sumberPusat) setSumber(sumberPusat);
  }, [penanda, sumberHanyaPusat, sumberPusat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rekening penerima uang dari Pusat yang diatur tiap perusahaan (maks. 2). Kalau diatur, saat Pusat mengirim,
  // rekening tujuan perusahaan itu dibatasi ke rekening tersebut; belum diatur = bebas pilih.
  const rekPenerima = (entKode) =>
    ["penerima_dari_pusat_1", "penerima_dari_pusat_2"].map((p) => kodeRekeningPeran(master, entKode, p)).filter(Boolean);
  const dariPusatKeTujuan = penanda === "modal" || (!!sumber && !!kodeHolding && k.entDari(sumber) === kodeHolding);
  const tujuanPenerimaOk = () => {
    if (!tujuan || !dariPusatKeTujuan) return true;
    const eT = k.entDari(tujuan);
    if (eT === kodeHolding) return true;
    const daftarPenerima = rekPenerima(eT);
    return !daftarPenerima.length || daftarPenerima.includes(tujuan);
  };
  const valid = validDasar && tujuanPenerimaOk() && fotoList.length > 0; // bukti transfer WAJIB (boleh banyak)

  const opsi = (kecualiKode, peran) =>
    k.entitasList.map((e) => {
      if (!entCocok(e.kode, peran)) return null;
      if (kecualiKode) {
        // Rekening di sisi lawan sudah dipilih: hanya tampilkan perusahaan yang cocok pasangannya.
        const eL = k.entDari(kecualiKode);
        const [a, b] = peran === "sumber" ? [e.kode, eL] : [eL, e.kode];
        if (a === b || !bolehTransferAntarEntitas(role, a, b, kodeHolding, entitasAkun) || !jenisCocokArah(a, b)) return null;
      }
      const items = k.rekeningList
        .filter((r) => k.entDari(r.kode) === e.kode && r.kode !== kecualiKode && !(peran === "sumber" && e.kode === kodeHolding && sumberPusat && r.kode !== sumberPusat)
          && !(peran === "tujuan" && dariPusatKeTujuan && e.kode !== kodeHolding && rekPenerima(e.kode).length > 0 && !rekPenerima(e.kode).includes(r.kode)))
        .sort(k.urutKas);
      if (!items.length) return null;
      return (
        <optgroup key={e.kode} label={e.label}>
          {items.map((r) => (
            <option key={r.kode} value={r.kode}>
              {r.label} ({LABEL_KAS[k.kasDari(r.kode)]}) — saldo {fmtRp(k.saldoMap.get(r.kode) || 0)}
            </option>
          ))}
        </optgroup>
      );
    });

  const simpan = async () => {
    if (!valid || saving) return;
    setSaving(true);
    try {
      await cekSebelum?.();
      const buktiUrls = await unggahBuktiBanyak(fotoList, `ent-${tujuan}`);
      const dibuat = await sb("keuangan_transaksi", {
        method: "POST",
        body: JSON.stringify({
          tanggal,
          tipe: "transfer",
          rekening: sumber,
          rekening_tujuan: tujuan,
          kategori: null,
          jumlah: jumlahNum,
          penanda,
          keterangan: keterangan.trim() || PENANDA_ANTAR_ENTITAS[penanda],
          bukti_url: buktiUrls[0],
          bukti_urls: buktiUrls,
          ...(modeRincian && terpilihList.length
            ? {
                rincian_setoran: terpilihList.map((t) => ({
                  id: t.id,
                  tanggal: t.tanggal,
                  kategori: labelKat(t.kategori),
                  jumlah: Number(t.jumlah) || 0,
                  keterangan: t.keterangan || "",
                })),
              }
            : {}),
        }),
      });
      showToast?.(`${PENANDA_ANTAR_ENTITAS[penanda]} tercatat`);
      await onTersimpan?.(Array.isArray(dibuat) ? dibuat[0] : dibuat);
      await onSaved();
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan", "err");
      setSaving(false);
    }
  };

  return (
    <ModalShell title={awal ? "Setujui Pengajuan Dana" : "Transfer Antar Entitas"} onClose={onClose}>
      {awal?.info && <div className="mb-3 px-3 py-2 rounded-lg text-xs text-sky-300 bg-sky-500/5 border border-sky-500/20">{awal.info}</div>}
      <Field label="Tanggal">
        <InputTanggal className={inputClass} value={tanggal} onChange={setTanggal} />
      </Field>
      <Field label="Jenis">
        <select className={inputClass} value={penanda} onChange={(e) => setPenanda(e.target.value)}>
          <option value="">Pilih jenis dulu…</option>
          {JENIS_PILIHAN.map((v) => (
            <option key={v} value={v}>{PENANDA_ANTAR_ENTITAS[v]}</option>
          ))}
        </select>
        <div className="text-[11px] text-slate-500 mt-1">
          {penanda === "modal" && "Pemberian modal: dari rekening Pusat ke rekening cabang. Bukan pemasukan bagi cabang."}
          {penanda === "pinjaman" && "Pinjaman: dari pihak yang meminjamkan ke pihak yang meminjam. Tercatat sebagai utang penerima."}
          {penanda === "setoran_penghasilan" && "Setoran pemasukan: dari rekening cabang ke rekening Pusat. Menjadi pemasukan Pusat, bukan beban cabang."}
          {penanda === "pelunasan_pinjaman" && "Pembayaran pinjaman: dari pihak yang berutang ke pihak yang meminjamkan, mengurangi utang."}
        </div>
      </Field>
      <Field label="Dari rekening">
        <select className={inputClass} value={sumber} onChange={(e) => setSumber(e.target.value)} disabled={!penanda || sumberHanyaPusat}>
          <option value="">{penanda ? "Pilih rekening sumber…" : "Pilih jenis dulu…"}</option>
          {penanda && opsi(tujuan, "sumber")}
        </select>
        {sumberHanyaPusat && (
          <div className="text-[11px] text-slate-500 mt-1">Sumber dana Pusat sudah ditetapkan. Ubah di Keuangan Holding &gt; Pengaturan &gt; Penggunaan Rekening.</div>
        )}
      </Field>
      <Field label="Ke rekening">
        <select className={inputClass} value={tujuan} onChange={(e) => setTujuan(e.target.value)} disabled={!penanda}>
          <option value="">{penanda ? "Pilih rekening tujuan…" : "Pilih jenis dulu…"}</option>
          {penanda && opsi(sumber, "tujuan")}
        </select>
        {tujuan && !tujuanPenerimaOk() && (
          <div className="text-[11px] text-red-400 mt-1">Rekening ini bukan rekening penerima dari Pusat yang diatur perusahaan tujuan. Pilih rekening penerima yang tersedia.</div>
        )}
        {penanda && dariPusatKeTujuan && !tujuan && (
          <div className="text-[11px] text-slate-500 mt-1">Jika perusahaan tujuan sudah mengatur rekening penerima dari Pusat (maks. 2), hanya rekening itu yang tampil.</div>
        )}
      </Field>
      {modeRincian && (
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 mb-3">
          <div className="text-xs font-semibold text-slate-200 mb-0.5">Rincian pemasukan yang disetor (opsional)</div>
          <div className="text-[11px] text-slate-500 mb-2">
            Hanya pemasukan yang tercatat di rekening yang dipilih di atas. Centang yang ikut disetor; jumlah setoran otomatis = total yang dicentang. Pemasukan yang sudah pernah disetor tidak muncul lagi.
          </div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <InputTanggal className={`${inputClass} w-auto`} value={dariT} onChange={setDariT} />
            <span className="text-slate-500 text-xs">s/d</span>
            <InputTanggal className={`${inputClass} w-auto`} value={sampaiT} onChange={setSampaiT} />
            <button type="button" onClick={() => setPilih((a) => new Set([...a, ...kandidat.map((t) => String(t.id))]))} className="text-[11px] text-amber-400 hover:text-amber-300">Pilih semua</button>
            <button type="button" onClick={() => setPilih(new Set())} className="text-[11px] text-slate-400 hover:text-slate-200">Kosongkan</button>
          </div>
          {kandidat.length === 0 ? (
            <div className="text-[11px] text-slate-500 py-3 text-center">Tidak ada pemasukan yang belum disetor di rekening ini pada rentang tanggal ini.</div>
          ) : (
            <div className="max-h-64 overflow-y-auto rounded-md border border-slate-800 divide-y divide-slate-800/70">
              {kandidat.map((t) => (
                <label key={t.id} className="flex items-center gap-2.5 px-2.5 py-2 text-xs cursor-pointer hover:bg-slate-900">
                  <input type="checkbox" checked={pilih.has(String(t.id))} onChange={() => togglePilih(t.id)} />
                  <div className="min-w-0 flex-1">
                    <div className="text-slate-200 truncate">{labelKat(t.kategori)} · {k.labelRek(t.rekening)}</div>
                    <div className="text-[11px] text-slate-500 truncate">{formatTanggalID(t.tanggal)}{t.keterangan ? ` · ${t.keterangan}` : ""}</div>
                  </div>
                  <div className="text-emerald-400 font-medium whitespace-nowrap">{fmtRp(Number(t.jumlah) || 0)}</div>
                </label>
              ))}
            </div>
          )}
          <div className="text-[11px] text-slate-400 mt-2">{pilih.size} dipilih · total {fmtRp(totalTerpilih)}</div>
        </div>
      )}
      {sama && (
        <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs px-3 py-2 rounded-lg mb-3">
          <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
          <div>Kedua rekening milik entitas yang sama. Untuk perpindahan di dalam satu perusahaan pakai menu Transaksi (tab Transaksi atau Transfer Antar Kas).</div>
        </div>
      )}
      {arahDilarang && (
        <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-3 py-2 rounded-lg mb-3">
          <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
          <div>
            {role === "owner"
              ? "Akun Anda hanya boleh mencatat transfer dari Holding ke perusahaan."
              : role === "superadmin"
                ? "Akun Anda hanya boleh mencatat transfer dari perusahaan ke Holding."
                : "Akun ini tidak boleh mencatat transfer dengan arah tersebut."}
          </div>
        </div>
      )}
      <Field label="Jumlah (Rp)">
        {pilih.size ? (
          <div className={`${inputClass} text-slate-100`}>{fmtRp(totalTerpilih)} <span className="text-[11px] text-slate-500">(total dari {pilih.size} pemasukan yang dicentang)</span></div>
        ) : (
          <InputRupiah value={jumlah} onChange={setJumlah} />
        )}
      </Field>
      {saldoKurang && (
        <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-3 py-2 rounded-lg mb-3">
          <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
          <div>Saldo {k.labelRek(sumber)} hanya {fmtRp(saldoSumber ?? 0)}, kurang dari {fmtRp(jumlahNum)}.</div>
        </div>
      )}
      <Field label="Keterangan (opsional)">
        <input className={inputClass} value={keterangan} onChange={(e) => setKeterangan(e.target.value)} />
      </Field>
      <Field label="Bukti Transfer (wajib — foto atau PDF, boleh lebih dari satu)">
        <input type="file" accept={BUKTI_ACCEPT} multiple onChange={(e) => { const berkas = Array.from(e.target.files || []); setFotoList((l) => [...l, ...berkas]); e.target.value = ""; }} className={fileCls} />
        {fotoList.length === 0 && <div className="text-[11px] text-slate-500 mt-1">Wajib dilampirkan sebelum bisa disimpan. Foto (JPG/PNG) atau PDF (maks 10 MB per file).</div>}
        {fotoList.map((f, i) => (
          <div key={`${f.name}-${i}`} className="relative mt-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2">
            {fileAdalahPdf(f) ? (
              <a href={pratinjau[i]} target="_blank" rel="noreferrer" title="Buka PDF" className="block text-center text-xs text-emerald-400 hover:text-emerald-300 py-4">
                📄 PDF — klik untuk membuka
              </a>
            ) : (
              <a href={pratinjau[i]} target="_blank" rel="noreferrer" title="Buka ukuran penuh">
                <img src={pratinjau[i]} alt={`Pratinjau bukti transfer ${i + 1}`} className="mx-auto max-h-40 w-auto max-w-full rounded-md object-contain" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setFotoList((l) => l.filter((_, k2) => k2 !== i))}
              aria-label="Hapus file"
              className="absolute right-3 top-3 rounded-full bg-slate-900/80 p-1 text-slate-200 hover:bg-red-500/80"
            >
              <X size={14} />
            </button>
            <div className="mt-1 truncate text-center text-[11px] text-slate-500">{f.name}</div>
          </div>
        ))}
      </Field>
      <button
        disabled={!valid || saving}
        onClick={simpan}
        className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        {saving ? "Menyimpan…" : "Simpan"}
      </button>
    </ModalShell>
  );
}

// =========================================================
// KONSOLIDASI (hanya baca)
// =========================================================
export function Konsolidasi({ keuanganTransaksi = [], master = {} }) {
  const k = useDataKas(master, keuanganTransaksi);
  const [dari, setDari] = useState(awalBulanIni());
  const [sampai, setSampai] = useState(hariIniLokal());
  const { data: semua, status: statusLama } = useKeuanganRentang(keuanganTransaksi, "");

  const ents = k.entitasList;

  const data = useMemo(() => {
    const periode = semua.filter((t) => (!dari || t.tanggal >= dari) && (!sampai || t.tanggal <= sampai));
    const perEnt = {};
    ents.forEach((e) => {
      perEnt[e.kode] = { kas: { [KAS_BANK]: 0, [KAS_KECIL]: 0 }, masuk: 0, keluar: 0, prive: 0, antarMasuk: 0, antarKeluar: 0, dividenMasuk: 0, modal: 0, dividen: 0, pinjaman: 0, biaya: 0, tanpa: 0 };
    });
    k.rekeningList.forEach((r) => {
      const e = perEnt[k.entDari(r.kode)];
      if (e) e.kas[k.kasDari(r.kode)] += k.saldoMap.get(r.kode) || 0;
    });
    periode.forEach((t) => {
      const j = nilai(t);
      if (bukanLabaRugi(t)) {
        // Prive/dividen ke pemilik: uang keluar dari grup, tapi bukan beban. Pinjaman ke pemilik
        // dan pelunasannya tidak masuk laba rugi maupun baris ini (lihat menu Penarikan Pemilik).
        if (t.tipe === "keluar" && t.penanda === "prive_dividen") {
          const e = perEnt[k.entDari(t.rekening)];
          if (e) e.prive += j;
        }
        return;
      }
      if (t.tipe === "masuk") {
        const e = perEnt[k.entDari(t.rekening)];
        if (e) e.masuk += j;
      } else if (t.tipe === "keluar") {
        const e = perEnt[k.entDari(t.rekening)];
        if (e) e.keluar += j;
      } else {
        const x = lintasEntitas(t, k);
        if (!x) return;
        const kunci =
          t.penanda === "modal" ? "modal"
          : t.penanda === "dividen" || t.penanda === "setoran_penghasilan" ? "dividen"
          : t.penanda === "biaya_antar" ? "biaya"
          : t.penanda === "pinjaman" || t.penanda === "pelunasan_pinjaman" ? "pinjaman"
          : "tanpa";
        if (perEnt[x.tujuan]) perEnt[x.tujuan][kunci] += j; // diterima
        if (perEnt[x.asal]) perEnt[x.asal][kunci] -= j; // diberikan
        // Dividen & biaya antar perusahaan ikut laba rugi tiap entitas (dieliminasi di kolom Konsolidasi).
        if ((t.penanda === "dividen" || t.penanda === "setoran_penghasilan") && perEnt[x.tujuan]) perEnt[x.tujuan].dividenMasuk += j;
        if (t.penanda === "biaya_antar") {
          if (perEnt[x.tujuan]) {
            perEnt[x.tujuan].masuk += j;
            perEnt[x.tujuan].antarMasuk += j;
          }
          if (perEnt[x.asal]) {
            perEnt[x.asal].keluar += j;
            perEnt[x.asal].antarKeluar += j;
          }
        }
      }
    });
    return { perEnt, posisi: posisiPinjaman(semua, k), periode };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semua, dari, sampai, master.rekening, master.rekening_entitas, master.entitas, master.kas_grup, keuanganTransaksi]);

  if (ents.length < 2) return <PesanSetup />;

  const jumlahSemua = (fn) => ents.reduce((a, e) => a + fn(data.perEnt[e.kode], e.kode), 0);
  const totalKas = (p) => p.kas[KAS_BANK] + p.kas[KAS_KECIL];

  const baris = [
    { judul: "Saldo kas saat ini" },
    ...URUTAN_KAS.map((kk) => ({ label: LABEL_KAS[kk], ambil: (p) => p.kas[kk], indent: true })),
    { label: "Total kas", ambil: totalKas, tebal: true },
    { judul: "Operasional (periode terpilih)" },
    { label: "Pemasukan", ambil: (p) => p.masuk, gabung: () => jumlahSemua((p) => p.masuk - p.antarMasuk), warna: "text-emerald-400" },
    { label: "Pengeluaran", ambil: (p) => p.keluar, gabung: () => jumlahSemua((p) => p.keluar - p.antarKeluar), warna: "text-red-400" },
    { label: "Laba operasional", ambil: (p) => p.masuk - p.keluar, tebal: true },
    { label: "Pendapatan setoran dari cabang (dieliminasi di Konsolidasi)", ambil: (p) => p.dividenMasuk, gabung: () => 0, indent: true },
    { label: "Laba (rugi) entitas", ambil: (p) => p.masuk - p.keluar + p.dividenMasuk, gabung: () => jumlahSemua((p) => p.masuk - p.keluar), tebal: true },
    { label: "Prive / dividen ke pemilik (tidak mengurangi laba)", ambil: (p) => p.prive, indent: true },
    { judul: "Dana antar entitas (periode; + diterima, − diberikan)" },
    { label: "Pemberian modal", ambil: (p) => p.modal, indent: true },
    { label: "Setoran pemasukan", ambil: (p) => p.dividen, indent: true },
    { label: "Pinjaman & pembayaran pinjaman", ambil: (p) => p.pinjaman, indent: true },
    { label: "Biaya antar perusahaan", ambil: (p) => p.biaya, indent: true },
    { label: "Belum ditandai", ambil: (p) => p.tanpa, indent: true },
    { judul: "Posisi pinjaman antar entitas (dari awal)" },
    { label: "Piutang (+) / Utang (−)", ambil: (_p, kode) => data.posisi[kode] || 0, indent: true },
  ];

  const sel = (v, warna) => (
    <span className={v < 0 ? "text-red-400" : warna || ""}>{fmtRp(v)}</span>
  );

  return (
    <div>
      {statusLama && <div className="mb-3 px-3 py-2 rounded-lg text-xs text-amber-400 bg-amber-500/5 border border-amber-500/20">{statusLama}</div>}
      <PageHeader
        title="Konsolidasi"
        description="Gabungan seluruh entitas — hanya untuk dilihat. Perpindahan uang antar entitas (modal, dividen, pinjaman) saling menghapus di kolom Konsolidasi, jadi tidak dihitung ganda."
        sticky
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <InputTanggal className={`${inputClass} w-auto`} value={dari} onChange={setDari} />
        <span className="text-slate-500 text-xs">s/d</span>
        <InputTanggal className={`${inputClass} w-auto`} value={sampai} onChange={setSampai} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <StatCard label="Total kas gabungan" value={fmtRp(jumlahSemua((p) => totalKas(p)))} accent="text-slate-100" icon={Landmark} iconColor="text-slate-400" />
        <StatCard label="Pemasukan gabungan" value={fmtRp(jumlahSemua((p) => p.masuk - p.antarMasuk))} accent="text-emerald-400" icon={TrendingUp} iconColor="text-emerald-500" />
        <StatCard label="Laba (rugi) gabungan" value={fmtRp(jumlahSemua((p) => p.masuk - p.keluar))} accent="text-slate-100" icon={TrendingDown} iconColor="text-slate-400" />
      </div>

      <div className="rounded-xl border border-slate-800 overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead>
            <tr className="text-left text-[11px] text-slate-500 border-b border-slate-800">
              <th className="px-4 py-2.5 font-medium"></th>
              {ents.map((e) => (
                <th key={e.kode} className="px-2 py-2.5 font-medium text-right">{e.label}</th>
              ))}
              <th className="px-4 py-2.5 font-medium text-right text-amber-400">Konsolidasi</th>
            </tr>
          </thead>
          <tbody>
            {baris.map((b, i) =>
              b.judul ? (
                <tr key={i} className="bg-slate-900/60">
                  <td colSpan={ents.length + 2} className="px-4 py-1.5 text-[11px] uppercase tracking-wide text-slate-500">{b.judul}</td>
                </tr>
              ) : (
                <tr key={i} className="border-b border-slate-800/60 last:border-0">
                  <td className={`px-4 py-2 ${b.indent ? "pl-8 text-slate-400" : "text-slate-200"} ${b.tebal ? "font-semibold" : ""}`}>{b.label}</td>
                  {ents.map((e) => (
                    <td key={e.kode} className={`px-2 py-2 text-right whitespace-nowrap ${b.tebal ? "font-semibold" : ""}`}>
                      {sel(b.ambil(data.perEnt[e.kode], e.kode), b.warna)}
                    </td>
                  ))}
                  <td className={`px-4 py-2 text-right whitespace-nowrap ${b.tebal ? "font-semibold" : ""}`}>
                    {sel(b.gabung ? b.gabung() : jumlahSemua((p, kode) => b.ambil(p, kode)), b.warna)}
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-slate-500 mt-2">
        Saldo kas dihitung dari akun yang dipetakan ke tiap entitas (Keuangan &gt; Kas &gt; Akun Kas). Laba di sini = pemasukan − pengeluaran tercatat di Keuangan, belum termasuk penyusutan atau penyesuaian lain. Di kolom Konsolidasi, dividen dan biaya antar perusahaan dibuang (sudah terhitung di perusahaan asalnya), jadi pemasukan dan pengeluaran gabungan tidak membengkak.
      </div>
    </div>
  );
}
// =========================================================
// KELOLA PERUSAHAAN (Perusahaan Grup > Kelola Perusahaan) — khusus Super Appa.
// Menambah perusahaan (entitas) baru dan rekening miliknya. Entitas = baris
// master_data tipe "entitas"; rekening milik entitas = master_data tipe "rekening"
// + pemetaan tipe "rekening_entitas" (kode rekening -> kode entitas).
// Transaksi tidak punya kolom entitas: milik entitas mana ditentukan dari rekeningnya.
// =========================================================
// Urutan toko di halaman pilih toko web (selmastore.vercel.app/toko): satu daftar untuk semua PT, bukan per perusahaan.
// Disimpan sebagai master_data tipe entitas_set, kode "<ENTITAS>:urutan_toko", isinya nomor urut (1, 2, 3, ...).
function UrutanTokoWeb({ master, reload, showToast }) {
  const entitas = master.entitas || [];
  const tersimpan = useMemo(() => {
    const no = (kode) => {
      const v = parseInt(pengaturanEntitas(master, kode).urutan_toko, 10);
      return Number.isFinite(v) ? v : Infinity;
    };
    return [...entitas]
      .sort((a, b) => (no(a.kode) === no(b.kode) ? String(a.kode).localeCompare(String(b.kode)) : no(a.kode) < no(b.kode) ? -1 : 1))
      .map((e) => e.kode);
  }, [master.entitas, master.entitas_set]); // eslint-disable-line react-hooks/exhaustive-deps
  const kunci = tersimpan.join("|");
  const [urut, setUrut] = useState(tersimpan);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setUrut(tersimpan); }, [kunci]); // eslint-disable-line react-hooks/exhaustive-deps
  const namaDari = (kode) => entitas.find((e) => e.kode === kode)?.label || kode;
  const geser = (i, arah) => {
    const j = i + arah;
    if (j < 0 || j >= urut.length) return;
    const n = [...urut];
    [n[i], n[j]] = [n[j], n[i]];
    setUrut(n);
  };
  const simpan = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const baris = master.entitas_set || [];
      for (let i = 0; i < urut.length; i++) {
        const kodeBaris = `${urut[i]}:urutan_toko`;
        const isi = String(i + 1);
        const ada = baris.find((m) => m.kode === kodeBaris);
        if (ada && ada.label !== isi) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: isi }) });
        else if (!ada) await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "entitas_set", kode: kodeBaris, label: isi }) });
      }
      showToast?.("Urutan toko web disimpan.");
      await reload?.();
    } catch (err) {
      showToast?.(err.message || "Gagal menyimpan urutan toko web", "err");
    } finally {
      setSaving(false);
    }
  };
  if (entitas.length < 2) return null;
  return (
    <div className="rounded-xl border border-slate-800 p-3 bg-slate-900/50 mb-4">
      <div className="text-xs text-slate-300 mb-2">Urutan toko web (halaman pilih toko)</div>
      <div className="space-y-1.5 mb-3">
        {urut.map((kode, i) => (
          <div key={kode} className="flex items-center gap-2 rounded-lg border border-slate-800 px-2 py-1.5">
            <span className="w-6 text-center text-sm font-semibold text-amber-400">{i + 1}</span>
            <span className="flex-1 text-sm">{namaDari(kode)} <span className="text-[11px] text-slate-400">({kode})</span></span>
            <button type="button" onClick={() => geser(i, -1)} disabled={i === 0} aria-label={`Naikkan ${namaDari(kode)}`} className="p-1 rounded hover:bg-slate-800 disabled:opacity-30"><ChevronUp size={16} /></button>
            <button type="button" onClick={() => geser(i, 1)} disabled={i === urut.length - 1} aria-label={`Turunkan ${namaDari(kode)}`} className="p-1 rounded hover:bg-slate-800 disabled:opacity-30"><ChevronDown size={16} /></button>
          </div>
        ))}
      </div>
      <button onClick={simpan} disabled={saving} className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg">
        {saving ? "Menyimpan…" : "Simpan urutan"}
      </button>
    </div>
  );
}

export function KelolaPerusahaan({ master = {}, reload, showToast }) {
  const entitas = master.entitas || [];
  const petaEnt = useMemo(() => {
    const p = {};
    (master.rekening_entitas || []).forEach((m) => {
      p[m.kode] = m.label;
    });
    return p;
  }, [master.rekening_entitas]);
  const rekeningDari = (kodeEnt) => (master.rekening || []).filter((r) => (petaEnt[r.kode] || "OPS") === kodeEnt);

  const [kode, setKode] = useState("");
  const [nama, setNama] = useState("");
  const [saving, setSaving] = useState(false);
  const kodeBersih = kode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "");
  const kodeAda = entitas.some((e) => e.kode === kodeBersih);

  const tambahEntitas = async () => {
    if (!kodeBersih || !nama.trim() || kodeAda || saving) return;
    setSaving(true);
    try {
      await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "entitas", kode: kodeBersih, label: nama.trim() }) });
      showToast?.(`Perusahaan ${nama.trim()} ditambahkan`);
      setKode("");
      setNama("");
      await reload?.();
    } catch (e) {
      showToast?.(e.message || "Gagal menambah perusahaan", "err");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Kelola Perusahaan"
        description="Tambah perusahaan baru ke grup, lalu buat rekening kas/bank miliknya. Setelah itu transaksi, kas, dan laporannya muncul di Keuangan Perusahaan dan Konsolidasi."
        sticky
      />
      <UrutanTokoWeb master={master} reload={reload} showToast={showToast} />
      <div className="rounded-xl border border-slate-800 p-3 bg-slate-900/50 mb-4">
        <div className="text-xs text-slate-300 mb-2">Tambah perusahaan</div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Kode (huruf/angka, mis. PTB)">
            <input className={`${inputClass} w-40`} value={kode} onChange={(e) => setKode(e.target.value)} placeholder="PTB" />
          </Field>
          <Field label="Nama perusahaan">
            <input className={`${inputClass} w-64`} value={nama} onChange={(e) => setNama(e.target.value)} placeholder="PT Contoh Baru" />
          </Field>
          <button
            onClick={tambahEntitas}
            disabled={!kodeBersih || !nama.trim() || kodeAda || saving}
            className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg mb-3"
          >
            <Plus size={14} /> {saving ? "Menyimpan…" : "Tambah"}
          </button>
        </div>
        {kodeAda && <div className="text-[11px] text-red-400">Kode {kodeBersih} sudah dipakai.</div>}
      </div>

      {entitas.length === 0 ? (
        <EmptyState label="Belum ada perusahaan terdaftar." />
      ) : (
        <div className="space-y-3">
          {entitas.map((e) => (
            <KartuPerusahaan key={e.kode} e={e} rekening={rekeningDari(e.kode)} master={master} reload={reload} showToast={showToast} />
          ))}
        </div>
      )}
    </div>
  );
}

function KartuPerusahaan({ e, rekening, master, reload, showToast }) {
  const [kode, setKode] = useState("");
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const kodeBersih = kode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "");
  const kodeAda = (master.rekening || []).some((r) => r.kode === kodeBersih);
  const isDefault = e.kode === "OPS";
  const adalahHolding = e.kode === kodeHoldingPasti(master.entitas, master.entitas_set);

  const tambahRekening = async () => {
    if (!kodeBersih || !label.trim() || kodeAda || saving) return;
    setSaving(true);
    try {
      await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "rekening", kode: kodeBersih, label: label.trim() }) });
      // Entitas default (OPS) = tanpa penanda; entitas lain dipetakan lewat rekening_entitas.
      if (!isDefault) {
        await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "rekening_entitas", kode: kodeBersih, label: e.kode }) });
      }
      showToast?.(`Rekening ${label.trim()} ditambahkan ke ${e.label}`);
      setKode("");
      setLabel("");
      await reload?.();
    } catch (err) {
      showToast?.(err.message || "Gagal menambah rekening", "err");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
      <div className="flex items-center gap-2 mb-2">
        <Building2 size={14} className="text-amber-400" />
        <div className="text-sm font-semibold text-slate-100">{e.label}</div>
        <Badge color="slate">{e.kode}</Badge>
      </div>
      {rekening.length === 0 ? (
        <div className="text-[11px] text-slate-500 mb-2">Belum ada rekening. Tambahkan minimal satu supaya bisa mencatat transaksi.</div>
      ) : (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {rekening.map((r) => (
            <span key={r.kode} className="text-[11px] px-2 py-1 rounded-md bg-slate-800 text-slate-300">
              {r.label} <span className="text-slate-500">({r.kode})</span>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${inputClass} w-32`} value={kode} onChange={(x) => setKode(x.target.value)} placeholder="Kode rek." />
        <input className={`${inputClass} w-52`} value={label} onChange={(x) => setLabel(x.target.value)} placeholder="Nama rekening, mis. BCA PTB" />
        <button
          onClick={tambahRekening}
          disabled={!kodeBersih || !label.trim() || kodeAda || saving}
          className="text-xs font-semibold px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200"
        >
          + Rekening
        </button>
        {kodeAda && <span className="text-[11px] text-red-400">Kode rekening sudah dipakai.</span>}
      </div>
      <ProfilPerusahaan e={e} master={master} isDefault={isDefault} reload={reload} showToast={showToast} />
      {!adalahHolding && <FiturPerusahaan e={e} master={master} reload={reload} showToast={showToast} />}
    </div>
  );
}

// Fitur (menu) yang aktif di satu perusahaan. Default semua nyala; yang dimatikan disimpan di
// master_data tipe "entitas_fitur" (lihat fiturMatiEntitas di lib/constants.js) dan hilang dari
// sidebar semua akun perusahaan itu (kecuali Super Appa). Datanya tidak dihapus.
function FiturPerusahaan({ e, master, reload, showToast }) {
  const grup = useMemo(() => fiturTersediaEntitas(e.kode), [e.kode]);
  const semuaKunci = useMemo(() => grup.flatMap((g) => g.fitur.map((f) => f.key)), [grup]);
  const matiAwal = fiturMatiEntitas(master, e.kode).filter((k) => semuaKunci.includes(k));
  const penandaAwal = matiAwal.slice().sort().join("|");
  const [mati, setMati] = useState(() => new Set(matiAwal));
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setMati(new Set(penandaAwal ? penandaAwal.split("|") : []));
  }, [penandaAwal]);

  const berubah = [...mati].sort().join("|") !== penandaAwal;
  const nyala = semuaKunci.length - semuaKunci.filter((k) => mati.has(k)).length;
  const toggle = (key) =>
    setMati((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const simpan = async () => {
    if (saving || !berubah) return;
    setSaving(true);
    try {
      const baris = master.entitas_fitur || [];
      for (const key of semuaKunci) {
        const kodeBaris = `${e.kode}:${key}`;
        const ada = baris.find((m) => m.kode === kodeBaris);
        const harusMati = mati.has(key);
        if (harusMati && !ada) await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "entitas_fitur", kode: kodeBaris, label: "mati" }) });
        else if (harusMati && ada && ada.label !== "mati") await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: "mati" }) });
        else if (!harusMati && ada) await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
      }
      showToast?.(`Fitur ${e.label} disimpan`);
      await reload?.();
    } catch (err) {
      showToast?.(err.message || "Gagal menyimpan fitur", "err");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <div className="text-xs text-slate-300">
          Fitur perusahaan <span className="text-slate-500">({nyala} dari {semuaKunci.length} aktif)</span>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <button type="button" onClick={() => setMati(new Set())} className="text-amber-400 hover:text-amber-300">Nyalakan semua</button>
          <button type="button" onClick={() => setMati(new Set(semuaKunci))} className="text-slate-400 hover:text-slate-200">Matikan semua</button>
        </div>
      </div>
      <div className="text-[11px] text-slate-500 mb-3">
        Fitur yang dimatikan hilang dari menu semua akun {e.label} (Super Appa tetap melihat semuanya). Data tidak dihapus, dan bisa dinyalakan lagi kapan saja.
      </div>
      <div className="space-y-3 mb-3">
        {grup.map((g) => (
          <div key={g.grup}>
            <div className="text-[10px] uppercase tracking-wide text-slate-500 mb-1.5">{g.grup}</div>
            <div className="grid sm:grid-cols-2 gap-x-3 gap-y-1.5">
              {g.fitur.map((f) => (
                <label key={f.key} className="flex items-center gap-2 text-[12px] text-slate-300">
                  <input type="checkbox" checked={!mati.has(f.key)} onChange={() => toggle(f.key)} />
                  {f.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        onClick={simpan}
        disabled={saving || !berubah}
        className="text-xs font-semibold px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950"
      >
        {saving ? "Menyimpan…" : "Simpan fitur"}
      </button>
    </div>
  );
}

// Profil perusahaan: nama di kop nota & laporan, alamat kop, nama store, dan penanda Holding.
// Disimpan di master_data tipe "entitas_set" (lihat pengaturanEntitas di lib/api.js) — perusahaan
// baru cukup diisi di sini, tanpa ubah kode. Kosong = bawaan (OPS: kop Selma; lainnya: nama perusahaan).
// Gaji cabang yang dibayar Pusat dicatat server dengan kategori berupa TEKS yang memuat nama cabang saat itu
// ("Gaji <nama cabang> — Gaji Karyawan", dst.). Teks itu tidak ikut berubah waktu nama perusahaan diganti,
// jadi di sini transaksi gaji milik perusahaan ini disamakan dengan nama terbarunya. Aman dipanggil berulang:
// yang sudah sesuai tidak diubah. Hasil: jumlah nama kategori lama yang diperbarui.
async function selaraskanNamaGajiCabang(kodeEnt, namaBaru) {
  const k = encodeURIComponent(kodeEnt);
  const baris = await sbAll(`keuangan_transaksi?select=kategori&untuk_gaji->>entitas=eq.${k}&kategori=like.${encodeURIComponent("Gaji*")}`);
  const lama = [...new Set((baris || []).map((r) => String(r.kategori || "")).filter((x) => /^Gaji .+ — /.test(x)))];
  const awalanGaji = (kat) => (/^Gaji Host Live /.test(kat) ? "Gaji Host Live " : "Gaji "); // kategori host live tetap terpisah
  let diubah = 0;
  for (const kat of lama) {
    const baru = `${awalanGaji(kat)}${namaBaru} — ${kat.slice(kat.lastIndexOf(" — ") + 3)}`;
    if (baru === kat) continue;
    await sb(`keuangan_transaksi?kategori=eq.${encodeURIComponent(kat)}&untuk_gaji->>entitas=eq.${k}`, {
      method: "PATCH",
      body: JSON.stringify({ kategori: baru }),
    });
    diubah++;
  }
  return diubah;
}

function ProfilPerusahaan({ e, master, isDefault, reload, showToast }) {
  const awal = pengaturanEntitas(master, e.kode);
  const [namaPT, setNamaPT] = useState(e.label || "");
  const [namaUsaha, setNamaUsaha] = useState(awal.nama_usaha || "");
  const [alamat, setAlamat] = useState((awal.alamat || "").split("|").join("\n"));
  const [namaStore, setNamaStore] = useState(awal.nama_store || "");
  const [telepon, setTelepon] = useState(awal.telepon || "");
  const [holding, setHolding] = useState(awal.jenis === "holding");
  const [logoUrl, setLogoUrl] = useState(awal.logo_url || "");
  const [mengunggahLogo, setMengunggahLogo] = useState(false);
  const [saving, setSaving] = useState(false);

  // Logo langsung diunggah ke Storage begitu dipilih; tersimpan ke profil saat menekan "Simpan profil".
  const pilihLogo = async (file) => {
    if (!file) return;
    setMengunggahLogo(true);
    try {
      const png = await kompresLogo(file);
      const url = await sbUploadFoto(png, `logo/${String(e.kode).toLowerCase().replace(/[^a-z0-9_-]/g, "-")}-${Date.now()}.png`);
      setLogoUrl(url);
      showToast?.("Logo terunggah — tekan Simpan profil untuk menyimpan");
    } catch (err) {
      showToast?.(err.message || "Gagal mengunggah logo", "err");
    } finally {
      setMengunggahLogo(false);
    }
  };

  const simpan = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const baris = master.entitas_set || [];
      const tulis = async (kodeEnt, kunci, isi) => {
        const kodeBaris = `${kodeEnt}:${kunci}`;
        const ada = baris.find((m) => m.kode === kodeBaris);
        if (ada && isi) await sb(`master_data?id=eq.${ada.id}`, { method: "PATCH", body: JSON.stringify({ label: isi }) });
        else if (ada && !isi) await sb(`master_data?id=eq.${ada.id}`, { method: "DELETE" });
        else if (!ada && isi) await sb("master_data", { method: "POST", body: JSON.stringify({ tipe: "entitas_set", kode: kodeBaris, label: isi }) });
      };
      // Nama perusahaan (label entitas) boleh diganti; kodenya tidak, karena dipakai di semua data.
      if (namaPT.trim() && namaPT.trim() !== e.label && e.id) {
        await sb(`master_data?id=eq.${e.id}`, { method: "PATCH", body: JSON.stringify({ label: namaPT.trim() }) });
      }
      // Samakan nama cabang di kategori gaji lama yang dibayar Pusat (teks tersimpan di transaksi). Dijalankan
      // tiap simpan profil: kalau nama sudah pernah diganti sebelumnya, menekan Simpan lagi memperbaikinya.
      let gajiDiselaraskan = 0;
      try {
        gajiDiselaraskan = await selaraskanNamaGajiCabang(e.kode, namaPT.trim() || e.label);
      } catch {
        showToast?.("Profil tersimpan, tetapi nama di kategori gaji lama belum bisa disamakan. Coba simpan lagi.", "err");
      }
      await tulis(e.kode, "nama_usaha", namaUsaha.trim());
      await tulis(e.kode, "alamat", alamat.split("\n").map((x) => x.trim()).filter(Boolean).join("|"));
      await tulis(e.kode, "nama_store", namaStore.trim());
      await tulis(e.kode, "telepon", telepon.trim());
      await tulis(e.kode, "logo_url", logoUrl.trim());
      await tulis(e.kode, "jenis", holding ? "holding" : "");
      // Hanya satu perusahaan yang boleh bertanda Holding.
      if (holding) {
        for (const m of baris) {
          if (m.label === "holding" && String(m.kode).endsWith(":jenis") && m.kode !== `${e.kode}:jenis`) {
            await sb(`master_data?id=eq.${m.id}`, { method: "DELETE" });
          }
        }
      }
      showToast?.(gajiDiselaraskan > 0 ? `Profil ${e.label} disimpan. ${gajiDiselaraskan} nama kategori gaji lama ikut disamakan.` : `Profil ${e.label} disimpan`);
      await reload?.();
    } catch (err) {
      showToast?.(err.message || "Gagal menyimpan profil", "err");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-slate-800">
      <div className="text-xs text-slate-300 mb-2">Profil perusahaan</div>
      <Field label={`Nama perusahaan (kode ${e.kode} tidak bisa diubah)`}>
        <input className={inputClass} value={namaPT} onChange={(x) => setNamaPT(x.target.value)} />
      </Field>
      <div className="grid sm:grid-cols-2 gap-x-3">
        <Field label="Nama usaha (kop nota & laporan)">
          <input className={inputClass} value={namaUsaha} onChange={(x) => setNamaUsaha(x.target.value)} placeholder={isDefault ? "SELMA ACC BANDUNG" : e.label} />
        </Field>
        <Field label="Nama store (judul grup penjualan)">
          <input className={inputClass} value={namaStore} onChange={(x) => setNamaStore(x.target.value)} placeholder={isDefault ? "Store Selma" : `Store ${e.label}`} />
        </Field>
      </div>
      <Field label="Alamat kop nota (satu baris per baris)">
        <textarea className={inputClass} rows={3} value={alamat} onChange={(x) => setAlamat(x.target.value)} placeholder={isDefault ? "Kosong = alamat bawaan Selma" : "Jl. ...\nKota ..."} />
      </Field>
      <Field label="Nomor telepon (dicetak di surat jalan & label transfer)">
        <input className={inputClass} value={telepon} onChange={(x) => setTelepon(x.target.value)} placeholder="mis. 0812-3456-7890" inputMode="tel" />
      </Field>
      <Field label="Logo (tampil di kop surat jalan, surat retur & PDF lain)">
        <div className="flex items-center gap-3">
          <div className="w-16 h-16 rounded-lg border border-slate-800 bg-white flex items-center justify-center overflow-hidden flex-shrink-0">
            {logoUrl ? (
              <img src={logoUrl} alt="Logo" className="max-w-full max-h-full object-contain" />
            ) : (
              <span className="text-[10px] text-slate-400 text-center px-1">{isDefault ? "Logo bawaan Selma" : "Belum ada"}</span>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs px-3 py-1.5 rounded-lg border border-slate-700 hover:border-amber-500/50 text-slate-300 cursor-pointer w-fit">
              {mengunggahLogo ? "Mengunggah…" : logoUrl ? "Ganti logo" : "Pilih logo"}
              <input type="file" accept="image/*" className="hidden" disabled={mengunggahLogo} onChange={(x) => { pilihLogo(x.target.files?.[0]); x.target.value = ""; }} />
            </label>
            {logoUrl && (
              <button type="button" onClick={() => setLogoUrl("")} className="text-[11px] text-slate-500 hover:text-red-400 w-fit">
                Hapus logo
              </button>
            )}
          </div>
        </div>
      </Field>
      {!isDefault && (
        <label className="flex items-center gap-2 text-[11px] text-slate-300 mb-3">
          <input type="checkbox" checked={holding} onChange={(x) => setHolding(x.target.checked)} />
          Perusahaan ini adalah Holding
        </label>
      )}
      <button
        onClick={simpan}
        disabled={saving}
        className="text-xs font-semibold px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950"
      >
        {saving ? "Menyimpan…" : "Simpan profil"}
      </button>
    </div>
  );
}
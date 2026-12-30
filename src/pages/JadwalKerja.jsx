import { useState, useEffect, useMemo } from "react";
import { ChevronLeft, ChevronRight, Save, Loader2, Wand2, Copy, Image as ImageIcon } from "lucide-react";
import { namaUsahaEntitas, alamatEntitas, teleponEntitas } from "../lib/api";
import { bisa } from "../lib/constants";
import { EmptyState, Badge, chipClass, inputClass, formatTanggalID } from "../components/ui";
import {
  listKaryawan,
  getAbsensiSettings,
  daftarShift,
  seninMingguDari,
  tanggalSeminggu,
  geserTanggal,
  NAMA_HARI,
} from "../lib/absensi";
import { listDivisi } from "../lib/divisi";
import { LIBUR, LIBUR_PER_MINGGU, SHIFT_STANDAR, SHIFT_JADWAL_SAJA, isCadangan, listJadwal, simpanJadwal, pasangShiftStandar } from "../lib/jadwal";
import { isiJadwalOtomatis } from "../lib/jadwalOtomatis";

const hariIni = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const kunci = (id, tgl) => `${id}|${tgl}`;
const OPSI_CLASS = "bg-md-container-high text-md-on-surface";

// Warna per shift: 3 shift standar punya warna tetap, shift lain teal.
function warnaShift(nama) {
  if (nama === LIBUR) return "red";
  const i = [...SHIFT_STANDAR, ...SHIFT_JADWAL_SAJA].findIndex((s) => s.nama.toLowerCase() === String(nama || "").toLowerCase());
  return ["amber", "sky", "violet"][i] || (nama ? "teal" : "slate");
}

export default function JadwalKerja({ showToast, role, master, ent }) {
  const boleh = bisa(role, "absensi.atur_jadwal");
  const [karyawan, setKaryawan] = useState(null);
  const [shiftList, setShiftList] = useState([]);
  const [acuan, setAcuan] = useState(hariIni());
  const [dasar, setDasar] = useState({}); // dari database: kunci -> nilai
  const [draft, setDraft] = useState({}); // isian yang sedang diedit: kunci -> nilai
  const [filterDivisi, setFilterDivisi] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errMuat, setErrMuat] = useState("");
  const [divisiList, setDivisiList] = useState([]); // struktur divisi (urutan, bagian, kepala)

  const senin = seninMingguDari(acuan);
  const tanggal = useMemo(() => tanggalSeminggu(senin), [senin]);

  const adaPerubahan = useMemo(() => {
    const semua = new Set([...Object.keys(dasar), ...Object.keys(draft)]);
    for (const k of semua) if ((dasar[k] || "") !== (draft[k] || "")) return true;
    return false;
  }, [dasar, draft]);

  const muatSettings = async () => {
    const s = await getAbsensiSettings();
    setShiftList(daftarShift(s));
  };

  const muat = async () => {
    setLoading(true);
    setErrMuat("");
    try {
      listDivisi().then(setDivisiList).catch(() => setDivisiList([]));
      const [kar, jad] = await Promise.all([listKaryawan(true), listJadwal(tanggal[0], tanggal[6]), muatSettings()]);
      setKaryawan(kar);
      const m = {};
      jad.forEach((r) => { m[kunci(r.karyawan_id, String(r.tanggal).slice(0, 10))] = r.libur ? LIBUR : r.shift || ""; });
      setDasar(m);
      setDraft(m);
    } catch (e) {
      const pesan = /jadwal_kerja|relation|42P01|PGRST20/i.test(String(e?.message || ""))
        ? "Tabel jadwal_kerja belum ada. Jalankan karyawan_jadwal_kerja.sql di Supabase SQL Editor dulu."
        : e.message || "Gagal memuat jadwal";
      setErrMuat(pesan);
      showToast?.(pesan, "err");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { muat(); /* eslint-disable-next-line */ }, [senin]);

  const pindahMinggu = (hari) => {
    if (adaPerubahan && !confirm("Ada perubahan jadwal yang belum disimpan. Pindah minggu dan buang perubahan?")) return;
    setAcuan(geserTanggal(senin, hari));
  };

  // Karyawan yang "Ikut jadwal kerja"-nya dimatikan (Data Karyawan > Data Diri) tidak ditampilkan di jadwal.
  const aktif = useMemo(() => (karyawan || []).filter((k) => k.aktif && k.ikut_jadwal !== false), [karyawan]);
  const tanpaJadwal = useMemo(() => (karyawan || []).filter((k) => k.aktif && k.ikut_jadwal === false).length, [karyawan]);
  const divisiAda = useMemo(
    () => Array.from(new Set(aktif.map((k) => String(k.divisi || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "id")),
    [aktif]
  );
  const baris = useMemo(
    () =>
      aktif
        .filter((k) => !filterDivisi || (filterDivisi === "__tanpa" ? !String(k.divisi || "").trim() : String(k.divisi || "").trim() === filterDivisi))
        .sort((a, b) => {
          // urutan divisi sesuai Struktur Divisi; di dalam divisi: per bagian, kepala di dalam bagiannya, lalu nama.
          const dv = (k) => divisiList.find((d) => d.nama === String(k.divisi || "").trim());
          const urut = (k) => (String(k.divisi || "").trim() ? dv(k)?.urutan ?? 998 : 999);
          const da = String(a.divisi || "").trim();
          const db = String(b.divisi || "").trim();
          if (urut(a) !== urut(b)) return urut(a) - urut(b);
          if (da !== db) return da.localeCompare(db, "id");
          // per bagian dulu (urutan bagian sesuai Struktur Divisi), baru kepala di dalam bagiannya, lalu nama.
          const bi = (k) => { const i = (dv(k)?.bagian || []).indexOf(String(k.bagian || "").trim()); return i < 0 ? 999 : i; };
          if (bi(a) !== bi(b)) return bi(a) - bi(b);
          const na = String(a.bagian || "").trim();
          const nb = String(b.bagian || "").trim();
          if (na !== nb) return na.localeCompare(nb, "id"); // bagian yang sama tetap berkumpul
          const kepA = dv(a)?.kepala_karyawan_id === a.id ? 0 : 1;
          const kepB = dv(b)?.kepala_karyawan_id === b.id ? 0 : 1;
          return kepA - kepB || a.nama.localeCompare(b.nama, "id");
        }),
    [aktif, filterDivisi, divisiList]
  );

  const namaShift = shiftList.map((s) => s.nama);
  const shiftKurang = SHIFT_STANDAR.filter((s) => !namaShift.some((n) => n.toLowerCase() === s.nama.toLowerCase()));
  const shiftStandarLengkap = shiftKurang.length === 0;
  const labelShift = (n) => (isCadangan(n) ? `${n}` : n);
  // Opsi di jadwal = shift rutin dari Daftar Shift + shift khusus jadwal (Full Day, tidak ada di absen).
  const jadwalSaja = SHIFT_JADWAL_SAJA.filter((s) => !namaShift.some((n) => n.toLowerCase() === s.nama.toLowerCase()));
  const opsiShift = [...namaShift, ...jadwalSaja.map((s) => s.nama)];
  const infoJam = (nama) => [...shiftList, ...jadwalSaja].find((s) => s.nama === nama);

  const isi = (id, tgl, nilai) => setDraft((d) => ({ ...d, [kunci(id, tgl)]: nilai }));
  const jumlahLibur = (id) => tanggal.filter((t) => draft[kunci(id, t)] === LIBUR).length;
  const adaIsi = (id) => tanggal.some((t) => draft[kunci(id, t)]);

  const pasangStandar = async () => {
    try {
      const berubah = await pasangShiftStandar();
      await muatSettings();
      showToast?.(berubah ? "Shift yang kurang sudah ditambahkan ke Daftar Shift." : "Shift standar sudah lengkap.");
    } catch (e) {
      showToast?.(e.message || "Gagal menambah shift", "err");
    }
  };

  // Salin jadwal minggu lalu ke sel yang masih kosong (per hari yang sama).
  const salinMingguLalu = async () => {
    try {
      const lalu = tanggalSeminggu(geserTanggal(senin, -7));
      const jad = await listJadwal(lalu[0], lalu[6]);
      const m = {};
      jad.forEach((r) => { m[kunci(r.karyawan_id, String(r.tanggal).slice(0, 10))] = r.libur ? LIBUR : r.shift || ""; });
      let n = 0;
      const baru = { ...draft };
      baris.forEach((k) => {
        tanggal.forEach((t, i) => {
          const sumber = m[kunci(k.id, lalu[i])];
          if (sumber && !baru[kunci(k.id, t)]) { baru[kunci(k.id, t)] = sumber; n++; }
        });
      });
      setDraft(baru);
      showToast?.(n ? `${n} sel disalin dari minggu lalu. Periksa lalu tekan Simpan.` : "Tidak ada jadwal minggu lalu yang bisa disalin.", n ? undefined : "err");
    } catch (e) {
      showToast?.(e.message || "Gagal menyalin jadwal", "err");
    }
  };

  // Isi otomatis (hanya sel kosong). Aturannya ada di lib/jadwalOtomatis.js.
  const isiOtomatis = async () => {
    const reguler = namaShift.filter((n) => !isCadangan(n));
    if (!reguler.length) return;
    const fullDay = opsiShift.find((n) => isCadangan(n)) || SHIFT_JADWAL_SAJA[0].nama;
    // Hari libur minggu lalu per karyawan (0 = Senin), supaya libur minggu ini maju satu hari.
    const liburLalu = {};
    try {
      const lalu = tanggalSeminggu(geserTanggal(senin, -7));
      (await listJadwal(lalu[0], lalu[6])).forEach((r) => {
        if (r.libur) liburLalu[r.karyawan_id] = lalu.indexOf(String(r.tanggal).slice(0, 10));
      });
    } catch (e) {
      showToast?.(e.message || "Gagal membaca jadwal minggu lalu", "err");
      return;
    }
    const { baru, terisi, catatan } = isiJadwalOtomatis({ baris, tanggal, draft, reguler, fullDay, LIBUR, liburLalu });
    setDraft(baru);
    if (catatan.length) showToast?.(`Perlu dicek: ${catatan.slice(0, 3).join("; ")}${catatan.length > 3 ? `; +${catatan.length - 3} lagi` : ""}`, "err");
    else showToast?.(terisi ? "Sel kosong sudah diisi otomatis. Periksa lalu tekan Simpan." : "Tidak ada sel kosong untuk diisi.", terisi ? undefined : "err");
  };

  const simpan = async () => {
    if (saving) return;
    // Aturan: libur tepat 1 hari per minggu (hanya dicek untuk karyawan yang minggunya sudah diisi).
    const langgar = aktif.filter((k) => adaIsi(k.id) && jumlahLibur(k.id) !== LIBUR_PER_MINGGU);
    if (langgar.length) {
      const daftar = langgar.slice(0, 6).map((k) => `${k.nama} (${jumlahLibur(k.id)} hari libur)`).join(", ");
      if (!confirm(`Aturan: libur ${LIBUR_PER_MINGGU} hari dalam seminggu. Yang belum sesuai: ${daftar}${langgar.length > 6 ? ", …" : ""}.\n\nTetap simpan?`)) return;
    }
    const ubah = [];
    const hapus = [];
    const semua = new Set([...Object.keys(dasar), ...Object.keys(draft)]);
    semua.forEach((k) => {
      const a = dasar[k] || "";
      const b = draft[k] || "";
      if (a === b) return;
      const [karyawan_id, tgl] = k.split("|");
      if (b) ubah.push({ karyawan_id, tanggal: tgl, nilai: b });
      else hapus.push({ karyawan_id, tanggal: tgl });
    });
    setSaving(true);
    try {
      await simpanJadwal({ ubah, hapus });
      showToast?.(`Jadwal minggu ${formatTanggalID(tanggal[0])} disimpan.`);
      await muat();
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan jadwal", "err");
    } finally {
      setSaving(false);
    }
  };

  // Cetak jadwal sebagai gambar PNG (isi = tampilan sekarang, termasuk filter divisi).
  const cetakPng = async () => {
    if (adaPerubahan && !confirm("Ada perubahan jadwal yang belum disimpan. Cetak tampilan saat ini?")) return;
    try {
      const [{ buatPngJadwal }, { ambilLogoPdf }] = await Promise.all([import("../lib/PngJadwal"), import("../lib/logoEntitas")]);
      const logo = (await ambilLogoPdf(master, ent).catch(() => null)) || undefined;
      const kop = { nama: namaUsahaEntitas(master, ent), alamat: alamatEntitas(master, ent), telepon: teleponEntitas(master, ent), logo };
      const grup = [];
      baris.forEach((k) => {
        const div = String(k.divisi || "").trim() || "Tanpa divisi";
        if (!grup.length || grup[grup.length - 1].divisi !== div) grup.push({ divisi: div, rows: [] });
        grup[grup.length - 1].rows.push({
          nama: k.nama,
          bagian: String(k.bagian || "").trim(),
          kepala: divisiList.some((d) => d.kepala_karyawan_id === k.id && d.nama === String(k.divisi || "").trim()),
          nilai: tanggal.map((t) => draft[kunci(k.id, t)] || ""),
        });
      });
      const legenda = [
        ...[...shiftList, ...jadwalSaja].map((s) => ({ nama: s.nama, label: `${labelShift(s.nama)} ${s.jam_masuk}–${s.jam_pulang}` })),
        { nama: LIBUR, label: `Libur ${LIBUR_PER_MINGGU} hari / minggu` },
      ];
      const labelFilter = filterDivisi === "__tanpa" ? "Tanpa divisi" : filterDivisi;
      const blob = await buatPngJadwal({ kop, tanggal, grup, legenda, labelFilter });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Jadwal-Kerja_${tanggal[0]}${labelFilter ? `_${labelFilter.replace(/\s+/g, "-")}` : ""}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      showToast?.(e.message || "Gagal membuat gambar jadwal", "err");
    }
  };

  const hari = hariIni();

  return (
    <div>
      {errMuat && <div className="mb-4 text-sm bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl px-4 py-3">{errMuat}</div>}

      {!shiftStandarLengkap && !loading && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl px-4 py-3">
          <span className="flex-1 min-w-[220px]">
            Daftar Shift belum punya {shiftKurang.map((s) => `${labelShift(s.nama)} (${s.jam_masuk}–${s.jam_pulang})`).join(", ")}. Tambahkan dulu supaya bisa dipilih di jadwal dan absen.
          </span>
          {boleh && (
            <button onClick={pasangStandar} className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold px-3 py-2 rounded-lg">
              Tambah shift yang kurang
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-1">
          <button onClick={() => pindahMinggu(-7)} className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700" aria-label="Minggu sebelumnya"><ChevronLeft size={16} /></button>
          <div className="text-sm font-medium px-2 min-w-[190px] text-center">{formatTanggalID(tanggal[0])} – {formatTanggalID(tanggal[6])}</div>
          <button onClick={() => pindahMinggu(7)} className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700" aria-label="Minggu berikutnya"><ChevronRight size={16} /></button>
          <button onClick={() => { if (!adaPerubahan || confirm("Ada perubahan jadwal yang belum disimpan. Pindah minggu dan buang perubahan?")) setAcuan(hari); }} className="text-xs text-sky-400 hover:text-sky-300 underline ml-2">Minggu ini</button>
        </div>
        <select value={filterDivisi} onChange={(e) => setFilterDivisi(e.target.value)} className={`${inputClass} w-auto`} aria-label="Filter divisi">
          <option value="">Semua divisi</option>
          {divisiAda.map((d) => <option key={d} value={d}>{d}</option>)}
          <option value="__tanpa">Tanpa divisi</option>
        </select>
        {boleh && (
          <div className="flex flex-wrap gap-2 ml-auto">
            <button onClick={salinMingguLalu} className="inline-flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-lg"><Copy size={13} /> Salin minggu lalu</button>
            <button onClick={isiOtomatis} className="inline-flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-lg"><Wand2 size={13} /> Isi otomatis</button>
            <button
              onClick={() => setDraft(dasar)}
              disabled={!adaPerubahan || saving}
              className="text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3 py-2 rounded-lg"
            >
              Batal perubahan
            </button>
            <button
              onClick={simpan}
              disabled={!adaPerubahan || saving}
              className="inline-flex items-center gap-1.5 text-xs bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold px-3.5 py-2 rounded-lg"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Simpan jadwal
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 mb-3 text-[11px] text-slate-400">
        {[...shiftList, ...jadwalSaja].map((s) => (
          <span key={s.nama} className={`px-2.5 py-1 rounded-full ${chipClass(warnaShift(s.nama))}`}>{labelShift(s.nama)} {s.jam_masuk}–{s.jam_pulang}</span>
        ))}
        <span className={`px-2.5 py-1 rounded-full ${chipClass("red")}`}>Libur — {LIBUR_PER_MINGGU} hari / minggu</span>
        <button
          onClick={cetakPng}
          disabled={loading || baris.length === 0}
          className="ml-auto inline-flex items-center gap-1.5 text-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-semibold px-3 py-1.5 rounded-lg"
        >
          <ImageIcon size={13} /> Cetak PNG
        </button>
      </div>

      {loading || karyawan === null ? (
        <div className="text-sm text-slate-500 py-10 text-center">Memuat jadwal…</div>
      ) : baris.length === 0 ? (
        <EmptyState label="Belum ada karyawan aktif untuk ditampilkan." />
      ) : (
        <div className="border border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/70 text-slate-400 text-xs">
              <tr>
                <th className="text-left px-3 py-2.5 font-medium min-w-[150px]">Karyawan</th>
                {tanggal.map((t, i) => (
                  <th key={t} className={`px-2 py-2.5 font-medium text-center min-w-[110px] ${t === hari ? "text-amber-300" : ""}`}>
                    <div>{NAMA_HARI[i]}</div>
                    <div className="text-[10px] font-normal text-slate-500">{t.slice(8)}/{t.slice(5, 7)}</div>
                  </th>
                ))}
                <th className="px-3 py-2.5 font-medium text-center">Libur</th>
              </tr>
            </thead>
            <tbody>
              {baris.map((k, idx) => {
                const div = String(k.divisi || "").trim();
                const divSebelum = idx > 0 ? String(baris[idx - 1].divisi || "").trim() : null;
                const nLibur = jumlahLibur(k.id);
                const divBaru = idx === 0 || div !== divSebelum;
                const bag = String(k.bagian || "").trim();
                const bagSebelum = divBaru ? "" : String(baris[idx - 1].bagian || "").trim();
                const subJudul = bag !== bagSebelum ? bag || "Tanpa bagian" : null;
                const terisi = adaIsi(k.id);
                return (
                  <FragmentBaris key={k.id} header={divBaru ? div || "Tanpa divisi" : null} jarak={idx > 0} sub={subJudul} subJarak={!divBaru} kolom={tanggal.length + 2}>
                    <tr className="border-t border-slate-800/70">
                      <td className="px-3 py-2">
                        <div className="font-medium text-sm flex items-center gap-1.5">
                          {k.nama}
                          {divisiList.some((d) => d.kepala_karyawan_id === k.id && d.nama === String(k.divisi || "").trim()) && <Badge color="amber">Kepala</Badge>}
                        </div>
                        {k.bagian && <div className="text-[11px] text-slate-500">{k.bagian}</div>}
                      </td>
                      {tanggal.map((t) => {
                        const v = draft[kunci(k.id, t)] || "";
                        const tak = v !== (dasar[kunci(k.id, t)] || "");
                        return (
                          <td key={t} className="px-1.5 py-1.5">
                            <select
                              disabled={!boleh || saving}
                              value={v}
                              onChange={(e) => isi(k.id, t, e.target.value)}
                              title={v && v !== LIBUR && infoJam(v) ? `${infoJam(v).jam_masuk}–${infoJam(v).jam_pulang}` : undefined}
                              className={`w-full text-xs rounded-lg px-2 py-1.5 outline-none border ${tak ? "border-amber-400/70" : "border-transparent"} ${v ? chipClass(warnaShift(v)) : "bg-slate-900/60 text-slate-500"}`}
                            >
                              {/* Daftar pilihan diberi warna sendiri (ikut tema), kalau tidak ia mewarisi warna pucat sel. */}
                              <option value="" className={OPSI_CLASS}>—</option>
                              {opsiShift.map((n) => <option key={n} value={n} className={OPSI_CLASS}>{labelShift(n)}</option>)}
                              <option value={LIBUR} className={OPSI_CLASS}>Libur</option>
                            </select>
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 text-center">
                        {!terisi ? <span className="text-slate-600">—</span> : <Badge color={nLibur === LIBUR_PER_MINGGU ? "emerald" : "amber"}>{nLibur === LIBUR_PER_MINGGU ? "OK" : `${nLibur} hari`}</Badge>}
                      </td>
                    </tr>
                  </FragmentBaris>
                );
              })}
            </tbody>
            <tfoot className="border-t border-slate-800 bg-slate-900/40 text-[11px] text-slate-400">
              {[...opsiShift, LIBUR].map((n) => (
                <tr key={n}>
                  <td className="px-3 py-1.5">{n === LIBUR ? "Libur" : labelShift(n)}</td>
                  {tanggal.map((t) => (
                    <td key={t} className="px-2 py-1.5 text-center">{baris.filter((k) => draft[kunci(k.id, t)] === n).length || <span className="text-slate-700">0</span>}</td>
                  ))}
                  <td />
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
      )}
      {tanpaJadwal > 0 && !loading && <div className="text-xs text-slate-500 mt-3">{tanpaJadwal} karyawan aktif tidak ikut jadwal kerja (diatur di Data Karyawan → Data Diri).</div>}
      {!boleh && !loading && <div className="text-xs text-slate-500 mt-3">Akun Anda hanya bisa melihat jadwal. Mengatur jadwal butuh izin “Atur jadwal kerja”.</div>}
    </div>
  );
}

// Baris judul divisi + baris karyawan dalam satu pembungkus (tbody boleh berisi fragmen).
function FragmentBaris({ header, jarak, sub, subJarak, kolom, children }) {
  return (
    <>
      {/* Jarak pemisah antar divisi. */}
      {header && jarak && (
        <tr aria-hidden="true">
          <td colSpan={kolom} className="h-5 p-0 border-t-2 border-slate-700" />
        </tr>
      )}
      {header && (
        <tr className="bg-slate-900/40 border-t border-slate-700">
          <td colSpan={kolom} className="px-3 py-1.5 text-[11px] uppercase tracking-wide text-slate-400 font-semibold">{header}</td>
        </tr>
      )}
      {/* Pemisah antar bagian di dalam satu divisi. */}
      {sub && subJarak && (
        <tr aria-hidden="true">
          <td colSpan={kolom} className="h-2.5 p-0 border-t border-slate-700" />
        </tr>
      )}
      {sub && (
        <tr className="border-t border-slate-800/70">
          <td colSpan={kolom} className="px-3 py-1 text-[11px] text-sky-400 font-medium">{sub}</td>
        </tr>
      )}
      {children}
    </>
  );
}

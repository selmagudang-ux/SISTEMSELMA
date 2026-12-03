import { useState, useEffect, useMemo, useCallback } from "react";
import { Save, Loader2, Trash2, Pencil, X, Plus, Check, Paperclip } from "lucide-react";
import { EmptyState, InputTanggal, InputRupiah, Field, inputClass, btnFilled, btnOutlined, btnText } from "./ui";
import { daftarPengaturanGaji, daftarSesiLive, simpanSesiLive, hapusSesiLive, putuskanSesiLive } from "../lib/gajiOtomatis";
import { unggahBuktiLive } from "../lib/sesiLiveHost";
import { BUKTI_ACCEPT } from "../lib/bukti";

// Tab "Sesi Live" di menu Penggajian: sesi live host (karyawan bertipe "Host live") diinput manual per sesi:
// tanggal, shift (siang/malam), lama live (jam), dan GMV. Aturan (sama dengan server, Edge Function gaji-admin):
//   siang 3 jam = Rp 50.000, malam 2 jam = Rp 50.000; lebih/kurang jam dibayar sebanding lalu dibulatkan ribuan.
//   Bonus per HARI: GMV semua sesi host yang sama di hari yang sama dijumlah; tiap kelipatan Rp 10.000.000 = Rp 20.000.
// Sesi bisa diisi admin (langsung disetujui) atau dikirim host dari HP (menunggu persetujuan admin, lengkap dengan
// foto bukti durasi & GMV). Hanya sesi DISETUJUI yang dihitung jadi gaji.
// Angka di layar ini hanya pratinjau; yang dipakai gaji adalah hitungan server di "Hitung otomatis".
const ATURAN = { siang: { jamDasar: 3, upah: 50000 }, malam: { jamDasar: 2, upah: 50000 } };
const MAKS_BUKTI = 30; // batas berkas bukti per sesi (harus sama dengan buktiValid di Edge Function gaji-admin)
const GMV_KELIPATAN = 10000000;
const BONUS_KELIPATAN = 20000;
function hitungSesi(shift, durasi) {
  const a = ATURAN[shift];
  if (!a) return null;
  return { upah: Math.round((a.upah * angka(durasi)) / a.jamDasar / 1000) * 1000 };
}
const bonusHari = (gmvHari) => Math.floor(angka(gmvHari) / GMV_KELIPATAN) * BONUS_KELIPATAN;
// Datanya hanya lewat Edge Function gaji-admin (aksi sesi_live_daftar / sesi_live_simpan / sesi_live_hapus).

const angka = (v) => Number(v) || 0;
const rp = (n) => `Rp ${Math.round(angka(n)).toLocaleString("id-ID")}`;
const jam = (n) => `${Number(angka(n).toFixed(2)).toLocaleString("id-ID")} jam`;
const hariIniWIB = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

// Siklus gajian bulanan: tanggal 23 s/d 22 bulan berikutnya, yang sedang berjalan hari ini.
function siklusSekarang() {
  const [y, m, d] = hariIniWIB().split("-").map(Number);
  const awal = d >= 23 ? new Date(Date.UTC(y, m - 1, 23)) : new Date(Date.UTC(y, m - 2, 23));
  const akhir = new Date(Date.UTC(awal.getUTCFullYear(), awal.getUTCMonth() + 1, 22));
  const f = (t) => iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  return { dari: f(awal), sampai: f(akhir) };
}

const FORM_KOSONG = () => ({ id: null, karyawan_id: "", tanggal: hariIniWIB(), shift: "siang", durasi: "3", gmv: "", catatan: "", bukti: [], files: [] });
const LABEL_STATUS = { menunggu: "Menunggu", disetujui: "Disetujui", ditolak: "Ditolak" };
const WARNA_STATUS = { menunggu: "text-amber-500", disetujui: "text-emerald-500", ditolak: "text-red-500" };

export default function SesiLive({ pw, ent, karyawan, readOnly, showToast, onError }) {
  const [tipePerJam, setTipePerJam] = useState(() => new Map()); // karyawan_id -> true (hanya yang bertipe host live)
  const [sesi, setSesi] = useState([]);
  const [memuat, setMemuat] = useState(true);
  const [menyimpan, setMenyimpan] = useState(false);
  const [hapusId, setHapusId] = useState(null);
  const [rentang, setRentang] = useState(siklusSekarang);
  const [filterKar, setFilterKar] = useState("");
  const [form, setForm] = useState(FORM_KOSONG);
  const [filterStatus, setFilterStatus] = useState("");
  const [putusId, setPutusId] = useState(null);

  const hostLive = useMemo(() => karyawan.filter((k) => tipePerJam.has(k.id)), [karyawan, tipePerJam]);
  const peta = useMemo(() => new Map(karyawan.map((k) => [k.id, k])), [karyawan]);
  const rentangValid = rentang.dari && rentang.sampai && rentang.dari <= rentang.sampai;

  const muat = useCallback(async () => {
    if (!rentangValid) return;
    setMemuat(true);
    try {
      const [pg, rows] = await Promise.all([
        daftarPengaturanGaji(pw, ent),
        daftarSesiLive(pw, ent, { periode: `${rentang.dari}_${rentang.sampai}`, karyawanId: filterKar || undefined, status: filterStatus || undefined }),
      ]);
      setTipePerJam(new Map((pg || []).filter((p) => p.tipe_gaji === "per_jam").map((p) => [p.karyawan_id, true])));
      setSesi(rows || []);
    } catch (e) {
      onError?.(e, "Gagal memuat sesi live.");
    } finally {
      setMemuat(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pw, ent, rentang.dari, rentang.sampai, filterKar, filterStatus, rentangValid]);

  useEffect(() => {
    muat();
  }, [muat]);

  const ringkasan = useMemo(() => {
    const m = new Map();
    sesi.forEach((s) => {
      if ((s.status || "disetujui") !== "disetujui") return; // hanya sesi disetujui yang jadi gaji
      const r = m.get(s.karyawan_id) || { jumlah: 0, jam: 0, upah: 0, hari: new Map() };
      const h = hitungSesi(s.shift, s.durasi_jam);
      r.jumlah += 1;
      r.jam += angka(s.durasi_jam);
      r.upah += h?.upah || 0;
      r.hari.set(s.tanggal, (r.hari.get(s.tanggal) || 0) + angka(s.gmv)); // GMV semua sesi hari itu dijumlah
      m.set(s.karyawan_id, r);
    });
    return [...m.entries()].map(([id, r]) => {
      const hariBonus = [...r.hari.entries()].filter(([, g]) => bonusHari(g) > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      return { id, jumlah: r.jumlah, jam: r.jam, upah: r.upah, bonus: hariBonus.reduce((t, [, g]) => t + bonusHari(g), 0), hariBonus };
    });
  }, [sesi]);

  const jumlahMenunggu = useMemo(() => sesi.filter((s) => s.status === "menunggu").length, [sesi]);

  const simpan = async () => {
    if (!form.karyawan_id) return showToast?.("Pilih host live dulu.", "err");
    if (!form.tanggal) return showToast?.("Isi tanggal sesi.", "err");
    const durasi = Number(String(form.durasi).replace(",", "."));
    if (!Number.isFinite(durasi) || durasi <= 0 || durasi > 24) {
      return showToast?.("Durasi harus lebih dari 0 dan maksimal 24 jam.", "err");
    }
    setMenyimpan(true);
    try {
      const baru = form.files.length ? await unggahBuktiLive(form.files, "admin") : [];
      const bukti = [...form.bukti, ...baru];
      if (bukti.length > MAKS_BUKTI) throw new Error(`Bukti maksimal ${MAKS_BUKTI} berkas per sesi.`);
      await simpanSesiLive(pw, {
        ...(form.id ? { id: form.id } : {}),
        bukti_urls: bukti,
        karyawan_id: form.karyawan_id,
        tanggal: form.tanggal,
        shift: form.shift,
        gmv: angka(form.gmv),
        durasi_jam: durasi,
        catatan: form.catatan.trim(),
      }, ent);
      showToast?.(form.id ? "Sesi live diperbarui." : "Sesi live tersimpan.");
      // Tanggal & host dipertahankan supaya input sesi berikutnya cepat; durasi dan catatan dikosongkan.
      setForm((f) => ({ ...FORM_KOSONG(), karyawan_id: f.karyawan_id, tanggal: f.id ? hariIniWIB() : f.tanggal, shift: f.shift, durasi: String(ATURAN[f.shift].jamDasar) }));
      // Kalau tanggal sesi di luar rentang tampilan, lebarkan rentang supaya sesinya kelihatan.
      setRentang((r) => ({
        dari: form.tanggal < r.dari ? form.tanggal : r.dari,
        sampai: form.tanggal > r.sampai ? form.tanggal : r.sampai,
      }));
      await muat();
    } catch (e) {
      onError?.(e, "Gagal menyimpan sesi live.");
    } finally {
      setMenyimpan(false);
    }
  };

  const hapus = async (s) => {
    const nama = peta.get(s.karyawan_id)?.nama || "host";
    if (!window.confirm(`Hapus sesi live ${nama} tanggal ${s.tanggal} (${jam(s.durasi_jam)})?`)) return;
    setHapusId(s.id);
    try {
      await hapusSesiLive(pw, s.id, ent);
      showToast?.("Sesi live dihapus.");
      if (form.id === s.id) setForm(FORM_KOSONG());
      await muat();
    } catch (e) {
      onError?.(e, "Gagal menghapus sesi live.");
    } finally {
      setHapusId(null);
    }
  };

  const mulaiUbah = (s) =>
    setForm({ id: s.id, karyawan_id: s.karyawan_id, tanggal: s.tanggal, shift: s.shift || "siang", durasi: String(angka(s.durasi_jam)), gmv: angka(s.gmv) || "", catatan: s.catatan || "", bukti: Array.isArray(s.bukti_urls) ? s.bukti_urls : [], files: [] });

  const putuskan = async (s, keputusan) => {
    let alasan = "";
    if (keputusan === "tolak") {
      alasan = (window.prompt("Alasan menolak sesi ini (akan dilihat host):") || "").trim();
      if (!alasan) return;
    }
    setPutusId(s.id);
    try {
      await putuskanSesiLive(pw, s.id, keputusan, alasan, ent);
      showToast?.(keputusan === "setuju" ? "Sesi disetujui." : "Sesi ditolak.");
      await muat();
    } catch (e) {
      onError?.(e, "Gagal menyimpan keputusan.");
    } finally {
      setPutusId(null);
    }
  };

  if (karyawan.length === 0) return <EmptyState label="Belum ada karyawan aktif." />;

  return (
    <div className="space-y-4">
      <div className="bg-md-container-high rounded-md-xl px-4 py-3 text-xs text-md-on-surface-variant space-y-1">
        <p className="text-sm font-medium text-md-on-surface">Sesi Live (gaji host per jam)</p>
        <p>• Catat tiap sesi live: tanggal, shift, lama live (jam), dan GMV tertinggi sesi itu.</p>
        <p>• <b>Siang</b>: 3 jam = Rp 50.000. <b>Malam</b>: 2 jam = Rp 50.000. Lebih atau kurang dari itu dihitung sebanding jam, lalu dibulatkan ke ribuan.</p>
        <p>• <b>Bonus</b>: GMV semua sesi host yang sama di hari yang sama dijumlah. Tiap kelipatan Rp 10.000.000 = Rp 20.000 (20 juta = 40 ribu, 30 juta = 60 ribu).</p>
        <p>• Hanya karyawan bertipe <b>Host live</b> di tab Pengaturan Gaji yang muncul di sini.</p>
        <p>• Setelah sesi dicatat, buka tab Siapkan Gaji lalu klik <b>Hitung otomatis</b> (pilih periode yang mencakup tanggal sesi).</p>
      </div>

      {!memuat && hostLive.length === 0 && (
        <div className="bg-md-container-high rounded-md-xl px-4 py-3 text-sm text-md-on-surface">
          Belum ada karyawan bertipe gaji per jam. Buka tab <b>Pengaturan Gaji</b>, ubah jenis karyawan host live menjadi
          &quot;Host live (per sesi)&quot;, lalu klik Simpan.
        </div>
      )}

      {!readOnly && hostLive.length > 0 && (
        <div className="bg-md-container-high rounded-md-xl p-4">
          <div className="text-sm font-medium text-md-on-surface mb-3">{form.id ? "Ubah sesi live" : "Tambah sesi live"}</div>
          <div className="grid gap-x-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Host live">
              <select value={form.karyawan_id} onChange={(e) => setForm((f) => ({ ...f, karyawan_id: e.target.value }))} className={inputClass}>
                <option value="">Pilih host...</option>
                {hostLive.map((k) => (
                  <option key={k.id} value={k.id}>{k.nama}</option>
                ))}
              </select>
            </Field>
            <Field label="Tanggal sesi">
              <InputTanggal value={form.tanggal} onChange={(v) => setForm((f) => ({ ...f, tanggal: v }))} />
            </Field>
            <Field label="Shift">
              <select
                value={form.shift}
                onChange={(e) => setForm((f) => ({ ...f, shift: e.target.value, durasi: f.durasi && f.durasi !== String(ATURAN[f.shift].jamDasar) ? f.durasi : String(ATURAN[e.target.value].jamDasar) }))}
                className={inputClass}
              >
                <option value="siang">Siang (3 jam = Rp 50.000)</option>
                <option value="malam">Malam (2 jam = Rp 50.000)</option>
              </select>
            </Field>
            <Field label="Lama live (jam)">
              <input
                type="text"
                inputMode="decimal"
                value={form.durasi}
                onChange={(e) => setForm((f) => ({ ...f, durasi: e.target.value.replace(/[^\d.,]/g, "") }))}
                placeholder="mis. 3 atau 2,5"
                className={inputClass}
              />
            </Field>
            <Field label="GMV tertinggi sesi (Rp)">
              <InputRupiah value={form.gmv} onChange={(n) => setForm((f) => ({ ...f, gmv: n }))} placeholder="0" />
            </Field>
            <Field label={`Bukti durasi & GMV (foto/PDF, maks ${MAKS_BUKTI})`}>
              <input
                type="file"
                accept={BUKTI_ACCEPT}
                multiple
                onChange={(e) => { const fl = Array.from(e.target.files || []); setForm((f) => ({ ...f, files: [...f.files, ...fl] })); e.target.value = ""; }}
                className="block w-full text-xs text-md-on-surface-variant"
              />
              {(form.bukti.length > 0 || form.files.length > 0) && (
                <div className="mt-1 space-y-0.5 text-[11px]">
                  {form.bukti.map((u, i) => (
                    <div key={u} className="flex items-center gap-2">
                      <a href={u} target="_blank" rel="noreferrer" className="underline">Bukti tersimpan {i + 1}</a>
                      <button type="button" className="text-red-500" onClick={() => setForm((f) => ({ ...f, bukti: f.bukti.filter((x) => x !== u) }))}>hapus</button>
                    </div>
                  ))}
                  {form.files.map((f, i) => (
                    <div key={`${f.name}-${i}`} className="flex items-center gap-2">
                      <span>{f.name}</span>
                      <button type="button" className="text-red-500" onClick={() => setForm((x) => ({ ...x, files: x.files.filter((_, k) => k !== i) }))}>hapus</button>
                    </div>
                  ))}
                </div>
              )}
            </Field>
            <Field label="Catatan (opsional)">
              <input
                type="text"
                maxLength={200}
                value={form.catatan}
                onChange={(e) => setForm((f) => ({ ...f, catatan: e.target.value }))}
                placeholder="mis. TikTok sore"
                className={inputClass}
              />
            </Field>
          </div>
          {(() => {
            const h = hitungSesi(form.shift, Number(String(form.durasi).replace(",", ".")));
            return h ? (
              <p className="text-xs text-md-on-surface-variant mb-3">
                Pratinjau gaji sesi ini: <b>{rp(h.upah)}</b>. Bonus GMV dihitung dari total GMV semua sesi host ini di hari yang sama.
              </p>
            ) : null;
          })()}
          <div className="flex justify-end gap-2">
            {form.id && (
              <button className={btnOutlined} onClick={() => setForm(FORM_KOSONG())} disabled={menyimpan}>
                <X size={16} /> Batal ubah
              </button>
            )}
            <button className={btnFilled} onClick={simpan} disabled={menyimpan}>
              {menyimpan ? <Loader2 size={16} className="animate-spin" /> : form.id ? <Save size={16} /> : <Plus size={16} />}
              {form.id ? "Simpan perubahan" : "Tambah sesi"}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Field label="Dari tanggal">
            <InputTanggal value={rentang.dari} onChange={(v) => setRentang((r) => ({ ...r, dari: v }))} />
          </Field>
        </div>
        <div className="w-44">
          <Field label="Sampai tanggal">
            <InputTanggal value={rentang.sampai} onChange={(v) => setRentang((r) => ({ ...r, sampai: v }))} />
          </Field>
        </div>
        <div className="w-48">
          <Field label="Host">
            <select value={filterKar} onChange={(e) => setFilterKar(e.target.value)} className={inputClass}>
              <option value="">Semua host</option>
              {hostLive.map((k) => (
                <option key={k.id} value={k.id}>{k.nama}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="w-44">
          <Field label="Status">
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={inputClass}>
              <option value="">Semua</option>
              <option value="menunggu">Menunggu persetujuan</option>
              <option value="disetujui">Disetujui</option>
              <option value="ditolak">Ditolak</option>
            </select>
          </Field>
        </div>
        <div className="mb-3">
          <button className={btnText} onClick={() => setRentang(siklusSekarang())}>Siklus gajian ini (23 s/d 22)</button>
        </div>
      </div>
      {!rentangValid && <p className="text-xs text-red-500">Tanggal &quot;dari&quot; harus sebelum atau sama dengan &quot;sampai&quot;.</p>}

      {jumlahMenunggu > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-md-xl px-4 py-3 text-sm text-md-on-surface">
          {jumlahMenunggu} sesi dikirim host dan menunggu persetujuan. Periksa foto buktinya, lalu klik <b>Setujui</b> atau <b>Tolak</b>. Sesi yang belum disetujui tidak ikut dihitung jadi gaji.
        </div>
      )}

      {ringkasan.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ringkasan.map((r) => (
            <div key={r.id} className="bg-md-container-high rounded-md-xl px-4 py-3">
              <div className="text-sm text-md-on-surface">{peta.get(r.id)?.nama || "—"}</div>
              <div className="text-xs text-md-on-surface-variant">{r.jumlah} sesi · {jam(r.jam)}</div>
              <div className="text-xs text-md-on-surface-variant">
                Gaji {rp(r.upah)}{r.bonus > 0 ? ` + bonus ${rp(r.bonus)}` : ""} = <b>{rp(r.upah + r.bonus)}</b>
              </div>
              {r.hariBonus.length > 0 && (
                <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                  Bonus: {r.hariBonus.map(([t, g]) => `${t} (GMV ${rp(g)} = ${rp(bonusHari(g))})`).join("; ")}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {memuat && sesi.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-md-on-surface-variant py-6">
          <Loader2 size={16} className="animate-spin" /> Memuat sesi live...
        </div>
      ) : sesi.length === 0 ? (
        <EmptyState label="Belum ada sesi live pada rentang ini." />
      ) : (
        <div className="overflow-x-auto bg-md-container-high rounded-md-xl">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-md-on-surface-variant">
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-2 py-3">Host</th>
                <th className="px-2 py-3">Shift</th>
                <th className="px-2 py-3">Lama live</th>
                <th className="px-2 py-3">GMV</th>
                <th className="px-2 py-3">Gaji sesi</th>
                <th className="px-2 py-3">Bukti</th>
                <th className="px-2 py-3">Status</th>
                <th className="px-2 py-3">Catatan</th>
                {!readOnly && <th className="px-2 py-3 w-24" />}
              </tr>
            </thead>
            <tbody>
              {sesi.map((s) => (
                <tr key={s.id} className="border-t border-md-outline-variant align-middle">
                  <td className="px-4 py-2 whitespace-nowrap">{s.tanggal}</td>
                  <td className="px-2 py-2">{peta.get(s.karyawan_id)?.nama || "—"}</td>
                  <td className="px-2 py-2 capitalize">{s.shift || "—"}</td>
                  <td className="px-2 py-2 whitespace-nowrap">{jam(s.durasi_jam)}</td>
                  <td className="px-2 py-2 whitespace-nowrap">{angka(s.gmv) > 0 ? rp(s.gmv) : "—"}</td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {(() => {
                      const h = hitungSesi(s.shift, s.durasi_jam);
                      return h ? rp(h.upah) : <span className="text-red-500">Shift belum diisi</span>;
                    })()}
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {Array.isArray(s.bukti_urls) && s.bukti_urls.length > 0
                      ? s.bukti_urls.map((u, i) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline mr-2">
                            <Paperclip size={12} />{i + 1}
                          </a>
                        ))
                      : <span className="text-md-on-surface-variant">—</span>}
                  </td>
                  <td className="px-2 py-2">
                    <span className={WARNA_STATUS[s.status || "disetujui"]}>{LABEL_STATUS[s.status || "disetujui"]}</span>
                    {s.diajukan_oleh === "host" && <div className="text-[11px] text-md-on-surface-variant">dari host</div>}
                    {s.status === "ditolak" && s.alasan_tolak && <div className="text-[11px] text-md-on-surface-variant">{s.alasan_tolak}</div>}
                  </td>
                  <td className="px-2 py-2 text-md-on-surface-variant">{s.catatan || "—"}</td>
                  {!readOnly && (
                    <td className="px-2 py-2">
                      <div className="flex gap-1 justify-end">
                        {s.status !== "disetujui" && (
                          <button className={btnText} onClick={() => putuskan(s, "setuju")} disabled={putusId === s.id} aria-label="Setujui sesi" title="Setujui">
                            {putusId === s.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                          </button>
                        )}
                        {s.status === "menunggu" && (
                          <button className={btnText} onClick={() => putuskan(s, "tolak")} disabled={putusId === s.id} aria-label="Tolak sesi" title="Tolak"><X size={14} /></button>
                        )}
                        <button className={btnText} onClick={() => mulaiUbah(s)} aria-label="Ubah sesi"><Pencil size={14} /></button>
                        <button className={btnText} onClick={() => hapus(s)} disabled={hapusId === s.id} aria-label="Hapus sesi">
                          {hapusId === s.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sesi.length >= 1000 && <p className="text-xs text-md-on-surface-variant">Menampilkan 1000 sesi terbaru. Persempit rentang tanggal untuk melihat sisanya.</p>}
    </div>
  );
}

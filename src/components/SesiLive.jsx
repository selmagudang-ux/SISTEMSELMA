import { useState, useEffect, useMemo, useCallback } from "react";
import { Save, Loader2, Trash2, Pencil, X, Plus } from "lucide-react";
import { EmptyState, InputTanggal, Field, inputClass, btnFilled, btnOutlined, btnText } from "./ui";
import { daftarPengaturanGaji, daftarSesiLive, simpanSesiLive, hapusSesiLive } from "../lib/gajiOtomatis";

// Tab "Sesi Live" di menu Penggajian: jam live host (karyawan bertipe gaji "per jam") diinput manual per sesi.
// Hitung otomatis di tab Siapkan Gaji menjumlah jam sesi di periode lalu mengalikannya dengan tarif per jam.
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

const FORM_KOSONG = () => ({ id: null, karyawan_id: "", tanggal: hariIniWIB(), durasi: "", catatan: "" });

export default function SesiLive({ pw, ent, karyawan, readOnly, showToast, onError }) {
  const [tipePerJam, setTipePerJam] = useState(() => new Map()); // karyawan_id -> tarif per jam (hanya yang bertipe per_jam)
  const [sesi, setSesi] = useState([]);
  const [memuat, setMemuat] = useState(true);
  const [menyimpan, setMenyimpan] = useState(false);
  const [hapusId, setHapusId] = useState(null);
  const [rentang, setRentang] = useState(siklusSekarang);
  const [filterKar, setFilterKar] = useState("");
  const [form, setForm] = useState(FORM_KOSONG);

  const hostLive = useMemo(() => karyawan.filter((k) => tipePerJam.has(k.id)), [karyawan, tipePerJam]);
  const peta = useMemo(() => new Map(karyawan.map((k) => [k.id, k])), [karyawan]);
  const rentangValid = rentang.dari && rentang.sampai && rentang.dari <= rentang.sampai;

  const muat = useCallback(async () => {
    if (!rentangValid) return;
    setMemuat(true);
    try {
      const [pg, rows] = await Promise.all([
        daftarPengaturanGaji(pw, ent),
        daftarSesiLive(pw, ent, { periode: `${rentang.dari}_${rentang.sampai}`, karyawanId: filterKar || undefined }),
      ]);
      setTipePerJam(new Map((pg || []).filter((p) => p.tipe_gaji === "per_jam").map((p) => [p.karyawan_id, angka(p.tarif)])));
      setSesi(rows || []);
    } catch (e) {
      onError?.(e, "Gagal memuat sesi live.");
    } finally {
      setMemuat(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pw, ent, rentang.dari, rentang.sampai, filterKar, rentangValid]);

  useEffect(() => {
    muat();
  }, [muat]);

  const ringkasan = useMemo(() => {
    const m = new Map();
    sesi.forEach((s) => {
      const r = m.get(s.karyawan_id) || { jumlah: 0, jam: 0 };
      r.jumlah += 1;
      r.jam += angka(s.durasi_jam);
      m.set(s.karyawan_id, r);
    });
    return [...m.entries()].map(([id, r]) => ({ id, ...r, estimasi: r.jam * (tipePerJam.get(id) || 0) }));
  }, [sesi, tipePerJam]);

  const simpan = async () => {
    if (!form.karyawan_id) return showToast?.("Pilih host live dulu.", "err");
    if (!form.tanggal) return showToast?.("Isi tanggal sesi.", "err");
    const durasi = Number(String(form.durasi).replace(",", "."));
    if (!Number.isFinite(durasi) || durasi <= 0 || durasi > 24) {
      return showToast?.("Durasi harus lebih dari 0 dan maksimal 24 jam.", "err");
    }
    setMenyimpan(true);
    try {
      await simpanSesiLive(pw, {
        ...(form.id ? { id: form.id } : {}),
        karyawan_id: form.karyawan_id,
        tanggal: form.tanggal,
        durasi_jam: durasi,
        catatan: form.catatan.trim(),
      }, ent);
      showToast?.(form.id ? "Sesi live diperbarui." : "Sesi live tersimpan.");
      // Tanggal & host dipertahankan supaya input sesi berikutnya cepat; durasi dan catatan dikosongkan.
      setForm((f) => ({ ...FORM_KOSONG(), karyawan_id: f.karyawan_id, tanggal: f.id ? hariIniWIB() : f.tanggal }));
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
    setForm({ id: s.id, karyawan_id: s.karyawan_id, tanggal: s.tanggal, durasi: String(angka(s.durasi_jam)), catatan: s.catatan || "" });

  if (karyawan.length === 0) return <EmptyState label="Belum ada karyawan aktif." />;

  return (
    <div className="space-y-4">
      <div className="bg-md-container-high rounded-md-xl px-4 py-3 text-xs text-md-on-surface-variant space-y-1">
        <p className="text-sm font-medium text-md-on-surface">Sesi Live (gaji host per jam)</p>
        <p>• Catat tiap sesi live: tanggal dan lama live (jam). Gaji = tarif per jam × total jam sesi di periode.</p>
        <p>• Hanya karyawan bertipe <b>Per jam (host live)</b> di tab Pengaturan Gaji yang muncul di sini.</p>
        <p>• Setelah sesi dicatat, buka tab Siapkan Gaji lalu klik <b>Hitung otomatis</b> (pilih periode yang mencakup tanggal sesi).</p>
      </div>

      {!memuat && hostLive.length === 0 && (
        <div className="bg-md-container-high rounded-md-xl px-4 py-3 text-sm text-md-on-surface">
          Belum ada karyawan bertipe gaji per jam. Buka tab <b>Pengaturan Gaji</b>, ubah jenis karyawan host live menjadi
          &quot;Per jam (host live)&quot;, isi tarif per jam, lalu klik Simpan.
        </div>
      )}

      {!readOnly && hostLive.length > 0 && (
        <div className="bg-md-container-high rounded-md-xl p-4">
          <div className="text-sm font-medium text-md-on-surface mb-3">{form.id ? "Ubah sesi live" : "Tambah sesi live"}</div>
          <div className="grid gap-x-3 sm:grid-cols-2 lg:grid-cols-4">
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
        <div className="mb-3">
          <button className={btnText} onClick={() => setRentang(siklusSekarang())}>Siklus gajian ini (23 s/d 22)</button>
        </div>
      </div>
      {!rentangValid && <p className="text-xs text-red-500">Tanggal &quot;dari&quot; harus sebelum atau sama dengan &quot;sampai&quot;.</p>}

      {ringkasan.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ringkasan.map((r) => (
            <div key={r.id} className="bg-md-container-high rounded-md-xl px-4 py-3">
              <div className="text-sm text-md-on-surface">{peta.get(r.id)?.nama || "—"}</div>
              <div className="text-xs text-md-on-surface-variant">{r.jumlah} sesi · {jam(r.jam)}</div>
              <div className="text-xs text-md-on-surface-variant">
                Estimasi gaji: {tipePerJam.get(r.id) > 0 ? `${rp(r.estimasi)} (${rp(tipePerJam.get(r.id))}/jam)` : "tarif belum diatur"}
              </div>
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
                <th className="px-2 py-3">Lama live</th>
                <th className="px-2 py-3">Catatan</th>
                {!readOnly && <th className="px-2 py-3 w-24" />}
              </tr>
            </thead>
            <tbody>
              {sesi.map((s) => (
                <tr key={s.id} className="border-t border-md-outline-variant align-middle">
                  <td className="px-4 py-2 whitespace-nowrap">{s.tanggal}</td>
                  <td className="px-2 py-2">{peta.get(s.karyawan_id)?.nama || "—"}</td>
                  <td className="px-2 py-2 whitespace-nowrap">{jam(s.durasi_jam)}</td>
                  <td className="px-2 py-2 text-md-on-surface-variant">{s.catatan || "—"}</td>
                  {!readOnly && (
                    <td className="px-2 py-2">
                      <div className="flex gap-1 justify-end">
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

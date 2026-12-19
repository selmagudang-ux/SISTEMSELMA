import { useState, useEffect, useMemo } from "react";
import { Plus, Trash2, Save, Loader2, X, Crown } from "lucide-react";
import { bisa } from "../lib/constants";
import { EmptyState, inputClass } from "../components/ui";
import { listKaryawan } from "../lib/absensi";
import {
  listDivisi,
  tambahDivisi,
  ubahDivisi,
  hapusDivisi,
  gantiNamaDivisiKaryawan,
  gantiNamaBagianKaryawan,
  rapikan,
} from "../lib/divisi";

let _tmp = 0;
const keBentukDraft = (d) => ({
  key: d.id,
  id: d.id,
  nama: d.nama,
  namaAsli: d.nama,
  urutan: d.urutan,
  kepala: d.kepala_karyawan_id || "",
  bagian: (d.bagian || []).map((b) => ({ nama: b, asli: b })),
  hapus: false,
});

export default function StrukturDivisi({ showToast, role }) {
  const boleh = bisa(role, "absensi.edit_nama");
  const [karyawan, setKaryawan] = useState(null);
  const [asli, setAsli] = useState([]); // hasil database (bentuk draft)
  const [draft, setDraft] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errMuat, setErrMuat] = useState("");

  const muat = async () => {
    setLoading(true);
    setErrMuat("");
    try {
      const [kar, div] = await Promise.all([listKaryawan(true), listDivisi()]);
      setKaryawan(kar);
      const d = div.map(keBentukDraft);
      setAsli(d);
      setDraft(JSON.parse(JSON.stringify(d)));
    } catch (e) {
      const pesan = /divisi_struktur|relation|42P01|PGRST20/i.test(String(e?.message || ""))
        ? "Tabel divisi_struktur belum ada. Jalankan karyawan_struktur_divisi.sql di Supabase SQL Editor dulu."
        : e.message || "Gagal memuat struktur divisi";
      setErrMuat(pesan);
      showToast?.(pesan, "err");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { muat(); /* eslint-disable-next-line */ }, []);

  const adaPerubahan = useMemo(() => JSON.stringify(asli) !== JSON.stringify(draft), [asli, draft]);

  const anggotaDari = (namaDivisi) => (karyawan || []).filter((k) => rapikan(k.divisi) === namaDivisi);
  const set = (key, patch) => setDraft((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const tambah = () =>
    setDraft((d) => [
      ...d,
      { key: `baru-${++_tmp}`, id: null, nama: "", namaAsli: null, urutan: (d.reduce((m, x) => Math.max(m, x.urutan || 0), 0) || 0) + 1, kepala: "", bagian: [], hapus: false },
    ]);

  const simpan = async () => {
    if (saving) return;
    const aktifDraft = draft.filter((d) => !d.hapus);
    // ---- validasi dulu, sebelum ada yang ditulis ----
    const galat = [];
    const namaSet = new Set();
    aktifDraft.forEach((d) => {
      const n = rapikan(d.nama);
      if (!n) galat.push("Ada divisi yang namanya kosong.");
      else if (namaSet.has(n.toLowerCase())) galat.push(`Nama divisi "${n}" dobel.`);
      namaSet.add(n.toLowerCase());
      const bs = new Set();
      d.bagian.forEach((b) => {
        const bn = rapikan(b.nama);
        if (!bn) galat.push(`Divisi "${n}": ada bagian yang namanya kosong.`);
        else if (bs.has(bn.toLowerCase())) galat.push(`Divisi "${n}": bagian "${bn}" dobel.`);
        bs.add(bn.toLowerCase());
      });
      // bagian yang dihapus tapi masih dipakai karyawan
      if (d.id) {
        const sisa = new Set(d.bagian.map((b) => b.asli).filter(Boolean));
        const dasar = asli.find((x) => x.id === d.id);
        (dasar?.bagian || []).forEach((b) => {
          if (sisa.has(b.asli)) return;
          const pakai = anggotaDari(d.namaAsli).filter((k) => rapikan(k.bagian) === b.asli).length;
          if (pakai) galat.push(`Bagian "${b.asli}" di ${d.namaAsli} masih dipakai ${pakai} karyawan. Pindahkan dulu lewat Data Karyawan.`);
        });
      }
    });
    draft.filter((d) => d.hapus && d.id).forEach((d) => {
      const pakai = anggotaDari(d.namaAsli).length;
      if (pakai) galat.push(`Divisi "${d.namaAsli}" masih punya ${pakai} karyawan. Pindahkan dulu lewat Data Karyawan.`);
    });
    if (galat.length) {
      showToast?.(galat[0] + (galat.length > 1 ? ` (+${galat.length - 1} masalah lain)` : ""), "err");
      return;
    }

    setSaving(true);
    try {
      for (const d of draft) {
        if (d.hapus) {
          if (d.id) await hapusDivisi(d.id);
          continue;
        }
        const nama = rapikan(d.nama);
        const bagianNama = d.bagian.map((b) => rapikan(b.nama));
        if (!d.id) {
          await tambahDivisi({ nama, urutan: d.urutan, bagian: bagianNama, kepala_karyawan_id: d.kepala || null });
          continue;
        }
        // Ganti nama divisi → ikut ke karyawan, baru ganti nama bagian (memakai nama divisi yang baru).
        if (nama !== d.namaAsli) await gantiNamaDivisiKaryawan(d.namaAsli, nama);
        for (const b of d.bagian) {
          if (b.asli && rapikan(b.nama) !== b.asli) await gantiNamaBagianKaryawan(nama, b.asli, rapikan(b.nama));
        }
        await ubahDivisi(d.id, { nama, urutan: d.urutan, bagian: bagianNama, kepala_karyawan_id: d.kepala || null });
      }
      showToast?.("Struktur divisi disimpan.");
      await muat();
    } catch (e) {
      showToast?.(e.message || "Gagal menyimpan struktur divisi", "err");
      await muat();
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-sm text-slate-500 py-10 text-center">Memuat struktur divisi…</div>;
  if (errMuat) return <div className="text-sm bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl px-4 py-3">{errMuat}</div>;

  const tampil = draft.filter((d) => !d.hapus);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <p className="text-sm text-slate-400 flex-1 min-w-[240px]">
          Susun divisi, bagian di dalamnya, dan kepala divisi. Karyawan dimasukkan ke divisi &amp; bagian lewat tab Data Karyawan (ikon kartu kontak).
        </p>
        {boleh && (
          <div className="flex gap-2">
            <button onClick={tambah} className="inline-flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-lg"><Plus size={13} /> Tambah divisi</button>
            <button onClick={() => setDraft(JSON.parse(JSON.stringify(asli)))} disabled={!adaPerubahan || saving} className="text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3 py-2 rounded-lg">Batal perubahan</button>
            <button onClick={simpan} disabled={!adaPerubahan || saving} className="inline-flex items-center gap-1.5 text-xs bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold px-3.5 py-2 rounded-lg">
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Simpan
            </button>
          </div>
        )}
      </div>

      {tampil.length === 0 ? (
        <EmptyState label="Belum ada divisi." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {tampil.map((d) => {
            const anggota = d.namaAsli ? anggotaDari(d.namaAsli).filter((k) => k.aktif) : [];
            const kandidatKepala = anggota.some((k) => k.id === d.kepala) || !d.kepala ? anggota : [...anggota, ...(karyawan || []).filter((k) => k.id === d.kepala)];
            return (
              <div key={d.key} className="bg-slate-900/50 border border-slate-800 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-3">
                  <input
                    className={`${inputClass} font-semibold`}
                    placeholder="Nama divisi"
                    value={d.nama}
                    disabled={!boleh || saving}
                    onChange={(e) => set(d.key, { nama: e.target.value })}
                  />
                  {boleh && (
                    <button onClick={() => (d.id ? set(d.key, { hapus: true }) : setDraft((x) => x.filter((y) => y.key !== d.key)))} title="Hapus divisi" className="p-2 rounded-md text-slate-400 hover:text-red-400 hover:bg-slate-800">
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>

                <div className="text-xs text-slate-400 mb-1 flex items-center gap-1"><Crown size={12} /> Kepala divisi</div>
                <select className={`${inputClass} mb-1`} value={d.kepala} disabled={!boleh || saving} onChange={(e) => set(d.key, { kepala: e.target.value })}>
                  <option value="">— belum ditentukan —</option>
                  {kandidatKepala.map((k) => <option key={k.id} value={k.id}>{k.nama}{k.bagian ? ` · ${k.bagian}` : ""}</option>)}
                </select>
                {!d.id && <div className="text-[11px] text-slate-500 mb-2">Kepala bisa dipilih setelah divisi disimpan dan ada karyawan di dalamnya.</div>}
                {d.id && anggota.length === 0 && <div className="text-[11px] text-slate-500 mb-2">Belum ada karyawan aktif di divisi ini.</div>}

                <div className="text-xs text-slate-400 mt-3 mb-1">Bagian</div>
                <div className="space-y-1.5">
                  {d.bagian.length === 0 && <div className="text-[11px] text-slate-500">Belum ada bagian (boleh dikosongkan kalau divisi ini tidak dibagi).</div>}
                  {d.bagian.map((b, i) => {
                    const n = b.asli && d.namaAsli ? anggota.filter((k) => rapikan(k.bagian) === b.asli).length : 0;
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <input
                          className={inputClass}
                          placeholder="Nama bagian"
                          value={b.nama}
                          disabled={!boleh || saving}
                          onChange={(e) => set(d.key, { bagian: d.bagian.map((x, j) => (j === i ? { ...x, nama: e.target.value } : x)) })}
                        />
                        <span className="text-[11px] text-slate-500 whitespace-nowrap w-16">{n ? `${n} orang` : ""}</span>
                        {boleh && (
                          <button onClick={() => set(d.key, { bagian: d.bagian.filter((_, j) => j !== i) })} title="Hapus bagian" className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-slate-800"><X size={14} /></button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {boleh && (
                  <button onClick={() => set(d.key, { bagian: [...d.bagian, { nama: "", asli: null }] })} className="mt-2 text-xs text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"><Plus size={12} /> Tambah bagian</button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {draft.some((d) => d.hapus) && <div className="text-xs text-amber-300 mt-3">{draft.filter((d) => d.hapus).length} divisi akan dihapus saat Simpan.</div>}
    </div>
  );
}

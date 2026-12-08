import { useState, useMemo, useEffect } from "react";
import { Undo2, X, Camera, FileText } from "lucide-react";
import { ModalShell, Field, SearchableSelect, InputTanggal, InputRupiah, inputClass } from "./ui";
import { BUKTI_ACCEPT, fileAdalahPdf } from "../lib/bukti";
import { hariIniLokal } from "../lib/tanggalLokal";
import { fmtRp, petaKasRekening, kasDariRekening, LABEL_KAS, URUTAN_KAS, rekeningEntitasSesi } from "../lib/api";

const PENYELESAIAN = [
  { key: "ganti_barang", label: "Ganti barang", hint: "Supplier mengirim barang pengganti. Pesanan pengganti otomatis dibuat di Barang Dagang (tanpa tagihan). Begitu kedatangannya dikonfirmasi sampai Selesai, retur ikut selesai otomatis." },
  { key: "uang_kembali", label: "Uang kembali", hint: "Supplier mengembalikan uang. Otomatis tercatat sebagai pemasukan di Keuangan." },
  { key: "potong_tagihan", label: "Potong tagihan / saldo", hint: "Nilai retur jadi kredit di supplier, dipakai memotong pembelian berikutnya." },
];

function BuktiInput({ files, setFiles, label }) {
  const pratinjau = useMemo(() => files.map((f) => (fileAdalahPdf(f) ? null : URL.createObjectURL(f))), [files]);
  useEffect(() => () => pratinjau.forEach((u) => u && URL.revokeObjectURL(u)), [pratinjau]);
  return (
    <div className="mb-3">
      <div className="text-xs text-md-on-surface-variant mb-1">{label}</div>
      <label className="flex items-center justify-center gap-2 border border-dashed border-slate-700 hover:border-amber-500/60 rounded-lg px-3 py-4 text-xs text-slate-400 hover:text-slate-200 cursor-pointer">
        <Camera size={16} /> Pilih foto atau PDF
        <input
          type="file"
          accept={BUKTI_ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => {
            const berkas = Array.from(e.target.files || []); setFiles((l) => [...l, ...berkas]);
            e.target.value = "";
          }}
        />
      </label>
      {files.length > 0 && (
        <div className="grid grid-cols-4 gap-2 mt-2">
          {files.map((f, i) => (
            <div key={i} className="relative h-20 rounded-lg overflow-hidden border border-slate-700 bg-slate-950 flex items-center justify-center">
              {pratinjau[i] ? (
                <img src={pratinjau[i]} alt={f.name} className="w-full h-full object-cover" />
              ) : (
                <div className="flex flex-col items-center gap-1 px-1 text-slate-400">
                  <FileText size={18} />
                  <span className="text-[9px] truncate max-w-full">{f.name}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => setFiles((l) => l.filter((_, j) => j !== i))}
                className="absolute top-1 right-1 bg-black/70 hover:bg-red-500 text-white rounded-full p-0.5"
                title="Buang"
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// mode "ajukan"    : retur baru diajukan ke supplier, hasilnya BELUM diketahui.
// mode "selesaikan": hasil dari supplier sudah ada -> pilih penyelesaiannya.
// items = baris barang_rusak (di mode ajukan sudah membawa .supplier dari bon asalnya).
export default function ReturSupplierForm({ mode = "ajukan", items, retur, suppliers, master, onClose, onSubmit, saving }) {
  const ajukan = mode === "ajukan";
  const [tanggal, setTanggal] = useState(hariIniLokal());
  const [supplier, setSupplier] = useState(retur?.supplier || "");
  // Mode ajukan: pilihan boleh campur banyak supplier -> otomatis dipisah per supplier
  // (satu retur + satu surat tiap supplier). Catatan yang supplier-nya belum diketahui
  // (bon asal tidak ketemu) diberi supplier lewat satu pilihan di bawah.
  const [supplierTanpa, setSupplierTanpa] = useState("");
  const adaTanpa = items.some((r) => !r.supplier);
  const grup = useMemo(() => {
    const m = new Map();
    items.forEach((r) => {
      const k = r.supplier || supplierTanpa || "";
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    });
    return [...m].map(([sup, its]) => ({ supplier: sup, items: its }));
  }, [items, supplierTanpa]);
  const [penyelesaian, setPenyelesaian] = useState("ganti_barang");
  // Harga dari supplier = harga per pcs saat barang datang (items.harga) x qty reject.
  const hargaTotal = items.reduce((sum, r) => sum + (Number(r.qty) || 0) * (Number(r.harga_supplier) || 0), 0);
  const [nilai, setNilai] = useState(!retur || hargaTotal <= 0 ? "" : hargaTotal);
  const [rekening, setRekening] = useState("");
  const [catatan, setCatatan] = useState("");
  const [fotoList, setFotoList] = useState([]);

  const totalQty = items.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const butuhNilai = !ajukan && penyelesaian !== "ganti_barang";
  const petaKas = petaKasRekening(master?.kas_grup);
  // Hanya rekening milik PT akun yang login (bukan rekening semua PT).
  const rekeningOptions = rekeningEntitasSesi(master)
    .map((r) => ({ value: r.kode, label: `${r.label} (${r.kode})`, group: LABEL_KAS[kasDariRekening(petaKas, r.kode)] }))
    .sort((a, b) => URUTAN_KAS.findIndex((k) => LABEL_KAS[k] === a.group) - URUTAN_KAS.findIndex((k) => LABEL_KAS[k] === b.group));
  const supplierOptions = (suppliers || []).map((s) => ({ value: s.nama, label: s.nama }));
  if (supplier && !supplierOptions.some((o) => o.value === supplier)) supplierOptions.unshift({ value: supplier, label: supplier });

  const valid = ajukan
    ? !grup.some((g) => !g.supplier)
    : !!supplier && (!butuhNilai || Number(nilai) > 0) && (penyelesaian !== "uang_kembali" || !!rekening);
  const hint = PENYELESAIAN.find((p) => p.key === penyelesaian)?.hint;

  return (
    <ModalShell title={ajukan ? "Ajukan Retur ke Supplier" : `Selesaikan Retur ${retur?.kode_retur || ""}`} onClose={onClose} konfirmasiTutup>
      {ajukan ? (
        <>
          <div className="text-[11px] text-slate-500 mb-1">
            {items.length} catatan · total {totalQty}x · {grup.length} supplier
            {grup.length > 1 ? ` → ${grup.length} retur & ${grup.length} surat terpisah` : ""}
          </div>
          <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 max-h-48 overflow-y-auto">
            {grup.map((g, gi) => (
              <div key={gi} className={gi > 0 ? "mt-2 pt-2 border-t border-slate-800" : ""}>
                <div className="flex justify-between text-[11px] font-semibold text-amber-400">
                  <span>{g.supplier || "Supplier belum diketahui"}</span>
                  <span>{g.items.reduce((a, r) => a + (Number(r.qty) || 0), 0)}x</span>
                </div>
                {g.items.map((r) => (
                  <div key={r.id} className="flex justify-between text-xs py-0.5">
                    <span className="font-mono text-slate-300">
                      {r.sku}
                      {r.model_supplier ? <span className="text-slate-500"> · {r.model_supplier}</span> : null}
                    </span>
                    <span className="text-red-400">{r.qty}x</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          {adaTanpa && (
            <Field label="Supplier untuk catatan yang belum diketahui supplier-nya">
              <SearchableSelect value={supplierTanpa} onChange={setSupplierTanpa} options={supplierOptions} placeholder="Pilih supplier…" />
            </Field>
          )}
        </>
      ) : (
        <>
          <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 max-h-36 overflow-y-auto">
            <div className="text-[11px] text-slate-500 mb-1">{items.length} catatan · total {totalQty}x</div>
            {items.map((r) => (
              <div key={r.id} className="flex justify-between text-xs py-0.5">
                <span className="font-mono text-slate-300">{r.sku}</span>
                <span className="text-red-400">
                  {r.qty}x
                  {Number(r.harga_supplier) > 0 ? <span className="text-slate-500"> · @{fmtRp(Number(r.harga_supplier))} = {fmtRp((Number(r.qty) || 0) * Number(r.harga_supplier))}</span> : null}
                </span>
              </div>
            ))}
            {hargaTotal > 0 && (
              <div className="flex justify-between text-xs pt-1 mt-1 border-t border-slate-800 text-slate-300">
                <span>Total harga dari supplier</span>
                <span className="font-semibold">{fmtRp(hargaTotal)}</span>
              </div>
            )}
          </div>
          <Field label="Supplier">
            <div className={`${inputClass} opacity-70`}>{supplier || "—"}</div>
          </Field>
        </>
      )}

      <Field label={ajukan ? "Tanggal diajukan" : "Tanggal hasil diterima"}>
        <InputTanggal value={tanggal} onChange={setTanggal} />
      </Field>

      {ajukan ? (
        <div className="text-[11px] text-slate-500 mb-3">
          Setelah disimpan, surat retur dibuat otomatis untuk dicetak atau dikirim ke supplier (satu surat per supplier). Hasil dari supplier (ganti barang / uang kembali / potong tagihan) dipilih nanti, saat sudah diketahui.
        </div>
      ) : (
        <>
          <Field label="Hasil dari supplier">
            <div className="grid grid-cols-3 gap-1.5">
              {PENYELESAIAN.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPenyelesaian(p.key)}
                  className={`px-2 py-2 rounded-lg text-xs border ${
                    penyelesaian === p.key ? "border-amber-500 text-amber-400 bg-amber-500/10" : "border-slate-800 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5">{hint}</div>
          </Field>

          {butuhNilai && (
            <Field label="Nilai (Rp)">
              <InputRupiah value={nilai} onChange={setNilai} className={inputClass} placeholder="0" />
              <div className="text-[11px] text-slate-500 mt-1">
                {hargaTotal > 0
                  ? "Terisi otomatis dari harga barang datang x qty reject. Ubah kalau supplier memberi nilai lain."
                  : "Harga dari supplier tidak ditemukan untuk barang ini, isi manual."}
              </div>
            </Field>
          )}

          {penyelesaian === "uang_kembali" && (
            <Field label="Uang masuk ke rekening">
              <SearchableSelect value={rekening} onChange={setRekening} options={rekeningOptions} placeholder="Pilih rekening…" />
            </Field>
          )}
        </>
      )}

      {ajukan && (
        <Field label="Catatan (opsional)">
          <input className={inputClass} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Mis. dititip lewat sales, resi pengiriman…" />
        </Field>
      )}

      {!ajukan && <BuktiInput files={fotoList} setFiles={setFotoList} label="Foto bukti hasil (opsional)" />}

      <button
        disabled={!valid || saving}
        onClick={() => onSubmit({ grup, tanggal, supplier, penyelesaian, nilai: butuhNilai ? Number(nilai) : 0, rekening, catatan: catatan.trim(), fotoList })}
        className="w-full flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm py-2.5 rounded-lg"
      >
        <Undo2 size={14} />
        {saving ? "Menyimpan…" : ajukan ? (grup.length > 1 ? `Ajukan ${grup.length} Retur` : "Ajukan Retur") : `Simpan Hasil${butuhNilai && Number(nilai) > 0 ? ` (${fmtRp(Number(nilai))})` : ""}`}
      </button>
    </ModalShell>
  );
}

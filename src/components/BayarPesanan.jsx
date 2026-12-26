import { useEffect, useState } from "react";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../lib/api";
import { gambarKecil } from "../lib/gambarKecil";

const fmtRp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const H = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" };

async function rpc(nama, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nama}`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const isi = await res.json().catch(() => null);
  if (!res.ok) throw new Error(isi?.code === "P0001" ? isi.message : "Gagal, coba lagi.");
  return isi;
}

// Cara bayar untuk pembeli: rekening, QRIS statis, dan unggah bukti.
export default function BayarPesanan({ nomor, wa: waAwal = "" }) {
  const [wa, setWa] = useState(waAwal);
  const [info, setInfo] = useState(null);
  const [cara, setCara] = useState(null);
  const [proses, setProses] = useState(false);
  const [galat, setGalat] = useState("");
  const [pesan, setPesan] = useState("");
  const [bukti, setBukti] = useState(null); // foto terpilih, belum dikirim: { metode, data }
  const [ulang, setUlang] = useState(false); // pembeli mau mengganti bukti yang sudah terkirim

  const buka = async (w) => {
    setProses(true); setGalat("");
    try {
      const i = await rpc("info_pesanan_web", { p_nomor: nomor, p_wa: w });
      const res = await fetch(`${SUPABASE_URL}/rest/v1/toko_pembayaran?entitas=eq.${encodeURIComponent(i.entitas)}&select=rekening,qris`, { headers: H });
      const [tp] = (await res.json().catch(() => [])) || [];
      setInfo(i); setCara(tp || { rekening: [], qris: null });
    } catch (e) { setGalat(e.message); } finally { setProses(false); }
  };
  useEffect(() => { if (waAwal) buka(waAwal); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pilih = async (e, metode) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setProses(true); setGalat(""); setPesan("");
    try {
      setBukti({ metode, data: await gambarKecil(f) });
    } catch (er) { setGalat(er.message); } finally { setProses(false); }
  };
  const kirim = async () => {
    setProses(true); setGalat(""); setPesan("");
    try {
      await rpc("kirim_bukti_bayar", { p_nomor: nomor, p_wa: wa, p_bukti: bukti.data, p_metode: bukti.metode });
      setInfo({ ...info, bayar: "menunggu_cek" });
      setBukti(null); setUlang(false);
    } catch (er) { setGalat(er.message); } finally { setProses(false); }
  };
  const salin = (t) => navigator.clipboard?.writeText(t).then(() => setPesan("Nomor rekening disalin."), () => {});

  if (!info) {
    return (
      <form className="text-left space-y-2" onSubmit={(e) => { e.preventDefault(); buka(wa); }}>
        <p className="text-sm">Pesanan <b>{nomor}</b>. Masukkan nomor WhatsApp yang dipakai saat memesan.</p>
        <input type="tel" value={wa} onChange={(e) => setWa(e.target.value)} className="w-full rounded-lg border border-stone-300 bg-white text-stone-900 px-3 py-2 text-base" />
        {galat && <p role="alert" className="text-sm text-red-600">{galat}</p>}
        <button disabled={proses} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3 disabled:opacity-60">{proses ? "Memuat…" : "Lihat tagihan"}</button>
      </form>
    );
  }
  const total = Number(info.total) + Number(info.ongkir);
  const tombolFoto = (m) => (
    <>
      {bukti?.metode === m && <img src={bukti.data} alt="Pratinjau bukti bayar" className="max-h-64 max-w-full mx-auto mt-2 rounded-lg border border-stone-200" />}
      <label className="block w-full text-center rounded-xl border border-[color:var(--toko,#004aad)] text-[color:var(--toko,#004aad)] font-semibold py-3 mt-2">
        {bukti?.metode === m ? "Ganti foto" : "Unggah bukti bayar"}
        <input type="file" accept="image/*" className="hidden" disabled={proses} onChange={(e) => pilih(e, m)} />
      </label>
      {bukti?.metode === m && (
        <button type="button" onClick={kirim} disabled={proses} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3 mt-2 disabled:opacity-60">
          {proses ? "Mengirim…" : "Kirim bukti"}
        </button>
      )}
    </>
  );
  // Setelah bukti terkirim, halaman tagihan berganti jadi tanda sudah dibayar.
  if (info.bayar === "menunggu_cek" && !ulang) {
    return (
      <div role="status" className="text-center space-y-3 py-6">
        <div className="mx-auto w-16 h-16 rounded-full bg-green-100 text-green-700 text-3xl flex items-center justify-center">✓</div>
        <p className="text-lg font-bold">Pesanan sudah dibayar</p>
        <p className="text-sm">Pesanan <b>{info.nomor}</b> · {fmtRp(total)}</p>
        <p className="text-sm text-amber-700">Bukti bayar sudah terkirim dan sedang dicek admin.</p>
        <button type="button" onClick={() => setUlang(true)} className="text-sm font-semibold text-[color:var(--toko,#004aad)]">Salah foto? Kirim ulang bukti</button>
      </div>
    );
  }
  return (
    <div className="text-left space-y-3">
      <div>
        <p className="font-bold">Pesanan {info.nomor}</p>
        <p className="text-sm">Barang {fmtRp(info.total)}{Number(info.ongkir) > 0 ? ` + ongkir ${fmtRp(info.ongkir)}` : ""}</p>
        <p className="text-xl font-bold">{fmtRp(total)}</p>
        {info.kurir === "GoSend" ? <p className="text-xs text-stone-600">Ongkir GoSend kamu bayar langsung ke driver saat memesan GoSend sendiri. Transfer hanya untuk harga barang.</p>
          : Number(info.ongkir) === 0 && <p className="text-xs text-stone-600">Ongkir belum dihitung. Tunggu admin mengabari total akhir sebelum transfer.</p>}
      </div>
      {info.bayar === "lunas" ? <p className="font-semibold text-green-700">Pembayaran sudah lunas. Terima kasih!</p> : (
        <>
          {cara.rekening.length > 0 && (
            <div className="space-y-2">
              <p className="font-semibold text-sm">Transfer bank</p>
              {cara.rekening.map((r, i) => (
                <div key={i} className="rounded-lg border border-stone-200 p-2 text-sm flex items-center justify-between gap-2">
                  <span><b>{r.bank}</b> {r.nomor}<br />a.n. {r.nama}</span>
                  <button type="button" onClick={() => salin(r.nomor)} className="text-[color:var(--toko,#004aad)] font-semibold shrink-0">Salin</button>
                </div>
              ))}
              {tombolFoto("transfer")}
            </div>
          )}
          {cara.qris && (
            <div>
              <p className="font-semibold text-sm">QRIS</p>
              <img src={cara.qris} alt="QRIS toko" className="w-56 max-w-full mx-auto my-2" />
              <p className="text-xs text-stone-600">Ketik nominal {fmtRp(total)} saat membayar.</p>
              {tombolFoto("qris")}
            </div>
          )}
          {!cara.rekening.length && !cara.qris && <p className="text-sm">Cara bayar belum diatur. Admin akan menghubungi lewat WhatsApp.</p>}
        </>
      )}
      {pesan && <p role="status" className="text-sm text-green-700">{pesan}</p>}
      {galat && <p role="alert" className="text-sm text-red-600">{galat}</p>}
    </div>
  );
}

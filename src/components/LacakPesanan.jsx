import { useCallback, useEffect, useState } from "react";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../lib/api";
import BayarPesanan from "./BayarPesanan";

// "Pesanan saya" untuk pembeli web jualan (/toko/<kode PT>): masuk cukup dengan nomor WhatsApp,
// tanpa akun. Data hanya lewat fungsi database pesanan_saya_web (tabel pesanan_web tetap terkunci);
// fungsi itu sudah menyamarkan alamat dan tidak mengirim bukti bayar.
const KUNCI_WA = "toko-login-wa";
const fmtRp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const fmtTgl = (t) => new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const STATUS = {
  baru: { label: "Menunggu konfirmasi", warna: "bg-amber-100 text-amber-800", info: "Admin sedang mengecek pesananmu dan menghitung ongkir. Kamu akan dikabari lewat WhatsApp." },
  dikonfirmasi: { label: "Dikonfirmasi", warna: "bg-blue-100 text-blue-800", info: "Pesananmu sudah dikonfirmasi. Silakan lanjutkan pembayaran." },
  dikirim: { label: "Dikirim", warna: "bg-indigo-100 text-indigo-800", info: "Pesananmu sedang dalam pengiriman." },
  selesai: { label: "Selesai", warna: "bg-green-100 text-green-800", info: "Pesanan selesai. Terima kasih sudah berbelanja!" },
  batal: { label: "Dibatalkan", warna: "bg-stone-200 text-stone-700", info: "Pesanan ini dibatalkan." },
};
const BAYAR = {
  belum: { label: "Belum bayar", warna: "bg-red-100 text-red-700" },
  menunggu_cek: { label: "Bukti sedang dicek", warna: "bg-amber-100 text-amber-800" },
  lunas: { label: "Lunas", warna: "bg-green-100 text-green-800" },
};
const KOLOM = "w-full rounded-lg border border-stone-300 bg-white text-stone-900 px-3 py-2 text-base";

function bacaWa() { try { return localStorage.getItem(KUNCI_WA) || ""; } catch { return ""; } }
function tulisWa(v) { try { v ? localStorage.setItem(KUNCI_WA, v) : localStorage.removeItem(KUNCI_WA); } catch { /* penyimpanan diblokir */ } }

async function ambilPesanan(entitas, wa) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/pesanan_saya_web`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_entitas: entitas, p_wa: wa }),
  });
  const isi = await res.json().catch(() => null);
  if (!res.ok) throw new Error(isi?.code === "P0001" ? isi.message : "Gagal memuat pesanan. Coba lagi.");
  return isi || [];
}

const Lencana = ({ warna, children }) => <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${warna}`}>{children}</span>;

// namaSku: Map sku -> nama produk dari katalog toko (dipakai kalau nama di pesanan kosong).
export default function LacakPesanan({ entitas, namaSku = new Map(), waToko = "", waAwal = "", akun, onMasuk }) {
  const [wa, setWa] = useState(() => bacaWa() || waAwal);
  const [masuk, setMasuk] = useState(() => !!bacaWa());
  const [daftar, setDaftar] = useState(null);
  const [galat, setGalat] = useState("");
  const [proses, setProses] = useState(false);
  const [pilih, setPilih] = useState(null); // nomor pesanan yang dibuka
  const [bayar, setBayar] = useState(false);

  const muat = useCallback(async (w) => {
    setProses(true); setGalat("");
    try {
      setDaftar(await ambilPesanan(entitas, w));
      tulisWa(w); setMasuk(true);
    } catch (e) {
      setGalat(e.message); setDaftar(null); setMasuk(false);
    } finally { setProses(false); }
  }, [entitas]);

  useEffect(() => { if (masuk && wa && daftar === null) muat(wa); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const keluar = () => { tulisWa(""); setMasuk(false); setDaftar(null); setPilih(null); setBayar(false); setGalat(""); };

  if (!masuk || !daftar) {
    return (
      <form className="text-left space-y-3 pb-2" onSubmit={(e) => { e.preventDefault(); muat(wa); }}>
        <p className="text-sm text-stone-600">Masukkan nomor WhatsApp yang kamu pakai saat memesan untuk melihat status pesananmu.</p>
        <input type="tel" inputMode="tel" autoComplete="tel" placeholder="08123456789" value={wa} onChange={(e) => setWa(e.target.value)} className={KOLOM} />
        {galat && <p role="alert" className="text-sm text-red-600">{galat}</p>}
        <button disabled={proses || wa.replace(/\D/g, "").length < 9} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3 disabled:opacity-60">{proses ? "Memuat…" : "Lihat pesanan saya"}</button>
      </form>
    );
  }

  const p = daftar.find((x) => x.nomor === pilih);

  if (p && bayar) {
    return (
      <div className="text-left space-y-3 pb-2">
        <button onClick={() => { setBayar(false); muat(wa); }} className="text-sm text-[color:var(--toko,#004aad)] font-semibold">← Kembali ke pesanan</button>
        {akun ? <BayarPesanan nomor={p.nomor} wa={wa} /> : <button onClick={onMasuk} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3">Masuk untuk membayar</button>}
      </div>
    );
  }

  if (p) {
    const st = STATUS[p.status] || { label: p.status, warna: "bg-stone-200 text-stone-700", info: "" };
    const by = BAYAR[p.bayar] || BAYAR.belum;
    const gosend = p.kurir === "GoSend";
    const total = Number(p.total) + Number(p.ongkir || 0);
    const bolehBayar = p.status !== "baru" && p.status !== "batal" && p.bayar !== "lunas";
    return (
      <div className="text-left space-y-3 pb-2 text-sm">
        <button onClick={() => setPilih(null)} className="text-[color:var(--toko,#004aad)] font-semibold">← Semua pesanan</button>
        <div>
          <p className="font-bold text-base">{p.nomor}</p>
          <p className="text-stone-500">{fmtTgl(p.dibuat)}</p>
        </div>
        <div className="flex flex-wrap gap-2"><Lencana warna={st.warna}>{st.label}</Lencana><Lencana warna={by.warna}>{by.label}</Lencana></div>
        {st.info && <p className="text-stone-700">{st.info}</p>}

        <ul className="border-y border-stone-200 py-2 space-y-1">
          {(p.item || []).map((i) => (
            <li key={i.sku} className="flex justify-between gap-3">
              <span>{i.qty} x {(i.nama || "").trim() || namaSku.get(i.sku) || i.sku}</span>
              <span className="shrink-0">{fmtRp(Number(i.harga) * Number(i.qty))}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-between"><span>Barang</span><span>{fmtRp(p.total)}</span></div>
        {gosend ? <p className="text-stone-600">Ongkir GoSend kamu bayar langsung ke driver.</p>
          : Number(p.ongkir) > 0 ? <div className="flex justify-between"><span>Ongkir</span><span>{fmtRp(p.ongkir)}</span></div>
          : p.status === "baru" && <p className="text-stone-600">Ongkir belum dihitung.</p>}
        {!gosend && Number(p.ongkir) > 0 && <div className="flex justify-between font-bold text-base"><span>Total</span><span>{fmtRp(total)}</span></div>}

        <div className="space-y-1">
          <p><span className="text-stone-500">Dikirim ke:</span> {p.nama}, {p.alamat_samar}</p>
          {p.kurir && <p><span className="text-stone-500">Kurir:</span> {p.kurir}</p>}
          {p.resi && <p><span className="text-stone-500">Nomor resi:</span> <b>{p.resi}</b> <button type="button" onClick={() => navigator.clipboard?.writeText(p.resi)} className="text-[color:var(--toko,#004aad)] font-semibold ml-1">Salin</button></p>}
          {p.dikirim_pada && <p><span className="text-stone-500">Dikirim pada:</span> {fmtTgl(p.dikirim_pada)}</p>}
        </div>

        {bolehBayar && <button onClick={() => setBayar(true)} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3">{p.bayar === "menunggu_cek" ? "Lihat pembayaran" : "Bayar sekarang"}</button>}
        {waToko && <a href={`https://wa.me/${waToko}?text=${encodeURIComponent(`Halo, saya mau tanya pesanan ${p.nomor}`)}`} className="block text-center rounded-xl border border-[color:var(--toko,#004aad)] text-[color:var(--toko,#004aad)] font-semibold py-3">Tanya admin lewat WhatsApp</a>}
      </div>
    );
  }

  return (
    <div className="text-left space-y-3 pb-2">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-stone-600">Nomor {wa}</span>
        <span className="flex gap-3">
          <button onClick={() => muat(wa)} disabled={proses} className="text-[color:var(--toko,#004aad)] font-semibold">{proses ? "Memuat…" : "Muat ulang"}</button>
          <button onClick={keluar} className="text-stone-500 font-semibold">Keluar</button>
        </span>
      </div>
      {galat && <p role="alert" className="text-sm text-red-600">{galat}</p>}
      {daftar.length === 0 && <p className="text-center text-stone-500 py-8">Belum ada pesanan dengan nomor ini. Pastikan nomornya sama dengan yang dipakai saat memesan.</p>}
      {daftar.map((x) => {
        const st = STATUS[x.status] || { label: x.status, warna: "bg-stone-200 text-stone-700" };
        const by = BAYAR[x.bayar] || BAYAR.belum;
        return (
          <button key={x.nomor} onClick={() => setPilih(x.nomor)} className="w-full text-left rounded-xl border border-stone-200 p-3 space-y-1.5">
            <div className="flex justify-between gap-2 font-semibold"><span>{x.nomor}</span><span>{fmtRp(Number(x.total) + Number(x.ongkir || 0))}</span></div>
            <div className="text-xs text-stone-500">{fmtTgl(x.dibuat)}</div>
            <div className="flex flex-wrap gap-2"><Lencana warna={st.warna}>{st.label}</Lencana><Lencana warna={by.warna}>{by.label}</Lencana></div>
          </button>
        );
      })}
    </div>
  );
}

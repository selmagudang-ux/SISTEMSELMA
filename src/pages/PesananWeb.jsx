import { useCallback, useEffect, useState } from "react";
import { entitasBacaSaatIni } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";
import { getSession } from "../lib/auth";
import { bisa } from "../lib/constants";
import PelangganWeb from "./PelangganWeb";
import PengaturanPesananWeb from "./PengaturanPesananWeb";
import PengaturanTampilanWeb from "./PengaturanTampilanWeb";
import LaporanPesananWeb from "./LaporanPesananWeb";

// Alamat web jualan publik; dipakai di tautan tagihan yang dikirim ke pembeli.
const TOKO_ORIGIN = "https://selmastore.vercel.app";
const GOSEND = "GoSend";
const BAYAR = { belum: "Belum bayar", menunggu_cek: "Bukti perlu dicek", lunas: "Lunas" };

const fmtRp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const STATUS = { baru: "Menunggu konfirmasi", dikonfirmasi: "Dikonfirmasi", dikirim: "Dikirim", selesai: "Selesai", batal: "Batal" };
const KOLOM = "w-full rounded-lg border border-slate-500 bg-transparent px-2 py-1.5";

export default function PesananWeb({ showToast, sub = "pesanan" }) {
  if (sub === "laporan") return <LaporanPesananWeb />;
  if (sub === "pengaturan") return <PengaturanPesananWeb showToast={showToast} />;
  if (sub === "tampilan") return <PengaturanTampilanWeb showToast={showToast} />;
  if (sub === "pelanggan") return <PelangganWeb />;
  if (sub === "pin") {
    return (
      <div className="max-w-md">
        <h1 className="text-lg font-bold mb-1">Reset PIN Pelanggan</h1>
        <p className="text-sm text-slate-400 mb-4">Untuk pelanggan toko web yang lupa PIN. Masukkan nomor WA yang mengirim permintaan.</p>
        <ResetPin entitas={entitasBacaSaatIni()} />
      </div>
    );
  }
  return <DaftarPesanan showToast={showToast} />;
}

// Lupa PIN pelanggan toko web. Admin memilih dari daftar (bernama), tidak mereset dari nomor yang diketik langsung.
function ResetPin({ entitas }) {
  const [minta, setMinta] = useState(null); // permintaan masuk
  const [wa, setWa] = useState("");
  const [cari, setCari] = useState(null);
  const [hasil, setHasil] = useState(null);
  const [galat, setGalat] = useState("");
  const boleh = ["owner", "superadmin", "superappa"].includes(getSession()?.role);

  const rpc = (nama, body) => panggil(`rpc/${nama}`, { method: "POST", body: JSON.stringify(body) });
  const muat = useCallback(
    (nomor = null) => panggil("rpc/web_daftar_reset", { method: "POST", body: JSON.stringify({ p_entitas: entitas || null, p_wa: nomor }) }),
    [entitas]
  );
  const muatMinta = useCallback(() => muat().then(setMinta).catch((e) => setGalat(e.message)), [muat]);
  useEffect(() => { if (boleh) muatMinta(); }, [boleh, muatMinta]);

  if (!boleh) return <p className="text-sm">Hanya owner dan superadmin yang bisa mereset PIN.</p>;

  const reset = async (a) => {
    if (!window.confirm(`Reset PIN akun ${a.nama} (${a.wa})?`)) return;
    try {
      setHasil(await rpc("web_reset_pin", { p_wa: a.wa, p_entitas: a.entitas }));
      setCari(null);
      muatMinta();
    } catch (e) {
      setGalat(e.message);
    }
  };

  const baris = (a) => (
    <div key={a.entitas + a.wa} className="flex items-center justify-between gap-3 border border-slate-700 rounded-lg px-3 py-2 mb-2">
      <div>
        <p className="font-semibold">{a.nama} <span className="text-slate-400 font-normal">· {a.entitas}</span></p>
        <p className="text-slate-400">{a.wa}{a.minta ? ` · diminta ${new Date(a.minta).toLocaleString("id-ID")}` : ""}</p>
      </div>
      <button type="button" onClick={() => reset(a)} className="rounded-lg border border-slate-500 px-3 py-1.5 whitespace-nowrap">Reset PIN</button>
    </div>
  );

  return (
    <div className="text-sm">
      {galat && <p className="text-red-400 mb-2">{galat}</p>}
      {hasil?.pin && (
        <p className="mb-3">
          PIN baru {hasil.nama}: <b>{hasil.pin}</b>{" "}
          <a className="underline" target="_blank" rel="noreferrer" href={`https://wa.me/${hasil.wa}?text=${encodeURIComponent(`Halo ${hasil.nama}, PIN baru akun toko kamu: ${hasil.pin}`)}`}>Kirim lewat WhatsApp</a>
        </p>
      )}
      <div className="flex justify-between mb-2">
        <p className="font-semibold">Permintaan masuk</p>
        <button type="button" className="underline" onClick={muatMinta}>Muat ulang</button>
      </div>
      {minta?.length === 0 && <p className="text-slate-400 mb-2">Belum ada permintaan.</p>}
      {minta?.map(baris)}

      <p className="font-semibold mt-4 mb-2">Cari manual</p>
      <form className="flex gap-2 mb-2" onSubmit={(e) => { e.preventDefault(); muat(wa).then(setCari).catch((er) => setGalat(er.message)); }}>
        <input className={KOLOM} type="tel" required value={wa} onChange={(e) => { setWa(e.target.value); setCari(null); }} placeholder="Nomor WA pelanggan" />
        <button className="rounded-lg border border-slate-500 px-3">Cari</button>
      </form>
      {cari?.length === 0 && <p className="text-slate-400">Nomor ini belum terdaftar.</p>}
      {cari?.map(baris)}
    </div>
  );
}

// Tahap kerja = gabungan status pesanan dan status bayar.
const TAHAP = { baru: "Baru", bayar: "Menunggu bayar", cek: "Perlu dicek", kemas: "Dikemas", dikirim: "Dikirim", selesai: "Selesai", batal: "Batal" };
const tahapDari = (p) => (p.status !== "dikonfirmasi" ? p.status : p.bayar === "lunas" ? "kemas" : p.bayar === "menunggu_cek" ? "cek" : "bayar");
const aman = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Lembar ambil barang + label alamat, satu pesanan per blok.
function cetakKemas(daftar) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<title>Daftar kemas</title><style>body{font:13px sans-serif}section{border:1px dashed #000;padding:10px;margin-bottom:10px;break-inside:avoid}td{border:1px solid #999;padding:3px 8px}table{border-collapse:collapse;width:100%}</style>${daftar
    .map((p) => `<section><b>${aman(p.nomor)}</b> · ${aman(p.kurir || "")}<br><b>${aman(p.nama)}</b> (${aman(p.wa)})<br>${aman(p.alamat)}${p.catatan ? `<br>Catatan: ${aman(p.catatan)}` : ""}<table>${p.item
      .map((i) => `<tr><td width="30">&#9744;</td><td>${aman(i.sku)}</td><td>${aman(i.nama)}</td><td width="40">${aman(i.qty)}</td></tr>`)
      .join("")}</table></section>`)
    .join("")}`);
  w.document.close();
  w.print();
}

function DaftarPesanan({ showToast }) {
  const [daftar, setDaftar] = useState(null);
  const [tahap, setTahap] = useState("baru");
  const [galat, setGalat] = useState("");
  const [draf, setDraf] = useState({}); // isian ongkir/kurir/resi per pesanan
  const [lihat, setLihat] = useState(null); // gambar bukti bayar yang dibuka
  const [buka, setBuka] = useState(null); // id pesanan yang detailnya terbuka
  const [cari, setCari] = useState("");
  const [batas, setBatas] = useState(20); // jumlah baris yang ditampilkan
  const ent = entitasBacaSaatIni();

  const muat = useCallback(async () => {
    setGalat("");
    try {
      const filter = ent ? `&entitas=eq.${encodeURIComponent(ent)}` : "";
      // Semua yang masih berjalan diambil sekaligus supaya tiap tab punya angka.
      const ambil = (st, n) => panggil(`pesanan_web?select=*&status=in.(${st})${filter}&order=dibuat.desc&limit=${n}`);
      const [jalan, lama] = await Promise.all([
        ambil("baru,dikonfirmasi,dikirim", 500),
        tahap === "selesai" || tahap === "batal" ? ambil(tahap, 100) : [],
      ]);
      setDaftar([...jalan, ...lama]);
      window.dispatchEvent(new Event("selma:pesanan-web-berubah")); // segarkan badge notifikasi di sidebar
    } catch (e) {
      setGalat(e.message);
    }
  }, [tahap, ent]);
  useEffect(() => { setDaftar(null); muat(); }, [muat]);
  useEffect(() => { // pesanan baru masuk saat halaman ini terbuka: daftar ikut dimuat ulang
    window.addEventListener("selma:pesanan-web-masuk", muat);
    return () => window.removeEventListener("selma:pesanan-web-masuk", muat);
  }, [muat]);

  const nilai = (p, k) => draf[p.id]?.[k] ?? (k === "ongkir" ? (p.ongkir ? String(Number(p.ongkir)) : "") : p[k] || "");
  const isi = (p, k, v) => setDraf((d) => ({ ...d, [p.id]: { ...d[p.id], [k]: v } }));

  // Jendela WhatsApp dibuka SEBELUM menyimpan, supaya tidak diblokir browser.
  const konfirmasiDanTagih = async (p) => {
    const gosend = nilai(p, "kurir") === GOSEND;
    const ongkir = gosend ? 0 : Number(String(nilai(p, "ongkir")).replace(/\D/g, "")) || 0;
    if (!gosend && !ongkir && !window.confirm("Ongkir masih kosong. Lanjutkan tanpa ongkir?")) return;
    const wa = window.open("", "_blank");
    const ok = await ubah(p, "dikonfirmasi");
    if (!wa) return;
    if (ok) wa.location.href = tagihan({ ...p, ongkir, kurir: nilai(p, "kurir").trim() });
    else wa.close();
  };

  const kabari = async (p) => {
    const wa = window.open("", "_blank");
    const resi = nilai(p, "resi").trim();
    if (p.kurir !== GOSEND && resi !== (p.resi || "")) await simpanResi(p);
    const teks = `Halo ${p.nama}, pesanan ${p.nomor} sudah dikirim via ${p.kurir}.${resi ? ` No. resi: ${resi}.` : ""} Terima kasih sudah berbelanja.`;
    if (wa) wa.location.href = `https://wa.me/${p.wa.replace(/\D/g, "").replace(/^0/, "62")}?text=${encodeURIComponent(teks)}`;
  };

  const ubah = async (p, baru) => {
    if (baru === "batal" && !window.confirm(`Batalkan pesanan ${p.nomor}?${p.stok_dipotong ? " Stok akan dikembalikan." : ""}`)) return;
    const data = { status: baru };
    if (p.status === "baru" || p.status === "dikonfirmasi") {
      const gosend = nilai(p, "kurir") === GOSEND;
      // GoSend dipesan pembeli sendiri: ongkirnya dibayar pembeli ke driver, bukan lewat toko.
      data.ongkir = gosend ? 0 : Number(String(nilai(p, "ongkir")).replace(/\D/g, "")) || 0;
      data.kurir = nilai(p, "kurir").trim() || null;
    }
    if (baru === "dikirim") {
      if (p.bayar !== "lunas" && !window.confirm("Pesanan ini belum lunas. Tetap tandai dikirim?")) return;
      if (!data.kurir) return showToast?.("Isi kurir dulu.", "err");
      data.dikirim_pada = new Date().toISOString();
    }
    try {
      const hasil = await panggil(`pesanan_web?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify(data) });
      if (!hasil?.length) throw new Error("Tidak punya akses mengubah pesanan ini.");
      muat();
      return true;
    } catch (e) {
      showToast?.(e.message, "err");
    }
  };

  // Resi baru ada setelah barang diserahkan ke kurir, jadi diisi belakangan (status Dikirim).
  const simpanResi = async (p) => {
    try {
      const hasil = await panggil(`pesanan_web?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ resi: nilai(p, "resi").trim() || null }) });
      if (!hasil?.length) throw new Error("Tidak punya akses mengubah pesanan ini.");
      showToast?.("Resi disimpan.");
      muat();
    } catch (e) { showToast?.(e.message, "err"); }
  };

  const ubahBayar = async (p, bayar) => {
    const data = bayar === "lunas" ? { bayar, dibayar_pada: new Date().toISOString() } : { bayar: "belum", bukti_bayar: null };
    try {
      const hasil = await panggil(`pesanan_web?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify(data) });
      if (!hasil?.length) throw new Error("Tidak punya akses mengubah pesanan ini.");
      muat();
    } catch (e) { showToast?.(e.message, "err"); }
  };
  const lihatBukti = async (p) => {
    try { const [r] = await panggil(`pesanan_web?id=eq.${p.id}&select=bukti_bayar`); setLihat(r?.bukti_bayar || null); } catch (e) { showToast?.(e.message, "err"); }
  };
  const tagihan = (p) => {
    const total = Number(p.total) + Number(p.ongkir || 0);
    const harga = p.kurir === GOSEND
      ? `Barang ${fmtRp(p.total)}. Ongkir GoSend kamu bayar langsung ke driver (kamu yang memesan GoSend setelah kami kabari barang siap).`
      : `Barang ${fmtRp(p.total)} + ongkir ${fmtRp(p.ongkir)} = ${fmtRp(total)}.`;
    const teks = `Halo ${p.nama}, pesanan ${p.nomor} sudah kami konfirmasi.\n${harga}\nMohon dibayar dalam 24 jam ya.\nCara bayar dan unggah bukti: ${TOKO_ORIGIN}/toko/${encodeURIComponent(p.entitas.toLowerCase())}?bayar=${p.nomor}`;
    return `https://wa.me/${p.wa.replace(/\D/g, "").replace(/^0/, "62")}?text=${encodeURIComponent(teks)}`;
  };

  const bolehHapus = bisa(getSession()?.role, "pesananweb.hapus");
  const hapus = async (p) => {
    if (!window.confirm(`Hapus permanen pesanan ${p.nomor} (${p.nama})? Tidak bisa dikembalikan.${p.stok_dipotong ? " Stok akan dikembalikan." : ""} Data pesanan dan bukti bayarnya ikut hilang.`)) return;
    try {
      const hasil = await panggil(`pesanan_web?id=eq.${p.id}`, { method: "DELETE" });
      if (!hasil?.length) throw new Error("Tidak bisa dihapus. Cek izin akunmu.");
      muat();
    } catch (e) { showToast?.(e.message, "err"); }
  };

  const aktif = (p) => p.status === "baru" || p.status === "dikonfirmasi";
  const kunci = cari.trim().toLowerCase();
  const cocok = (daftar || []).filter((p) => tahapDari(p) === tahap && (!kunci || `${p.nomor} ${p.nama} ${p.wa}`.toLowerCase().includes(kunci)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {Object.entries(TAHAP).map(([k, v]) => {
          const n = k === "selesai" || k === "batal" ? 0 : (daftar || []).filter((p) => tahapDari(p) === k).length;
          return (
            <button key={k} onClick={() => { setTahap(k); setBuka(null); setBatas(20); }} className={`rounded-full border px-3 py-1.5 text-sm ${tahap === k ? "bg-blue-600 border-blue-600 text-white" : "border-slate-500"}`}>
              {v}{n > 0 && <b className="ml-1.5">{n}</b>}
            </button>
          );
        })}
        <button onClick={muat} className="rounded-full border border-slate-500 px-3 py-1.5 text-sm">Muat ulang</button>
      </div>
      {lihat && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setLihat(null)}>
          <img src={lihat} alt="Bukti bayar" className="max-h-full max-w-full bg-white" />
        </div>
      )}
      <input value={cari} onChange={(e) => { setCari(e.target.value); setBatas(20); }} placeholder="Cari nomor, nama, atau WA" className={`${KOLOM} max-w-sm text-sm`} />
      {galat && <p className="text-sm text-red-500">{galat}</p>}
      {!galat && !daftar && <p className="text-sm">Memuat…</p>}
      {daftar && !cocok.length && <p className="text-sm">{kunci ? "Tidak ada pesanan yang cocok di tahap ini." : "Tidak ada pesanan di tahap ini."}</p>}
      {tahap === "kemas" && daftar?.some((p) => tahapDari(p) === "kemas") && (
        <button onClick={() => cetakKemas(daftar.filter((p) => tahapDari(p) === "kemas"))} className="rounded-lg border border-slate-500 px-3 py-1.5 text-sm">Cetak semua daftar kemas</button>
      )}
      {cocok.slice(0, batas).map((p) => (
        <div key={p.id} className="rounded-xl border border-slate-500/40 p-3 text-sm space-y-1">
          <button type="button" aria-expanded={buka === p.id} onClick={() => setBuka(buka === p.id ? null : p.id)} className="w-full flex items-center justify-between gap-3 text-left">
            <span className="min-w-0">
              <span className="block font-semibold">{p.nomor} · {p.nama}</span>
              <span className="block text-xs opacity-70">{new Date(p.dibuat).toLocaleString("id-ID")} · {BAYAR[p.bayar]}</span>
            </span>
            <span className="shrink-0 font-semibold">{fmtRp(Number(p.total) + Number(p.ongkir || 0))} {buka === p.id ? "▴" : "▾"}</span>
          </button>
          {buka === p.id && (<>
          <a className="underline" target="_blank" rel="noreferrer" href={`https://wa.me/${p.wa.replace(/^0/, "62")}`}>{p.wa}</a>
          <div>{p.alamat}</div>
          {p.catatan && <div>Catatan: {p.catatan}</div>}
          <ul className="border-t border-slate-500/30 pt-1">
            {p.item.map((i, n) => <li key={`${i.sku}-${n}`}>{i.qty} x {i.nama} ({i.sku}) @ {fmtRp(i.harga)}</li>)}
          </ul>
          <div>{p.stok_dipotong && <span className="text-xs mr-2">Stok sudah dipotong.</span>}Barang {fmtRp(p.total)}{Number(p.ongkir) > 0 && <> + ongkir {fmtRp(p.ongkir)}</>}</div>
          <div>Pembayaran: <b>{BAYAR[p.bayar]}</b>{p.metode && ` (${p.metode})`}</div>
          {aktif(p) && (
            <div className="space-y-2 pt-1">
              <label className="block text-xs">Pengiriman
                <select value={nilai(p, "kurir") === GOSEND ? "gosend" : "ekspedisi"} onChange={(e) => isi(p, "kurir", e.target.value === "gosend" ? GOSEND : "")} className={KOLOM}>
                  <option value="ekspedisi">Ekspedisi (ongkir dihitung toko)</option>
                  <option value="gosend">GoSend (dipesan pembeli sendiri)</option>
                </select>
              </label>
              {nilai(p, "kurir") === GOSEND ? (
                <p className="text-xs">Ongkir dibayar pembeli langsung ke driver. Setelah barang siap, kabari pembeli agar memesan GoSend.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">Ongkir<input inputMode="numeric" value={nilai(p, "ongkir")} onChange={(e) => isi(p, "ongkir", e.target.value)} className={KOLOM} /></label>
                  <label className="text-xs">Kurir<input value={nilai(p, "kurir")} onChange={(e) => isi(p, "kurir", e.target.value)} className={KOLOM} placeholder="JNE, J&T, ..." /></label>
                </div>
              )}
            </div>
          )}
          {(p.status === "dikirim" || p.status === "selesai") && <div>Kirim: {p.kurir}{p.resi && ` · resi ${p.resi}`}</div>}
          {p.status === "dikirim" && p.kurir !== GOSEND && (
            <div className="flex gap-2 items-end">
              <label className="text-xs flex-1">No. resi (isi setelah barang diserahkan ke kurir)<input value={nilai(p, "resi")} onChange={(e) => isi(p, "resi", e.target.value)} className={KOLOM} /></label>
              <button onClick={() => simpanResi(p)} className="rounded-lg border border-slate-500 px-3 py-1.5">Simpan resi</button>
            </div>
          )}
          <div className="flex gap-2 pt-1">
            {p.status === "baru" && <button onClick={() => konfirmasiDanTagih(p)} className="rounded-lg bg-blue-600 text-white px-3 py-1.5">Konfirmasi &amp; kirim tagihan</button>}
            {tahapDari(p) === "kemas" && <button onClick={() => ubah(p, "dikirim")} className="rounded-lg bg-blue-600 text-white px-3 py-1.5">{nilai(p, "kurir") === GOSEND ? "Tandai diambil driver" : "Tandai dikirim"}</button>}
            {tahapDari(p) === "kemas" && <button onClick={() => cetakKemas([p])} className="rounded-lg border border-slate-500 px-3 py-1.5">Cetak</button>}
            {p.status === "dikirim" && <button onClick={() => kabari(p)} className="rounded-lg border border-slate-500 px-3 py-1.5">Kirim kabar WA</button>}
            {p.status === "dikirim" && <button onClick={() => ubah(p, "selesai")} className="rounded-lg bg-blue-600 text-white px-3 py-1.5">Tandai selesai</button>}
            {p.bayar === "menunggu_cek" && <button onClick={() => lihatBukti(p)} className="rounded-lg border border-slate-500 px-3 py-1.5">Lihat bukti</button>}
            {aktif(p) && p.bayar !== "lunas" && <button onClick={() => ubahBayar(p, "lunas")} className="rounded-lg bg-green-700 text-white px-3 py-1.5">Tandai lunas</button>}
            {p.bayar === "menunggu_cek" && <button onClick={() => ubahBayar(p, "belum")} className="rounded-lg border border-slate-500 px-3 py-1.5">Tolak bukti</button>}
            {tahapDari(p) === "bayar" && <button onClick={() => konfirmasiDanTagih(p)} className="rounded-lg border border-slate-500 px-3 py-1.5">Kirim ulang tagihan</button>}
            {(aktif(p) || p.status === "dikirim") && <button onClick={() => ubah(p, "batal")} className="rounded-lg border border-slate-500 px-3 py-1.5">Batalkan</button>}
            {bolehHapus && <button onClick={() => hapus(p)} className="rounded-lg border border-red-500 text-red-500 px-3 py-1.5">Hapus</button>}
          </div>
          </>)}
        </div>
      ))}
      {cocok.length > batas && <button onClick={() => setBatas(batas + 20)} className="w-full rounded-lg border border-slate-500 px-3 py-2 text-sm">Tampilkan lebih banyak ({cocok.length - batas} lagi)</button>}
    </div>
  );
}

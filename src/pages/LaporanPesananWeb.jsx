import { useCallback, useEffect, useState } from "react";
import { entitasBacaSaatIni } from "../lib/api";
import { panggil } from "../lib/pesananWebApi";

// Laporan penjualan web di menu Pesanan Web, untuk akun tanpa akses Dashboard.
// Hitungannya sama dengan Dashboard: omzet = nilai barang (tanpa ongkir) dari pesanan
// Dikonfirmasi / Dikirim / Selesai.
const STATUS = { dikonfirmasi: "Dikonfirmasi", dikirim: "Dikirim", selesai: "Selesai" };
const BAYAR = { belum: "Belum bayar", menunggu_cek: "Bukti perlu dicek", lunas: "Lunas" };
const KOLOM = "w-full rounded-lg border border-slate-500 bg-transparent px-2 py-1.5";
const fmtRp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const hariWib = (t = Date.now()) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const jumlah = (a) => a.reduce((s, p) => s + Number(p.total || 0), 0);

export default function LaporanPesananWeb() {
  const [dari, setDari] = useState(() => `${hariWib().slice(0, 8)}01`);
  const [sampai, setSampai] = useState(() => hariWib());
  const [data, setData] = useState(null);
  const [galat, setGalat] = useState("");
  const ent = entitasBacaSaatIni();

  const muat = useCallback(async () => {
    setData(null); setGalat("");
    if (!dari || !sampai) return;
    try {
      const filter = [
        "status=in.(dikonfirmasi,dikirim,selesai)",
        ent && `entitas=eq.${encodeURIComponent(ent)}`,
        `dibuat=gte.${encodeURIComponent(`${dari}T00:00:00+07:00`)}`,
        `dibuat=lte.${encodeURIComponent(`${sampai}T23:59:59.999+07:00`)}`,
      ].filter(Boolean).join("&");
      const semua = [];
      for (let offset = 0; ; offset += 1000) {
        const baris = await panggil(`pesanan_web?select=id,nomor,nama,dibuat,status,bayar,total,item&${filter}&order=dibuat.desc&limit=1000&offset=${offset}`);
        semua.push(...baris);
        if (baris.length < 1000) break;
      }
      setData(semua);
    } catch (e) { setGalat(e.message); }
  }, [dari, sampai, ent]);
  useEffect(() => { muat(); }, [muat]);

  const lunas = (data || []).filter((p) => p.bayar === "lunas");
  const barang = new Map();
  for (const p of data || []) {
    for (const i of p.item || []) {
      const b = barang.get(i.sku) || { sku: i.sku, nama: i.nama || i.sku, qty: 0, nilai: 0 };
      b.qty += Number(i.qty) || 0;
      b.nilai += (Number(i.qty) || 0) * (Number(i.harga) || 0);
      barang.set(i.sku, b);
    }
  }
  const terlaris = [...barang.values()].sort((a, b) => b.qty - a.qty);
  const kartu = [
    ["Omzet", fmtRp(jumlah(data || []))],
    ["Sudah lunas", fmtRp(jumlah(lunas))],
    ["Belum lunas", fmtRp(jumlah(data || []) - jumlah(lunas))],
    ["Jumlah pesanan", (data || []).length],
  ];

  return (
    <div className="space-y-3 text-sm">
      <h1 className="text-lg font-bold">Laporan Penjualan Web</h1>
      <div className="grid grid-cols-2 gap-2 max-w-md">
        <label className="text-xs">Dari<input type="date" value={dari} onChange={(e) => setDari(e.target.value)} className={KOLOM} /></label>
        <label className="text-xs">Sampai<input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} className={KOLOM} /></label>
      </div>
      {galat && <p className="text-red-500">{galat}</p>}
      {!galat && !data && <p>Memuat…</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {kartu.map(([label, nilai]) => (
              <div key={label} className="rounded-xl border border-slate-500/40 p-3"><div className="text-xs">{label}</div><div className="text-lg font-bold">{nilai}</div></div>
            ))}
          </div>
          <p className="text-xs">Ongkir tidak dihitung. Pesanan menunggu konfirmasi dan batal tidak termasuk.</p>
          {!data.length && <p>Tidak ada penjualan di periode ini.</p>}
          {terlaris.length > 0 && (
            <div className="rounded-xl border border-slate-500/40 p-3">
              <p className="font-semibold mb-1">Barang terjual</p>
              {terlaris.map((b) => (
                <div key={b.sku} className="flex justify-between gap-3 border-t border-slate-500/20 py-1"><span>{b.qty} x {b.nama} ({b.sku})</span><span className="shrink-0">{fmtRp(b.nilai)}</span></div>
              ))}
            </div>
          )}
          {data.length > 0 && (
            <div className="rounded-xl border border-slate-500/40 p-3">
              <p className="font-semibold mb-1">Daftar pesanan</p>
              {data.map((p) => (
                <div key={p.id} className="flex justify-between gap-3 border-t border-slate-500/20 py-1">
                  <span>{p.nomor} · {p.nama}<br /><span className="text-xs">{hariWib(p.dibuat).split("-").reverse().join("/")} · {STATUS[p.status]} · {BAYAR[p.bayar]}</span></span>
                  <span className="shrink-0 font-semibold">{fmtRp(p.total)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

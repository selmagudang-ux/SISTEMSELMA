import AlamatToko from "../components/AlamatToko";
import AkunToko from "../components/AkunToko";
import LoginToko from "../components/LoginToko";
import BayarPesanan from "../components/BayarPesanan";
import LacakPesanan from "../components/LacakPesanan";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Plus, Minus, ShoppingBag, Loader2, MessageCircle, X, ClipboardList, ChevronLeft, ChevronRight } from "lucide-react";
import { SUPABASE_URL, SUPABASE_ANON_KEY, pengaturanEntitas, namaUsahaEntitas, namaStoreEntitas } from "../lib/api";
import { siapkanPromo, promoTampil, infoGrosir, hargaBarang, hitungKeranjang, barangKenaPromo, labelPromo, teksKuota, hariIniWib } from "../lib/promoWeb";

// WEB JUALAN PUBLIK per PT — dibuka lewat /toko/<kode PT>, mis. /toko/ops atau /toko/alv.
// Berdiri sendiri (tanpa login SELMA). Barang diambil langsung dari Master Barang PT itu:
//   - SKU aktif di PT tersebut; yang stoknya 0 tampil "Stok habis" dan tidak bisa dipesan
//   - foto = foto barang terbaru per SKU (items.foto_url)
//   - harga ecer; promo dari admin (Tampilan Web > Promo: grosir, diskon persen, diskon nominal, harga khusus)
//     menurunkan harga sesuai aturan di lib/promoWeb.js. Tanpa promo grosir buatan admin, bawaannya tetap
//     beli 24 pcs (boleh campur barang) memakai harga grosir.
// Pesanan dikirim ke WhatsApp PT (nomor dari Kelola Perusahaan > telepon), tanpa disimpan di server.
// Data yang dibaca: sku_master, sku_stok, items (hanya sku/foto_url), master_data — semuanya GET dengan anon key.

// Warna tema toko (diatur admin di Tampilan Web). Dipakai lewat variabel CSS --toko dan --toko2 (versi lebih terang).
const WARNA_BAWAAN = "#004aad";
const terangkan = (hex, f = 0.3) => {
  const n = parseInt(hex.slice(1), 16);
  const m = (c) => Math.round(c + (255 - c) * f).toString(16).padStart(2, "0");
  return "#" + m((n >> 16) & 255) + m((n >> 8) & 255) + m(n & 255);
};

const fmtRp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");

// Produk Terlaris: tanggal 1-7 (WIB) memakai penjualan bulan lalu, mulai tanggal 8 bulan berjalan.
// Aturan yang sama dengan fungsi database produk_terlaris_web_jumlah, jadi keterangan di layar selalu cocok dengan angkanya.
const labelBulanLaris = () => (Number(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }).slice(8, 10)) <= 7 ? "bulan lalu" : "bulan ini");

function panggilRpc(nama, body) {
  return fetch(`${SUPABASE_URL}/rest/v1/rpc/${nama}`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => (r.ok ? r.json() : Promise.reject(new Error("rpc " + r.status))));
}

async function ambil(path, halaman = 1000) {
  const hasil = [];
  for (let off = 0; off < 100000; off += halaman) {
    const sep = path.includes("?") ? "&" : "?";
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}${sep}limit=${halaman}&offset=${off}`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    });
    if (!res.ok) throw new Error("Gagal memuat data (" + res.status + ")");
    const rows = await res.json();
    hasil.push(...rows);
    if (rows.length < halaman) break;
  }
  return hasil;
}

// 08xxxx / +62xxxx / 62xxxx -> 62xxxx (format wa.me)
function nomorWa(t) {
  const d = String(t || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("0")) return "62" + d.slice(1);
  return d;
}

function simpanan(kunci, bawaan) {
  try { return JSON.parse(localStorage.getItem(`toko-${kunci}`)) || bawaan; } catch { return bawaan; }
}

// "ANTING · ANTING JURAI · 1" -> "ANTING JURAI · 1": bagian yang sudah terulang di bagian sesudahnya dibuang.
function tanpaDobel(bagian) {
  const b = bagian.map((x) => String(x || "").trim()).filter(Boolean);
  return b.filter((x, i) => !(i + 1 < b.length && `${b[i + 1]} `.toUpperCase().startsWith(`${x} `.toUpperCase())));
}

// Urutan SKU -> kartu (satu kartu per model/grup varian), hanya yang masih ada di katalog.
function grupDariSku(skus, produk, grup, maks) {
  const hasil = [], ada = new Set();
  for (const sku of skus || []) {
    const p = produk.find((x) => x.sku === sku);
    const g = p && grup.find((x) => x.key === p.key);
    if (g && !ada.has(g.key)) { ada.add(g.key); hasil.push(g); }
    if (hasil.length >= maks) break;
  }
  return hasil;
}

// Tautan media sosial: boleh URL lengkap atau cukup nama akun. Hanya http(s) yang dipakai.
const MEDSOS_DASAR = { instagram: ["Instagram", "https://instagram.com/"], tiktok: ["TikTok", "https://www.tiktok.com/@"], facebook: ["Facebook", "https://facebook.com/"], shopee: ["Shopee", "https://shopee.co.id/"] };
function daftarMedsos(medsos) {
  return Object.entries(MEDSOS_DASAR).map(([k, [label, dasar]]) => {
    const t = String(medsos?.[k] || "").trim();
    if (!t) return null;
    let url = "";
    if (/^https?:\/\//i.test(t)) url = t;
    else if (/^www\./i.test(t)) url = `https://${t}`;
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) url = dasar + t.replace(/^@/, "").replace(/[^\w.-]/g, "");
    return url ? { k, label, url } : null;
  }).filter(Boolean);
}
const tglPanjang = (iso) => {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "";
};
const TAUTAN = "text-[color:var(--toko,#004aad)] font-semibold underline";

function HalamanPromo({ promo, onBelanja }) {
  return (
    <div className="space-y-4 pb-2">
      <h2 className="font-bold text-lg">Promo</h2>
      {promo.length === 0 ? <p className="text-center text-stone-500 py-12">Belum ada promo saat ini. Cek lagi nanti ya.</p> : promo.map((p) => (
        <article key={p.id} className="rounded-2xl border border-stone-200 overflow-hidden">
          {p.gambar && <img src={p.gambar} alt="" loading="lazy" className="w-full aspect-[16/7] object-cover bg-stone-100" />}
          <div className="p-4 space-y-1">
            <h3 className="font-bold">{p.judul}</h3>
            {p.isi && <p className="text-sm text-stone-700 whitespace-pre-line">{p.isi}</p>}
            {teksKuota(p) && <p className={`text-xs font-semibold ${p.sisa != null && p.sisa <= 0 ? "text-stone-500" : "text-red-600"}`}>{teksKuota(p)}</p>}
            {p.selesai && <p className="text-xs text-stone-500">Berlaku sampai {tglPanjang(p.selesai)}</p>}
          </div>
        </article>
      ))}
      <button onClick={onBelanja} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3">Belanja sekarang</button>
    </div>
  );
}

function HalamanTentang({ nama, teks, onBelanja }) {
  return (
    <div className="space-y-3 pb-2 max-w-2xl">
      <h2 className="font-bold text-lg">Tentang Kami</h2>
      <p className="font-semibold">{nama}</p>
      {teks ? <p className="text-sm text-stone-700 whitespace-pre-line">{teks}</p> : <p className="text-sm text-stone-500">Informasi tentang toko belum diisi.</p>}
      <button onClick={onBelanja} className="rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold px-5 py-3">Lihat produk</button>
    </div>
  );
}

function HalamanKontak({ profil, info }) {
  const medsos = daftarMedsos(info.medsos);
  const kosong = !profil.wa && !info.alamat && !info.jam && medsos.length === 0;
  return (
    <div className="space-y-4 pb-2 max-w-2xl text-sm">
      <h2 className="font-bold text-lg">Hubungi Kami</h2>
      {kosong && <p className="text-stone-500">Informasi kontak belum diisi.</p>}
      {info.alamat && <div><div className="font-semibold">Alamat</div><p className="text-stone-700 whitespace-pre-line">{info.alamat}</p></div>}
      {info.jam && <div><div className="font-semibold">Jam operasional</div><p className="text-stone-700 whitespace-pre-line">{info.jam}</p></div>}
      {profil.wa && <div><div className="font-semibold">WhatsApp</div><p className="text-stone-700">+{profil.wa}</p></div>}
      {medsos.length > 0 && (
        <div><div className="font-semibold">Media sosial</div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">{medsos.map((m) => <li key={m.k}><a href={m.url} target="_blank" rel="noopener noreferrer" className={TAUTAN}>{m.label}</a></li>)}</ul>
        </div>
      )}
      {profil.wa && <a href={`https://wa.me/${profil.wa}`} className="flex items-center justify-center gap-2 rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3"><MessageCircle size={18} /> Chat WhatsApp</a>}
    </div>
  );
}

function FooterToko({ nama, info, wa, menu, pindah }) {
  const medsos = daftarMedsos(info.medsos);
  return (
    <footer className="mt-10 bg-stone-900 text-stone-300 pt-8 pb-28">
      <div className="max-w-6xl mx-auto px-4 grid gap-6 sm:grid-cols-3 text-sm">
        <div>
          <div className="font-bold text-white text-base">{nama}</div>
          {info.tentang && <p className="mt-2 line-clamp-3 whitespace-pre-line">{info.tentang}</p>}
        </div>
        <div>
          <div className="font-semibold text-white mb-2">Menu</div>
          <ul className="space-y-1">{menu.map(([k, label]) => <li key={k}><button onClick={() => pindah(k)}>{label}</button></li>)}</ul>
        </div>
        <div className="space-y-2">
          <div className="font-semibold text-white">Pelayanan Pelanggan</div>
          {info.alamat && <p className="whitespace-pre-line">{info.alamat}</p>}
          {info.jam && <p className="whitespace-pre-line">{info.jam}</p>}
          {wa && <p><a href={`https://wa.me/${wa}`} className="underline">Chat kami di WhatsApp</a></p>}
          {medsos.length > 0 && <p className="flex flex-wrap gap-x-3">{medsos.map((m) => <a key={m.k} href={m.url} target="_blank" rel="noopener noreferrer" className="underline">{m.label}</a>)}</p>}
        </div>
      </div>
      <p className="max-w-6xl mx-auto px-4 mt-6 text-xs text-stone-500">© {new Date().getFullYear()} {nama}</p>
    </footer>
  );
}

// Banner Beranda: geser dengan jari (scroll-snap), pindah sendiri tiap beberapa detik kalau lebih dari satu.
function Banner({ daftar }) {
  const ref = useRef(null);
  const jeda = useRef(false); // true selama kursor di atas banner atau jari menyentuhnya: geser otomatis berhenti
  const [no, setNo] = useState(0);
  const pindah = (i) => {
    const el = ref.current;
    if (!el) return;
    const n = ((i % daftar.length) + daftar.length) % daftar.length;
    el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" });
  };
  const posisi = () => {
    const el = ref.current;
    return el ? Math.round(el.scrollLeft / el.clientWidth) : 0;
  };
  useEffect(() => {
    if (daftar.length < 2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const t = setInterval(() => {
      if (jeda.current) return;
      pindah(posisi() + 1);
    }, 4500);
    return () => clearInterval(t);
  }, [daftar.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const tombol = "absolute top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center";
  return (
    <div
      className="relative"
      onMouseEnter={() => { jeda.current = true; }}
      onMouseLeave={() => { jeda.current = false; }}
      onTouchStart={() => { jeda.current = true; }}
      onTouchEnd={() => { jeda.current = false; }}
    >
      <div ref={ref} onScroll={(e) => setNo(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="flex overflow-x-auto snap-x snap-mandatory rounded-2xl bg-stone-100" style={{ scrollbarWidth: "none" }}>
        {daftar.map((u, i) => <img key={u} src={u} alt={`Banner ${i + 1}`} className="w-full shrink-0 snap-center aspect-[16/7] object-cover" />)}
      </div>
      {daftar.length > 1 && (
        <>
          <button type="button" aria-label="Banner sebelumnya" onClick={() => pindah(posisi() - 1)} className={`${tombol} left-2`}><ChevronLeft size={20} /></button>
          <button type="button" aria-label="Banner berikutnya" onClick={() => pindah(posisi() + 1)} className={`${tombol} right-2`}><ChevronRight size={20} /></button>
          <div className="absolute bottom-1 inset-x-0 flex justify-center">
            {daftar.map((u, i) => (
              <button key={u} type="button" aria-label={`Banner ${i + 1}`} onClick={() => pindah(i)} className="px-1 py-2">
                <span className={`block h-1.5 rounded-full ${i === no ? "w-4 bg-white" : "w-1.5 bg-white/60"}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// Kartu produk. Dibuat memo dan hanya menerima angka/teks sederhana, supaya klik produk atau ubah jumlah di keranjang
// hanya menggambar ulang kartu yang benar-benar berubah, bukan ribuan kartu sekaligus (itu penyebab klik terasa lambat).
const KartuProduk = memo(function KartuProduk({ id, judul, foto, habis, dipilih, mulai, termurah, coret, teksKuotaPromo, jual, jmlVarian, kelas, onBuka }) {
  return (
    <button onClick={() => onBuka(id)} className={`text-left ${kelas}`}>
      <div className="relative aspect-square rounded-lg overflow-hidden bg-stone-100 flex items-center justify-center">
        {foto ? <img src={foto} alt="" loading="lazy" className={`w-full h-full object-cover ${habis ? "opacity-40" : ""}`} /> : <ShoppingBag className="text-stone-300" size={32} />}
        {habis && <span className="absolute inset-x-0 bottom-0 bg-stone-900/80 text-white text-xs font-bold text-center py-1">Stok habis</span>}
        {dipilih > 0 && <span className="absolute top-2 right-2 rounded-full bg-[color:var(--toko,#004aad)] text-white text-xs font-bold px-2 py-1">{dipilih}</span>}
      </div>
      <div className="text-sm mt-1.5 leading-snug line-clamp-2">{judul}</div>
      <div className="font-bold">{mulai ? "mulai " : ""}{fmtRp(termurah)}{coret > 0 && <span className="ml-1.5 text-xs font-normal text-stone-400 line-through">{fmtRp(coret)}</span>}</div>
      {teksKuotaPromo && <div className="text-xs font-semibold text-red-600">{teksKuotaPromo}</div>}
      {jual > 0 && <div className="text-xs text-stone-500">Terjual {jual.toLocaleString("id-ID")}</div>}
      {jmlVarian > 1 && <div className="text-xs text-stone-500">{jmlVarian} varian</div>}
    </button>
  );
});

function BayarAtauMasuk({ akun, nomor, onMasuk }) {
  if (akun) return <BayarPesanan nomor={nomor} />;
  return <button onClick={onMasuk} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3">Masuk untuk membayar</button>;
}

export default function Toko() {
  const kodeUrl = decodeURIComponent((window.location.pathname.match(/^\/toko\/([^/]+)/) || [])[1] || "");
  const [status, setStatus] = useState("memuat"); // memuat | siap | tidak-ada | gagal
  const [profil, setProfil] = useState({ nama: "", wa: "" });
  const [produk, setProduk] = useState([]);
  const [qty, setQty] = useState({});
  const [cari, setCari] = useState("");
  const [kategori, setKategori] = useState("");
  const [buka, setBuka] = useState(new URLSearchParams(window.location.search).get("bayar") ? "bayar" : null); // key produk yang dibuka, atau "keranjang"
  const [fotoSku, setFotoSku] = useState(null);
  const [kirim, setKirim] = useState({ proses: false, galat: "", hasil: null });
  const [kodePt, setKodePt] = useState("");
  const [halaman, setHalaman] = useState("beranda"); // beranda | produk
  const [bagian, setBagian] = useState(null); // { judul, isi } = daftar lengkap satu blok Beranda yang dibuka lewat "Lihat semua"
  const [hiasan, setHiasan] = useState({ banner: [], spesial: [], rekomendasi: [], promo: [], alamat: "", jam: "", tentang: "", medsos: {}, warna: "" }); // pengaturan Tampilan Web dari admin
  const [laris, setLaris] = useState([]); // urutan SKU terlaris (web + grosir) dari fungsi produk_terlaris_web
  const [terjual, setTerjual] = useState({}); // sku -> jumlah terjual, bila fungsi database mengirimnya (bentuk [{sku, terjual}])
  const [kuotaTerpakai, setKuotaTerpakai] = useState({}); // idPromo -> pcs yang sudah terjual lewat promo berkuota (fungsi database kuota_promo_web)
  // Gagal dimuat (mis. SQL kuota belum dijalankan) = anggap belum ada yang terjual; harga di pesanan tetap dihitung database.
  const muatKuota = (kode) => panggilRpc("kuota_promo_web", { p_entitas: kode })
    .then((t) => setKuotaTerpakai(t && typeof t === "object" && !Array.isArray(t) ? t : {}))
    .catch(() => {});
  const nomorBayar = new URLSearchParams(window.location.search).get("bayar"); // tautan tagihan dari admin
  const [akunSimpan, setAkun] = useState(() => simpanan("akun", null));
  const akun = akunSimpan?.entitas === kodePt && akunSimpan.token ? akunSimpan : null; // akun berlaku per PT
  const [mintaLogin, setMintaLogin] = useState(false);
  const [bukaAkun, setBukaAkun] = useState(false);
  const [pembeli, setPembeli] = useState(() => simpanan("pembeli", { nama: "", wa: "", alamat: "", catatan: "" }));

  useEffect(() => { setQty(simpanan(`keranjang-${kodeUrl}`, {})); }, [kodeUrl]);
  const simpan = (kunci, v) => { try { localStorage.setItem(`toko-${kunci}`, JSON.stringify(v)); } catch { /* penyimpanan penuh/diblokir */ } };

  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const master = await ambil("master_data?select=tipe,kode,label,entitas&tipe=in.(entitas,entitas_set,kategori,subkategori,warna,ukuran)");
        const ent = master.find((m) => m.tipe === "entitas" && String(m.kode).toLowerCase() === kodeUrl.toLowerCase());
        if (!ent) { if (!batal) setStatus("tidak-ada"); return; }
        const kode = ent.kode;
        setKodePt(kode);
        const set = { entitas: master.filter((m) => m.tipe === "entitas"), entitas_set: master.filter((m) => m.tipe === "entitas_set") };
        const lbl = (tipe, k) => {
          const cocok = master.filter((m) => m.tipe === tipe && m.kode === k);
          return (cocok.find((m) => m.entitas === kode) || cocok.find((m) => m.entitas == null) || cocok[0])?.label || k;
        };
        const [sku, tp, foto, larisSku] = await Promise.all([
          ambil(`sku_master?select=sku,kategori,subkategori,model,warna,ukuran,ecer,grosir,nama,nonaktif,sku_stok!inner(stok)&sku_stok.entitas=eq.${encodeURIComponent(kode)}&order=sku`),
          ambil(`toko_pembayaran?select=wa,banner,spesial,rekomendasi,promo,alamat,jam,tentang,medsos,warna&entitas=eq.${encodeURIComponent(kode)}`)
            .catch(() => ambil(`toko_pembayaran?select=wa,banner,spesial,rekomendasi,promo,alamat,jam,tentang,medsos&entitas=eq.${encodeURIComponent(kode)}`))
            .catch(() => ambil(`toko_pembayaran?select=wa,banner,spesial,rekomendasi&entitas=eq.${encodeURIComponent(kode)}`))
            .catch(() => ambil(`toko_pembayaran?select=wa&entitas=eq.${encodeURIComponent(kode)}`))
            .catch(() => []),
          ambil(`items?select=sku,foto_url,created_at&entitas=eq.${encodeURIComponent(kode)}&foto_url=not.is.null&order=created_at.desc`),
          // Versi baru mengirim [{sku, terjual}] untuk bulan berjalan, atau bulan lalu pada tanggal 1-7 (maks. 50); kalau belum ada di database, pakai fungsi lama (daftar SKU saja, 90 hari, 12 teratas).
          panggilRpc("produk_terlaris_web_jumlah", { p_entitas: kode, p_limit: 50 }).catch(() => panggilRpc("produk_terlaris_web", { p_entitas: kode })).catch(() => []),
        ]);
        const fotoPer = new Map();
        const tglPer = new Map(); // tanggal foto terbaru per SKU, dipakai untuk blok Produk Terbaru
        foto.forEach((f) => { if (!fotoPer.has(f.sku)) { fotoPer.set(f.sku, f.foto_url); tglPer.set(f.sku, f.created_at || ""); } });
        const daftar = sku
          .map((s) => {
            const st = Array.isArray(s.sku_stok) ? s.sku_stok[0] : s.sku_stok;
            const stok = Math.max(0, Number(st?.stok ?? 0));
            const katLabel = lbl("kategori", s.kategori);
            const nama = tanpaDobel(s.nama ? s.nama.split("·") : [katLabel, lbl("subkategori", s.subkategori), s.model, lbl("warna", s.warna), lbl("ukuran", s.ukuran)]).join(" · ");
            // Nama berpola "A · B · C" dianggap susunan otomatis, bukan nama khusus, supaya variannya tetap tergabung.
            const namaKhusus = s.nama && !s.nama.includes("·") ? s.nama : "";
            const varian = [lbl("warna", s.warna), lbl("ukuran", s.ukuran)].filter(Boolean).join(" · ") || s.sku;
            const sub = lbl("subkategori", s.subkategori);
            const judul = namaKhusus || tanpaDobel([katLabel, sub, s.model]).join(" ") || nama;
            const key = namaKhusus ? `n|${namaKhusus}` : s.subkategori || s.model ? [s.kategori, s.subkategori, s.model].join("|") : s.sku;
            return { sku: s.sku, key, judul, varian, nama, kategori: katLabel, kodeKategori: s.kategori, ecer: Number(s.ecer) || 0, grosir: Number(s.grosir) || 0, stok, foto: fotoPer.get(s.sku) || null, tgl: tglPer.get(s.sku) || "", nonaktif: !!s.nonaktif };
          })
          .filter((p) => !p.nonaktif && p.ecer > 0);
        if (batal) return;
        setProfil({ nama: namaStoreEntitas(set, kode) || namaUsahaEntitas(set, kode), wa: nomorWa(tp?.[0]?.wa) || nomorWa(pengaturanEntitas(set, kode).telepon) });
        setProduk(daftar);
        // Fungsi database boleh mengirim daftar SKU saja (["A","B"]) atau SKU + jumlah terjual ([{sku:"A", terjual:15}]).
        const larisArr = Array.isArray(larisSku) ? larisSku : [];
        setLaris(larisArr.map((x) => (typeof x === "string" ? x : x?.sku)).filter(Boolean));
        setTerjual(Object.fromEntries(larisArr.filter((x) => x && typeof x === "object" && x.sku).map((x) => [x.sku, Math.max(0, Math.round(Number(x.terjual ?? x.qty ?? x.jumlah) || 0))])));
        const h = tp?.[0] || {};
        const daftarArr = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
        setHiasan({
          banner: daftarArr(h.banner), spesial: daftarArr(h.spesial), rekomendasi: daftarArr(h.rekomendasi),
          promo: daftarArr(h.promo).filter((x) => x && x.judul),
          alamat: String(h.alamat || "").trim(), jam: String(h.jam || "").trim(), tentang: String(h.tentang || "").trim(),
          medsos: h.medsos && typeof h.medsos === "object" && !Array.isArray(h.medsos) ? h.medsos : {}, warna: String(h.warna || "").trim(),
        });
        muatKuota(kode);
        document.title = namaStoreEntitas(set, kode);
        setStatus("siap");
      } catch {
        if (!batal) setStatus("gagal");
      }
    })();
    return () => { batal = true; };
  }, [kodeUrl]);

  const namaSku = useMemo(() => new Map(produk.map((p) => [p.sku, `${p.judul} ${p.varian}`.trim()])), [produk]);
  const kategoriList = useMemo(() => [...new Set(produk.map((p) => p.kategori))].sort(), [produk]);
  const grup = useMemo(() => {
    const peta = new Map();
    produk.forEach((p) => {
      if (!peta.has(p.key)) peta.set(p.key, { key: p.key, judul: p.judul, kategori: p.kategori, isi: [] });
      peta.get(p.key).isi.push(p);
    });
    // Grup yang semua variannya habis ditaruh paling bawah.
    const habis = (g) => Number(g.isi.every((p) => p.stok <= 0));
    return [...peta.values()].sort((x, y) => habis(x) - habis(y) || x.judul.localeCompare(y.judul, "id", { numeric: true }));
  }, [produk]);
  const tampil = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return grup.filter((g) => (!kategori || g.kategori === kategori) && (!q || g.isi.some((p) => `${g.judul} ${p.nama} ${p.sku}`.toLowerCase().includes(q))));
  }, [grup, cari, kategori]);

  // Blok Beranda. Terbaru = foto barang paling baru ditambahkan; Terlaris = urutan dari database
  // (pesanan web + grosir, 90 hari terakhir); Rekomendasi = acak dari barang yang punya foto.
  const grupReady = useMemo(() => grup.filter((g) => g.isi.some((p) => p.stok > 0)), [grup]);
  const grupBaruSemua = useMemo(() => grupReady
    .map((g) => ({ g, t: g.isi.reduce((m, p) => (p.tgl > m ? p.tgl : m), "") }))
    .filter((x) => x.t)
    .sort((a, b) => b.t.localeCompare(a.t))
    .map((x) => x.g), [grupReady]);
  const grupBaru = useMemo(() => grupBaruSemua.slice(0, 10), [grupBaruSemua]);
  const grupLarisSemua = useMemo(() => grupDariSku(laris, produk, grupReady, Infinity), [laris, produk, grupReady]);
  const grupLaris = useMemo(() => grupLarisSemua.slice(0, 10), [grupLarisSemua]);
  const grupSpesial = useMemo(() => grupDariSku(hiasan.spesial, produk, grupReady, 10), [hiasan.spesial, produk, grupReady]);
  const grupRekom = useMemo(() => {
    const pilihan = grupDariSku(hiasan.rekomendasi, produk, grupReady, 12);
    if (pilihan.length > 0) return pilihan; // pilihan admin; kosong -> acak
    const a = grupReady.filter((g) => g.isi.some((p) => p.foto));
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a.slice(0, 8);
  }, [grupReady, produk, hiasan.rekomendasi]);
  // Mencari atau memilih kategori selalu membawa ke daftar Produk; selain itu mengikuti menu yang dipilih.
  const hal = cari.trim() !== "" || kategori !== "" ? "produk" : halaman;
  const lihatProduk = hal === "produk";
  const promoSiap = useMemo(() => siapkanPromo(hiasan.promo, kuotaTerpakai), [hiasan.promo, kuotaTerpakai]);
  const promoAktif = useMemo(() => promoTampil(promoSiap), [promoSiap]); // yang tampil di halaman Promo
  const grosirInfo = useMemo(() => infoGrosir(promoSiap), [promoSiap]); // promo grosir yang sedang berlaku (atau null)
  // Blok promo di Beranda: promo berlaku yang diberi tanda "Pajang", beserta barang berstok yang benar-benar kena promonya.
  // Promo SKU tertentu mengikuti urutan pilihan admin; selain itu yang terlaris dulu.
  const promoPajang = useMemo(() => {
    const peringkat = new Map(laris.map((s, i) => [s, i]));
    return promoAktif.filter((p) => p.pajang).map((p) => {
      const urut = (g) => {
        const ranks = g.isi.map((x) => (p.cakupan === "sku" ? p.sku.findIndex((s) => s.toLowerCase() === x.sku.toLowerCase()) : peringkat.get(x.sku) ?? 1e9)).filter((r) => r >= 0);
        return ranks.length ? Math.min(...ranks) : 1e9;
      };
      const semua = grupReady.filter((g) => g.isi.some((x) => x.stok > 0 && barangKenaPromo(p, x))).sort((a, b) => urut(a) - urut(b));
      return { p, isi: semua.slice(0, 12), semua };
    }).filter((x) => x.semua.length > 0);
  }, [promoAktif, grupReady, laris]);

  // Jumlah tersimpan dibatasi stok terbaru.
  const jml = (p) => Math.min(p.stok, qty[p.sku] || 0);
  const baris = produk.filter((p) => jml(p) > 0);
  const totalPcs = baris.reduce((n, p) => n + jml(p), 0);
  // Harga per barang mengikuti promo yang berlaku dan total pcs keranjang (aturan sama dengan buat_pesanan_web di database).
  const keranjang = hitungKeranjang(baris.map((p) => ({ ...p, jml: jml(p) })), promoSiap);
  const total = keranjang.total;
  const rincianBaris = new Map(keranjang.baris.map((b) => [b.sku, b])); // sku -> hasil hitung (bagian harga bila kuota promo tidak cukup)
  const grosir = keranjang.grosirAktif;
  // Harga tiap produk dihitung sekali setiap jumlah keranjang / promo berubah, bukan di setiap kartu setiap kali layar digambar ulang
  // (itu yang membuat klik produk terasa lambat saat produknya banyak).
  const hargaInfo = useMemo(() => {
    const hari = hariIniWib();
    return new Map(produk.map((p) => [p.sku, hargaBarang(p, totalPcs, promoSiap, hari)]));
  }, [produk, totalPcs, promoSiap]);
  const infoHarga = (p) => hargaInfo.get(p.sku) || hargaBarang(p, totalPcs, promoSiap);
  const harga = (p) => infoHarga(p).harga;
  const hargaCoret = (p) => { const h = harga(p); return h < p.ecer ? p.ecer : null; };
  const ubah = (p, n) => {
    const baru = { ...qty, [p.sku]: Math.min(p.stok, Math.max(0, n)) };
    setQty(baru);
    simpan(`keranjang-${kodeUrl}`, baru);
  };
  const isiPembeli = (k, v) => {
    const baru = { ...pembeli, [k]: v };
    setPembeli(baru);
    simpan("pembeli", baru);
  };
  // Aturan yang sama dengan fungsi buat_pesanan_web di database.
  const digitWa = pembeli.wa.replace(/\D/g, "");
  const masalah =
    pembeli.nama.trim().length < 2 ? "Isi nama kamu." :
    digitWa.length < 9 || digitWa.length > 15 ? "Nomor WhatsApp belum benar (9-15 angka)." :
    pembeli.alamat.trim().length < 10 ? "Alamat terlalu pendek. Tulis jalan, kecamatan, dan kota." :
    "";
  const lengkap = !masalah;

  const pesan = [
    "Halo, saya mau pesan:",
    ...baris.flatMap((p) => {
      const b = rincianBaris.get(p.sku);
      const utama = `- ${p.judul} ${p.varian} (${p.sku}) x ${jml(p)} = ${fmtRp(b ? b.subtotal : harga(p) * jml(p))}`;
      return b && b.bagian.length > 1 ? [utama, ...b.bagian.map((x) => `    ${x.qty} x ${fmtRp(x.harga)}${x.promo?.kuota > 0 ? " (promo)" : ""}`)] : [utama];
    }),
    `Total: ${fmtRp(total)}${keranjang.hemat > 0 ? ` (sudah hemat ${fmtRp(keranjang.hemat)})` : ""} — belum termasuk ongkir`,
    "",
    `Nama: ${pembeli.nama.trim()}`,
    `No. WA: ${pembeli.wa.trim()}`,
    `Alamat: ${pembeli.alamat.trim()}`,
    ...(pembeli.catatan.trim() ? [`Catatan: ${pembeli.catatan.trim()}`] : []),
  ].join("\n");

  const MENU = [["beranda", "Beranda"], ["produk", "Produk"], ["promo", "Promo"], ["tentang", "Tentang Kami"], ["kontak", "Hubungi Kami"]];
  const pindahHal = (k) => { setHalaman(k); setCari(""); setKategori(""); setBagian(null); window.scrollTo({ top: 0 }); };
  const lihatBagian = (judul, isi, denganTerjual = false) => { setBagian({ judul, isi, terjual: denganTerjual }); setCari(""); setKategori(""); setHalaman("produk"); window.scrollTo({ top: 0 }); };

  // Kartu produk (satu grup varian), dipakai di Beranda dan di daftar Produk.
  const bukaProduk = useCallback((key) => { setBuka(key); setFotoSku(null); }, []);
  const kartu = (g, kelas, denganTerjual = false) => {
    const jual = denganTerjual ? g.isi.reduce((n, p) => n + (terjual[p.sku] || 0), 0) : 0;
    const foto = g.isi.find((p) => p.foto)?.foto || null;
    const termurah = Math.min(...g.isi.map(harga));
    const dipilih = g.isi.reduce((n, p) => n + jml(p), 0);
    const habis = g.isi.every((p) => p.stok <= 0);
    const promoKuota = g.isi.map(infoHarga).filter((h) => h.promo && h.promo.kuota > 0).sort((a, b) => a.harga - b.harga)[0];
    const mulai = g.isi.some((p) => harga(p) !== termurah);
    const coret = g.isi.some((p) => hargaCoret(p)) ? Math.min(...g.isi.map((p) => p.ecer)) : 0;
    return (
      <KartuProduk key={g.key} id={g.key} judul={g.judul} foto={foto} habis={habis} dipilih={dipilih} mulai={mulai} termurah={termurah} coret={coret}
        teksKuotaPromo={promoKuota ? teksKuota(promoKuota.promo) : ""} jual={jual} jmlVarian={g.isi.length} kelas={kelas} onBuka={bukaProduk} />
    );
  };

  const produkDibuka = grup.find((g) => g.key === buka);

  // Keluar juga menghapus data diri di HP ini (bisa saja HP dipakai bersama).
  const keluarAkun = () => {
    const kosong = { nama: "", wa: "", alamat: "", catatan: "" };
    setAkun(null); simpan("akun", null); setPembeli(kosong); simpan("pembeli", kosong); setBukaAkun(false);
  };

  const pesanLangsung = async () => {
    if (!akun) return setMintaLogin(true);
    setKirim({ proses: true, galat: "", hasil: null });
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/buat_pesanan_web`, {
        method: "POST",
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_entitas: kodePt, p_nama: pembeli.nama, p_wa: pembeli.wa, p_alamat: pembeli.alamat, p_catatan: pembeli.catatan, p_item: baris.map((p) => ({ sku: p.sku, qty: jml(p) })) }),
      });
      const isi = await res.json().catch(() => null);
      if (!res.ok) throw new Error(isi?.code === "P0001" ? isi.message : "Pesanan gagal dikirim. Coba lagi atau pakai WhatsApp.");
      setKirim({ proses: false, galat: "", hasil: isi });
      muatKuota(kodePt);
      try { localStorage.setItem("toko-login-wa", pembeli.wa.trim()); } catch { /* penyimpanan diblokir */ }
      setQty({});
      simpan(`keranjang-${kodeUrl}`, {});
    } catch (e) {
      setKirim({ proses: false, galat: e.message, hasil: null });
    }
  };

  // Dipakai di lembar varian dan di keranjang.
  const barisJumlah = (p, label) => {
    const b = rincianBaris.get(p.sku);
    const pecah = !!b && b.bagian.length > 1; // kuota promo tidak cukup untuk semua pcs: sebagian harga promo, sisanya harga normal
    const hp = infoHarga(p);
    const promoKuota = !pecah && hp.promo && hp.promo.kuota > 0 ? hp.promo : null;
    return (
    <div key={p.sku} className="flex items-center gap-3 border-b border-stone-100 py-2.5">
      <button onClick={() => setFotoSku(p.sku)} className="flex-1 min-w-0 text-left">
        <span className="block text-sm font-medium break-words">{label}</span>
        <span className="block text-xs text-stone-500">{pecah ? b.bagian.map((x) => `${x.qty} x ${fmtRp(x.harga)}`).join(" + ") : <>{hargaCoret(p) && <s className="mr-1 text-stone-400">{fmtRp(p.ecer)}</s>}{fmtRp(harga(p))}</>}{p.stok > 0 && `, stok ${p.stok}`}</span>
        {pecah && <span className="block text-xs text-amber-700">Kuota promo tidak cukup untuk semua pcs, sebagian memakai harga normal.</span>}
        {promoKuota && <span className="block text-xs font-semibold text-red-600">{teksKuota(promoKuota)}</span>}
      </button>
      {p.stok <= 0 ? <span className="shrink-0 rounded-full bg-stone-200 text-stone-600 text-xs font-semibold px-3 py-1.5">Stok habis</span> : <>
      <button aria-label={`Kurangi ${label}`} onClick={() => ubah(p, jml(p) - 1)} className="w-10 h-10 rounded-full border border-stone-300 flex items-center justify-center"><Minus size={16} /></button>
      <input aria-label={`Jumlah ${label}`} inputMode="numeric" value={jml(p) || ""} placeholder="0" onChange={(e) => ubah(p, Number(e.target.value.replace(/\D/g, "")))} className="w-12 text-center font-semibold text-base border-b border-stone-300 bg-white text-stone-900" />
      <button aria-label={`Tambah ${label}`} onClick={() => ubah(p, jml(p) + 1)} className="w-10 h-10 rounded-full bg-[color:var(--toko,#004aad)] text-white flex items-center justify-center"><Plus size={16} /></button>
      </>}
    </div>
    );
  };

  if (status === "memuat") return <div className="min-h-screen flex items-center justify-center bg-stone-50 text-stone-500"><Loader2 className="animate-spin mr-2" size={18} />Memuat produk…</div>;
  if (status === "tidak-ada") return <div className="min-h-screen flex items-center justify-center bg-stone-50 text-stone-600 px-6 text-center">Toko tidak ditemukan. Periksa kembali alamat webnya.</div>;
  if (status === "gagal") return <div className="min-h-screen flex items-center justify-center bg-stone-50 text-stone-600 px-6 text-center">Produk gagal dimuat. Coba muat ulang halaman.</div>;

  const fotoBesar = produkDibuka && (produkDibuka.isi.find((p) => p.sku === fotoSku)?.foto || produkDibuka.isi.find((p) => p.foto)?.foto);

  const warnaToko = /^#[0-9a-f]{6}$/i.test(hiasan.warna) ? hiasan.warna : WARNA_BAWAAN;
  return (
    <div className="min-h-screen bg-white text-stone-900" style={{ colorScheme: "light", "--toko": warnaToko, "--toko2": terangkan(warnaToko) }}>
      <header className="bg-[color:var(--toko,#004aad)] text-white">
        <div className="max-w-6xl mx-auto px-4 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-tight break-words">{profil.nama}</h1>
            <a href="/toko" className="text-xs underline opacity-90 whitespace-nowrap">‹ Ganti toko</a>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <button onClick={() => setBuka("pesanan")} className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 h-10 text-sm font-semibold"><ClipboardList size={18} />Pesanan saya</button>
            <button type="button" onClick={() => (akun ? setBukaAkun(true) : setMintaLogin(true))} className="h-10 px-3 rounded-full bg-white/15 text-sm font-semibold shrink-0">
              {akun ? "Akun Saya" : "Masuk"}
            </button>
            {profil.wa && (
              <a href={`https://wa.me/${profil.wa}`} aria-label="Chat WhatsApp" className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0"><MessageCircle size={20} /></a>
            )}
          </div>
        </div>
      </header>

      <div className="sticky top-0 z-10 bg-white border-b border-stone-200">
        <div className="max-w-6xl mx-auto px-4 pt-2.5">
          <div className="flex gap-5 text-sm font-semibold overflow-x-auto" style={{ scrollbarWidth: "none" }}>
            {MENU.map(([k, label]) => (
              <button key={k} onClick={() => pindahHal(k)} className={`pb-2 border-b-2 whitespace-nowrap ${k === hal ? "border-[color:var(--toko,#004aad)] text-[color:var(--toko,#004aad)]" : "border-transparent text-stone-500"}`}>
                {label}{k === "promo" && promoAktif.length > 0 && <span className="ml-1 rounded-full bg-red-500 text-white text-[10px] px-1.5 py-0.5 align-middle">{promoAktif.length}</span>}
              </button>
            ))}
          </div>
        </div>
        {(hal === "beranda" || hal === "produk") && <div className="max-w-6xl mx-auto px-4 pb-2.5">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input value={cari} onChange={(e) => { setCari(e.target.value); setBagian(null); }} placeholder="Cari produk" className="w-full rounded-full bg-stone-100 text-stone-900 placeholder:text-stone-500 pl-9 pr-3 py-2.5 text-base" />
          </div>
          <div className="flex gap-2 overflow-x-auto pt-2">
            {["", ...kategoriList].map((k) => (
              <button key={k || "semua"} onClick={() => { setKategori(k); setBagian(null); setHalaman("produk"); }} className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm border ${kategori === k && (k || lihatProduk) ? "bg-stone-900 text-white border-stone-900" : "border-stone-300"}`}>{k || "Semua"}</button>
            ))}
          </div>
        </div>}
      </div>

      <main className="max-w-6xl mx-auto px-4 pt-3">
        {hal === "promo" ? <HalamanPromo promo={promoAktif} onBelanja={() => pindahHal("produk")} />
          : hal === "tentang" ? <HalamanTentang nama={profil.nama} teks={hiasan.tentang} onBelanja={() => pindahHal("produk")} />
          : hal === "kontak" ? <HalamanKontak profil={profil} info={hiasan} />
          : hal === "beranda" ? (
          <div className="space-y-6">
            {hiasan.banner.length > 0 ? <Banner daftar={hiasan.banner} /> : (
              <section className="rounded-2xl bg-gradient-to-br from-[color:var(--toko,#004aad)] to-[color:var(--toko2,#2a7de1)] text-white p-5">
                <h2 className="text-xl font-bold">{profil.nama}</h2>
                {grosirInfo && <p className="text-sm mt-1 opacity-90">Beli {grosirInfo.minPcs} pcs atau lebih, boleh campur, semua dapat harga grosir.</p>}
                <button onClick={() => { setBagian(null); setHalaman("produk"); window.scrollTo({ top: 0 }); }} className="mt-3 rounded-full bg-white text-[color:var(--toko,#004aad)] font-semibold text-sm px-4 py-2">Lihat semua produk</button>
              </section>
            )}
            {promoPajang.map(({ p, isi, semua }) => (
              <section key={p.id}>
                <div className="flex items-baseline justify-between mb-2 gap-2">
                  <h2 className="font-bold text-lg">{p.judul} <span className="align-middle ml-1 rounded-full bg-red-500 text-white text-xs font-bold px-2 py-0.5">{labelPromo(p)}</span></h2>
                  <button onClick={() => lihatBagian(p.judul, semua)} className="text-sm text-[color:var(--toko,#004aad)] font-semibold shrink-0">Lihat semua</button>
                </div>
                {teksKuota(p) && <p className="text-xs font-semibold text-red-600 -mt-1 mb-1">{teksKuota(p)}</p>}
                {p.selesai && <p className="text-xs text-stone-500 -mt-1 mb-2">Berlaku sampai {tglPanjang(p.selesai)}</p>}
                <div className="flex gap-3 overflow-x-auto pb-2">{isi.map((g) => kartu(g, "w-36 shrink-0"))}</div>
              </section>
            ))}
            {[["Produk Spesial", grupSpesial, grupSpesial, false], ["Produk Terbaru", grupBaru, grupBaruSemua, false], ["Produk Terlaris", grupLaris, grupLarisSemua, true]].map(([judul, isi, semua, denganTerjual]) => isi.length > 0 && (
              <section key={judul}>
                <div className="flex items-baseline justify-between mb-2">
                  <h2 className="font-bold text-lg">{judul}{denganTerjual && <span className="ml-1.5 text-xs font-normal text-stone-500">{labelBulanLaris()}</span>}</h2>
                  <button onClick={() => lihatBagian(judul, semua, denganTerjual)} className="text-sm text-[color:var(--toko,#004aad)] font-semibold">Lihat semua</button>
                </div>
                <div className="flex gap-3 overflow-x-auto pb-2">{isi.map((g) => kartu(g, "w-36 shrink-0", denganTerjual))}</div>
              </section>
            ))}
            {grupRekom.length > 0 && (
              <section>
                <h2 className="font-bold text-lg mb-2">Produk Rekomendasi</h2>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-5">{grupRekom.map((g) => kartu(g, ""))}</div>
              </section>
            )}
            {grup.length === 0 && <p className="text-center text-stone-500 py-16">Belum ada produk yang tersedia.</p>}
          </div>
        ) : (
          bagian && cari.trim() === "" && kategori === "" ? (
            <>
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h2 className="font-bold text-lg">{bagian.judul} <span className="text-sm font-normal text-stone-500">({bagian.isi.length}){bagian.terjual ? ", " + labelBulanLaris() : ""}</span></h2>
                <button onClick={() => { setBagian(null); window.scrollTo({ top: 0 }); }} className="text-sm text-[color:var(--toko,#004aad)] font-semibold shrink-0">Semua produk</button>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-5">
                {bagian.isi.map((g) => kartu(g, "", bagian.terjual))}
              </div>
            </>
          ) : (
          <>
            {grosirInfo && <p className="text-sm text-stone-600 mb-3">Beli {grosirInfo.minPcs} pcs atau lebih, boleh campur, semua dapat harga grosir.</p>}
            {tampil.length === 0 ? (
              <p className="text-center text-stone-500 py-16">Produk tidak ditemukan. Coba kata atau kategori lain.</p>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-5">
                {tampil.map((g) => kartu(g, ""))}
              </div>
            )}
          </>
          )
        )}
      </main>

      <FooterToko nama={profil.nama} info={hiasan} wa={profil.wa} menu={MENU} pindah={pindahHal} />

      {totalPcs > 0 && !buka && (
        <div className="fixed bottom-0 inset-x-0 bg-white border-t border-stone-200 px-4 py-3">
          <button onClick={() => { setKirim({ proses: false, galat: "", hasil: null }); setBuka("keranjang"); }} className="max-w-xl mx-auto w-full flex items-center justify-between gap-3 rounded-xl bg-[color:var(--toko,#004aad)] text-white px-4 py-3 font-semibold">
            <span>Keranjang ({totalPcs} pcs)</span>
            <span>{fmtRp(total)}</span>
          </button>
        </div>
      )}

      {(produkDibuka || buka === "keranjang" || buka === "bayar" || buka === "pesanan") && (
        <div className="fixed inset-0 z-20 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setBuka(null)}>
          <div role="dialog" aria-modal="true" className="bg-white w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl px-4 pb-4" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-white flex items-center justify-between gap-3 py-3">
              <h2 className="font-bold text-lg">{produkDibuka ? produkDibuka.judul : buka === "bayar" ? "Pembayaran" : buka === "pesanan" ? "Pesanan saya" : "Keranjang"}</h2>
              <button aria-label="Tutup" onClick={() => setBuka(null)} className="w-10 h-10 flex items-center justify-center shrink-0"><X size={20} /></button>
            </div>
            {buka === "pesanan" ? (
              <>
              {akun && (
                <button onClick={keluarAkun} className="text-sm text-stone-500 underline mb-2">Keluar dari akun {akun.nama}</button>
              )}
              <LacakPesanan entitas={kodePt} namaSku={namaSku} waToko={profil.wa} waAwal={pembeli.wa} akun={akun} onMasuk={() => setMintaLogin(true)} />
              </>
            ) : buka === "bayar" ? (
              <BayarAtauMasuk akun={akun} nomor={nomorBayar} onMasuk={() => setMintaLogin(true)} />
            ) : produkDibuka ? (
              <>
                {fotoBesar && <img src={fotoBesar} alt={produkDibuka.judul} className="w-full max-h-80 object-contain bg-stone-100 rounded-lg mb-2" />}
                {produkDibuka.isi.map((p) => barisJumlah(p, p.varian))}
                <button onClick={() => setBuka(null)} className="w-full mt-4 rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3">Selesai pilih</button>
              </>
            ) : kirim.hasil ? (
              <div className="text-center py-8">
                <p className="text-lg font-bold">Pesanan {kirim.hasil.nomor} diterima</p>
                <p className="text-sm text-stone-600 mt-2 mb-4">Menunggu konfirmasi admin. Kami akan mengabari ongkir dan total akhir lewat WhatsApp. Jangan transfer dulu, tombol bayar muncul di Pesanan saya setelah pesanan dikonfirmasi.</p>
                <button onClick={() => setBuka("pesanan")} className="w-full mt-4 text-sm text-[color:var(--toko,#004aad)] font-semibold">Lihat semua pesanan saya</button>
              </div>
            ) : baris.length === 0 ? (
              <p className="text-stone-500 py-8 text-center">Keranjang kosong.</p>
            ) : (
              <>
                {baris.map((p) => barisJumlah(p, `${p.judul} ${p.varian}`))}
                {keranjang.hemat > 0 && <div className="flex justify-between text-sm text-green-700 pt-2"><span>Hemat promo</span><span>- {fmtRp(keranjang.hemat)}</span></div>}
                <div className="flex justify-between font-bold py-3"><span>Total{grosir ? " (grosir)" : ""}</span><span>{fmtRp(total)}</span></div>
                {keranjang.kurangGrosir > 0 && <p className="text-xs text-stone-500 mb-2">Tambah {keranjang.kurangGrosir} pcs lagi untuk harga grosir.</p>}
                {akun && <AlamatToko panggil={panggilRpc} token={akun.token} isian={pembeli} onPilih={(a) => { const x = { ...pembeli, ...a }; setPembeli(x); simpan("pembeli", x); }} />}
                {[["nama", "Nama", "name"], ["wa", "Nomor WhatsApp", "tel"], ["alamat", "Alamat lengkap, kecamatan, kota", "street-address"], ["catatan", "Catatan (boleh kosong)", "off"]].map(([k, label, auto]) => (
                  <label key={k} className="block text-sm mb-2">
                    {label}
                    {k === "alamat" ? (
                      <textarea rows={3} autoComplete={auto} value={pembeli[k]} onChange={(e) => isiPembeli(k, e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 bg-white text-stone-900 placeholder:text-stone-400 px-3 py-2 text-base" />
                    ) : (
                      <input type={k === "wa" ? "tel" : "text"} autoComplete={auto} value={pembeli[k]} onChange={(e) => isiPembeli(k, e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 bg-white text-stone-900 placeholder:text-stone-400 px-3 py-2 text-base" />
                    )}
                  </label>
                ))}
                {!lengkap && (pembeli.nama || pembeli.wa || pembeli.alamat) && <p role="alert" className="text-sm text-red-600 mt-2">{masalah}</p>}
                {lengkap && (
                  <button onClick={pesanLangsung} disabled={kirim.proses} className="w-full rounded-xl bg-[color:var(--toko,#004aad)] text-white font-semibold py-3 mt-3 disabled:opacity-60">{kirim.proses ? "Mengirim…" : "Pesan sekarang"}</button>
                )}
                {kirim.galat && <p role="alert" className="text-sm text-red-600 mt-2">{kirim.galat}</p>}
                {!profil.wa ? (
                  <p className="text-sm text-red-600">Nomor WhatsApp toko belum diisi.</p>
                ) : lengkap ? (
                  <a href={`https://wa.me/${profil.wa}?text=${encodeURIComponent(pesan)}`} onClick={(e) => { if (!akun) { e.preventDefault(); setMintaLogin(true); } }} className="flex items-center justify-center gap-2 rounded-xl border border-[color:var(--toko,#004aad)] text-[color:var(--toko,#004aad)] font-semibold py-3 mt-2"><MessageCircle size={18} /> Pesan lewat WhatsApp</a>
                ) : (
                  <p className="text-sm text-stone-500 mt-3">Isi nama, nomor WhatsApp, dan alamat untuk memesan.</p>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {bukaAkun && akun && (
        <AkunToko
          panggil={panggilRpc}
          entitas={kodePt}
          akun={akun}
          onPesanan={() => { setBukaAkun(false); setBuka("pesanan"); }}
          onKeluar={keluarAkun}
          onTutup={() => setBukaAkun(false)}
        />
      )}
      {mintaLogin && (
        <LoginToko
          panggil={panggilRpc}
          entitas={kodePt}
          awal={pembeli}
          waToko={profil.wa}
          onTutup={() => setMintaLogin(false)}
          onMasuk={(a) => {
            const milik = { ...a, entitas: kodePt };
            setAkun(milik);
            simpan("akun", milik);
            const x = { ...pembeli, nama: pembeli.nama || a.nama, wa: a.wa, alamat: a.alamat || pembeli.alamat };
            setPembeli(x);
            simpan("pembeli", x);
            setMintaLogin(false);
          }}
        />
      )}
    </div>
  );
}

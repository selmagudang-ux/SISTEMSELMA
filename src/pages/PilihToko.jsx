import { useEffect, useState } from "react";
import { Store, Loader2, ChevronRight } from "lucide-react";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../lib/api";

// Halaman PILIH TOKO — dibuka lewat /toko (tanpa kode PT).
// Alamat dasar selmastore.vercel.app diarahkan ke sini (lihat vercel.json). Pembeli memilih toko,
// lalu masuk ke /toko/<kode PT>: barang, promo, dan pesanan di sana otomatis milik PT yang dipilih.
// Daftar toko = PT yang sudah punya pengaturan toko web (tabel toko_pembayaran). Kalau belum ada satu pun
// (atau gagal dibaca), semua PT di Master Data (tipe entitas) ditampilkan.

async function ambil(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  });
  if (!res.ok) throw new Error("Gagal memuat data (" + res.status + ")");
  return res.json();
}

export default function PilihToko() {
  const [daftar, setDaftar] = useState([]);
  const [status, setStatus] = useState("memuat"); // memuat | siap | galat

  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const ent = await ambil("master_data?select=kode,label&tipe=eq.entitas&order=kode");
        let punya = [];
        try {
          punya = (await ambil("toko_pembayaran?select=entitas")).map((r) => String(r.entitas).toLowerCase());
        } catch {
          punya = [];
        }
        let tampil = ent.filter((e) => punya.includes(String(e.kode).toLowerCase()));
        if (!tampil.length) tampil = ent;
        if (!batal) { setDaftar(tampil); setStatus("siap"); }
      } catch {
        if (!batal) setStatus("galat");
      }
    })();
    return () => { batal = true; };
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center px-4 py-10">
      <div className="w-14 h-14 rounded-2xl bg-amber-500 flex items-center justify-center text-white mb-4">
        <Store size={28} />
      </div>
      <h1 className="text-2xl font-bold text-gray-900">Selma Store</h1>
      <p className="text-sm text-gray-500 mt-1 mb-6">Pilih toko yang ingin dikunjungi</p>

      <div className="w-full max-w-md space-y-3">
        {status === "memuat" && (
          <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" /></div>
        )}
        {status === "galat" && (
          <p className="text-center text-sm text-red-600 py-6">Gagal memuat daftar toko. Coba muat ulang halaman.</p>
        )}
        {status === "siap" && daftar.length === 0 && (
          <p className="text-center text-sm text-gray-500 py-6">Belum ada toko.</p>
        )}
        {status === "siap" && daftar.map((t) => (
          <a
            key={t.kode}
            href={`/toko/${encodeURIComponent(String(t.kode).toLowerCase())}`}
            className="flex items-center justify-between bg-white border border-gray-200 rounded-2xl px-4 py-4 shadow-sm hover:border-amber-400 active:bg-amber-50"
          >
            <span className="font-semibold text-gray-900">{t.label || t.kode}</span>
            <ChevronRight size={20} className="text-gray-400" />
          </a>
        ))}
      </div>
    </div>
  );
}

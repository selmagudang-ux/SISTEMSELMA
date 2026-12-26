import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Id unik tiap build. Ditanam di kode (__BUILD_ID__) dan ditulis ke /version.json supaya tab yang lama terbuka
// bisa tahu kalau sudah ada deploy baru (lihat src/lib/versiBaru.js).
const BUILD_ID = Date.now().toString(36);
const tulisVersi = () => ({
  name: "tulis-version-json",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ id: BUILD_ID }) });
  },
});

// Pratinjau link di WhatsApp dibaca dari HTML mentah (JavaScript tidak dijalankan), jadi toko web
// punya salinan index.html sendiri berjudul nama toko. Alamatnya diarahkan di vercel.json.
// PT baru: tambahkan satu baris di sini dan dua rewrite di vercel.json.
const TOKO = { pilih: "Selma Store", hold: "Selma Store", ops: "Selma Acc Bandung", alvia: "Alivia Jewelry" };
const halamanToko = () => ({
  name: "halaman-toko",
  apply: "build",
  enforce: "post",
  generateBundle(_, bundle) {
    const html = bundle["index.html"]?.source;
    if (!html) this.error("index.html tidak ditemukan untuk halaman toko");
    for (const [kode, nama] of Object.entries(TOKO)) {
      const meta = `<title>${nama}</title>
    <meta property="og:title" content="${nama}" />
    <meta property="og:site_name" content="${nama}" />
    <meta property="og:description" content="Belanja dan bayar pesanan di ${nama}." />
    <meta property="og:image" content="https://selmastore.vercel.app/kasir-icon-512.png" />`;
      this.emitFile({ type: "asset", fileName: `toko-${kode}.html`, source: String(html).replace("<title>SELMA ERP</title>", meta) });
    }
  },
});

export default defineConfig({
  plugins: [react(), tulisVersi(), halamanToko()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  build: {
    rollupOptions: {
      output: {
        // Pisahkan library pihak-ketiga yang besar & jarang berubah ke chunk
        // sendiri-sendiri, supaya browser bisa nge-cache masing-masing
        // terpisah (tidak ke-invalidate cuma gara-gara ada perubahan kode
        // aplikasi sendiri), dan cuma didownload kalau halaman yang
        // memakainya benar-benar dibuka. Tidak mengubah perilaku aplikasi
        // sama sekali, cuma cara file JS-nya dikemas.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("jszip")) return "vendor-jszip";
          if (id.includes("html2canvas")) return "vendor-html2canvas";
          // SheetJS (xlsx) cuma dipakai lewat import() dinamis di lib/marketplaceImport.js
          // (tombol "Import Laporan Shopee") — dipisah supaya TIDAK ikut bundle awal.
          if (id.includes("node_modules/xlsx")) return "vendor-xlsx";
          if (id.includes("lucide-react")) return "vendor-icons";
          // jsPDF cuma dipakai dari halaman SkuHarga & Keuangan (sudah
          // lazy-loaded). Sengaja TIDAK dikasih nama chunk manual (beda
          // dari jszip/html2canvas/tesseract di atas) — kalau dipaksa jadi
          // chunk sendiri, Rollup menaruh helper dynamic-import bersama
          // di situ, dan itu malah bikin seluruh chunk jsPDF ikut
          // ke-preload eager. Dibiarkan `undefined` di sini supaya Rollup
          // split otomatis mengikuti batas lazy-load halaman yang benar.
          if (id.includes("jspdf")) return undefined;
          // tesseract.js sendirian ~700KB — kalau ikut digabung ke "vendor"
          // dia ikut ke-preload dari index.html walau importnya sudah
          // dynamic di ocrSku.js. Dipisah sendiri supaya cuma diambil saat
          // fitur scan-foto SKU benar-benar dipakai.
          if (id.includes("tesseract")) return "vendor-tesseract";
          // @zxing (pembaca barcode kamera, dipakai di Stok Barang & Stok Opname)
          // ~500KB — sama seperti tesseract: dipisah sendiri supaya cuma diambil
          // saat kamera scan benar-benar dibuka (import-nya dynamic di
          // components/ScanKamera.jsx), bukan ikut ke-preload di "vendor".
          if (id.includes("@zxing")) return "vendor-zxing";
          // pdfjs-dist (~320KB) & pdf-lib (~350KB + font) cuma dipakai di Urut Resi
          // (lib/urutResi.js, import-nya dynamic) — dulu ikut tergabung ke "vendor"
          // sehingga ikut diunduh di SETIAP halaman. Dipisah sendiri-sendiri.
          if (id.includes("pdfjs-dist")) return "vendor-pdfjs";
          if (id.includes("pdf-lib")) return "vendor-pdflib";
          // qrcode cuma dipakai di halaman Penggajian (lazy).
          if (id.includes("node_modules/qrcode")) return "vendor-qrcode";
          // Yang SEMPAT di bundle awal cuma React. Library lain (canvg, core-js,
          // pako, dst — turunan jsPDF/pdf-lib) dibiarkan `undefined` supaya Rollup
          // menaruhnya mengikuti batas lazy-load halaman yang memakainya.
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "vendor";
          return undefined;
        },
      },
    },
  },
});
import { useState } from "react";
import {
  ChevronDown, Truck, ClipboardList, Tag, BarChart3, MapPin, Printer, Camera,
  ShoppingBag, Store, Home, Globe, Users, Landmark, CalendarClock, Settings,
  LayoutDashboard, BookOpen, Search, ScanLine, ListOrdered, Download,
  Banknote, MessageCircle, ArrowRightLeft, Receipt,
} from "lucide-react";
import { PageHeader } from "../components/ui";
import PanduanProgres from "../components/PanduanProgres";
import { roleLabel } from "../lib/constants";

// =========================================================
// PANDUAN PENGGUNAAN — ditulis dengan bahasa gampang (bahasa bayi).
// Tiap menu punya 2 bagian, urutannya selalu begini:
//   1. fungsi : menu ini gunanya apa (kalimat pendek)
//   2. cara   : cara memakainya, berupa kelompok langkah bernomor
//               [{ judul?: "Nama kegiatan", langkah: ["langkah 1", "langkah 2"] }]
// Semua bagian ditampilkan ke semua role yang login.
// Kalau ada fitur baru atau alur berubah, sesuaikan juga di sini supaya tetap benar.
// =========================================================
const SECTIONS = [
  {
    key: "barang-datang",
    label: "Pengadaan Barang",
    icon: Truck,
    ringkasan: "Tempat memesan barang ke penjual dan mencatat saat barangnya sampai.",
    fungsi: [
      `Menu ini dipakai untuk memesan barang ke supplier. Supplier itu orang atau toko yang menjual barang ke kita.`,
      `Kalau barangnya sudah sampai di gudang, kita buka kardusnya dan hitung barangnya di sini. Jadi kita tahu barang mana yang sudah datang dan yang belum.`,
      `Di dalam menu ini ada empat tab: Barang Dagang (barang yang dijual), Barang Habis Pakai (lakban, bubble wrap, dan sejenisnya), Barang Aset (belum bisa dipakai), dan Data Supplier.`,
    ],
    cara: [
      {
        judul: "Daftarkan supplier dulu (cukup sekali)",
        langkah: [
          `Buka tab "Data Supplier".`,
          `Tambahkan nama supplier.`,
          `Supplier harus didaftarkan dulu. Kalau belum, namanya tidak bisa dipilih saat membuat pesanan.`,
        ],
      },
      {
        judul: "Membuat pesanan ke supplier (tab Barang Dagang)",
        langkah: [
          `Klik tombol buat pesanan baru.`,
          `Pilih supplier, isi tanggal, dan pilih jenis pesanan.`,
          `Isi model dan harga barang yang dipesan.`,
          `Kalau datanya belum lengkap, simpan dulu sebagai "Draf". Nanti boleh dilanjutkan.`,
          `Kalau sudah lengkap, selesaikan pesanannya (finalisasi).`,
        ],
      },
      {
        judul: "Saat barangnya sudah sampai",
        langkah: [
          `Tandai pesanan itu "Sudah Datang" (Konfirmasi Datang). Ini wajib dulu, kalau belum tidak bisa dibongkar.`,
          `Buka kardusnya dan hitung barangnya satu per satu.`,
          `Isi model dan jumlah yang BENAR-BENAR diterima.`,
          `Status pesanan berubah sendiri. "Sebagian Bongkar" artinya masih ada yang belum datang. "Selesai" artinya jumlahnya sudah sama dengan yang dipesan.`,
        ],
      },
      {
        judul: "Tab Barang Habis Pakai (bubble wrap, lakban, alat tulis, dan sejenisnya)",
        langkah: [
          `Catat barang yang dibeli.`,
          `Kalau sudah dibayar, tandai "dibayar" lalu pilih rekening yang dipakai.`,
          `Uang yang keluar otomatis tercatat di Keuangan.`,
          `Jangan dicatat lagi pakai tangan di Keuangan, nanti tercatat dua kali.`,
        ],
      },
    ],
  },
  {
    key: "data-barang",
    label: "Alur Barang",
    icon: ClipboardList,
    ringkasan: "Melihat setiap barang lagi ada di langkah yang mana.",
    fungsi: [
      `Menu ini seperti papan pengumuman perjalanan barang. Kita bisa lihat setiap barang sedang ada di langkah yang mana.`,
      `Urutan langkahnya: Buat SKU, lalu Rak, lalu (Menunggu Harga kalau ada), lalu Verifikasi Foto, lalu Marketplace, lalu Selesai. SKU itu kode unik untuk tiap barang.`,
    ],
    cara: [
      {
        langkah: [
          `Buka menu Alur Barang. Semua barang tampil beserta langkahnya.`,
          `Mau cari barang tertentu? Ketik namanya di kotak pencarian.`,
          `Klik barangnya untuk melihat detail.`,
          `Di detail ada tombol "Lanjut ke Tahap Berikutnya". Tombol ini cuma bisa dipakai orang yang memang bertugas di langkah itu. Contoh: Gudang untuk SKU dan Rak, Pemotretan untuk Verifikasi Foto.`,
          `Kalau tombolnya tidak bisa ditekan, berarti itu bukan tugas akunmu.`,
        ],
      },
    ],
  },
  {
    key: "sku-harga",
    label: "SKU & Harga",
    icon: Tag,
    ringkasan: "Bikin kode barang baru, simpan data lengkap barang, dan atur daftar pilihan.",
    fungsi: [
      `Menu ini tempat bikin kode barang (SKU) yang baru dan menyimpan data lengkap setiap barang, seperti foto dan harga.`,
      `Di sini juga ada daftar pilihan (bahan, warna, ukuran, dan lain-lain) dan daftar barang reject.`,
    ],
    cara: [
      {
        judul: "Membuat SKU baru",
        langkah: [
          `Cari dulu, SKU barang itu sudah ada atau belum.`,
          `Kalau sudah ada, tinggal tambah stoknya saja.`,
          `Kalau belum ada, buat SKU baru. Isi Bahan, Peruntukan, Kategori, Subkategori, Warna, dan Ukuran.`,
        ],
      },
      {
        judul: "Master Barang (data lengkap tiap barang)",
        langkah: [
          `Buka Master Barang.`,
          `Di sini ada foto, harga asli, HPP (modal), dan harga jual Grosir, Tengah, dan Ecer.`,
          `Kartu barang ada dua tampilan. Tekan Ringkas supaya kartunya kecil dan rapi (HPP, Grosir, Tengah, Ecer). Tekan Lengkap kalau mau lihat semua angka, termasuk Harga Asli dan hitungan Marketplace.`,
          `Mau mengubah barang? Tekan tombol titik tiga di kartunya. Isinya: Edit harga, Pindahkan ke Barang Toko, Ganti nama SKU, dan Hapus SKU.`,
          `Tombol Tambah membuka pilihan: Tambah Set, Tambah SKU Induk, atau Import SKU (Excel). Tombol Unduh membuka pilihan: Download CSV, Download Foto, atau Download PDF Katalog.`,
          `Baris tombol bulat di bawah kotak cari (Set, SKU Induk, Perubahan harga, Tidak layak MP, Nonaktif) dipakai untuk menyaring barang. Tekan sekali untuk menyalakan, tekan lagi untuk mematikan.`,
          `Mau mengubah persentase naik harga (markup)? Itu diatur lewat menu Pengaturan.`,
        ],
      },
      {
        judul: "Barang TikTok (stok per kode live dan ukuran)",
        langkah: [
          `Buka tab Barang TikTok (Kode Live).`,
          `Satu barang TikTok = satu kode live + satu ukuran. Contoh: CI-72 ukuran 7 dan CI-72 ukuran 8 itu dua barang, stoknya terpisah.`,
          `Ukuran diambil dari tulisan di pesanan TikTok. Contoh "CI-72, 7" artinya kode live CI-72, ukuran 7. Kosongkan kolom Ukuran kalau barangnya tidak punya ukuran.`,
          `Stok berkurang sendiri saat resi di-scan, dan bertambah lagi kalau paketnya balik (Retur Resi).`,
          `Kalau kode live atau ukurannya belum ada, barangnya dibuat sendiri dan stoknya boleh minus. Cari dengan tombol "Dibuat dari scan resi", lalu lengkapi SKU gudang, harga, dan stoknya.`,
        ],
      },
      {
        judul: "Master Data (daftar pilihan)",
        langkah: [
          `Buka Master Data.`,
          `Pilih jenisnya: Bahan, Peruntukan, Kategori, Subkategori, Warna, atau Ukuran.`,
          `Tambahkan kode dan namanya.`,
          `Daftar ini nanti muncul sebagai pilihan saat Buat SKU.`,
        ],
      },
      {
        judul: "Barang Reject",
        langkah: [
          `Buka tab Barang Reject untuk melihat barang yang rusak atau tidak lolos.`,
          `Barang reject dipisahkan otomatis begitu SKU-nya dibuat.`,
        ],
      },
    ],
  },
  {
    key: "stok",
    label: "Stok",
    icon: BarChart3,
    ringkasan: "Melihat dan mengatur jumlah barang di gudang.",
    fungsi: [
      `Menu ini untuk melihat berapa jumlah barang di gudang dan mengatur kalau jumlahnya berubah.`,
      `Ada Stok Barang, Stok Menipis, Barang Keluar, Stok Opname, dan Riwayat Stok. Kirim dan terima barang antar perusahaan ada di menu sendiri, yaitu Transfer Barang.`,
    ],
    cara: [
      {
        judul: "Melihat stok",
        langkah: [
          `Stok Barang: lihat jumlah stok terbaru tiap SKU.`,
          `Stok Menipis: lihat SKU yang hampir habis. Dari sini bisa langsung diajukan ke Owner supaya dibelikan lagi.`,
          `Riwayat Stok: catatan semua stok yang naik dan turun. Dipakai kalau ada selisih yang aneh.`,
        ],
      },
      {
        judul: "Barang Keluar (di luar Marketplace)",
        langkah: [
          `Dipakai kalau stok berkurang bukan karena Marketplace. Contohnya barang terjual langsung di tempat, rusak, hilang, atau dikembalikan ke supplier.`,
          `Catat barang apa yang berkurang, berapa jumlahnya, dan kenapa.`,
        ],
      },
      {
        judul: "Stok Opname (hitung barang asli)",
        langkah: [
          `Hitung barang yang benar-benar ada di gudang.`,
          `Bandingkan dengan angka di sistem.`,
          `Lihat selisihnya, lalu cari tahu kenapa bisa beda.`,
        ],
      },
    ],
  },
  {
    key: "transfer-entitas",
    label: "Transfer Barang Antar Entitas",
    icon: ArrowRightLeft,
    ringkasan: "Kirim dan terima barang antar perusahaan di grup, lengkap dengan surat jalan.",
    fungsi: [
      `Menu ini dipakai untuk memindahkan barang dari satu perusahaan ke perusahaan lain di grup. Pengirim membuat transfer, penerima mengonfirmasi setelah barangnya datang.`,
      `Menu ini terpisah dari Antar Entitas di Perusahaan Grup. Di sana yang dipindah adalah uang, di sini yang dipindah adalah barang.`,
    ],
    cara: [
      {
        judul: "Mengirim barang ke perusahaan lain",
        langkah: [
          `Klik Buat Transfer.`,
          `Pilih perusahaan tujuan.`,
          `Cari SKU yang mau dikirim. Hanya SKU yang stoknya ada yang bisa dipilih.`,
          `Isi jumlahnya. Tidak boleh lebih banyak dari stok.`,
          `Klik Kirim Barang. Stok kita langsung berkurang, statusnya jadi "Dalam perjalanan", dan HPP per pcs dicatat saat itu.`,
          `Cetak Surat Jalan dan Label Paket dari kartu transfer. Di surat jalan ada kode terima 6 karakter dan barcode-nya. Kode itu tidak tampil di aplikasi.`,
        ],
      },
      {
        judul: "Menerima barang kiriman",
        langkah: [
          `Pilih Terima Barang.`,
          `Scan barcode di surat jalan, atau ketik kode terimanya.`,
          `Hitung barang yang datang. Isi jumlah yang diterima untuk tiap SKU. Isi 0 kalau barangnya tidak datang.`,
          `Kalau ada selisih, wajib isi catatan alasannya.`,
          `Konfirmasi. Stok kita bertambah.`,
          `Kalau barangnya salah atau tidak sampai, pilih Tolak lalu isi alasannya.`,
        ],
      },
      {
        judul: "Kalau kiriman dibatalkan atau ditolak",
        langkah: [
          `Pengirim bisa menekan Batalkan selama statusnya masih "Dalam perjalanan".`,
          `Kalau kiriman ditolak atau ada selisih, pengirim menekan "Kembalikan ke stok".`,
          `Hapus dan kembalikan hanya tersedia untuk akun tertentu. Kalau barang sudah diterima, stok penerima ditarik lagi. Kalau stok penerima sudah tidak cukup, prosesnya gagal.`,
          `Jumlah di Peta Rak tidak berubah sendiri. Jadi cek Peta Rak setelahnya.`,
        ],
      },
      {
        judul: "Meminta stok dari perusahaan lain",
        langkah: [
          `Perusahaan yang butuh barang mengajukan Permintaan Stok.`,
          `Pihak yang memberi barang menyetujuinya. Lalu masuk ke form transfer dengan jumlah yang sudah terisi.`,
          `Setelah itu langkahnya sama seperti mengirim barang di atas.`,
        ],
      },
    ],
  },
  {
    key: "rak",
    label: "Rak",
    icon: MapPin,
    ringkasan: "Mengatur barang disimpan di rak yang mana.",
    fungsi: [
      `Menu ini mengatur tempat penyimpanan barang di gudang, yaitu raknya.`,
      `Kita bisa menaruh barang ke rak, melihat barang yang belum masuk rak, mengatur daftar rak, dan melihat peta rak.`,
    ],
    cara: [
      {
        judul: "Menaruh barang ke rak",
        langkah: [
          `Buka Tempatkan Barang.`,
          `Di sini ada barang yang sudah punya SKU tapi belum ditaruh di rak.`,
          `Barang yang raknya sudah dipakai SKU lain juga ada di sini, karena perlu dicarikan rak baru.`,
          `Pilih barang, lalu pilih rak tempatnya.`,
          `Mau menaruh banyak barang ke satu rak sekaligus? Beri tanda centang di pojok kartu barangnya. Tulisan "+ pilih semua ukuran produk ini" mencentang semua ukuran dari produk yang sama.`,
          `Tekan "Tempatkan ... terpilih ke 1 rak". Pilih rak, isi jumlah tiap SKU, lalu Simpan.`,
          `Satu rak boleh diisi satu produk yang cuma beda ukuran. Kalau produknya beda, sistem bertanya dulu karena isi rak lama akan tertimpa.`,
          `Cara yang sama ada di menu Alur Barang. Pilih tahap Rak, centang barangnya, lalu tekan tombol tempatkan.`,
        ],
      },
      {
        judul: "Sisa di Gudang",
        langkah: [
          `Buka Sisa di Gudang untuk melihat SKU yang stoknya belum masuk rak semua.`,
          `Biasanya karena rak yang dipakai sudah penuh.`,
        ],
      },
      {
        judul: "Master Rak",
        langkah: [`Buka Master Rak untuk melihat daftar semua rak di gudang.`],
      },
      {
        judul: "Peta Rak",
        langkah: [
          `Buka Peta Rak. Isinya gambar rak per meja (dan per zona kalau sudah diatur), lengkap dengan SKU di tiap rak.`,
          `Dari sini juga bisa mengajukan pembelian model baru, sesuai jumlah rak kosong di zona itu.`,
        ],
      },
    ],
  },
  {
    key: "cetak-label",
    label: "Cetak Label",
    icon: Printer,
    ringkasan: "Mencetak stiker harga atau barcode untuk barang.",
    fungsi: [`Menu ini untuk mencetak stiker (label) harga atau barcode yang ditempel di barang.`],
    cara: [
      {
        langkah: [
          `Buka menu Cetak Label.`,
          `Pilih SKU yang mau dicetak labelnya.`,
          `Kalau mau, tampilkan juga warna produk di label. Warnanya diambil dari data Warna di SKU.`,
          `Cetak labelnya.`,
        ],
      },
    ],
  },
  {
    key: "foto",
    label: "Foto Produk (Pemotretan)",
    icon: Camera,
    ringkasan: "Memotret dan mengunggah foto barang.",
    fungsi: [
      `Menu ini untuk mengambil dan mengunggah foto barang.`,
      `Barang yang sudah ada di rak masuk ke langkah Verifikasi Foto, dan dari sinilah fotonya dibuat.`,
    ],
    cara: [
      {
        langkah: [
          `Buka menu Foto Produk. Barang yang perlu difoto tampil di sini.`,
          `Ambil foto barangnya, atau unggah fotonya.`,
          `Barang yang punya SKU induk punya tombol "Foto induk + SKU isi". Pilih foto untuk SKU induknya dulu. Lalu centang SKU isi yang mau ikut memakai foto itu. Kalau ada SKU isi yang fotonya beda, pilih foto sendiri di barisnya.`,
          `Setelah fotonya lengkap dan disetujui, barang otomatis pindah ke langkah Marketplace. Artinya siap diupload oleh admin marketplace.`,
        ],
      },
    ],
  },
  {
    key: "marketplace",
    label: "Marketplace",
    icon: ShoppingBag,
    ringkasan: "Pengingat soal barang di toko online, dan daftar barang yang sudah atau belum diupload.",
    fungsi: [
      `Menu ini untuk mengurus barang di toko online (marketplace). Ada pengingat kalau toko online perlu disesuaikan dengan gudang.`,
      `Ada juga daftar barang yang belum diupload, yang sudah diupload, dan riwayat upload.`,
    ],
    cara: [
      {
        judul: "Cek Marketplace (pengingat)",
        langkah: [
          `Buka Cek Marketplace.`,
          `Di sini muncul pengingat: stok tipis atau habis, stok baru bertambah, atau rak berubah.`,
          `Sesuaikan barang di toko online sesuai pengingat itu.`,
          `Setelah selesai, klik tombol konfirmasi.`,
        ],
      },
      {
        judul: "Belum Upload",
        langkah: [
          `Buka Belum Upload. Isinya barang yang sudah lolos verifikasi foto dan siap diupload.`,
          `Klik foto untuk memperbesar.`,
          `Klik tombol Detail untuk lihat info lengkap dan download foto.`,
          `Kalau ada yang salah, kembalikan barang ke Pemotretan lewat tombol Detail.`,
        ],
      },
      {
        judul: "Sudah Upload dan Riwayat Upload",
        langkah: [
          `Sudah Upload: daftar barang yang sudah berhasil diupload ke marketplace.`,
          `Riwayat Upload: semua catatan upload, yang terbaru ada di paling atas.`,
        ],
      },
    ],
  },
  {
    key: "grosir",
    label: "Grosir (Store)",
    icon: Store,
    ringkasan: "Membuat pesanan grosir, mencetak nota dan label, dan melihat laporan.",
    fungsi: [
      `Menu ini untuk pesanan pembeli grosir, yaitu pembeli yang beli banyak sekaligus.`,
      `Kita bisa bikin pesanan, mengatur pembayarannya, mencetak Nota dan Label Pengiriman, dan melihat Laporan Grosir.`,
    ],
    cara: [
      {
        judul: "Membuat pesanan",
        langkah: [
          `Klik Buat Pesanan.`,
          `Pilih pelanggan, atau buat pelanggan baru.`,
          `Tambahkan barang dari Data Barang (SKU), atau tambahkan produk manual.`,
          `Simpan sebagai Draf kalau belum dibayar. Atau langsung tandai Lunas kalau sudah dibayar.`,
        ],
      },
      {
        judul: "Mengurus pesanan yang sudah ada",
        langkah: [
          `Buka Semua Pesanan.`,
          `Di sini bisa mengatur status bayar, mengubah isi pesanan, dan mencatat pembayaran cicilan atau pelunasan hutang.`,
          `Cetak Nota atau Label Pengiriman dari sini.`,
        ],
      },
      {
        judul: "Tentang Nota",
        langkah: [
          `Nota memuat nomor pesanan. Formatnya GSR + tanggal + nomor urut hari itu.`,
          `Setiap barang di nota punya nomor urut. Status dan cara bayar juga tertulis.`,
          `Kalau pesanan dilunasi belakangan lewat "Catat Pembayaran", cara bayar di nota diambil sendiri dari riwayat pembayaran.`,
        ],
      },
      {
        judul: "Laporan Grosir",
        langkah: [
          `Pilih rentang tanggal.`,
          `Lihat total omset dan jumlah pesanan.`,
          `Pesanan dikelompokkan per pelanggan. Klik nama pelanggan untuk membuka atau menutup rincian pesanannya.`,
        ],
      },
    ],
  },
  {
    key: "pelanggan-toko",
    label: "Master Data Grosir",
    icon: Users,
    ringkasan: "Daftar pelanggan grosir dan daftar toko pengirim.",
    fungsi: [
      `Menu ini menyimpan data pelanggan grosir dan reseller, serta data toko pengirim.`,
      `Data ini dipakai untuk mengisi Label Pengiriman supaya tidak mengetik ulang.`,
    ],
    cara: [
      {
        judul: "Pelanggan",
        langkah: [
          `Buka tab Pelanggan.`,
          `Tambahkan pelanggan: nama, nomor WA, alamat, dan kota.`,
          `Data ini dipakai untuk mengisi Label Pengiriman.`,
        ],
      },
      {
        judul: "Toko Pengirim",
        langkah: [
          `Buka tab Toko Pengirim.`,
          `Tambahkan toko atau alamat pengirim.`,
          `Saat mencetak Label Pengiriman, toko ini bisa dipilih sebagai pengirim. Kalau tidak dipilih, dipakai alamat toko utama.`,
        ],
      },
    ],
  },
  {
    key: "toko-offline",
    label: "Toko Offline",
    icon: Home,
    ringkasan: "Mencatat hasil jualan harian di toko offline.",
    fungsi: [
      `Menu ini untuk mencatat total jualan harian di toko offline (toko yang pembelinya datang langsung).`,
      `Uangnya dipisah dua: Cash (uang tunai) dan Transfer.`,
    ],
    cara: [
      {
        langkah: [
          `Buka menu Toko Offline.`,
          `Isi total penjualan hari itu untuk Cash.`,
          `Isi total penjualan hari itu untuk Transfer.`,
          `Pilih rekening penampungnya. Rekening ini sudah tetap dan tidak bisa dipilih manual: Cash masuk ke Petty Cash, Cashless masuk ke rekening BCA yang tetap.`,
          `Simpan.`,
          `Begitu disimpan, otomatis tercatat sebagai pemasukan di Keuangan dengan kategori "OFFLINE CASH" atau "OFFLINE TRANSFER". Jangan dicatat lagi di menu Keuangan.`,
        ],
      },
    ],
  },
  {
    key: "kasir-pos",
    label: "Kasir (POS) di Toko Offline",
    icon: Receipt,
    ringkasan: "Aplikasi kasir untuk jualan di toko, plus pengaturan barang, promo, dan laporannya.",
    fungsi: [
      `Aplikasi kasir dipakai untuk berjualan langsung di toko offline. Alamatnya /kasir. Tampilannya berdiri sendiri, tanpa menu SELMA.`,
      `Akun kasir dibuat di Pengaturan, Kelola User, dengan role Kasir.`,
      `Menu POS di Penjualan, Toko Offline, dipakai untuk mengatur barang toko, promo, dan melihat laporan kasir. Menu POS ini hanya muncul untuk akun yang sudah diberi akses.`,
      `Satu transaksi kasir menyimpan stok, riwayat stok, dan Keuangan sekaligus. Kalau gagal, semuanya batal. Jadi tidak ada yang setengah tercatat.`,
    ],
    cara: [
      {
        judul: "Masuk dan buka kasir (shift)",
        langkah: [
          `Buka alamat /kasir lalu login dengan akun Kasir.`,
          `Sebelum bisa berjualan, klik "Buka Kasir" dan isi kas awal, yaitu uang tunai yang ada di laci.`,
        ],
      },
      {
        judul: "Berjualan",
        langkah: [
          `Cari barang atau scan barcode-nya. Barang masuk ke keranjang.`,
          `Atur jumlah dan diskon kalau perlu. Promo yang sedang berjalan terpasang sendiri di keranjang. Kasir bisa melepasnya per barang.`,
          `Klik Bayar. Pilih Cash (isi uang diterima, kembaliannya tampil), Transfer, QRIS, atau Split (gabungan).`,
          `Tekan Bayar sekali saja. Kalau tertekan dua kali, transaksinya tetap tidak tersimpan dobel.`,
          `Setelah bayar, struk bisa dicetak, dijadikan PDF, atau dikirim lewat WhatsApp.`,
          `Pelanggan belum selesai? Simpan keranjangnya di Keranjang Tersimpan, lalu ambil lagi nanti. Selama keranjang dipegang satu kasir, kasir lain tidak bisa mengambilnya.`,
        ],
      },
      {
        judul: "Riwayat, Void, dan Retur",
        langkah: [
          `Buka Riwayat. Tab Transaksi untuk cetak ulang struk. Kasir hanya melihat transaksinya sendiri.`,
          `Void artinya membatalkan SELURUH transaksi. Stok kembali dan uangnya dikeluarkan lagi di Keuangan. Void hanya bisa selama shift transaksi itu masih buka dan belum ada retur.`,
          `Retur artinya mengembalikan sebagian atau seluruh barang. Stok bertambah. Uang keluar lewat metode yang dipilih dan tercatat di shift yang sedang buka.`,
        ],
      },
      {
        judul: "Menutup kasir",
        langkah: [
          `Klik "Tutup Kasir" saat selesai.`,
          `Hitung uang tunai di laci, lalu isi jumlahnya.`,
          `Sistem menampilkan kas seharusnya, yaitu kas awal ditambah penjualan cash dikurangi retur lewat cash. Transfer dan QRIS tidak masuk laci.`,
          `Lihat selisihnya, lalu tutup. Hasil tiap shift ada di tab Shift pada Riwayat.`,
        ],
      },
      {
        judul: "Kalau internet putus",
        langkah: [
          `Lihat titik Online atau Offline di bagian atas layar kasir. Klik titiknya untuk membuka daftar antrian.`,
          `Saat offline kasir tetap bisa berjualan. Struk tetap tercetak, laci tetap terbuka, dan stok di layar ikut berkurang.`,
          `Transaksinya masuk antrian. Begitu internet kembali, antrian terkirim sendiri. Transaksi yang sama tidak akan tersimpan dobel.`,
          `Kalau ada yang gagal, klik "Coba kirim lagi" di daftar antrian. Jangan klik Hapus kalau transaksinya belum masuk sistem, karena transaksinya hilang.`,
          `Login, Buka Kasir, Tutup Kasir, Void, Retur, dan Riwayat tetap butuh internet. Tutup Kasir ditolak selama masih ada transaksi yang belum terkirim.`,
        ],
      },
      {
        judul: "POS: Barang Toko",
        langkah: [
          `Buka Penjualan, Toko Offline, POS, tab Barang Toko.`,
          `Di sini ada harga jual, HPP, foto, dan stok toko tiap barang.`,
          `Stok toko tidak bisa diketik langsung. Stok hanya berubah lewat pindah dari gudang, penjualan kasir, atau opname, supaya selalu ada catatannya.`,
          `Barang baru bisa diambil dari Master Barang gudang lewat "Dari Master". Kode toko dibuat otomatis, harga jual diambil dari harga Ecer, HPP ikut, dan barcode memakai SKU gudang. Kalau jumlah diisi, stok gudang ikut pindah ke toko. SKU yang sudah ada di Barang Toko dilewati.`,
          `Barang hanya bisa dihapus kalau stok tokonya 0.`,
          `Foto barang bisa diperbesar (zoom) di daftar maupun di form ubah.`,
        ],
      },
      {
        judul: "POS: Riwayat Pemindahan (di Barang Toko)",
        langkah: [
          `Di tab Barang Toko, klik Riwayat.`,
          `Isi daftar perpindahan barang antara gudang dan toko. Pilih rentang tanggal dan arahnya (gudang ke toko, atau toko ke gudang).`,
          `Klik PDF di satu baris untuk mencetak bukti pemindahan itu.`,
          `Atau centang beberapa baris lalu satukan dalam satu PDF.`,
          `Mau menghapus catatan? Tekan tombol tempat sampah di barisnya, atau centang beberapa lalu tekan Hapus terpilih. Yang hilang hanya catatan riwayatnya. Stok toko dan stok gudang tidak berubah. Tombol ini hanya ada untuk akun yang diberi izin.`,
        ],
      },
      {
        judul: "POS: Promo",
        langkah: [
          `Buka tab Promo, lalu tekan "+ Promo".`,
          `Beri nama promo. Pilih jenisnya: Diskon persen, Diskon rupiah per pcs, atau Harga grosir.`,
          `Pilih untuk siapa promonya. Bisa banyak kategori, bisa barang tertentu saja, bisa dua-duanya sekaligus. Atau tekan Semua kategori.`,
          `Harga grosir artinya: kalau jumlah semua barang di keranjang sudah mencapai angka minimal, barang yang ikut promo dihitung harga grosirnya.`,
          `Isi tanggal mulai dan selesai. Kosongkan kalau mau langsung dan tanpa batas.`,
          `Isi promo bisa ditambah atau dikurangi kapan saja lewat tombol Ubah. Tombol Nonaktifkan menghentikan promo tanpa menghapusnya.`,
          `Kalau satu barang punya beberapa promo yang berjalan bersamaan, yang dipakai adalah potongan terbesar.`,
          `Kalau masih ada promo lama (dibuat dulu per barang atau per kategori), promonya tampil di bagian bawah dengan judul Promo lama. Promo itu masih berjalan, tapi promo baru dibuat lewat "+ Promo".`,
        ],
      },
      {
        judul: "POS: Laporan",
        langkah: [
          `Buka tab Laporan.`,
          `Pilih rentang tanggal, lalu lihat tab Harian, Per Kasir, Per Produk, atau Barang Terlaris.`,
          `Di sini terlihat omzet, retur, void, pembayaran cash dan cashless, serta selisih kas tiap kasir.`,
        ],
      },
      {
        judul: "POS: Cek HPP",
        langkah: [
          `Buka tab Cek HPP.`,
          `Di sini muncul barang yang sudah terjual tetapi HPP-nya di Barang Toko masih kosong. Barang itu dihitung HPP Rp 0, jadi laba kelihatan terlalu besar.`,
          `Isi HPP-nya. Hasilnya langsung tersimpan di Barang Toko, jadi permanen dan ikut dipakai Laporan Kasir dan Laba Rugi.`,
          `Barang yang ditandai "dugaan" artinya laporan sudah memakai HPP barang yang mirip. Klik "Pakai ini" untuk menjadikannya HPP tetap.`,
        ],
      },
      {
        judul: "POS: Penjualan Lama",
        langkah: [
          `Buka tab Penjualan Lama. Tab ini untuk memasukkan penjualan toko offline dari SEBELUM kasir dipakai.`,
          `Pilih file hasil ekspor dari kasir lama, lalu periksa hasil bacaannya. Tiap baris diberi status: Diimpor, Tidak valid, Sudah ada data kasir, atau Sudah pernah diimpor.`,
          `Klik simpan. Impor ini TIDAK menulis ke Keuangan dan TIDAK mengubah stok, karena omzetnya sudah ada di Keuangan lewat Toko Offline.`,
          `Gunanya untuk melihat rincian barang terjual serta HPP dan laba periode lama. Datanya ikut masuk HPP di Laba Rugi.`,
          `Salah impor? Satu batch impor bisa dihapus dari daftar batch.`,
        ],
      },
    ],
  },
  {
    key: "penjualan-marketplace",
    label: "Marketplace (Keuangan per Platform)",
    icon: Globe,
    ringkasan: "Uang masuk dan biaya iklan Shopee, TikTok, dan Lazada, dipisah per toko.",
    fungsi: [
      `Menu ini mencatat uang masuk dan biaya iklan dari Shopee, TikTok, dan Lazada.`,
      `Setiap toko punya saldo sendiri-sendiri, jadi tidak tercampur.`,
    ],
    cara: [
      {
        langkah: [
          `Pilih platform dan tokonya.`,
          `Catat pemasukan dan biaya iklan toko itu. Saldo tiap toko dihitung sendiri-sendiri, termasuk pencairan.`,
          `Pemasukan dan biaya iklan yang dicatat di sini BELUM masuk ke Keuangan.`,
          `Saat saldo dicairkan, barulah tercatat sebagai pemasukan di menu Keuangan.`,
        ],
      },
      {
        judul: "Tab Rincian Penjualan (Shopee)",
        langkah: [
          `Buka tab Rincian Penjualan pada platform Shopee.`,
          `Upload laporan Shopee: Laporan Penghasilan, export pesanan, laporan iklan (CSV), dan Mass Update untuk memetakan kode produk ke SKU.`,
          `Lihat hasilnya di tab Per Pesanan, Per SKU, Per Etalase, dan Rincian Biaya. Kolom tabel bisa diurutkan.`,
          `Laba bersih = dana yang dilepas Shopee dikurangi HPP. Biaya iklan dikurangkan sekali di total periode.`,
          `Pesanan yang SKU-nya belum cocok dengan Master Barang tidak ikut dihitung ke laba dan HPP, supaya laba tidak kelihatan terlalu besar. Jumlahnya ditampilkan.`,
          `Menu ini tidak mengubah saldo toko maupun Keuangan.`,
        ],
      },
      {
        judul: "Tab Rencana Iklan (Shopee)",
        langkah: [
          `Buka tab Rencana Iklan di dalam Rincian Penjualan.`,
          `Pilih cara: Per Etalase (isi anggaran tiap etalase) atau Anggaran Total (misalnya untuk momen 11.11, sistem membagi ke etalase yang layak).`,
          `Pilih skenario, lalu lihat batas aman dan proyeksinya. Rencana bisa disimpan.`,
          `Setelah periodenya selesai dan laporan iklan diimpor, rencana dibandingkan dengan hasil sebenarnya.`,
        ],
      },
      {
        judul: "Pesanan TikTok (dari API TikTok Shop)",
        langkah: [
          `Buka platform TikTok lalu tab Pesanan (API).`,
          `Satu toko SELMA terhubung ke satu toko TikTok yang namanya sama.`,
          `Data pesanan ditarik dari TikTok Shop dan hanya ditampilkan untuk diperiksa. Belum menghitung HPP dan laba, dan tidak mengubah saldo toko atau Keuangan.`,
        ],
      },
    ],
  },
  {
    key: "reseller",
    label: "Reseller",
    icon: Users,
    ringkasan: "Pesanan reseller, tagihan, dan pencairan.",
    fungsi: [
      `Menu ini untuk pesanan reseller, yaitu orang yang menjual lagi barang kita.`,
      `Ada dua jenis. Reseller Toko dicatat sebagai hutang. Reseller Cekout dibayar sesuai uang yang cair dari marketplace.`,
    ],
    cara: [
      {
        judul: "Reseller Toko (hutang)",
        langkah: [
          `Buat pesanan. Nomor pesanan diisi manual.`,
          `Pesanan ini SELALU tercatat sebagai hutang saat dibuat.`,
          `Tagih rutin tiap hari Kamis.`,
        ],
      },
      {
        judul: "Reseller Cekout",
        langkah: [
          `Buat pesanan.`,
          `Pesanan dibayar sesuai jumlah uang yang benar-benar cair dari marketplace.`,
          `Kalau uang yang cair lebih besar, kelebihannya otomatis jadi saldo deposit pelanggan.`,
          `Kalau uang yang cair kurang, sisanya tetap tercatat sebagai piutang.`,
        ],
      },
      {
        judul: "Penagihan atau Pencairan",
        langkah: [
          `Buka tab Penagihan atau Pencairan.`,
          `Di sini ada rekap hutang yang masih aktif dari Reseller Toko, dan status pencairan Reseller Cekout.`,
          `Riwayat penagihan atau pencairan yang sudah selesai juga ada di sini.`,
        ],
      },
    ],
  },
  {
    key: "scan-resi",
    label: "Scan Resi",
    icon: ScanLine,
    ringkasan: "Scan resi paket yang mau dikirim, dan tahu mana pesanan yang dibatalkan.",
    fungsi: [
      `Menu ini untuk men-scan resi paket yang mau dikirim. Resi itu kertas yang ada barcode pengiriman.`,
      `Sistem menghitung paket per ekspedisi dan memberi tahu kalau ada pesanan yang dibatalkan (cancel), supaya paketnya jangan sampai dikirim.`,
    ],
    cara: [
      {
        judul: "Men-scan resi",
        langkah: [
          `Buka tab Scan Resi.`,
          `Arahkan scanner barcode ke resi. Atau tekan tombol Kamera.`,
          `Lihat warnanya. HIJAU berarti OK. KUNING berarti resi itu sudah pernah di-scan. MERAH berarti pesanannya cancel, jadi JANGAN dikirim.`,
          `Ekspedisi terbaca sendiri dari nomor resi dan dihitung di tabel rekap.`,
          `Untuk resi TikTok yang pesanannya sudah di-import, stok Barang TikTok berkurang sendiri sesuai kode live dan ukuran barangnya. Resi yang cancel tidak mengurangi stok. Scan yang dihapus mengembalikan stok.`,
        ],
      },
      {
        judul: "Daftar Cancel",
        langkah: [
          `Buka tab Daftar Cancel.`,
          `Tempel nomor resi pesanan yang dibatalkan. Atau upload file export pesanan dari Shopee, TikTok, atau Lazada.`,
          `Kalau ada resi yang ternyata sudah terlanjur di-scan, muncul peringatan merah. Tarik paketnya.`,
        ],
      },
      {
        judul: "Retur Resi (paket yang balik ke gudang)",
        langkah: [
          `Tab ini hanya muncul untuk akun yang sudah diberi akses di Pengaturan, Hak Akses.`,
          `Buka tab Retur Resi.`,
          `Scan atau ketik resi paket yang balik ke gudang, lalu tekan Enter.`,
          `Sistem menentukan jenisnya sendiri. "Cancel" kalau resinya ada di Daftar Cancel. "Gagal kirim" kalau paketnya pernah di-scan kirim tapi bukan cancel (ditolak atau alamat salah).`,
          `Kalau resinya tidak ada di keduanya, jenisnya "Tidak dikenal". Sistem bertanya dulu. Resi itu TIDAK tercatat sebelum kamu memilih Simpan.`,
          `Satu resi hanya bisa dicatat balik satu kali. Kalau di-scan lagi, muncul tulisan "SUDAH PERNAH DI-RETUR".`,
          `Lihat daftar "Menunggu balik". Kartu "Cancel terlanjur dikirim, belum balik" berisi paket yang sudah di-scan kirim sebelum cancel-nya diketahui. Paket itu harus balik ke gudang. Kartu "Semua cancel belum dikonfirmasi" berisi semua resi cancel yang belum dikonfirmasi balik.`,
          `Resi yang sudah balik diberi tanda "Sudah balik" di tabel.`,
          `Stok Barang TikTok yang tadi berkurang karena resi itu ikut bertambah lagi.`,
          `Salah mencatat? Batalkan catatan retur resi itu. Resinya kembali berstatus belum balik.`,
        ],
      },
      {
        judul: "Rekap",
        langkah: [
          `Buka tab Rekap.`,
          `Pilih rentang tanggal.`,
          `Lihat jumlah resi yang valid dan yang cancel, per ekspedisi.`,
          `Kalau mau, ekspor ke Excel.`,
        ],
      },
    ],
  },
  {
    key: "urut-resi",
    label: "Urut Resi",
    icon: ListOrdered,
    ringkasan: "Mengurutkan resi supaya packing lebih cepat.",
    fungsi: [
      `Menu ini mengurutkan tumpukan resi dari Shopee, TikTok Shop, dan Tokopedia supaya packing jadi lebih cepat.`,
      `Resi yang barangnya sama dikumpulkan jadi satu, jadi petugas tidak bolak-balik mencari barang.`,
    ],
    cara: [
      {
        langkah: [
          `Upload satu atau beberapa PDF resi (J&T, GTL, SPX).`,
          `Resi yang ganda dilewati. Resi yang lebih dari 1 halaman tetap digabung.`,
          `Pilih cara mengurutkan: per produk (kategori lalu kode), per kurir lalu produk, atau per kode rak gudang.`,
          `Lihat Ringkasan packing. Isinya total pcs tiap produk dan ukuran.`,
          `Klik Download PDF terurut, lalu cetak.`,
        ],
      },
    ],
  },
  {
    key: "keuangan",
    label: "Keuangan",
    icon: Landmark,
    ringkasan: "Mencatat uang masuk dan keluar, mengecek saldo, dan melihat laporan.",
    fungsi: [
      `Menu ini seperti buku catatan uang. Semua uang yang masuk, keluar, dan pindah dicatat di sini.`,
      `Isinya: Transaksi, Kas (rekening dan saldo), Laporan Keuangan (Saldo Kas, Laporan Arus Kas, Laporan Laba Rugi, dan Neraca), dan Pengaturan.`,
      `Ada dua jenis kas. Saldo Bank adalah uang yang ada di bank. Uang Cash adalah uang tunai yang dipegang.`,
    ],
    cara: [
      {
        judul: "ATURAN PALING PENTING: jangan mencatat dua kali",
        langkah: [
          `Beberapa menu sudah mencatat ke Keuangan sendiri: Toko Offline, Grosir "Langsung Bayar", Barang Habis Pakai, dan pencairan marketplace.`,
          `Kalau sudah otomatis, jangan dicatat lagi pakai tangan.`,
          `Cek daftar Transaksi dulu supaya tidak terhitung dua kali.`,
        ],
      },
      {
        judul: "Mencatat transaksi sendiri",
        langkah: [
          `Buka Transaksi lalu tambah transaksi.`,
          `Pilih jenisnya: Pemasukan, Pengeluaran, atau Transfer.`,
          `Isi tanggal, rekening, kategori, jumlah, dan keterangan.`,
          `Mau bikin beberapa transaksi dengan nominal sama? Isi beberapa baris keterangan. Saldo dicek terhadap jumlah totalnya.`,
          `Kalau saldo rekening kurang, sistem menolak.`,
          `Kalau salah catat, pakai Edit. Atau Hapus lalu catat ulang.`,
        ],
      },
      {
        judul: "Memindahkan uang antar kas (Isi Uang Cash)",
        langkah: [
          `Buka Transaksi lalu tab Transfer Antar Kas.`,
          `Pilih rekening Saldo Bank sebagai asal, dan Uang Cash sebagai tujuan.`,
          `Isi jumlahnya.`,
          `Lampirkan foto bukti. Kalau kosong, ditandai "Belum ada bukti" dan bisa dilampirkan nanti dari daftar.`,
          `Arah sebaliknya (dari Uang Cash ke bank) tercatat sebagai "Setoran dari Uang Cash".`,
          `Perpindahan ini bukan pemasukan dan bukan pengeluaran, jadi laba tidak berubah.`,
        ],
      },
      {
        judul: "Kas (melihat rekening dan saldo)",
        langkah: [
          `Akun Kas: daftar rekening, jenisnya, lokasinya, dan saldonya.`,
          `Buku Kas: riwayat uang tiap akun, lengkap dengan saldo yang berjalan. Bisa diunduh sebagai CSV.`,
          `Rekonsiliasi: mencocokkan saldo di aplikasi dengan uang asli.`,
        ],
      },
      {
        judul: "Rekonsiliasi (cocokkan uang asli)",
        langkah: [
          `Buka Kas lalu Rekonsiliasi.`,
          `Isi saldo asli tiap akun yang dicek. Untuk Uang Cash, hitung uang fisiknya. Untuk Saldo Bank, lihat saldo di mutasi bank.`,
          `Sistem menampilkan selisihnya: Sesuai, Lebih, atau Kurang. Isi catatan penyebabnya.`,
          `Cari tahu dulu kenapa ada selisih. Mungkin ada transaksi yang belum dicatat, salah rekening, atau salah jumlah. Perbaiki transaksinya.`,
          `Kalau selisihnya benar-benar tidak ketahuan sebabnya, baru catat sebagai penyesuaian. Pilih kategori pemasukan kalau Lebih, atau kategori pengeluaran kalau Kurang.`,
          `Sistem meminta konfirmasi, lalu mencatat "Penyesuaian rekonsiliasi kas" bertanggal hari ini.`,
        ],
      },
      {
        judul: "Laporan Keuangan",
        langkah: [
          `Buka Laporan Keuangan lalu pilih tab yang mau dilihat: Saldo Kas, Laporan Arus Kas, Laporan Laba Rugi, atau Neraca.`,
          `Arus Kas dan Laba Rugi mengikuti rentang tanggal yang dipilih. Pilih tanggal dulu.`,
          `Saldo Kas: saldo tiap akun kas (kas kecil dan bank) saat ini.`,
          `Laporan Arus Kas: grafik uang masuk dan uang keluar per hari atau per minggu.`,
          `Laporan Laba Rugi: pendapatan dikurangi biaya, per kategori. Klik kategori untuk melihat rinciannya. Kategori yang tujuannya Neraca (misalnya modal dari pemilik) tidak dihitung sebagai pendapatan.`,
          `Neraca: gambaran harta (kas, bank, saldo marketplace, piutang, persediaan barang) dan kewajiban. Persediaan Barang = (stok Master Barang di gudang × HPP) + (stok Barang Toko × HPP).`,
          `Laporan bisa dibuat PDF bulanan dan tahunan.`,
          `Ada juga ringkasan tulisan untuk dikirim lewat WhatsApp.`,
        ],
      },
      {
        judul: "Pengaturan",
        langkah: [
          `Log Keterangan: daftar keterangan yang pernah dipakai. Nanti muncul sebagai saran saat mengisi keterangan transaksi baru. Kalau dihapus di sini, cuma disembunyikan dari saran. Transaksi aslinya tidak ikut terhapus.`,
          `Rekening & Kategori: kelola daftar rekening dan kategori pemasukan serta pengeluaran yang muncul di form Transaksi. Kalau kode rekening atau kategori diganti, semua transaksi yang memakai kode itu ikut berganti ke kode baru.`,
          `Tiap rekening bisa ditandai Saldo Bank atau Uang Cash. Rekening yang belum ditandai otomatis masuk Uang Cash.`,
          `Tiap kategori bisa dipilih masuk ke Laporan Laba Rugi atau ke Neraca. Contoh: modal dari pemilik masuk Neraca, penjualan masuk Laba Rugi.`,
        ],
      },
      {
        judul: "Kebiasaan yang disarankan",
        langkah: [
          `Setiap hari: isi Toko Offline, catat pengeluaran yang belum otomatis, dan lampirkan bukti yang masih kosong.`,
          `Setiap minggu: tagih Reseller Toko tiap Kamis, cairkan saldo marketplace, dan rekonsiliasi Uang Cash.`,
          `Setiap bulan: rekonsiliasi semua rekening bank, beri penanda pada transfer antar perusahaan yang masih "Belum ditandai", buat laporan bulanan PDF, dan periksa Konsolidasi.`,
        ],
      },
    ],
  },
  {
    key: "holding",
    label: "Pusat (Holding) & Perusahaan Grup",
    icon: Landmark,
    ringkasan: "Kirim uang antar perusahaan, penarikan pemilik, dan gabungan laporan.",
    fungsi: [
      `Pusat (Holding) adalah perusahaan induk grup, ibarat ibunya. Perusahaan lain adalah anak-anaknya.`,
      `Setiap perusahaan, termasuk Pusat, punya buku keuangan sendiri-sendiri.`,
      `Menu ini untuk mengirim uang antar perusahaan, mencatat Modal dan Penarikan Pemilik, dan melihat laporan gabungan (Konsolidasi).`,
      `Ada dua macam "modal", jangan tertukar. (1) Pemberian Modal: Pusat memberi uang ke perusahaan anak. Ini dicatat di Antar Entitas. (2) Setoran Modal Pemilik: pemilik memasukkan uang pribadinya ke Pusat. Ini dicatat di menu "Modal & Penarikan Pemilik".`,
      `Penarikan Pemilik artinya pemilik mengambil uang dari Pusat. Ada beberapa jenisnya, dan tiap jenis berbeda cara hitungnya di laba rugi.`,
    ],
    cara: [
      {
        judul: "Sebelum mencatat, cek dulu",
        langkah: [
          `Pastikan menu dan perusahaan yang dibuka sudah benar.`,
          `Kalau salah perusahaan, transaksinya masuk ke buku perusahaan lain.`,
        ],
      },
      {
        judul: "Jenis kiriman uang (mengikuti arahnya)",
        langkah: [
          `Dari Pusat ke perusahaan: "Pemberian Modal" (bukan pemasukan untuk penerima) atau "Pinjaman" (jadi utang penerima).`,
          `Dari perusahaan ke Pusat: "Setoran Pemasukan" (jadi pemasukan Pusat, bukan beban pengirim) atau "Pembayaran Pinjaman".`,
          `Antar dua perusahaan: "Pinjaman" atau "Pembayaran Pinjaman".`,
          `Jenis lama "Dividen" dan "Biaya Antar Perusahaan" tidak bisa dipilih lagi, tapi transaksi lamanya tetap bisa dibaca.`,
        ],
      },
      {
        judul: "Mengirim uang antar perusahaan",
        langkah: [
          `Buka Perusahaan Grup, lalu Antar Entitas, lalu Transfer Antar Entitas.`,
          `Isi tanggal.`,
          `Pilih jenisnya lebih dulu. Pilihan rekening menyesuaikan jenis yang dipilih.`,
          `Pilih rekening asal dan rekening tujuan. Saldonya tampil di pilihan.`,
          `Isi jumlah dan keterangan.`,
          `Lampirkan foto bukti (boleh menyusul).`,
          `Simpan. Tombol Simpan baru aktif kalau perusahaannya beda, jumlahnya lebih dari nol, dan saldo asal cukup.`,
        ],
      },
      {
        judul: "Mengatur rekening supaya terisi otomatis",
        langkah: [
          `Sumber dana Pusat bisa dibuat tetap. Atur rekening banknya di Keuangan Holding, lalu Pengaturan, lalu Penggunaan Rekening, lalu "Sumber dana transfer antar perusahaan".`,
          `Setelah itu, saat Pusat yang mengirim, rekening asal terisi sendiri dan terkunci.`,
          `Tiap perusahaan juga bisa menetapkan maksimal 2 rekening penerima uang dari Pusat. Atur di Keuangan, lalu Pengaturan, lalu Penggunaan Rekening ("Rekening penerima dari Pusat 1 dan 2").`,
          `Kalau sudah diatur, saat Pusat mengirim, rekening tujuan perusahaan itu hanya menampilkan rekening tersebut.`,
        ],
      },
      {
        judul: "Setoran Pemasukan",
        langkah: [
          `Centang pemasukan cabang yang ikut disetor, misalnya Grosir Transfer atau Cash.`,
          `Jumlahnya otomatis sama dengan total yang dicentang.`,
          `Pemasukan yang sudah pernah disetor tidak muncul lagi.`,
          `Pindahkan dulu uang Petty Cash ke bank. Setoran keluar dari satu rekening bank.`,
        ],
      },
      {
        judul: "Pinjaman dan Konsolidasi",
        langkah: [
          `Posisi pinjaman tiap perusahaan dihitung dari seluruh riwayat. Angka positif artinya piutang, angka negatif artinya utang.`,
          `Di Konsolidasi, kiriman uang antar perusahaan dihapus dari hitungan supaya tidak terhitung dua kali.`,
        ],
      },
      {
        judul: "Kirim barang antar perusahaan",
        langkah: [
          `Kirim barang tidak membuat catatan uang.`,
          `Kalau barangnya harus dibayar, catat pembayarannya sendiri sebagai transfer uang di menu ini.`,
          `Cara kirim dan terima barang ada di panduan Stok.`,
        ],
      },
      {
        judul: "Mencatat Modal atau Penarikan Pemilik (dicatat oleh Pemilik)",
        langkah: [
          `Buka Keuangan Holding, lalu menu "Modal & Penarikan Pemilik".`,
          `Klik tombol "Catat Modal / Penarikan".`,
          `Pilih Jenis. Kalau bingung, lihat penjelasan jenis di bawah ini. Di bawah kotak Jenis ada tulisan kecil yang menjelaskan jenis yang dipilih.`,
          `Isi tanggal.`,
          `Pilih rekening Holding. Kalau uang MASUK, tulisannya "Masuk ke rekening Holding". Kalau uang KELUAR, tulisannya "Dari rekening Holding". Saldo tiap rekening tampil di pilihan.`,
          `Kalau uang keluar dan saldo rekening kurang, sistem menolak dan muncul tulisan merah.`,
          `Khusus Gaji Pemilik, wajib memilih kategori beban.`,
          `Isi jumlahnya. Keterangan dan foto bukti boleh dikosongkan.`,
          `Klik Simpan.`,
        ],
      },
      {
        judul: "Pilih jenis yang mana?",
        langkah: [
          `Pemilik memasukkan uang pribadi ke Pusat (modal awal atau tambahan modal): pilih "Setoran Modal Pemilik". Uang di Pusat bertambah, tapi ini bukan pemasukan usaha dan bukan laba.`,
          `Pemilik mengambil uang Pusat untuk dirinya, sebagai bagi hasil: pilih "Prive / Dividen". Uang di Pusat berkurang, tapi laba tidak berkurang.`,
          `Pemilik meminjam uang Pusat dan nanti harus dikembalikan: pilih "Pinjaman ke Pemilik". Uang di Pusat berkurang. Ini dicatat sebagai piutang, bukan biaya.`,
          `Pemilik mengembalikan uang pinjaman tadi: pilih "Pelunasan Pinjaman Pemilik". Uang di Pusat bertambah. Ini bukan pemasukan usaha.`,
          `Pemilik digaji karena bekerja: pilih "Gaji Pemilik". Uang di Pusat berkurang. Ini dianggap biaya biasa, jadi laba ikut berkurang. Cuma jenis ini yang mengurangi laba.`,
        ],
      },
      {
        judul: "Contoh gampang",
        langkah: [
          `Pemilik menaruh Rp 10.000.000 dari tabungan pribadinya ke Pusat. Pilih "Setoran Modal Pemilik".`,
          `Bulan depan pemilik meminjam Rp 2.000.000. Pilih "Pinjaman ke Pemilik". Sisa pinjaman jadi Rp 2.000.000.`,
          `Pemilik mengembalikan Rp 500.000. Pilih "Pelunasan Pinjaman Pemilik". Sisa pinjaman jadi Rp 1.500.000.`,
        ],
      },
      {
        judul: "Hal lain yang perlu diketahui",
        langkah: [
          `Di bagian atas halaman ada kotak "Sisa pinjaman pemilik ke Holding". Isinya hitungan dari awal sampai sekarang: pemilik masih berutang berapa, atau sudah lunas.`,
          `Prive dan Dividen itu sama cara hitungnya. Bedanya cuma nama. Namanya "Prive" kalau tanggalnya sebelum PT berdiri, dan "Dividen" kalau sesudahnya. Tanggal PT berdiri diisi di kotak pengaturan di halaman ini. Kosongkan kalau PT belum berdiri.`,
          `Kalau salah catat, hapus lalu catat ulang. Laba rugi tidak ikut berubah, kecuali untuk Gaji Pemilik.`,
        ],
      },
    ],
  },
  {
    key: "penggajian",
    label: "Penggajian",
    icon: Banknote,
    ringkasan: "Menyiapkan gaji karyawan, menyerahkannya lewat QR, dan mencatatnya otomatis ke Keuangan.",
    fungsi: [
      `Menu ini untuk menyiapkan gaji karyawan lalu menyerahkannya. Karyawan menerima gajinya dengan memindai (scan) QR dari halaman absen di HP-nya sendiri.`,
      `Data gaji dikunci. Setiap membuka menu ini, kamu harus mengisi password akunmu dulu. Akun Owner hanya bisa melihat (mode lihat saja).`,
      `Ada tiga tab: Siapkan Gaji, Riwayat, dan Pengaturan Gaji.`,
      `Ada dua jenis karyawan. Karyawan Harian digaji mingguan, tiap Sabtu atau Minggu. Karyawan Bulanan digaji tiap tanggal 23, untuk periode tanggal 24 bulan lalu sampai tanggal 23.`,
      `Premi Kehadiran dan Premi Jabatan dibayar sebulan sekali, ikut gajian tanggal 23, untuk karyawan harian maupun bulanan. Lembur dibayar langsung di hari itu, jadi tidak lewat menu ini.`,
    ],
    cara: [
      {
        judul: "Mengisi Pengaturan Gaji (cukup sekali, ubah kalau tarif berubah)",
        langkah: [
          `Buka Penggajian, isi password akunmu, lalu klik "Buka Penggajian".`,
          `Buka tab Pengaturan Gaji.`,
          `Untuk tiap karyawan, pilih Jenis karyawan: Bulanan atau Harian.`,
          `Isi Gaji pokok. Untuk Bulanan artinya per bulan. Untuk Harian artinya per hari masuk.`,
          `Isi Premi jabatan kalau karyawan itu memang dapat. Kalau tidak dapat, kosongkan atau isi 0.`,
          `Isi Premi kehadiran. Karyawan Bulanan juga punya kolom Pembagi hari (bawaannya 30).`,
          `Klik Simpan pengaturan.`,
        ],
      },
      {
        judul: "Menyiapkan gaji",
        langkah: [
          `Buka tab Siapkan Gaji. Pilih "Gajian mingguan" untuk karyawan harian, atau "Gajian bulanan (tgl 23)" untuk gaji bulanan beserta premi.`,
          `Mingguan: pilih tanggal gajian (akhir periode). Tanggal mulai terisi otomatis, yaitu sehari setelah gajian mingguan terakhir.`,
          `Bulanan: pilih "Gaji untuk bulan". Contohnya gaji November berarti 24 Oktober sampai 23 November.`,
          `Mau periode lain (per bulan kalender, per tanggal, atau per rentang tanggal)? Klik "Opsi lanjutan".`,
          `Pilih Rekening sumber, yaitu rekening tempat uang gaji keluar. Gaji hanya boleh keluar dari rekening milik perusahaannya sendiri.`,
          `Klik "Hitung otomatis". Angkanya diambil dari tarif di Pengaturan Gaji dan data Absensi. Isian yang sudah ada di layar (termasuk bonus dan catatan) akan ditimpa, jadi sistem bertanya dulu.`,
          `Cek angkanya. Boleh diubah manual. Kolom Bonus dan Catatan bisa diisi untuk bonus lain.`,
          `Klik "Simpan draft".`,
        ],
      },
      {
        judul: "Cara hitung otomatis",
        langkah: [
          `Harian, gajian mingguan: gaji pokok = tarif x jumlah hari masuk. Premi tidak ikut.`,
          `Harian, gajian tanggal 23: hanya premi jabatan dan premi kehadiran. Gaji pokoknya sudah dibayar tiap minggu.`,
          `Bulanan: gaji pokok = tarif dikurangi (tarif dibagi pembagi hari, dikali jumlah hari dipotong). Masuk dibayar, Libur tidak dipotong, selain itu dipotong (Sakit, Izin, Tanpa Keterangan, dan hari tanpa absen Masuk). Libur diambil dari Jadwal Kerja atau tanda Libur di Absensi.`,
          `Premi kehadiran hanya dibayar kalau masuk penuh sebulan (24 sampai 23), tidak pernah telat, dan tidak ada Sakit, Izin, atau Tanpa Keterangan. Hari Libur (Jadwal Kerja atau Absensi) tidak mengurangi.`,
          `Premi jabatan dibayar penuh kalau nilainya diisi, tidak tergantung absensi.`,
          `Karyawan yang gaji pokoknya belum diisi dilewati. Isi saja manual.`,
        ],
      },
      {
        judul: "Menyerahkan gaji ke karyawan",
        langkah: [
          `Di baris karyawan yang sudah berstatus Draft, klik "Serahkan". QR langsung muncul.`,
          `Minta karyawan membuka halaman absen di HP-nya lalu memindai QR itu. Jangan kirim QR ke orang lain.`,
          `QR ada batas waktunya, tertulis di bawah QR. Masa berlakunya bisa diatur di Opsi lanjutan: 30 menit, 2 jam, 24 jam, atau 3 hari.`,
          `QR bisa diunduh lewat tombol "Unduh QR". Kalau sudah kedaluwarsa, klik "QR baru".`,
          `Begitu dipindai, status berubah jadi Diterima dan pengeluaran gaji otomatis tercatat di Keuangan.`,
          `Kalau karyawan tidak bisa memindai, klik "Tandai diterima". Hasilnya sama: tercatat di Keuangan.`,
        ],
      },
      {
        judul: "Arti status gaji",
        langkah: [
          `Draft: baru disimpan, masih boleh diubah.`,
          `Diserahkan: QR sudah dibuat, menunggu karyawan menerima.`,
          `Diterima: sudah diterima. Uangnya sudah tercatat keluar di Keuangan.`,
          `Batal: dibatalkan. QR yang sudah dibuat tidak berlaku lagi.`,
          `Jangan mencatat gaji pakai tangan di Keuangan. Sudah otomatis, nanti tercatat dua kali.`,
        ],
      },
      {
        judul: "Riwayat dan salah catat",
        langkah: [
          `Buka tab Riwayat. Pilih karyawan untuk menyaring.`,
          `Di sini terlihat rincian gaji, kapan diterima, dan caranya (scan QR atau oleh admin).`,
          `Kalau salah, klik "Batal" selama statusnya Draft atau Diserahkan.`,
          `Hati-hati dengan "Hapus". Menghapus gaji yang sudah Diterima juga menghapus pengeluarannya di Keuangan.`,
        ],
      },
      {
        judul: "Pengingat gajian",
        langkah: [
          `Di bagian atas halaman muncul kotak pengingat pada hari gajian: Sabtu dan Minggu untuk mingguan, tanggal 23 untuk bulanan.`,
          `Klik "Siapkan gaji" untuk langsung membuka Penggajian dengan periode yang pas.`,
          `Klik "Sudah dibayar" untuk menyembunyikannya sampai gajian berikutnya. Tombol silang cuma menyembunyikan sementara.`,
          `Pengingat hanya muncul di akun yang boleh mengelola gaji, dan hanya saat aplikasi dibuka.`,
        ],
      },
    ],
  },
  {
    key: "rekap-perpindahan",
    label: "Rekap Perpindahan",
    icon: ArrowRightLeft,
    ringkasan: "Rekap barang dan uang yang pindah antar tempat, per hari, minggu, atau bulan.",
    fungsi: [
      `Menu ini merangkum barang dan uang yang PINDAH antar tempat: dari Gudang ke Toko (dan sebaliknya), antar perusahaan, dan semua transaksi keuangan pada periode yang dipilih.`,
      `Penjualan, stok opname, dan perubahan stok biasa sengaja tidak ikut.`,
      `Hasilnya bisa dilihat di layar, disalin sebagai teks, dikirim lewat WhatsApp, atau diunduh sebagai PDF.`,
    ],
    cara: [
      {
        langkah: [
          `Buka menu Rekap Perpindahan.`,
          `Pilih Harian, Mingguan (Senin sampai Minggu), atau Bulanan.`,
          `Pilih tanggalnya (atau bulannya). Tombol panah kiri dan kanan menggeser periode. Tombol "Hari ini" kembali ke hari ini.`,
          `Lihat bagian-bagiannya: Barang Gudang ke Toko (ada total pcs ke Toko dan ke Gudang), Barang Antar Entitas (dikirim dan diterima), Uang Antar Entitas, lalu semua transaksi keuangan selama periode itu.`,
          `Di layar, tiap tabel menampilkan paling banyak 200 baris. PDF selalu memuat semuanya.`,
          `Klik "Salin teks" untuk menyalin ringkasan, "Kirim WhatsApp" untuk membukanya di WhatsApp, atau "Unduh PDF".`,
          `Kalau data belum muncul atau baru berubah, klik "Muat ulang".`,
          `Akun tertentu bisa menghapus satu catatan riwayat Gudang ke Toko lewat ikon tong sampah. Yang terhapus hanya catatannya. Stok tidak berubah.`,
        ],
      },
    ],
  },
  {
    key: "absensi",
    label: "Absensi",
    icon: CalendarClock,
    ringkasan: "Catatan kehadiran karyawan.",
    fungsi: [
      `Menu ini untuk melihat siapa saja yang masuk kerja dan jam berapa.`,
      `Di sini juga ada data akun karyawan dan pengaturan shift serta lokasi kantor.`,
    ],
    cara: [
      {
        judul: "Rekap Absensi",
        langkah: [
          `Buka Rekap Absensi. Datanya per minggu.`,
          `Lihat atau perbaiki jam masuk dan jam pulang karyawan.`,
          `Kalau karyawan tidak masuk, tandai Sakit, Izin, atau Libur.`,
        ],
      },
      {
        judul: "Data Karyawan",
        langkah: [
          `Buka Data Karyawan.`,
          `Di sini bisa mengubah nama, reset password, atau menghapus akun karyawan.`,
        ],
      },
      {
        judul: "Pengaturan Absensi",
        langkah: [
          `Buka Pengaturan Absensi.`,
          `Atur shift kerja dan lokasi kantor.`,
          `Lokasi kantor dipakai untuk mengecek apakah karyawan absen di tempat yang benar.`,
        ],
      },
    ],
  },
  {
    key: "chat",
    label: "Chat",
    icon: MessageCircle,
    ringkasan: "Mengirim pesan dan foto ke pengguna lain di aplikasi.",
    fungsi: [
      `Menu ini untuk chat pribadi dengan pengguna lain di aplikasi. Hanya teks dan foto yang bisa dikirim. File lain tidak bisa.`,
      `Pesan dihapus otomatis setelah 3 hari, jadi jangan simpan informasi penting di sini. Foto yang sudah terhapus tampil sebagai "Foto sudah dihapus".`,
      `Jangan pakai chat ini untuk urusan pribadi yang rahasia.`,
    ],
    cara: [
      {
        langkah: [
          `Buka menu Chat. Angka merah di menu berarti ada pesan yang belum dibaca.`,
          `Cari nama atau role orang yang mau diajak chat di kotak pencarian, lalu klik namanya.`,
          `Ketik pesan lalu klik tombol kirim.`,
          `Mau kirim foto? Klik ikon gambar lalu pilih fotonya. Foto muncul kecil sebagai pratinjau. Klik tanda silang untuk membatalkan.`,
          `Pesan baru muncul sendiri beberapa detik kemudian. Tidak perlu memuat ulang halaman.`,
        ],
      },
    ],
  },
  {
    key: "dashboard-owner",
    label: "Dashboard & Persetujuan Restok",
    icon: LayoutDashboard,
    ringkasan: "Ringkasan semua menu dalam satu layar, dan menyetujui permintaan beli barang lagi.",
    fungsi: [
      `Dashboard itu layar utama. Semua ringkasan penting dikumpulkan di satu tempat, jadi tidak perlu membuka menu satu-satu.`,
      `Persetujuan Restok untuk menyetujui atau menolak permintaan Gudang yang ingin membeli barang lagi.`,
    ],
    cara: [
      {
        judul: "Dashboard",
        langkah: [
          `Buka Dashboard.`,
          `Lihat ringkasan alur barang, penjualan, keuangan, dan lain-lain.`,
          `Di bagian kas, tab Saldo Bank dan Uang Cash bisa dipilih untuk melihat salah satunya.`,
        ],
      },
      {
        judul: "Persetujuan Restok",
        langkah: [
          `Buka Persetujuan Restok.`,
          `Di sini ada permintaan restock dari Gudang. Gudang mengajukannya lewat menu Stok Menipis.`,
          `Baca permintaannya.`,
          `Pilih setujui atau tolak.`,
        ],
      },
    ],
  },
  {
    key: "pengaturan",
    label: "Pengaturan (Khusus Superadmin)",
    icon: Settings,
    ringkasan: "Mengatur akun pengguna dan persentase naik harga.",
    fungsi: [
      `Menu ini hanya untuk superadmin. Isinya pengaturan penting yang tidak boleh sembarang orang mengubahnya.`,
      `Di sini kita mengatur siapa saja yang bisa masuk ke aplikasi, apa yang boleh mereka lakukan, dan persentase naik harga jual.`,
    ],
    cara: [
      {
        judul: "Kelola User",
        langkah: [
          `Buka Kelola User.`,
          `Tambah user baru.`,
          `Ubah role, reset password, atau hapus akun karyawan atau admin.`,
        ],
      },
      {
        judul: "Persentase naik harga (markup)",
        langkah: [
          `Cari pengaturan markup.`,
          `Atur persentase untuk harga jual Grosir, Tengah, dan Ecer.`,
        ],
      },
    ],
  },
];

// Semua bagian panduan ditampilkan ke semua role, supaya setiap fitur
// bisa dibaca siapa saja. Menu yang tidak bisa dibuka oleh role tertentu
// tetap tidak muncul di sidebar-nya sendiri.
function visibleSections() {
  return SECTIONS;
}

// Semua teks satu bagian dijadikan satu string kecil, dipakai untuk pencarian.
function teksPencarian(sec) {
  return [
    sec.label,
    sec.ringkasan,
    ...(sec.fungsi || []),
    ...(sec.cara || []).flatMap((g) => [g.judul || "", ...(g.langkah || [])]),
  ]
    .join(" \n ")
    .toLowerCase();
}

export default function Panduan({ session }) {
  const role = session?.role;
  const sections = visibleSections();

  const [q, setQ] = useState("");
  const [open, setOpen] = useState(() => new Set(sections.length <= 3 ? sections.map((s) => s.key) : []));

  const toggle = (key) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const [membuatPdf, setMembuatPdf] = useState(false);
  const unduhPdf = async () => {
    if (membuatPdf) return;
    setMembuatPdf(true);
    try {
      // jsPDF dimuat hanya saat tombol diklik (tidak membebani halaman lain).
      const { generatePanduanPdf } = await import("../lib/PanduanPdf");
      generatePanduanPdf({ sections, peran: roleLabel ? roleLabel(role) : "" });
    } catch (e) {
      alert("Gagal membuat PDF panduan: " + (e?.message || e));
    } finally {
      setMembuatPdf(false);
    }
  };

  const bukaSemua = () => setOpen(new Set(filtered.map((s) => s.key)));
  const tutupSemua = () => setOpen(new Set());

  const s = q.trim().toLowerCase();
  const filtered = s ? sections.filter((sec) => teksPencarian(sec).includes(s)) : sections;

  return (
    <div>
      <PageHeader
        title="Panduan Penggunaan"
        description="Penjelasan semua menu dan fitur dengan bahasa gampang. Tiap menu dijelaskan gunanya dulu, lalu cara memakainya."
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={unduhPdf}
              disabled={membuatPdf}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950"
            >
              <Download size={13} /> {membuatPdf ? "Membuat PDF…" : "Download PDF"}
            </button>
            {filtered.length > 1 && (
              <>
                <button
                  onClick={bukaSemua}
                  className="text-xs font-semibold px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  Buka Semua
                </button>
                <button
                  onClick={tutupSemua}
                  className="text-xs font-semibold px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  Tutup Semua
                </button>
              </>
            )}
          </div>
        }
      />

      {/* Catatan "Sedang Dikerjakan": hanya untuk role superappa, tidak pernah dirender untuk role lain. */}
      {role === "superappa" && <PanduanProgres />}

      <div className="relative mb-4 max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari topik panduan…"
          className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-200 outline-none focus:border-amber-500"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800 p-6 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
          <BookOpen size={22} className="text-slate-600" />
          Tidak ada topik panduan yang cocok dengan pencarian "{q}".
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((sec) => {
            const Icon = sec.icon;
            const isOpen = open.has(sec.key);
            return (
              <div key={sec.key} className="rounded-xl border border-slate-800 overflow-hidden">
                <button
                  onClick={() => toggle(sec.key)}
                  className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-900/60"
                >
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center flex-shrink-0">
                    <Icon size={16} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-200">{sec.label}</div>
                    <div className="text-xs text-slate-500 truncate">{sec.ringkasan}</div>
                  </div>
                  <ChevronDown
                    size={16}
                    className={`text-slate-500 flex-shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 pt-0.5 border-t border-slate-800/60">
                    {/* 1. Fungsi menu */}
                    <div className="mt-3 rounded-lg bg-amber-500/5 border border-amber-500/20 px-3.5 py-3">
                      <div className="text-xs font-bold uppercase tracking-wide text-amber-400 mb-1.5">
                        Fungsi menu ini
                      </div>
                      <div className="space-y-1.5">
                        {(sec.fungsi || []).map((f, i) => (
                          <p key={i} className="text-sm text-slate-300">
                            {f}
                          </p>
                        ))}
                      </div>
                    </div>

                    {/* 2. Cara menggunakan */}
                    <div className="mt-4">
                      <div className="text-xs font-bold uppercase tracking-wide text-sky-400 mb-2">
                        Cara menggunakan
                      </div>
                      <div className="space-y-4">
                        {(sec.cara || []).map((g, gi) => (
                          <div key={gi}>
                            {g.judul && <div className="text-sm font-semibold text-slate-200 mb-1.5">{g.judul}</div>}
                            <ol className="space-y-1.5">
                              {g.langkah.map((l, li) => (
                                <li key={li} className="text-sm text-slate-300 flex gap-2.5">
                                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-slate-800 text-slate-400 text-[11px] font-semibold flex items-center justify-center mt-0.5">
                                    {li + 1}
                                  </span>
                                  <span>{l}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
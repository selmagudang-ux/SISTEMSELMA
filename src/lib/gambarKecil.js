// Perkecil foto di browser jadi data URL JPEG (disimpan langsung di database, jadi harus kecil).
export function gambarKecil(file, { sisi = 1000, maksChar = 400000 } = {}) {
  return new Promise((ok, gagal) => {
    if (!file || !file.type.startsWith("image/")) return gagal(new Error("Pilih file foto."));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      for (const [s, q] of [[sisi, 0.75], [sisi, 0.55], [Math.round(sisi * 0.7), 0.5], [Math.round(sisi * 0.5), 0.5]]) {
        const skala = Math.min(1, s / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * skala);
        c.height = Math.round(img.height * skala);
        const x = c.getContext("2d");
        x.fillStyle = "#fff";
        x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, c.width, c.height);
        const hasil = c.toDataURL("image/jpeg", q);
        if (hasil.length <= maksChar) return ok(hasil);
      }
      gagal(new Error("Foto terlalu besar."));
    };
    img.onerror = () => gagal(new Error("Foto tidak bisa dibaca."));
    img.src = url;
  });
}

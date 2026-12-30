import { useMemo } from "react";
import QRCode from "qrcode";

// QR code sebagai SVG (vektor). Untuk label kecil: SKU panjang tidak terbaca sebagai barcode garis
// karena garisnya lebih tipis daripada titik printer termal, sedangkan kotak QR masih cukup besar.
export default function KodeQr({ value }) {
  const qr = useMemo(() => {
    if (!value) return null;
    const { modules } = QRCode.create(String(value), { errorCorrectionLevel: "M" });
    let d = "";
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
      }
    }
    return { d, ukuran: modules.size };
  }, [value]);

  if (!qr) return null;
  const tepi = 2; // zona tenang (modul) di sekeliling kode
  const total = qr.ukuran + tepi * 2;
  return (
    <svg
      viewBox={`${-tepi} ${-tepi} ${total} ${total}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR ${value}`}
      style={{ height: "100%", aspectRatio: "1 / 1", display: "block", flex: "none" }}
    >
      <path d={qr.d} fill="#000" />
    </svg>
  );
}

import { useState } from "react";
import { Send, X } from "lucide-react";
import { teksNotifTransfer } from "../lib/notifTransfer";

// Banner pengingat Transfer Barang. Tetap tampil sampai ditutup; muncul lagi kalau ada transfer baru.
export default function NotifTransfer({ data, onBuka, onTutup }) {
  const [izin, setIzin] = useState(() => ("Notification" in window ? Notification.permission : "tidak-ada"));
  const teks = teksNotifTransfer({ masuk: data.masuk.length, kembali: data.kembali.length, minta: data.minta.length });

  return (
    <div className="print:hidden mb-4 flex flex-wrap items-center gap-3 rounded-md-md bg-md-primary-container text-md-on-primary-container px-4 py-3">
      <Send size={18} className="shrink-0" />
      <div className="flex-1 min-w-[200px] text-sm font-medium">{teks}</div>
      {izin === "default" && (
        <button onClick={async () => setIzin(await Notification.requestPermission())} className="text-xs underline">
          Aktifkan notifikasi browser
        </button>
      )}
      <button onClick={onBuka} className="rounded-full bg-md-primary text-md-on-primary text-sm font-medium px-4 py-1.5">
        Lihat
      </button>
      <button onClick={onTutup} aria-label="Tutup" className="p-1">
        <X size={16} />
      </button>
    </div>
  );
}

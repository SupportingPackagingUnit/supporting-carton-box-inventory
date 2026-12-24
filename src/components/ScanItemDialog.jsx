import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import QrScanner from "./QrScanner";
import { parseLabelQr } from "../lib/qr";

/** Dialog kamera untuk mengisi form dengan scan QR. onDetected(itemId, label); label.code kosong = stiker lama. */
export default function ScanItemDialog({ onDetected, onClose }) {
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const handleResult = useCallback((text) => {
    const label = parseLabelQr(text);
    if (!label) {
      setError("QR ini bukan label CCBOX. Coba lagi.");
      setAttempt((value) => value + 1);
      return;
    }
    if (navigator.vibrate) navigator.vibrate(60);
    onDetected(label.itemId, label);
  }, [onDetected]);

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="Scan label QR">
      <div className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-800">Scan label QR</h2>
          <button type="button" onClick={onClose} className="ui-btn rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Tutup scan"><X size={20} /></button>
        </div>
        <QrScanner key={attempt} onResult={handleResult} />
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-700">{error}</p>}
        <button type="button" onClick={onClose} className="ui-btn w-full rounded-xl border border-gray-300 py-3 text-sm font-semibold text-gray-700">Batal</button>
      </div>
    </div>,
    document.body,
  );
}

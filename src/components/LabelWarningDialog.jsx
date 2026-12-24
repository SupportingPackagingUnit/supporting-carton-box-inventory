import { useEffect } from "react";
import { createPortal } from "react-dom";
import { TriangleAlert } from "lucide-react";

/** Peringatan setelah scan label. Tanpa onConfirm = label ditolak, hanya bisa ditutup. */
export default function LabelWarningDialog({ title, message, onConfirm, onClose }) {
  useEffect(() => {
    if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
  }, []);

  return createPortal(
    <div className="notice-backdrop fixed inset-0 z-[150] flex items-center justify-center bg-black/50 p-4" role="alertdialog" aria-modal="true" aria-labelledby="label-warning-title">
      <div className={`notice-pop w-full max-w-sm rounded-2xl border-t-8 bg-white p-6 text-center shadow-2xl ${onConfirm ? "border-amber-500" : "border-red-500"}`}>
        <div className={`mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full ${onConfirm ? "bg-amber-100 text-amber-600" : "bg-red-100 text-red-600"}`}><TriangleAlert size={38} /></div>
        <h2 id="label-warning-title" className={`text-xl font-bold ${onConfirm ? "text-amber-700" : "text-red-700"}`}>{title}</h2>
        <p className="mt-2 whitespace-pre-line text-sm text-gray-700">{message}</p>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} className={`flex-1 rounded-lg px-4 py-3 text-sm font-semibold ${onConfirm ? "border border-gray-300 text-gray-700" : "bg-red-600 text-white"}`}>{onConfirm ? "Batal" : "Mengerti"}</button>
          {onConfirm && <button type="button" onClick={onConfirm} className="flex-1 rounded-lg bg-amber-500 px-4 py-3 text-sm font-bold text-white">Lanjutkan</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

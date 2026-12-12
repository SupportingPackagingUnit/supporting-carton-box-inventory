import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle2 } from "lucide-react";

/**
 * Dialog hasil transaksi di tengah layar.
 * type: "success" | "error"; message kosong = dialog tidak tampil.
 */
export default function NoticeDialog({ type, message, onClose }) {
  const buttonRef = useRef(null);
  const success = type === "success";

  useEffect(() => {
    if (!message) return undefined;
    buttonRef.current?.focus();
    if (navigator.vibrate) navigator.vibrate(success ? 80 : [120, 80, 120]);
    const closeOnKey = (event) => {
      if (event.key === "Escape" || event.key === "Enter") onClose();
    };
    window.addEventListener("keydown", closeOnKey);
    return () => window.removeEventListener("keydown", closeOnKey);
  }, [message, success, onClose]);

  if (!message) return null;

  return createPortal(
    <div className="notice-backdrop fixed inset-0 z-[150] flex items-center justify-center bg-black/50 p-4" role="alertdialog" aria-modal="true" aria-labelledby="notice-dialog-title">
      <div className={`notice-pop w-full max-w-sm rounded-2xl border-t-8 bg-white p-6 text-center shadow-2xl ${success ? "border-green-500" : "border-red-500"}`}>
        <div className={`notice-icon mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full ${success ? "bg-green-100 text-green-600" : "bg-red-100 text-red-600"}`}>
          {success ? <CheckCircle2 size={40} /> : <AlertCircle size={40} />}
        </div>
        <h2 id="notice-dialog-title" className={`text-xl font-bold ${success ? "text-green-700" : "text-red-700"}`}>
          {success ? "Berhasil" : "Gagal"}
        </h2>
        <p className="mt-2 whitespace-pre-line text-sm text-gray-700">{message}</p>
        <button
          ref={buttonRef}
          type="button"
          onClick={onClose}
          className={`mt-5 w-full rounded-lg px-4 py-3 text-sm font-semibold text-white ${success ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}`}
        >
          OK
        </button>
      </div>
    </div>,
    document.body,
  );
}

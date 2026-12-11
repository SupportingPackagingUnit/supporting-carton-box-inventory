import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bluetooth, Printer, X } from "lucide-react";
import { PRINT_SPEEDS, buildStickerTitle, canvasToEscPos, drawSticker } from "../lib/sticker";
import {
  choosePrinter,
  isPrinterConnected,
  isWebSerialSupported,
  reconnectPrinter,
  sendToPrinter,
} from "../lib/printer";

export function stickerQrText(itemId) {
  return `${window.location.origin}/scan?item=${encodeURIComponent(itemId)}`;
}

/**
 * Dialog cetak stiker 58mm untuk satu item.
 * job = { item: {id, brand, size, gsm, ream_per_box}, bottom, top, heading? }
 */
export default function StickerPrintDialog({ job, onClose }) {
  const canvasRef = useRef(null);
  const [connected, setConnected] = useState(isPrinterConnected());
  const [busy, setBusy] = useState(false);
  const [copies, setCopies] = useState(1);
  const [notice, setNotice] = useState(null);
  const supported = isWebSerialSupported();

  const { item, bottom, top, heading } = job;

  useEffect(() => {
    if (!canvasRef.current || !item) return;
    drawSticker(canvasRef.current, {
      title: buildStickerTitle({
        brand: item.brand,
        size: item.size,
        gsm: item.gsm,
        reamPerBox: item.ream_per_box,
      }),
      bottom,
      top,
      qrText: stickerQrText(item.id),
      footer: `ITEM #${item.id}`,
    });
  }, [item, bottom, top]);

  useEffect(() => {
    if (!supported) return;
    reconnectPrinter()
      .then(() => setConnected(isPrinterConnected()))
      .catch(() => setConnected(false));
  }, [supported]);

  async function run(action, successMessage) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice(successMessage ? { type: "success", message: successMessage } : null);
    } catch (error) {
      setNotice({
        type: "error",
        message: error?.name === "NotFoundError" ? "Tidak ada printer dipilih." : error?.message || String(error),
      });
    } finally {
      setConnected(isPrinterConnected());
      setBusy(false);
    }
  }

  const handleConnect = () => run(() => choosePrinter(), "Printer tersambung.");

  const handlePrint = () =>
    run(async () => {
      const preset = PRINT_SPEEDS.normal;
      const total = Math.max(1, Math.min(20, Number(copies) || 1));
      for (let i = 0; i < total; i += 1) {
        await sendToPrinter(canvasToEscPos(canvasRef.current, preset), { delayMs: preset.delayMs });
      }
    }, "Stiker terkirim ke printer.");

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-3"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="max-h-[95vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-gray-800">Cetak Stiker</h2>
            {heading && <p className="text-xs text-gray-500">{heading}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Tutup">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {!supported && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              Browser ini belum mendukung cetak Bluetooth. Buka di Chrome Android versi terbaru.
            </div>
          )}

          {notice && (
            <div className={`rounded-lg border p-3 text-sm ${notice.type === "success" ? "border-green-300 bg-green-50 text-green-800" : "border-red-300 bg-red-50 text-red-800"}`}>
              {notice.message}
            </div>
          )}

          <canvas ref={canvasRef} className="mx-auto block w-full max-w-[260px] border" />

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">
              Printer: {connected ? <span className="font-semibold text-green-700">tersambung</span> : <span className="text-gray-500">belum</span>}
            </span>
            {!connected && (
              <button type="button" onClick={handleConnect} disabled={busy || !supported} className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50">
                <Bluetooth size={16} /> Pilih printer
              </button>
            )}
          </div>

          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium">Jumlah stiker</span>
            <input
              type="number"
              min="1"
              max="20"
              inputMode="numeric"
              value={copies}
              onChange={(event) => setCopies(event.target.value)}
              className="w-24 rounded-lg border border-gray-300 px-3 py-2 text-right text-sm"
            />
          </label>

          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={busy} className="flex-1 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700">
              Tutup
            </button>
            <button type="button" onClick={handlePrint} disabled={busy || !connected} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <Printer size={17} /> {busy ? "Mencetak..." : "Cetak"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

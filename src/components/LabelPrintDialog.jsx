import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Bluetooth, Download, Printer, Share2, X } from "lucide-react";
import NumericInput from "./NumericInput";
import StickerPrintDialog from "./StickerPrintDialog";
import { buildLabelPdf, clearLabelPrint, labelSvg, printLabels } from "../lib/labelPdf";
import { canShareFiles, sharePdf } from "../lib/sharePdf";
import { downloadBlob } from "../lib/xlsx";

const fmt = (value) => Number(value || 0).toLocaleString("id-ID");
const MAX_PALLETS = 100;
const today = () => new Date().toLocaleDateString("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });

// Bagi jumlah menjadi pallet penuh; pallet terakhir berisi sisanya.
function splitPallets(bottom, top, perBottom, perTop) {
  if ((bottom > 0 && perBottom <= 0) || (top > 0 && perTop <= 0)) return { error: "Isi per pallet harus lebih dari nol." };
  const count = Math.max(bottom > 0 ? Math.ceil(bottom / perBottom) : 0, top > 0 ? Math.ceil(top / perTop) : 0);
  if (count > MAX_PALLETS) return { error: `Hasilnya ${fmt(count)} label. Maksimal ${MAX_PALLETS} label sekali cetak, periksa isi per pallet.` };
  return {
    pallets: Array.from({ length: count }, (_, index) => ({
      bottom: Math.max(0, Math.min(perBottom, bottom - index * perBottom)),
      top: Math.max(0, Math.min(perTop, top - index * perTop)),
    })),
  };
}

/**
 * Dialog label A4 landscape dengan QR, satu label per pallet.
 * job = { item, bottom, top, line, locationId, code, heading }
 */
export default function LabelPrintDialog({ job, onClose }) {
  const { item, line, locationId, code, heading } = job;
  const bottom = Number(job.bottom) || 0;
  const top = Number(job.top) || 0;
  const [perBottom, setPerBottom] = useState(String(bottom));
  const [perTop, setPerTop] = useState(String(top));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showSticker, setShowSticker] = useState(false);

  useEffect(() => clearLabelPrint, []);

  const { pallets = [], error: splitError } = useMemo(
    () => splitPallets(bottom, top, Number(perBottom) || 0, Number(perTop) || 0),
    [bottom, top, perBottom, perTop],
  );
  const labels = useMemo(() => pallets.map((pallet, index) => ({
    itemId: item.id,
    locationId,
    code: `${code}-P${index + 1}`,
    note: `${today()}  |  Pallet ${index + 1} dari ${pallets.length}`,
    line,
    brand: item.brand,
    size: item.size || item.size_code,
    gsm: item.gsm,
    ream: item.ream_per_box,
    ...pallet,
  })), [pallets, item, line, locationId, code]);
  const preview = useMemo(() => (labels.length ? labelSvg(labels[0]) : ""), [labels]);

  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (runError) {
      setError(runError?.message || "Label gagal dibuat.");
    } finally {
      setBusy(false);
    }
  }

  const filename = `label-${code}.pdf`;
  const disabled = busy || !labels.length;

  if (showSticker) return <StickerPrintDialog job={{ item, bottom, top, heading }} onClose={() => setShowSticker(false)} />;

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true" aria-labelledby="label-dialog-title">
      <div className="max-h-[95dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 id="label-dialog-title" className="text-lg font-bold text-gray-800">Cetak Label A4</h2>
            {heading && <p className="text-xs text-gray-500">{heading}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Tutup"><X size={18} /></button>
        </div>

        <div className="space-y-4 p-5">
          {preview && <div className="overflow-hidden rounded-lg border shadow-sm" role="img" aria-label="Pratinjau label pallet 1" dangerouslySetInnerHTML={{ __html: preview }} />}

          <div>
            <p className="text-sm font-semibold text-gray-800">Isi per pallet</p>
            <p className="text-xs text-gray-500">Total barang: Bottom {fmt(bottom)} · Top {fmt(top)}. Satu pallet mendapat satu label.</p>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-gray-600">BOTTOM<NumericInput value={perBottom} onChange={(event) => setPerBottom(event.target.value)} disabled={busy || bottom === 0} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-center text-lg font-bold disabled:bg-gray-100" /></label>
              <label className="text-xs font-semibold text-gray-600">TOP<NumericInput value={perTop} onChange={(event) => setPerTop(event.target.value)} disabled={busy || top === 0} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-center text-lg font-bold disabled:bg-gray-100" /></label>
            </div>
          </div>

          {splitError ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{splitError}</p> : (
            <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
              <p className="font-bold">{labels.length} label ({labels.length} lembar A4)</p>
              <ul className="mt-1 max-h-28 overflow-y-auto text-xs">
                {pallets.map((pallet, index) => <li key={index}>Pallet {index + 1}: Bottom {fmt(pallet.bottom)} · Top {fmt(pallet.top)}</li>)}
              </ul>
            </div>
          )}
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          <button type="button" onClick={() => run(() => printLabels(labels))} disabled={disabled} className="ui-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#80D927] py-3.5 text-base font-bold text-[#17220C] disabled:opacity-50"><Printer size={20} /> Cetak</button>
          {canShareFiles && <button type="button" onClick={() => run(() => sharePdf(buildLabelPdf(labels), filename))} disabled={disabled} className="ui-btn flex w-full items-center justify-center gap-2 rounded-xl border-2 border-[#426f21] py-3 text-base font-bold text-[#426f21] disabled:opacity-50"><Share2 size={19} /> Bagikan (WhatsApp, Email)</button>}
          <button type="button" onClick={() => run(() => downloadBlob(buildLabelPdf(labels), filename))} disabled={disabled} className="ui-btn flex w-full items-center justify-center gap-2 rounded-xl border border-gray-300 py-3 text-sm font-semibold text-gray-700 disabled:opacity-50"><Download size={18} /> Download PDF</button>
          <button type="button" onClick={() => setShowSticker(true)} disabled={busy} className="flex w-full items-center justify-center gap-2 py-1 text-xs font-medium text-gray-500 underline"><Bluetooth size={14} /> Cetak stiker kecil 58 mm (cadangan)</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

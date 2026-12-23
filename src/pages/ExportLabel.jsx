import { useState } from "react";
import { Download, FileText, RefreshCw, Share2 } from "lucide-react";
import { buildLabelPdf } from "../lib/labelPdf";
import { downloadBlob } from "../lib/xlsx";
import { useStockExport } from "../lib/useStockExport";
import ExportAreaPicker from "../components/ExportAreaPicker";
import NoticeDialog from "../components/NoticeDialog";

const fmt = (value) => Number(value || 0).toLocaleString("id-ID");
const MANY_PAGES = 100;

// Menu berbagi bawaan HP (WhatsApp, Gmail, dll). Tidak semua browser mendukung kirim file.
const canShareFiles = (() => {
  try {
    return Boolean(navigator.canShare?.({ files: [new File([""], "label.pdf", { type: "application/pdf" })] }));
  } catch {
    return false;
  }
})();

export default function ExportLabel() {
  const stock = useStockExport();
  const { rowsByLocation, loading, error, load, chosenLocations, summary, fileSuffix } = stock;
  const [notice, setNotice] = useState(null);

  const [sharing, setSharing] = useState(false);

  function createPdf() {
    const labels = chosenLocations
      .flatMap((location) => rowsByLocation.get(Number(location.id)) || [])
      .map((row) => ({
        line: row.line,
        brand: row.item.brand,
        size: row.item.size || row.item.size_code,
        gsm: row.item.gsm,
        ream: row.item.ream_per_box,
        bottom: row.bottom,
        top: row.top,
      }));
    return { blob: buildLabelPdf(labels), filename: `label-carton-box_${fileSuffix()}.pdf`, count: labels.length };
  }

  function handleDownload() {
    try {
      const { blob, filename, count } = createPdf();
      downloadBlob(blob, filename);
      setNotice({
        type: "success",
        title: "Export berhasil",
        message: `${fmt(count)} label A4 dari ${fmt(summary.lines)} line sudah diunduh. Cek folder Download.`,
      });
    } catch (exportError) {
      setNotice({ type: "error", title: "Export gagal", message: exportError.message || "Terjadi kesalahan saat membuat file PDF." });
    }
  }

  async function handleShare() {
    setSharing(true);
    try {
      const { blob, filename } = createPdf();
      // Tanpa title/text: sebagian aplikasi mengirim teksnya saja dan membuang filenya.
      await navigator.share({ files: [new File([blob], filename, { type: "application/pdf" })] });
    } catch (shareError) {
      // AbortError = pengguna menutup menu berbagi, bukan kegagalan.
      if (shareError.name !== "AbortError") {
        setNotice({ type: "error", title: "Gagal membagikan", message: "PDF tidak bisa dibagikan dari browser ini. Download dulu, lalu kirim filenya dari WhatsApp atau email." });
      }
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]"><FileText size={25} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Export Label ke PDF</h1>
            <p className="mt-1 text-sm text-gray-500">Khusus super admin. Satu baris stok menjadi satu label A4.</p>
          </div>
        </div>
        <button type="button" onClick={load} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Muat ulang
        </button>
      </header>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}

      <ExportAreaPicker stock={stock} />

      <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="font-semibold text-gray-900">2. Periksa lalu export</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Line berisi stok</p><p className="text-xl font-bold text-gray-900">{loading ? "…" : fmt(summary.lines)}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Jumlah halaman A4</p><p className="text-xl font-bold text-gray-900">{loading ? "…" : fmt(summary.rows)}</p></div>
        </div>
        {!loading && summary.rows > MANY_PAGES && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
            File akan berisi {fmt(summary.rows)} halaman. Pastikan jumlah kertas cukup sebelum mencetak semuanya.
          </p>
        )}
        <p className="mt-3 text-xs text-gray-500">Isi label: Brand, Size - GSM - Ream/Box, Bottom, Top, dan kode line kecil di pojok. Kertas A4 posisi tidur (landscape).</p>

        <div className={`mt-4 grid gap-2 ${canShareFiles ? "sm:grid-cols-2" : ""}`}>
          <button
            type="button"
            onClick={handleDownload}
            disabled={loading || !summary.rows}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#80D927] to-[#72C51F] px-4 py-3.5 text-base font-bold text-[#17220C] shadow-sm disabled:opacity-50"
          >
            <Download size={20} /> Download PDF
          </button>
          {canShareFiles && (
            <button
              type="button"
              onClick={handleShare}
              disabled={loading || sharing || !summary.rows}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-[#426f21] bg-white px-4 py-3.5 text-base font-bold text-[#426f21] disabled:opacity-50"
            >
              <Share2 size={20} /> Bagikan (WhatsApp, Email)
            </button>
          )}
        </div>
        {!canShareFiles && (
          <p className="mt-2 text-xs text-gray-500">Browser ini belum bisa membagikan file langsung. Download dulu, lalu lampirkan di WhatsApp atau email.</p>
        )}
      </section>

      {notice && <NoticeDialog {...notice} onClose={() => setNotice(null)} />}
    </div>
  );
}

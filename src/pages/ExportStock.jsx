import { useState } from "react";
import { FileSpreadsheet, RefreshCw } from "lucide-react";
import { buildXlsx, downloadBlob } from "../lib/xlsx";
import { useStockExport } from "../lib/useStockExport";
import ExportAreaPicker from "../components/ExportAreaPicker";
import NoticeDialog from "../components/NoticeDialog";

const fmt = (value) => Number(value || 0).toLocaleString("id-ID");
const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

const COLUMNS = [
  { header: "Line", width: 10 },
  { header: "Rak", width: 7 },
  { header: "Tingkat/No", width: 11 },
  { header: "Brand", width: 30 },
  { header: "Size", width: 14 },
  { header: "GSM", width: 7 },
  { header: "R/B", width: 7 },
  { header: "Bottom", width: 11 },
  { header: "Top", width: 11 },
  { header: "Keterangan", width: 22 },
];

const asNumber = (value) => {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? number : String(value);
};

export default function ExportStock() {
  const stock = useStockExport();
  const { rowsByLocation, mode, loading, error, load, chosenLocations, summary, fileSuffix } = stock;
  const [perLineSheets, setPerLineSheets] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState(null);

  const toSheetRows = (list) => list.map((row) => [
    row.line,
    row.rak,
    row.no,
    clean(row.item.brand),
    clean(row.item.size || row.item.size_code),
    asNumber(row.item.gsm),
    asNumber(row.item.ream_per_box),
    row.bottom,
    row.top,
    row.note,
  ]);

  const totalRow = (list) => [
    "TOTAL", "", "", "", "", "", "",
    list.reduce((sum, row) => sum + row.bottom, 0),
    list.reduce((sum, row) => sum + row.top, 0),
    "",
  ];

  function handleExport() {
    const allRows = chosenLocations.flatMap((location) => rowsByLocation.get(Number(location.id)) || []);
    if (!allRows.length) {
      setNotice({ type: "error", title: "Tidak ada data", message: "Line yang dipilih tidak memiliki stok." });
      return;
    }
    setExporting(true);
    try {
      const sheets = [{ name: mode === "all" ? "Semua Line" : "Stok", columns: COLUMNS, rows: toSheetRows(allRows), totalRow: totalRow(allRows) }];
      if (perLineSheets) {
        for (const location of chosenLocations) {
          const list = rowsByLocation.get(Number(location.id)) || [];
          if (list.length) sheets.push({ name: location.code, columns: COLUMNS, rows: toSheetRows(list), totalRow: totalRow(list) });
        }
      }
      downloadBlob(buildXlsx(sheets), `stok-carton-box_${fileSuffix()}.xlsx`);
      setNotice({
        type: "success",
        title: "Export berhasil",
        message: `${fmt(allRows.length)} baris dari ${fmt(summary.lines)} line sudah diunduh. Cek folder Download.`,
      });
    } catch (exportError) {
      setNotice({ type: "error", title: "Export gagal", message: exportError.message || "Terjadi kesalahan saat membuat file Excel." });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]"><FileSpreadsheet size={25} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Export Stok ke Excel</h1>
            <p className="mt-1 text-sm text-gray-500">Khusus super admin. Data per Line, Rak, dan Tingkat/No.</p>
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
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Line berisi stok</p><p className="text-xl font-bold text-gray-900">{loading ? "…" : fmt(summary.lines)}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Baris data</p><p className="text-xl font-bold text-gray-900">{loading ? "…" : fmt(summary.rows)}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Total Bottom</p><p className="text-xl font-bold text-gray-900">{loading ? "…" : fmt(summary.bottom)}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Total Top</p><p className="text-xl font-bold text-gray-900">{loading ? "…" : fmt(summary.top)}</p></div>
        </div>
        {!loading && summary.unplaced > 0 && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
            {fmt(summary.unplaced)} baris belum punya posisi rak. Kolom Rak dan Tingkat/No dibiarkan kosong dengan keterangan &quot;Belum ada posisi rak&quot;.
          </p>
        )}
        <p className="mt-3 text-xs text-gray-500">Kolom: Line, Rak, Tingkat/No, Brand, Size, GSM, R/B, Bottom, Top, Keterangan.</p>

        <label className="mt-3 flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={perLineSheets} onChange={(event) => setPerLineSheets(event.target.checked)} className="h-4 w-4 accent-[#426f21]" />
          Tambahkan juga 1 sheet per line
        </label>

        <button
          type="button"
          onClick={handleExport}
          disabled={loading || exporting || !summary.rows}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#80D927] to-[#72C51F] px-4 py-3.5 text-base font-bold text-[#17220C] shadow-sm disabled:opacity-50"
        >
          <FileSpreadsheet size={20} /> {exporting ? "Membuat file..." : "Export ke Excel"}
        </button>
      </section>

      {notice && <NoticeDialog {...notice} onClose={() => setNotice(null)} />}
    </div>
  );
}

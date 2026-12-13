import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckSquare, FileSpreadsheet, RefreshCw, Square } from "lucide-react";
import { supabase } from "../lib/supabase";
import { compareLocationCodes } from "../lib/locations";
import { buildXlsx, downloadBlob } from "../lib/xlsx";
import NoticeDialog from "../components/NoticeDialog";

const fmt = (value) => Number(value || 0).toLocaleString("id-ID");
const PAGE_SIZE = 1000;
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

const GROUPS = [
  { key: "J", label: "Line J" },
  { key: "E", label: "Line E" },
  { key: "L", label: "Line L" },
  { key: "LL", label: "Line LL" },
  { key: "OTHER", label: "Area lain" },
];

function groupOf(location) {
  if (location.location_type !== "storage") return "OTHER";
  const match = String(location.code || "").toUpperCase().match(/^([A-Z]+)-?\d+$/);
  return GROUPS.some((group) => group.key === match?.[1]) ? match[1] : "OTHER";
}

async function fetchAll(buildQuery) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

const asNumber = (value) => {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? number : String(value);
};

function itemSort(a, b) {
  return String(a.brand || "").localeCompare(String(b.brand || ""), "id")
    || String(a.size || "").localeCompare(String(b.size || ""), "id", { numeric: true });
}

export default function ExportStock() {
  const [locations, setLocations] = useState([]);
  const [rowsByLocation, setRowsByLocation] = useState(new Map());
  const [selected, setSelected] = useState(new Set());
  const [mode, setMode] = useState("all");
  const [perLineSheets, setPerLineSheets] = useState(false);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [locationRes, balances, positionBalances] = await Promise.all([
        supabase.from("locations").select("id, code, location_type, is_active").eq("is_active", true).in("location_type", ["storage", "temporary"]),
        fetchAll(() => supabase.from("inventory_balances").select("item_id, location_id, bottom_good, top_good").order("item_id").order("location_id")),
        fetchAll(() => supabase
          .from("inventory_position_balances")
          .select("id, item_id, qty_bottom, qty_top, storage_positions!inner(location_id, column_code, row_number, level_number)")
          .order("id")),
      ]);
      if (locationRes.error) throw locationRes.error;
      const locationRows = [...(locationRes.data || [])].sort(compareLocationCodes);
      const locationMap = new Map(locationRows.map((location) => [Number(location.id), location]));

      const itemIds = new Set();
      balances.forEach((row) => itemIds.add(Number(row.item_id)));
      positionBalances.forEach((row) => itemIds.add(Number(row.item_id)));
      const ids = [...itemIds];
      const items = [];
      for (let offset = 0; offset < ids.length; offset += 300) {
        const { data, error: itemError } = await supabase
          .from("item_catalog")
          .select("id, brand, size, size_code, gsm, ream_per_box")
          .in("id", ids.slice(offset, offset + 300));
        if (itemError) throw itemError;
        items.push(...(data || []));
      }
      const itemMap = new Map(items.map((item) => [Number(item.id), item]));

      // Baris per posisi rak/tumpukan.
      const result = new Map();
      const positioned = new Map(); // `${location}:${item}` -> { bottom, top }
      for (const row of positionBalances) {
        const position = Array.isArray(row.storage_positions) ? row.storage_positions[0] : row.storage_positions;
        const bottom = Number(row.qty_bottom) || 0;
        const top = Number(row.qty_top) || 0;
        if (!position || (bottom <= 0 && top <= 0)) continue;
        const locationId = Number(position.location_id);
        const location = locationMap.get(locationId);
        const item = itemMap.get(Number(row.item_id));
        if (!location || !item) continue;
        const list = result.get(locationId) || [];
        list.push({
          line: position.column_code || location.code,
          rak: Number(position.row_number) || "",
          no: Number(position.level_number) || "",
          item,
          bottom,
          top,
          note: "",
        });
        result.set(locationId, list);
        const key = `${locationId}:${item.id}`;
        const sum = positioned.get(key) || { bottom: 0, top: 0 };
        sum.bottom += bottom;
        sum.top += top;
        positioned.set(key, sum);
      }

      // Sisa stok di line yang belum punya posisi rak.
      for (const row of balances) {
        const locationId = Number(row.location_id);
        const location = locationMap.get(locationId);
        const item = itemMap.get(Number(row.item_id));
        if (!location || !item) continue;
        const sum = positioned.get(`${locationId}:${item.id}`) || { bottom: 0, top: 0 };
        const bottom = Math.max(0, (Number(row.bottom_good) || 0) - sum.bottom);
        const top = Math.max(0, (Number(row.top_good) || 0) - sum.top);
        if (bottom <= 0 && top <= 0) continue;
        const list = result.get(locationId) || [];
        list.push({ line: location.code, rak: "", no: "", item, bottom, top, note: "Belum ada posisi rak" });
        result.set(locationId, list);
      }

      for (const [locationId, list] of result) {
        result.set(locationId, list.sort((a, b) => {
          const aNo = a.rak === "" ? 1 : 0;
          const bNo = b.rak === "" ? 1 : 0;
          return aNo - bNo
            || (Number(a.rak) || 0) - (Number(b.rak) || 0)
            || (Number(a.no) || 0) - (Number(b.no) || 0)
            || itemSort(a.item, b.item);
        }));
      }

      setLocations(locationRows);
      setRowsByLocation(result);
      setSelected((current) => (current.size
        ? current
        : new Set(locationRows.filter((location) => location.location_type === "storage").map((location) => Number(location.id)))));
    } catch (loadError) {
      setError(loadError.message || "Gagal memuat data stok.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const grouped = useMemo(() => GROUPS.map((group) => ({
    ...group,
    locations: locations.filter((location) => groupOf(location) === group.key),
  })).filter((group) => group.locations.length), [locations]);

  const storageIds = useMemo(
    () => locations.filter((location) => location.location_type === "storage").map((location) => Number(location.id)),
    [locations],
  );
  const chosenIds = useMemo(() => {
    const ids = mode === "all" ? storageIds : locations.map((location) => Number(location.id)).filter((id) => selected.has(id));
    return ids;
  }, [mode, storageIds, locations, selected]);

  const summary = useMemo(() => {
    let rows = 0;
    let bottom = 0;
    let top = 0;
    let unplaced = 0;
    for (const id of chosenIds) {
      for (const row of rowsByLocation.get(id) || []) {
        rows += 1;
        bottom += row.bottom;
        top += row.top;
        if (row.note) unplaced += 1;
      }
    }
    return { rows, bottom, top, unplaced, lines: chosenIds.filter((id) => rowsByLocation.get(id)?.length).length };
  }, [chosenIds, rowsByLocation]);

  const toggle = (id) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setGroup = (group, on) => {
    setSelected((current) => {
      const next = new Set(current);
      group.locations.forEach((location) => (on ? next.add(Number(location.id)) : next.delete(Number(location.id))));
      return next;
    });
  };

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
    const chosenLocations = locations.filter((location) => chosenIds.includes(Number(location.id)));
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
      const stamp = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
      }).format(new Date()).replace(/[-:]/g, "").replace(" ", "-");
      const scope = mode === "all"
        ? "semua-line"
        : chosenLocations.length <= 3 ? chosenLocations.map((location) => location.code).join("-") : `${chosenLocations.length}-line`;
      downloadBlob(buildXlsx(sheets), `stok-carton-box_${scope}_${stamp}.xlsx`);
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

      <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="font-semibold text-gray-900">1. Pilih area</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {[
            { key: "all", title: "Semua line", hint: "Seluruh line rak J, E, L, LL" },
            { key: "pick", title: "Line tertentu", hint: "Pilih satu atau beberapa line" },
          ].map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setMode(option.key)}
              className={`rounded-xl border-2 p-3 text-left transition ${mode === option.key ? "border-[#80D927] bg-[#F3FBEA]" : "border-gray-200 bg-white hover:border-gray-300"}`}
            >
              <p className="font-semibold text-gray-900">{option.title}</p>
              <p className="mt-0.5 text-xs text-gray-500">{option.hint}</p>
            </button>
          ))}
        </div>

        {mode === "pick" && (
          <div className="mt-4 space-y-4">
            {grouped.map((group) => {
              const allOn = group.locations.every((location) => selected.has(Number(location.id)));
              return (
                <div key={group.key}>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-gray-500">{group.label}</p>
                    <button type="button" onClick={() => setGroup(group, !allOn)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#426f21]">
                      {allOn ? <CheckSquare size={14} /> : <Square size={14} />} {allOn ? "Hapus semua" : "Pilih semua"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.locations.map((location) => {
                      const id = Number(location.id);
                      const on = selected.has(id);
                      const count = rowsByLocation.get(id)?.length || 0;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggle(id)}
                          className={`min-w-[3.75rem] rounded-lg border px-3 py-2 text-sm font-semibold transition ${on ? "border-[#426f21] bg-[#426f21] text-white" : "border-gray-300 bg-white text-gray-700"} ${count ? "" : "opacity-60"}`}
                        >
                          {location.code}
                          <span className={`ml-1 text-[10px] font-normal ${on ? "text-white/80" : "text-gray-400"}`}>{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            <p className="text-xs text-gray-400">Angka kecil = jumlah baris data di line itu.</p>
          </div>
        )}
      </section>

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

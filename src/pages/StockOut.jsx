import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpFromLine, Search, RefreshCw, Plus, Trash2, Save, Pencil,
  Ban, X, Package, QrCode, ChevronDown, } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import LocationPicker from "../components/LocationPicker";
import ScanItemDialog from "../components/ScanItemDialog";
import LabelWarningDialog from "../components/LabelWarningDialog";
import NoticeDialog from "../components/NoticeDialog";
import { supabase } from "../lib/supabase";
import { matchesSearch } from "../lib/search";
import { labelFromParams } from "../lib/qr";
import { useLabelScan } from "../lib/useLabelScan";
import { sortLocations } from "../lib/locations";
import CurrentShiftHistory from "../components/CurrentShiftHistory";
import NumericInput from "../components/NumericInput";
import { localDateString, shiftFromDate } from "../lib/shift";

const DESTINATIONS = ["Cut Size 1", "Cut Size 2", "Cut Size 3", "Cut Size 4", "Cut Size 5", "Finishing GSP"];
// Baris hasil scan label A4 membawa kode label dan posisi raknya.
const noLabel = { label_code: "", position_id: "", label_reuse_ok: false };
const NEW_LINE = "new";
const emptyLine = () => ({ key: `${Date.now()}-${Math.random()}`, item_id: "", location_id: "", destination: "Cut Size 1", bottom_qty: "0", top_qty: "0", notes: "", itemSearch: "", ...noLabel });
const localDate = () => {
  return localDateString();
};
const initialShift = () => shiftFromDate() === "Di luar shift" ? "" : shiftFromDate();
const fmt = (n) => Number(n || 0).toLocaleString("id-ID");
const errMsg = (e) => e?.message || "Terjadi kesalahan. Silakan coba kembali.";
const fmtDateTime = (v) => v ? new Date(v).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }) : "-";
const fmtDate = (v) => v ? new Date(`${v}T00:00:00`).toLocaleDateString("id-ID", { dateStyle: "medium" }) : "-";

export default function StockOut() {
  const [items, setItems] = useState([]);
  const [locations, setLocations] = useState([]);
  const [transactionUsers, setTransactionUsers] = useState([]);
  const [balances, setBalances] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [details, setDetails] = useState([]);
  const [showForm, setShowForm] = useState(true);
  const [transactionDate, setTransactionDate] = useState(localDate());
  const [shift, setShift] = useState(initialShift());
  const [reference, setReference] = useState("");
  const [headerNotes, setHeaderNotes] = useState("");
  const [lines, setLines] = useState([emptyLine()]);
  const [editing, setEditing] = useState(null);
  const [reason, setReason] = useState("");
  const [voidTarget, setVoidTarget] = useState(null);
  const [voidReason, setVoidReason] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState({ type: "", message: "" });
  const closeNotice = useCallback(() => setNotice({ type: "", message: "" }), []);
  const [scanLineKey, setScanLineKey] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const showError = useCallback((message) => setNotice({ type: "error", message }), []);
  const { checkLabel, checking, warning, showWarning, closeWarning } = useLabelScan({ usageType: "stock_out", onError: showError });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [itemRes, locRes, balRes, txRes, detailRes, usersRes] = await Promise.all([
        supabase.from("item_catalog").select("id, brand, size, gsm, ream_per_box, sheets_per_ream, size_code, no_material, no_sc, is_active").eq("is_active", true).order("brand").order("size"),
        supabase.from("locations").select("id, code, description, is_active, location_type").order("code"),
        supabase.from("inventory_balances").select("location_id, item_id, bottom_good, top_good"),
        supabase.from("stock_out_transactions").select("*").order("created_at", { ascending: false }).limit(300),
        supabase.from("stock_out_transaction_details").select("*").order("line_no"),
        supabase.from("transaction_user_directory").select("id, username, full_name"),
      ]);
      for (const r of [itemRes, locRes, balRes, txRes, detailRes, usersRes]) if (r.error) throw r.error;
      setItems(itemRes.data || []);
      setLocations(locRes.data || []);
      setBalances(balRes.data || []);
      setTransactions(txRes.data || []);
      setDetails(detailRes.data || []);
      setTransactionUsers(usersRes.data || []);
    } catch (e) {
      setNotice({ type: "error", message: `Gagal memuat data: ${errMsg(e)}` });
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    if (!showForm || saving) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") resetForm(true);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showForm, saving]);

  const itemMap = useMemo(() => new Map(items.map((x) => [String(x.id), x])), [items]);
  const locationMap = useMemo(() => new Map(locations.map((x) => [String(x.id), x])), [locations]);
  const transactionUserMap = useMemo(() => new Map(transactionUsers.map((x) => [x.id, x])), [transactionUsers]);
  const balanceMap = useMemo(() => {
    const map = new Map();
    for (const b of balances) map.set(`${b.item_id}:${b.location_id}`, { bottom: Number(b.bottom_good || 0), top: Number(b.top_good || 0) });
    return map;
  }, [balances]);
  const detailMap = useMemo(() => {
    const map = new Map();
    for (const d of details) {
      const arr = map.get(String(d.transaction_id)) || [];
      arr.push(d); map.set(String(d.transaction_id), arr);
    }
    return map;
  }, [details]);
  const circulation = locations.find((l) => l.code === "PENERIMAAN");

  // Dibuka dari hasil Scan ("Stok Out item ini"): item langsung terisi.
  const prefillItemId = searchParams.get("item");
  useEffect(() => {
    if (!prefillItemId || !items.length) return;
    if (itemMap.has(String(prefillItemId))) {
      setEditing(null);
      const line = { ...emptyLine(), item_id: String(prefillItemId) };
      setLines([line]);
      setShowForm(true);
      const label = labelFromParams(searchParams);
      if (label?.code) applyLabel(line.key, label, [line], null);
    } else {
      setNotice({ type: "error", message: `Item #${prefillItemId} tidak ditemukan atau tidak aktif.` });
    }
    setSearchParams({}, { replace: true });
    // applyLabel hanya membaca saldo yang dimuat bersamaan dengan items.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillItemId, items, itemMap, setSearchParams]);

  // Isi satu baris dari label A4: item, line, Bottom, dan Top sekaligus.
  function applyLabel(key, label, currentLines, editingId) {
    const others = currentLines.filter((line) => line.key !== key);
    if (others.some((line) => line.label_code === label.code)) {
      showWarning({ title: "Label sudah ada di form ini", message: "Label yang sama sudah di-scan di baris lain. Scan label pallet yang berbeda." });
      return;
    }
    // Saat koreksi, stok transaksi lama akan dikembalikan dulu sebelum dipotong lagi.
    const returned = editingId ? detailMap.get(String(editingId)) || [] : [];
    const sumAt = (rows, locationId, field) => rows
      .filter((row) => String(row.item_id) === String(label.itemId) && String(row.location_id) === String(locationId))
      .reduce((sum, row) => sum + (Number(row[field]) || 0), 0);
    const stockByLocation = sortLocations(locations.filter((loc) => loc.is_active && loc.location_type !== "machine")).map((loc) => {
      const stock = balanceMap.get(`${label.itemId}:${loc.id}`) || { bottom: 0, top: 0 };
      return {
        locationId: loc.id,
        code: loc.code,
        bottom: Math.max(0, stock.bottom + sumAt(returned, loc.id, "bottom_qty") - sumAt(others, loc.id, "bottom_qty")),
        top: Math.max(0, stock.top + sumAt(returned, loc.id, "top_qty") - sumAt(others, loc.id, "top_qty")),
      };
    });
    checkLabel({
      label,
      stockByLocation,
      ignoreStockOutId: editingId,
      apply: (plan) => {
        const patch = {
          item_id: label.itemId, itemSearch: "", location_id: plan.locationId,
          bottom_qty: String(plan.bottom), top_qty: String(plan.top),
          label_code: label.code, position_id: label.positionId, label_reuse_ok: plan.status === "confirm",
        };
        setLines((current) => current.some((line) => line.key === key)
          ? current.map((line) => line.key === key ? { ...line, ...patch } : line)
          : [...current, { ...emptyLine(), destination: current.at(-1)?.destination || DESTINATIONS[0], ...patch }]);
      },
    });
  }

  function handleScannedItem(id, label) {
    const key = scanLineKey;
    setScanLineKey(null);
    if (!itemMap.has(String(id))) {
      setNotice({ type: "error", message: `Item #${id} tidak ditemukan atau tidak aktif.` });
      return;
    }
    if (label?.code) {
      applyLabel(key, label, lines, editing?.id);
      return;
    }
    const patch = { ...noLabel, item_id: String(id), itemSearch: "", location_id: "" };
    if (key === NEW_LINE) setLines((current) => [...current, { ...emptyLine(), ...patch }]);
    else patchLine(key, patch);
  }

  function patchLine(key, patch) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  }
  function resetForm(keepDateShift = true) {
    setLines([emptyLine()]); setReference(""); setHeaderNotes(""); setEditing(null); setReason("");
    if (!keepDateShift) { setTransactionDate(localDate()); setShift(initialShift()); }
    setShowForm(false);
  }
  function itemMatches(item, keyword) {
    if (!keyword.trim()) return false;
    return matchesSearch([item.brand, item.size, item.size_code, item.no_material, item.no_sc, item.gsm], keyword);
  }
  function availableLocations(itemId) {
    if (!itemId) return [];
    return sortLocations(locations.filter((loc) => {
      if (!loc.is_active || loc.location_type === "machine") return false;
      if (String(loc.id) === String(circulation?.id)) return true;
      const b = balanceMap.get(`${itemId}:${loc.id}`);
      return b && (b.bottom > 0 || b.top > 0);
    }));
  }
  function lineStock(line) {
    if (!line.item_id || !line.location_id) return { bottom: 0, top: 0 };
    return balanceMap.get(`${line.item_id}:${line.location_id}`) || { bottom: 0, top: 0 };
  }
  function totalsForLine(line) {
    const stock = lineStock(line);
    const other = lines.filter((x) => x.key !== line.key && x.item_id === line.item_id && x.location_id === line.location_id);
    return {
      bottom: other.reduce((s, x) => s + (Number(x.bottom_qty) || 0), 0),
      top: other.reduce((s, x) => s + (Number(x.top_qty) || 0), 0),
      stock,
    };
  }
  function selectItem(line, item) {
    patchLine(line.key, { ...noLabel, item_id: String(item.id), itemSearch: "", location_id: "" });
  }
  // Scan pallet berikutnya: isi baris kosong pertama, atau tambah baris baru.
  function scanNextLabel() { setScanLineKey(lines.find((line) => !line.item_id && !line.itemSearch)?.key || NEW_LINE); }
  function addLine() { setLines((current) => [...current, emptyLine()]); }
  function removeLine(key) { setLines((current) => current.length === 1 ? [emptyLine()] : current.filter((x) => x.key !== key)); }

  function validateLines() {
    if (!transactionDate) return "Tanggal transaksi wajib diisi.";
    if (!shift) return "Pilih shift terlebih dahulu.";
    if (!lines.length) return "Tambahkan minimal satu detail.";
    const totals = new Map();
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const bottom = Number(line.bottom_qty); const top = Number(line.top_qty);
      if (!line.item_id) return `Pilih item pada baris ${i + 1}.`;
      if (!line.location_id) return `Pilih lokasi sumber pada baris ${i + 1}.`;
      if (!line.destination) return `Pilih tujuan pada baris ${i + 1}.`;
      if (!Number.isInteger(bottom) || !Number.isInteger(top) || bottom < 0 || top < 0 || bottom + top <= 0) return `Jumlah TOP/BOTTOM baris ${i + 1} harus bilangan bulat, tidak negatif, dan total lebih dari nol.`;
      const key = `${line.item_id}:${line.location_id}`;
      const sum = totals.get(key) || { bottom: 0, top: 0, line: i + 1 };
      sum.bottom += bottom; sum.top += top; totals.set(key, sum);
    }
    for (const [key, sum] of totals) {
      const stock = balanceMap.get(key) || { bottom: 0, top: 0 };
      if (sum.bottom > stock.bottom || sum.top > stock.top) {
        const [itemId, locId] = key.split(":");
        const item = itemMap.get(itemId); const loc = locationMap.get(locId);
        return `Stok tidak cukup untuk ${item?.brand || "item"} di ${loc?.code || "lokasi"}. Tersedia Bottom ${fmt(stock.bottom)} dan Top ${fmt(stock.top)}; diminta Bottom ${fmt(sum.bottom)} dan Top ${fmt(sum.top)}.`;
      }
    }
    if (editing && !reason.trim()) return "Alasan koreksi wajib diisi.";
    return "";
  }

  async function handleSubmit(e) {
    e.preventDefault(); setNotice({ type: "", message: "" });
    const validation = validateLines();
    if (validation) { setNotice({ type: "error", message: validation }); return; }
    setSaving(true);
    try {
      const payload = lines.map((line) => ({
        location_id: Number(line.location_id), item_id: Number(line.item_id), destination: line.destination,
        bottom_qty: Number(line.bottom_qty), top_qty: Number(line.top_qty), notes: line.notes.trim() || null,
        ...(line.label_code ? { label_code: line.label_code, position_id: line.position_id || null, label_reuse_ok: line.label_reuse_ok } : {}),
      }));
      const labeled = lines.some((line) => line.label_code) || Boolean(editing?.hasLabels);
      const args = {
        p_transaction_date: transactionDate, p_shift: shift,
        p_reference: reference.trim() || null, p_notes: headerNotes.trim() || null,
        p_details: payload,
      };
      const result = editing
        ? await supabase.rpc(labeled ? "update_stock_out_labeled" : "update_stock_out_multi", { p_transaction_id: editing.id, ...args, p_reason: reason.trim() })
        : await supabase.rpc(labeled ? "create_stock_out_labeled" : "create_stock_out_multi", args);
      if (result.error) throw result.error;
      setNotice({ type: "success", message: editing ? "Transaksi Stock Out berhasil dikoreksi." : "Stock Out berhasil disimpan." });
      resetForm(true); await loadData();
    } catch (e2) { setNotice({ type: "error", message: errMsg(e2) }); }
    finally { setSaving(false); }
  }

  async function startEdit(tx) {
    if (tx.status !== "posted") return;
    const usageResult = await supabase.from("stock_label_usages").select("line_no, label_code, position_id").eq("stock_out_id", tx.id).is("released_at", null);
    // PGRST205 = tabel label belum dipasang, berarti transaksi ini pasti tanpa label.
    if (usageResult.error && usageResult.error.code !== "PGRST205") { showError(`Gagal memuat label transaksi: ${errMsg(usageResult.error)}`); return; }
    const labelByLine = new Map((usageResult.data || []).map((usage) => [usage.line_no, { label_code: usage.label_code, position_id: usage.position_id ? String(usage.position_id) : "", label_reuse_ok: true }]));
    const rows = detailMap.get(String(tx.id)) || [];
    let editRows = rows.map((d) => ({ ...emptyLine(), item_id: String(d.item_id), location_id: String(d.location_id), destination: d.destination, bottom_qty: String(d.bottom_qty), top_qty: String(d.top_qty), notes: d.notes || "", ...labelByLine.get(d.line_no) }));
    if (!editRows.length && tx.item_id) editRows = [{ ...emptyLine(), item_id: String(tx.item_id), location_id: String(tx.location_id || ""), destination: tx.destination || DESTINATIONS[0], bottom_qty: String(tx.bottom_qty || 0), top_qty: String(tx.top_qty || 0), notes: "" }];
    setEditing({ ...tx, hasLabels: labelByLine.size > 0 }); setTransactionDate(tx.transaction_date || localDate()); setShift(tx.shift || "");
    setReference(tx.reference || ""); setHeaderNotes(tx.notes || ""); setLines(editRows.length ? editRows : [emptyLine()]); setReason("");
    setNotice({ type: "", message: "" }); setShowForm(true);
  }
  async function handleVoid() {
    if (!voidTarget) return;
    if (!voidReason.trim()) { setNotice({ type: "error", message: "Alasan pembatalan wajib diisi." }); return; }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("void_stock_out", { p_transaction_id: voidTarget.id, p_reason: voidReason.trim() });
      if (error) throw error;
      setVoidTarget(null); setVoidReason(""); setNotice({ type: "success", message: "Transaksi berhasil dibatalkan dan stok dikembalikan." }); await loadData();
    } catch (e) { setNotice({ type: "error", message: errMsg(e) }); }
    finally { setSaving(false); }
  }

  const filteredTransactions = useMemo(() => transactions.filter((tx) => {
    if (statusFilter !== "all" && tx.status !== statusFilter) return false;
    const rows = detailMap.get(String(tx.id)) || [];
    const legacyItem = itemMap.get(String(tx.item_id));
    const searchable = [tx.transaction_no, tx.reference, tx.notes, tx.shift, tx.transaction_date,
      ...rows.flatMap((d) => { const it = itemMap.get(String(d.item_id)); const loc = locationMap.get(String(d.location_id)); return [it?.brand, it?.size, it?.size_code, it?.no_material, loc?.code, d.destination]; }),
      legacyItem?.brand, legacyItem?.size, locationMap.get(String(tx.location_id))?.code,
    ];
    return matchesSearch(searchable, historySearch);
  }), [transactions, detailMap, itemMap, locationMap, statusFilter, historySearch]);

  const postedCount = transactions.filter((x) => x.status === "posted").length;
  const voidCount = transactions.filter((x) => x.status === "void").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]"><ArrowUpFromLine size={25} /></div>
          <div><h1 className="text-2xl font-bold text-gray-800">Stock Out</h1><p className="mt-1 text-sm text-gray-500">Catat pemakaian aktual; gunakan Pergerakan Stok untuk kirim ke mesin dan pengembalian sisa.</p></div>
        </div>
        <div className="flex items-center gap-2"><button type="button" onClick={() => { resetForm(true); setShowForm(true); }} className="inline-flex items-center gap-2 rounded-lg bg-[#80D927] px-3 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C21F]"><Plus size={17} /> Stock Out</button><button type="button" onClick={loadData} disabled={loading} aria-label="Refresh Stock Out" title="Refresh" className="inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white p-2.5 text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button></div>
      </div>

      <NoticeDialog type={notice.type} message={notice.message} onClose={closeNotice} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-sm text-gray-500">Total Transaksi</p><p className="mt-1 text-2xl font-bold text-gray-800">{fmt(transactions.length)}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-sm text-gray-500">Transaksi Posted</p><p className="mt-1 text-2xl font-bold text-green-700">{fmt(postedCount)}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-sm text-gray-500">Transaksi Void</p><p className="mt-1 text-2xl font-bold text-red-600">{fmt(voidCount)}</p></div>
      </div>

      {showForm && createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="stock-out-dialog-title" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) resetForm(true); }}>
      <section className="h-full w-full max-w-6xl overflow-y-auto bg-white shadow-2xl sm:h-auto sm:max-h-[94dvh] sm:rounded-xl sm:border sm:border-gray-200">
        <div className="sticky top-0 z-20 flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-4 py-3 sm:px-5 sm:py-4"><div><h2 id="stock-out-dialog-title" className="font-semibold text-gray-800">{editing ? "Koreksi Stock Out" : "Form Stock Out"}</h2><p className="mt-1 text-xs text-gray-500">Catat jumlah yang benar-benar dipakai. Untuk stok yang masih berada di mesin, catat melalui Pergerakan Stok.</p></div>
          <button type="button" onClick={() => resetForm(true)} className="shrink-0 rounded-lg p-2 text-gray-600 hover:bg-gray-100" aria-label="Tutup form Stock Out" title="Tutup"><X size={20} /></button>
        </div>
        <CurrentShiftHistory type="stock_out" transactions={transactions} details={details} itemMap={itemMap} locationMap={locationMap} userMap={transactionUserMap} />
        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <label className="block text-sm font-medium text-gray-700">Tanggal Transaksi *<input type="date" value={transactionDate} onChange={(e) => setTransactionDate(e.target.value)} disabled={saving} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 font-normal outline-none focus:border-[#80D927]" /></label>
            <label className="block text-sm font-medium text-gray-700">Shift *<select value={shift} onChange={(e) => setShift(e.target.value)} disabled={saving} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#80D927]"><option value="">Pilih Shift</option><option>Shift 1</option><option>Shift 2</option></select></label>
            <details className="col-span-2 rounded-lg border border-gray-200 px-3 py-2 lg:col-span-2" open={Boolean(reference || headerNotes) || undefined}>
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-gray-600">No. referensi & catatan (opsional)<ChevronDown size={16} /></summary>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-gray-700">No. Referensi<input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Opsional" disabled={saving} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 font-normal outline-none focus:border-[#80D927]" /></label>
            <label className="block text-sm font-medium text-gray-700">Catatan Transaksi<input value={headerNotes} onChange={(e) => setHeaderNotes(e.target.value)} placeholder="Opsional" disabled={saving} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 font-normal outline-none focus:border-[#80D927]" /></label>
              </div>
            </details>
          </div>
          {!shift && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Di luar jam shift yang dikenali otomatis. Silakan pilih shift secara manual.</p>}

          <div className="space-y-4">
            {lines.map((line, index) => {
              const selected = itemMap.get(String(line.item_id));
              const suggestions = line.itemSearch.trim() ? items.filter((item) => itemMatches(item, line.itemSearch)).slice(0, 12) : [];
              const choices = availableLocations(line.item_id);
              const stock = lineStock(line); const prior = totalsForLine(line);
              return <div key={line.key} className="rounded-xl border border-gray-200 bg-gray-50/70 p-4">
                <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-green-100 text-xs font-bold text-green-800">{index + 1}</span><h3 className="text-sm font-semibold text-gray-800">Detail Pengeluaran</h3></div><button type="button" onClick={() => removeLine(line.key)} disabled={saving} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 size={14} /> Hapus</button></div>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <div className="relative"><label className="mb-1.5 block text-xs font-semibold text-gray-600">Cari Brand / Size / GSM / No. Material *</label><div className="flex gap-2"><div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={line.itemSearch} onChange={(e) => patchLine(line.key, { ...noLabel, itemSearch: e.target.value, item_id: "", location_id: "" })} placeholder={selected ? `${selected.brand} – ${selected.size}` : "Ketik nama brand atau kode material..."} disabled={saving} className={`w-full rounded-lg border border-gray-300 bg-white py-3 pl-9 pr-3 text-sm outline-none focus:border-[#80D927] ${selected && !line.itemSearch ? "brand-item-selected-field" : ""}`} /></div><button type="button" onClick={() => setScanLineKey(line.key)} disabled={saving} className="ui-btn inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#D4A017] px-3.5 text-sm font-bold text-[#2B2005] disabled:opacity-50" aria-label="Scan label untuk isi baris"><QrCode size={18} /> Scan</button></div>
                    {line.itemSearch.trim() && <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">{suggestions.length ? suggestions.map((item) => <button type="button" key={item.id} onClick={() => selectItem(line, item)} className="brand-item-option flex w-full flex-col border-b border-gray-100 px-3 py-2.5 text-left last:border-0 hover:bg-green-50"><span className="text-sm font-semibold text-gray-800">{item.brand} – {item.size}{item.size_code ? ` (${item.size_code})` : ""}</span><span className="text-xs text-gray-500">GSM {item.gsm ?? "-"} · {item.ream_per_box ?? "-"} Ream/Box · Material {item.no_material || "-"} · SC {item.no_sc || "-"}</span></button>) : <p className="p-3 text-sm text-gray-500">Item tidak ditemukan.</p>}</div>}
                    {line.label_code && <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#D4A017]/15 px-2.5 py-1.5 text-xs font-semibold text-[#5E4708]"><QrCode size={14} /> Dari label {line.label_code}</p>}
                    {selected && <div className="brand-item-summary mt-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2"><p className="text-sm font-semibold text-green-900">{selected.brand} – {selected.size}{selected.size_code ? ` (${selected.size_code})` : ""}</p><p className="mt-0.5 text-xs text-green-800">GSM {selected.gsm ?? "-"} · {selected.ream_per_box ?? "-"} Ream/Box · Material {selected.no_material || "-"} · SC {selected.no_sc || "-"}</p></div>}
                  </div>
                  <div className="block text-xs font-semibold text-gray-600">Lokasi Sumber *<LocationPicker className="mt-1.5 py-3" title="Pilih lokasi sumber" placeholder={line.item_id ? "Pilih lokasi yang memiliki stok" : "Pilih item terlebih dahulu"} disabled={!line.item_id || saving} value={line.location_id} onChange={(value) => patchLine(line.key, { location_id: value })} options={choices.map((loc) => { const b = balanceMap.get(`${line.item_id}:${loc.id}`) || { bottom: 0, top: 0 }; const hasStock = b.bottom > 0 || b.top > 0; return { value: String(loc.id), code: loc.code, description: loc.description, meta: `Bottom ${fmt(b.bottom)} · Top ${fmt(b.top)}${!hasStock ? " · Stok kosong" : ""}`, disabled: !hasStock }; })} /><span className="mt-1 block text-[11px] font-normal text-gray-500">Hanya lokasi yang punya stok item ini (PENERIMAAN = Area Sirkulasi).</span></div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="block text-xs font-semibold text-gray-600 sm:col-span-2 lg:col-span-4">Tujuan *<div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{DESTINATIONS.map((d) => <button key={d} type="button" onClick={() => patchLine(line.key, { destination: d })} disabled={saving} aria-pressed={line.destination === d} className={`ui-btn rounded-lg border-2 px-2 py-2.5 text-sm font-semibold ${line.destination === d ? "border-[#171B19] bg-[#171B19] text-white" : "border-gray-200 bg-white text-gray-700"}`}>{d}</button>)}</div></div>
                  <div className="grid grid-cols-2 gap-3 sm:col-span-2"><label className="block text-xs font-semibold text-gray-600">BOTTOM *<NumericInput min="0" step="1" value={line.bottom_qty} onChange={(e) => patchLine(line.key, { bottom_qty: e.target.value })} disabled={saving} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-center text-lg font-bold outline-none focus:border-[#80D927]" /></label>
                  <label className="block text-xs font-semibold text-gray-600">TOP *<NumericInput min="0" step="1" value={line.top_qty} onChange={(e) => patchLine(line.key, { top_qty: e.target.value })} disabled={saving} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-center text-lg font-bold outline-none focus:border-[#80D927]" /></label></div>
                  <label className="block text-xs font-semibold text-gray-600">Catatan Detail<input value={line.notes} onChange={(e) => patchLine(line.key, { notes: e.target.value })} disabled={saving} placeholder="Opsional" className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" /></label>
                </div>
                {line.item_id && line.location_id && <p className="mt-2 text-xs text-gray-500">Saldo lokasi: Bottom <b>{fmt(stock.bottom)}</b> · Top <b>{fmt(stock.top)}</b>{(prior.bottom || prior.top) ? ` · Sudah dialokasikan di baris lain: Bottom ${fmt(prior.bottom)}, Top ${fmt(prior.top)}` : ""}</p>}
              </div>;
            })}
          </div>
          <div className="flex flex-wrap gap-2">
          <button type="button" onClick={scanNextLabel} disabled={saving || checking || loading} className="ui-btn inline-flex items-center gap-2 rounded-lg bg-[#D4A017] px-4 py-2.5 text-sm font-bold text-[#2B2005] disabled:opacity-50"><QrCode size={17} /> {checking ? "Memeriksa label..." : "Scan label"}</button>
          <button type="button" onClick={addLine} disabled={saving} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-green-400 px-4 py-2.5 text-sm font-semibold text-green-800 hover:bg-green-50"><Plus size={17} /> Tambah Detail</button>
          </div>
          {editing && <label className="block text-sm font-medium text-gray-700">Alasan Koreksi *<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Jelaskan alasan perubahan transaksi..." className="mt-1.5 w-full rounded-lg border border-amber-300 px-3 py-2.5 text-sm outline-none focus:border-amber-500" /></label>}
          <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-col-reverse gap-2 border-t border-gray-200 bg-white px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-6px_16px_rgba(0,0,0,0.06)] sm:flex-row sm:justify-end">{editing && <button type="button" onClick={() => resetForm(true)} className="rounded-lg border border-gray-300 px-5 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50">Batal</button>}<button type="submit" disabled={saving || loading} className="ui-btn inline-flex items-center justify-center gap-2 rounded-xl bg-[#A9472A] px-6 py-3.5 text-base font-bold text-white hover:bg-[#8B3A1E] disabled:cursor-not-allowed disabled:opacity-50"><Save size={18} />{saving ? "Menyimpan..." : editing ? "Simpan Koreksi" : "Simpan Stock Out"}</button></div>
        </form>
      </section></div>, document.body)}
      {warning && <LabelWarningDialog {...warning} onClose={closeWarning} />}
      {scanLineKey && <ScanItemDialog onDetected={handleScannedItem} onClose={() => setScanLineKey(null)} />}

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 px-5 py-4"><h2 className="font-semibold text-gray-800">Riwayat Stock Out</h2><p className="mt-1 text-xs text-gray-500">Menampilkan transaksi terbaru, termasuk transaksi void dan detail itemnya.</p><div className="mt-4 flex flex-col gap-3 sm:flex-row"><div className="relative flex-1"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} placeholder="Cari nomor transaksi, brand, lokasi, tujuan..." className="w-full rounded-lg border border-gray-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#80D927]" /></div><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#80D927]"><option value="all">Semua Status</option><option value="posted">Posted</option><option value="void">Void</option></select></div></div>
        {loading ? <div className="p-10 text-center text-sm text-gray-500">Memuat riwayat Stock Out...</div> : filteredTransactions.length === 0 ? <div className="p-10 text-center"><Package className="mx-auto text-gray-300" size={32} /><p className="mt-2 text-sm font-medium text-gray-600">Belum ada transaksi Stock Out.</p></div> : <div className="space-y-3 p-4">{filteredTransactions.map((tx) => {
          const rows = detailMap.get(String(tx.id)) || [];
          const creator = transactionUserMap.get(tx.created_by);
          const displayRows = rows.length ? rows : (tx.item_id ? [{ item_id: tx.item_id, location_id: tx.location_id, destination: tx.destination, bottom_qty: tx.bottom_qty, top_qty: tx.top_qty, notes: "" }] : []);
          return <div key={tx.id} className="overflow-hidden rounded-lg border border-gray-200"><div className="flex flex-col gap-2 bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-gray-800">{tx.transaction_no}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tx.status === "posted" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>{tx.status === "posted" ? "POSTED" : "VOID"}</span></div><p className="mt-1 text-xs text-gray-700">Transaksi dibuat oleh <span className="font-medium">{creator?.full_name || (creator?.username ? `@${creator.username}` : tx.created_by ? `Pengguna ${String(tx.created_by).slice(0, 8)}` : "Pengguna tidak diketahui")}</span></p><p className="mt-0.5 text-xs text-gray-500">{fmtDate(tx.transaction_date)} · {tx.shift} · Dicatat {fmtDateTime(tx.created_at)}</p></div><div className="flex items-center gap-2">{tx.reference && <span className="text-xs text-gray-500">Ref: {tx.reference}</span>}{tx.status === "posted" && <><button type="button" onClick={() => startEdit(tx)} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"><Pencil size={13} /> Koreksi</button><button type="button" onClick={() => { setVoidTarget(tx); setVoidReason(""); }} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"><Ban size={13} /> Void</button></>}</div></div>
            <div className="max-h-[55vh] overflow-auto"><table className="w-full min-w-[850px] text-left text-xs"><thead className="bg-white text-[10px] uppercase text-gray-500"><tr><th className="px-4 py-2">Brand / Size</th><th className="px-4 py-2">Lokasi Asal</th><th className="px-4 py-2">Tujuan</th><th className="px-4 py-2 text-right">BOTTOM</th><th className="px-4 py-2 text-right">TOP</th><th className="px-4 py-2">Catatan</th></tr></thead><tbody className="divide-y divide-gray-100">{displayRows.map((d, i) => { const it = itemMap.get(String(d.item_id)); const loc = locationMap.get(String(d.location_id)); return <tr key={`${tx.id}-${i}`}><td className="px-4 py-2.5"><p className="font-semibold text-gray-800">{it ? `${it.brand} – ${it.size}` : `Item #${d.item_id}`}</p><p className="text-[10px] text-gray-500">{it ? `GSM ${it.gsm ?? "-"} · ${it.size_code || "-"} · ${it.no_material || "-"}` : ""}</p></td><td className="px-4 py-2.5">{loc ? `${loc.code} – ${loc.description}` : `Lokasi #${d.location_id}`}</td><td className="px-4 py-2.5">{d.destination || "-"}</td><td className="px-4 py-2.5 text-right tabular-nums">{fmt(d.bottom_qty)}</td><td className="px-4 py-2.5 text-right tabular-nums">{fmt(d.top_qty)}</td><td className="px-4 py-2.5">{d.notes || "-"}</td></tr>; })}</tbody></table></div>
            {tx.notes && <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">Catatan transaksi: {tx.notes}</p>}{tx.status === "void" && <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">Alasan void: {tx.void_reason || "-"}</p>}
          </div>;
        })}</div>}
      </section>

      {voidTarget && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"><div className="flex items-center justify-between"><h3 className="font-semibold text-gray-800">Batalkan Stock Out</h3><button type="button" onClick={() => setVoidTarget(null)} className="rounded p-1 text-gray-500 hover:bg-gray-100"><X size={18} /></button></div><p className="mt-2 text-sm text-gray-600">Transaksi <b>{voidTarget.transaction_no}</b> akan dibatalkan dan seluruh stok pada detail transaksi dikembalikan ke lokasi asal.</p><label className="mt-4 block text-sm font-medium text-gray-700">Alasan Pembatalan *<textarea rows={3} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-red-400" placeholder="Tuliskan alasan pembatalan..." /></label><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setVoidTarget(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm">Kembali</button><button type="button" onClick={handleVoid} disabled={saving} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{saving ? "Memproses..." : "Ya, Batalkan"}</button></div></div></div>}
    </div>
  );
}

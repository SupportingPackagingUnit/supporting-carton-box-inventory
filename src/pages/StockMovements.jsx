import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import LabelWarningDialog from "../components/LabelWarningDialog";
import ScanItemDialog from "../components/ScanItemDialog";
import NoticeDialog from "../components/NoticeDialog";
import { supabase } from "../lib/supabase";
import { matchesSearch } from "../lib/search";
import { sortLocations } from "../lib/locations";
import { useLabelScan } from "../lib/useLabelScan";
import NumericInput from "../components/NumericInput";
import { machineShiftFromDate, previousLocalDate, productionDateFromDate } from "../lib/shift";

const numberFormat = new Intl.NumberFormat("id-ID");
const formatNumber = (value) => numberFormat.format(Number(value) || 0);
const formatDate = (value) => value
  ? new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
  : "-";
const noLabel = { label_code: "", position_id: "", label_reuse_ok: false };
const createLine = () => ({ key: `${Date.now()}-${Math.random()}`, item_id: "", itemSearch: "", bottom_qty: "0", top_qty: "0", notes: "", ...noLabel });
const createCountLine = (item, balance = {}) => ({
  item_id: String(item.id),
  bottom_qty: "",
  top_qty: "",
  expected_bottom: Number(balance.bottom_good || 0),
  expected_top: Number(balance.top_good || 0),
  disposition: "",
});

function userName(user, userId) {
  if (user?.full_name) return user.full_name;
  if (user?.username) return `@${user.username}`;
  return userId ? `Pengguna ${String(userId).slice(0, 8)}` : "Pengguna tidak diketahui";
}

export default function StockMovements() {
  const [items, setItems] = useState([]);
  const [locations, setLocations] = useState([]);
  const [balances, setBalances] = useState([]);
  const [movements, setMovements] = useState([]);
  const [details, setDetails] = useState([]);
  const [dailyClosings, setDailyClosings] = useState([]);
  const [dailyClosingDetails, setDailyClosingDetails] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState({ type: "", message: "" });
  const closeNotice = useCallback(() => setNotice({ type: "", message: "" }), []);
  const showError = useCallback((message) => setNotice({ type: "error", message }), []);
  const { checkLabel, checking, warning, showWarning, closeWarning } = useLabelScan({ usageType: "machine_issue", onError: showError });
  const [scanOpen, setScanOpen] = useState(false);
  const [mode, setMode] = useState("machine_issue");
  const [sourceLocationId, setSourceLocationId] = useState("");
  const [destinationLocationId, setDestinationLocationId] = useState("");
  const [shift, setShift] = useState(machineShiftFromDate());
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState([createLine()]);
  const [closeMachineId, setCloseMachineId] = useState("");
  const [closeProductionDate, setCloseProductionDate] = useState(previousLocalDate());
  const [closeLines, setCloseLines] = useState([]);
  const [closeItemSearch, setCloseItemSearch] = useState("");
  const [closeNotes, setCloseNotes] = useState("");
  const [historySearch, setHistorySearch] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [itemResult, locationResult, balanceResult, movementResult, detailResult, closingResult, userResult] = await Promise.all([
        supabase.from("item_catalog").select("id, brand, size, size_code, gsm, no_material, is_active").order("brand").order("size"),
        supabase.from("locations").select("id, code, description, location_type, is_active"),
        supabase.from("inventory_balances").select("item_id, location_id, bottom_good, top_good"),
        supabase.from("inventory_movements").select("*").order("created_at", { ascending: false }).limit(500),
        supabase.from("inventory_movement_details").select("*").order("line_no"),
        supabase.from("inventory_machine_daily_closings").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("transaction_user_directory").select("id, full_name, username"),
      ]);
      for (const result of [itemResult, locationResult, balanceResult, movementResult, detailResult, closingResult, userResult]) {
        if (result.error) throw result.error;
      }
      const closingIds = (closingResult.data || []).map((closing) => closing.id);
      const closingDetailResult = closingIds.length
        ? await supabase.from("inventory_machine_daily_closing_details").select("*").in("daily_closing_id", closingIds).order("line_no")
        : { data: [], error: null };
      if (closingDetailResult.error) throw closingDetailResult.error;

      setItems(itemResult.data || []);
      setLocations(sortLocations(locationResult.data || []));
      setBalances(balanceResult.data || []);
      setMovements(movementResult.data || []);
      setDetails(detailResult.data || []);
      setDailyClosings(closingResult.data || []);
      setDailyClosingDetails(closingDetailResult.data || []);
      setUsers(userResult.data || []);
      setSourceLocationId((current) => current || String((locationResult.data || []).find((row) => row.code === "PENERIMAAN")?.id || ""));
    } catch (error) {
      setNotice({ type: "error", message: error.message || "Gagal memuat pergerakan stok." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const itemMap = useMemo(() => new Map(items.map((item) => [String(item.id), item])), [items]);
  const locationMap = useMemo(() => new Map(locations.map((location) => [String(location.id), location])), [locations]);
  const userMap = useMemo(() => new Map(users.map((user) => [user.id, user])), [users]);
  const activeItems = items.filter((item) => item.is_active);
  const balanceMap = useMemo(() => {
    const map = new Map();
    for (const balance of balances) {
      map.set(`${balance.item_id}:${balance.location_id}`, {
        bottom: Number(balance.bottom_good || 0),
        top: Number(balance.top_good || 0),
      });
    }
    return map;
  }, [balances]);
  const detailMap = useMemo(() => {
    const map = new Map();
    for (const detail of details) {
      const rows = map.get(String(detail.movement_id)) || [];
      rows.push(detail);
      map.set(String(detail.movement_id), rows);
    }
    return map;
  }, [details]);
  const dailyClosingDetailMap = useMemo(() => {
    const map = new Map();
    for (const detail of dailyClosingDetails) {
      const rows = map.get(String(detail.daily_closing_id)) || [];
      rows.push(detail);
      map.set(String(detail.daily_closing_id), rows);
    }
    return map;
  }, [dailyClosingDetails]);
  const openIssues = useMemo(() => movements.filter(
    (movement) => movement.movement_type === "machine_issue" && movement.status === "open",
  ), [movements]);
  const storageLocations = locations.filter((location) => location.is_active && location.location_type !== "machine");
  const machineLocations = locations.filter((location) => location.is_active && location.location_type === "machine");
  const temporaryLocation = locations.find((location) => location.code === "PENERIMAAN");
  const selectedCloseMachine = machineLocations.find((location) => String(location.id) === String(closeMachineId));
  const selectedDailyClosing = dailyClosings.find((closing) =>
    String(closing.machine_location_id) === String(closeMachineId)
    && closing.production_date === closeProductionDate,
  );

  function updateLine(key, patch) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  }

  // Scan label pallet: isi item, Bottom, Top, dan lokasi asal form.
  function handleScanned(itemId, label) {
    setScanOpen(false);
    const item = itemMap.get(String(itemId));
    if (!item?.is_active) {
      showError(`Item #${itemId} tidak ditemukan atau tidak aktif.`);
      return;
    }
    const filled = lines.filter((line) => line.item_id);
    const fillLine = (patch) => setLines((current) => {
      const empty = current.find((line) => !line.item_id && !line.itemSearch);
      return empty
        ? current.map((line) => line.key === empty.key ? { ...line, ...patch } : line)
        : [...current, { ...createLine(), ...patch }];
    });
    if (!label.code) {
      fillLine({ item_id: String(itemId), itemSearch: "" });
      return;
    }
    if (filled.some((line) => line.label_code === label.code)) {
      showWarning({ title: "Label sudah ada di form ini", message: "Label yang sama sudah di-scan di baris lain. Scan label pallet yang berbeda." });
      return;
    }
    const taken = (locationId, field) => String(locationId) !== String(sourceLocationId) ? 0 : filled
      .filter((line) => line.item_id === String(itemId))
      .reduce((sum, line) => sum + (Number(line[field]) || 0), 0);
    checkLabel({
      label,
      stockByLocation: storageLocations.map((location) => {
        const stock = balanceMap.get(`${itemId}:${location.id}`) || { bottom: 0, top: 0 };
        return {
          locationId: location.id,
          code: location.code,
          bottom: Math.max(0, stock.bottom - taken(location.id, "bottom_qty")),
          top: Math.max(0, stock.top - taken(location.id, "top_qty")),
        };
      }),
      apply: (plan) => {
        // Satu pengiriman hanya punya satu lokasi asal.
        if (filled.length && plan.locationId && plan.locationId !== String(sourceLocationId)) {
          showWarning({
            title: "Lokasi asal berbeda",
            message: `Barang ini ada di ${locationMap.get(plan.locationId)?.code}, sedangkan form ini mengirim dari ${locationMap.get(String(sourceLocationId))?.code || "lokasi lain"}.\n\nSimpan dulu pengiriman ini, lalu scan label ini di pengiriman baru.`,
          });
          return;
        }
        if (!filled.length) setSourceLocationId(plan.locationId);
        fillLine({
          item_id: String(itemId), itemSearch: "",
          bottom_qty: String(plan.bottom), top_qty: String(plan.top),
          label_code: label.code, position_id: label.positionId, label_reuse_ok: plan.status === "confirm",
        });
      },
    });
  }

  function resetMovementForm() {
    setLines([createLine()]);
    setNotes("");
    setShift(machineShiftFromDate());
    setDestinationLocationId("");
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setNotice({ type: "", message: "" });
    if (nextMode === "machine_close") {
      setCloseMachineId("");
      setCloseProductionDate(previousLocalDate());
      setCloseLines([]);
      setCloseItemSearch("");
      setCloseNotes("");
    } else {
      resetMovementForm();
      if (nextMode === "machine_issue" && temporaryLocation) setSourceLocationId(String(temporaryLocation.id));
    }
  }

  async function saveMovement(event) {
    event.preventDefault();
    setNotice({ type: "", message: "" });
    if (!sourceLocationId || !destinationLocationId) {
      setNotice({ type: "error", message: "Pilih lokasi asal dan tujuan." });
      return;
    }
    if (String(sourceLocationId) === String(destinationLocationId)) {
      setNotice({ type: "error", message: "Lokasi asal dan tujuan harus berbeda." });
      return;
    }
    if (mode === "machine_issue" && !shift) {
      setNotice({ type: "error", message: "Pilih shift mesin pengiriman." });
      return;
    }
    const payload = [];
    const totals = new Map();
    for (const [index, line] of lines.entries()) {
      const bottom = Number(line.bottom_qty);
      const top = Number(line.top_qty);
      if (!line.item_id) {
        setNotice({ type: "error", message: `Pilih item pada baris ${index + 1}.` });
        return;
      }
      if (!Number.isInteger(bottom) || !Number.isInteger(top) || bottom < 0 || top < 0 || bottom + top <= 0) {
        setNotice({ type: "error", message: `Jumlah Bottom/Top pada baris ${index + 1} harus bilangan bulat dan totalnya lebih dari nol.` });
        return;
      }
      const key = `${line.item_id}:${sourceLocationId}`;
      const sum = totals.get(key) || { bottom: 0, top: 0 };
      sum.bottom += bottom;
      sum.top += top;
      totals.set(key, sum);
      payload.push({ item_id: Number(line.item_id), bottom_qty: bottom, top_qty: top, notes: line.notes.trim() || null,
        ...(mode === "machine_issue" && line.label_code ? { label_code: line.label_code, position_id: line.position_id || null, label_reuse_ok: line.label_reuse_ok } : {}),
      });
    }
    for (const [key, requested] of totals) {
      const available = balanceMap.get(key) || { bottom: 0, top: 0 };
      if (requested.bottom > available.bottom || requested.top > available.top) {
        const item = itemMap.get(key.split(":")[0]);
        setNotice({ type: "error", message: `Stok ${item?.brand || "item"} tidak cukup. Tersedia Bottom ${formatNumber(available.bottom)} / Top ${formatNumber(available.top)}.` });
        return;
      }
    }

    setSaving(true);
    try {
      const args = {
        p_source_location_id: Number(sourceLocationId),
        p_destination_location_id: Number(destinationLocationId),
        p_shift: mode === "machine_issue" ? shift : null,
        p_notes: notes.trim() || null,
        p_details: payload,
      };
      const { error } = payload.some((detail) => detail.label_code)
        ? await supabase.rpc("create_machine_issue_labeled", args)
        : await supabase.rpc("create_inventory_movement", { p_movement_type: mode, ...args });
      if (error) throw error;
      setNotice({ type: "success", message: mode === "machine_issue" ? "Barang berhasil dikirim dan dicatat sebagai saldo mesin." : "Perpindahan lokasi berhasil disimpan." });
      resetMovementForm();
      await loadData();
    } catch (error) {
      setNotice({ type: "error", message: error.message || "Pergerakan stok gagal disimpan." });
    } finally {
      setSaving(false);
    }
  }

  function selectCloseMachine(machineId) {
    setCloseMachineId(machineId);
    setCloseItemSearch("");
    setCloseNotes("");
    const machineRows = balances.filter((row) => String(row.location_id) === String(machineId)
      && (Number(row.bottom_good || 0) > 0 || Number(row.top_good || 0) > 0));
    setCloseLines(machineRows.flatMap((row) => {
      const item = itemMap.get(String(row.item_id));
      return item ? [createCountLine(item, row)] : [];
    }));
  }

  function addCloseItem(item) {
    const balance = balanceMap.get(`${item.id}:${closeMachineId}`) || { bottom: 0, top: 0 };
    setCloseLines((current) => [...current, createCountLine(item, {
      bottom_good: balance.bottom,
      top_good: balance.top,
    })]);
    setCloseItemSearch("");
  }

  function updateCloseLine(itemId, patch) {
    setCloseLines((current) => current.map((line) => line.item_id === String(itemId) ? { ...line, ...patch } : line));
  }

  async function closeMachineProductionDay(event) {
    event.preventDefault();
    setNotice({ type: "", message: "" });
    if (!closeMachineId || !closeProductionDate) {
      setNotice({ type: "error", message: "Pilih mesin dan tanggal produksi yang dihitung." });
      return;
    }
    if (selectedDailyClosing) {
      setNotice({ type: "error", message: "Hitung harian untuk mesin dan tanggal tersebut sudah tersimpan." });
      return;
    }
    const payload = [];
    let hasSurplus = false;
    for (const [index, line] of closeLines.entries()) {
      if (!line.disposition) {
        setNotice({ type: "error", message: `Pilih apakah produksi item pada baris ${index + 1} dilanjutkan atau sudah selesai.` });
        return;
      }
      if (line.bottom_qty === "" || line.top_qty === "") {
        setNotice({ type: "error", message: `Masukkan hitungan fisik Bottom dan Top pada item baris ${index + 1}. Isi 0 jika tidak ada sisa.` });
        return;
      }
      const bottom = Number(line.bottom_qty);
      const top = Number(line.top_qty);
      if (!Number.isInteger(bottom) || !Number.isInteger(top) || bottom < 0 || top < 0) {
        setNotice({ type: "error", message: `Jumlah fisik pada item baris ${index + 1} harus bilangan bulat dan tidak negatif.` });
        return;
      }
      if (bottom > line.expected_bottom || top > line.expected_top) hasSurplus = true;
      if (bottom > 0 || top > 0 || line.expected_bottom > 0 || line.expected_top > 0) {
        payload.push({
          item_id: Number(line.item_id),
          bottom_qty: bottom,
          top_qty: top,
          disposition: line.disposition,
        });
      }
    }
    if (hasSurplus && !closeNotes.trim()) {
      setNotice({ type: "error", message: "Tambahkan catatan singkat untuk menjelaskan jumlah fisik yang melebihi saldo sistem." });
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc("close_machine_production_day", {
        p_machine_location_id: Number(closeMachineId),
        p_production_date: closeProductionDate,
        p_details: payload,
        p_notes: closeNotes.trim() || null,
      });
      if (error) throw error;
      setNotice({ type: "success", message: "Hitung harian tersimpan. Sisa item yang produksinya selesai dikembalikan ke PENERIMAAN; sisa item yang dilanjutkan tetap di saldo mesin." });
      setCloseMachineId("");
      setCloseProductionDate(previousLocalDate());
      setCloseLines([]);
      setCloseNotes("");
      await loadData();
    } catch (error) {
      setNotice({ type: "error", message: error.message || "Hitung sisa harian gagal disimpan." });
    } finally {
      setSaving(false);
    }
  }

  const visibleHistory = movements.filter((movement) => {
    const source = locationMap.get(String(movement.source_location_id));
    const destination = locationMap.get(String(movement.destination_location_id));
    return matchesSearch(
      [movement.movement_no, source?.code, destination?.code, movement.notes],
      historySearch,
    );
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]"><ArrowLeftRight size={23} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Pergerakan Stok</h1>
            <p className="mt-1 text-sm text-gray-500">Catat pengiriman, hitung sisa produksi harian, dan pindahkan stok antar lokasi.</p>
          </div>
        </div>
        <button type="button" onClick={loadData} disabled={loading} aria-label="Refresh pergerakan stok" title="Refresh" className="rounded-lg border border-gray-300 bg-white p-2.5 text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button>
      </header>

      {warning && <LabelWarningDialog {...warning} onClose={closeWarning} />}
      {scanOpen && <ScanItemDialog onDetected={handleScanned} onClose={() => setScanOpen(false)} />}
      <NoticeDialog type={notice.type} message={notice.message} onClose={closeNotice} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Pengiriman belum direkonsiliasi harian</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(openIssues.length)}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Saldo Bottom di mesin</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(balances.filter((row) => locationMap.get(String(row.location_id))?.location_type === "machine").reduce((sum, row) => sum + Number(row.bottom_good || 0), 0))}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Saldo Top di mesin</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(balances.filter((row) => locationMap.get(String(row.location_id))?.location_type === "machine").reduce((sum, row) => sum + Number(row.top_good || 0), 0))}</p></div>
      </div>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="grid grid-cols-3 gap-2 border-b border-gray-200 p-2">
          {[
            { key: "machine_issue", label: "Kirim ke Mesin", Icon: Send, active: "bg-blue-600 text-white border-blue-600", idle: "border-blue-300 bg-blue-50 text-blue-700" },
            { key: "machine_close", label: "Hitung Sisa Harian", Icon: ClipboardCheck, active: "bg-orange-500 text-white border-orange-500", idle: "border-orange-300 bg-orange-50 text-orange-700" },
            { key: "transfer", label: "Pindah Lokasi", Icon: ArrowLeftRight, active: "bg-purple-600 text-white border-purple-600", idle: "border-purple-300 bg-purple-50 text-purple-700" },
          ].map(({ key, label, Icon, active, idle }) => (
            <button
              key={key}
              type="button"
              onClick={() => changeMode(key)}
              className={`flex items-center justify-center gap-2 rounded-lg border-2 px-2 py-3 text-xs font-bold sm:text-sm ${mode === key ? `${active} shadow-md` : idle}`}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>

        {mode === "machine_close" ? <form onSubmit={closeMachineProductionDay} className="space-y-4 p-4 sm:p-5">
          <div>
            <h2 className="font-semibold text-gray-900">Hitung sisa produksi harian</h2>
            <p className="mt-1 text-xs text-gray-500">Lakukan sekali per mesin setelah Shift 3 selesai dan sebelum pengiriman hari produksi berikutnya. Hitung semua item brand/ukuran; tentukan apakah tiap produksi dilanjutkan atau selesai.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-gray-700">Mesin *
              <select value={closeMachineId} onChange={(event) => selectCloseMachine(event.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm">
                <option value="">Pilih mesin</option>
                {machineLocations.map((location) => <option key={location.id} value={String(location.id)}>{location.code} – {location.description}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-700">Tanggal produksi yang dihitung *
              <input type="date" value={closeProductionDate} onChange={(event) => setCloseProductionDate(event.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm" />
            </label>
          </div>
          {selectedDailyClosing && <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">Hitung harian untuk mesin dan tanggal ini sudah disimpan pada {formatDate(selectedDailyClosing.created_at)}.</div>}
          {selectedCloseMachine && !selectedDailyClosing && <>
            <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-green-900">
              Hari produksi berjalan dari pukul 07.00 WIB sampai pukul 06.59 WIB hari berikutnya. Shift mesin: 1 (07.00–15.00), 2 (15.00–23.00), 3 (23.00–07.00). Hitung stok sebelum mencatat kiriman untuk hari produksi berikutnya.
            </div>
            {closeLines.length === 0 && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">Belum ada saldo item yang tercatat di mesin ini. Jika menemukan box fisik yang belum tercatat, tambahkan item di bawah.</p>}
            <div className="space-y-3">
              {closeLines.map((line) => {
                const item = itemMap.get(String(line.item_id));
                const bottomConsumed = Math.max(0, line.expected_bottom - (Number(line.bottom_qty) || 0));
                const topConsumed = Math.max(0, line.expected_top - (Number(line.top_qty) || 0));
                return <div key={line.item_id} className="rounded-lg border border-gray-200 bg-white p-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-gray-900">{item ? `${item.brand} – ${item.size}` : `Item #${line.item_id}`}</p>
                      <p className="mt-0.5 text-xs text-gray-500">Saldo sistem: Bottom {formatNumber(line.expected_bottom)} · Top {formatNumber(line.expected_top)}</p>
                    </div>
                    <label className="text-xs font-medium text-gray-600 sm:min-w-56">Status produksi item
                      <select value={line.disposition} onChange={(event) => updateCloseLine(line.item_id, { disposition: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-normal">
                        <option value="">Pilih status produksi</option>
                        <option value="continue">Produksi lanjut — simpan di mesin</option>
                        <option value="completed">Produksi selesai — kembalikan sisa</option>
                      </select>
                    </label>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="text-xs font-medium text-gray-600">Hitung fisik Bottom *
                      <NumericInput min="0" step="1" value={line.bottom_qty} onChange={(event) => updateCloseLine(line.item_id, { bottom_qty: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium text-gray-600">Hitung fisik Top *
                      <NumericInput min="0" step="1" value={line.top_qty} onChange={(event) => updateCloseLine(line.item_id, { top_qty: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                    </label>
                  </div>
                  <p className="mt-2 text-xs text-gray-600">Pemakaian terhitung: Bottom {formatNumber(bottomConsumed)} · Top {formatNumber(topConsumed)}{line.disposition === "completed" ? ` · Kembali ke PENERIMAAN: Bottom ${formatNumber(Number(line.bottom_qty) || 0)} · Top ${formatNumber(Number(line.top_qty) || 0)}` : line.disposition === "continue" ? " · Sisa dibawa ke produksi berikutnya" : " · Pilih status untuk menentukan penanganan sisa"}</p>
                </div>;
              })}
            </div>
            <div className="relative">
              <label className="text-xs font-semibold text-gray-600">Tambah item jika ditemukan stok fisik yang belum tercatat
                <div className="relative mt-1.5"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={closeItemSearch} onChange={(event) => setCloseItemSearch(event.target.value)} placeholder="Cari brand / size / material" className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-9 pr-3 text-sm font-normal" /></div>
              </label>
              {closeItemSearch.trim() && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">
                {items.filter((item) => !closeLines.some((line) => line.item_id === String(item.id)) && matchesSearch([item.brand, item.size, item.size_code, item.no_material], closeItemSearch)).slice(0, 8).map((item) => <button type="button" key={item.id} onClick={() => addCloseItem(item)} className="block w-full border-b border-gray-100 px-3 py-2 text-left last:border-0 hover:bg-green-50"><span className="block text-xs font-semibold text-gray-800">{item.brand} – {item.size}{!item.is_active && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] text-amber-800">Nonaktif</span>}</span><span className="text-[10px] text-gray-500">GSM {item.gsm || "-"} · Material {item.no_material || "-"}</span></button>)}
                {!items.some((item) => !closeLines.some((line) => line.item_id === String(item.id)) && matchesSearch([item.brand, item.size, item.size_code, item.no_material], closeItemSearch)) && <p className="p-3 text-xs text-gray-500">Item tidak ditemukan atau sudah ada di daftar hitung.</p>}
              </div>}
            </div>
            <label className="block text-sm font-medium text-gray-700">Catatan hitung / selisih
              <input value={closeNotes} onChange={(event) => setCloseNotes(event.target.value)} placeholder="Opsional; wajib jika hitungan fisik melebihi saldo sistem" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal" />
            </label>
          </>}
          <button type="submit" disabled={saving || loading || !selectedCloseMachine || Boolean(selectedDailyClosing)} className="inline-flex items-center gap-2 rounded-lg bg-[#80D927] px-4 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C21F] disabled:opacity-50"><ClipboardCheck size={16} />{saving ? "Menyimpan..." : "Simpan Hitung Harian"}</button>
        </form> : <form onSubmit={saveMovement} className="space-y-4 p-4 sm:p-5">
          <div>
            <h2 className="font-semibold text-gray-900">{mode === "machine_issue" ? "Kirim stok ke mesin" : "Pindahkan stok antar lokasi"}</h2>
            <p className="mt-1 text-xs text-gray-500">Saldo lokasi asal berkurang dan saldo tujuan bertambah dalam satu transaksi.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-gray-600">Lokasi Asal *
              <select value={sourceLocationId} onChange={(event) => setSourceLocationId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-normal">
                <option value="">Pilih lokasi asal</option>
                {storageLocations.map((location) => <option key={location.id} value={String(location.id)}>{location.code} – {location.description}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-gray-600">{mode === "machine_issue" ? "Mesin Tujuan *" : "Lokasi Tujuan *"}
              <select value={destinationLocationId} onChange={(event) => setDestinationLocationId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-normal">
                <option value="">Pilih tujuan</option>
                {(mode === "machine_issue" ? machineLocations : storageLocations).map((location) => <option key={location.id} value={String(location.id)}>{location.code} – {location.description}</option>)}
              </select>
            </label>
            {mode === "machine_issue" && <label className="text-xs font-semibold text-gray-600">Shift Mesin *
              <select value={shift} onChange={(event) => setShift(event.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="">Pilih shift mesin</option><option value="Shift 1">Shift 1 · 07.00–15.00 WIB</option><option value="Shift 2">Shift 2 · 15.00–23.00 WIB</option><option value="Shift 3">Shift 3 · 23.00–07.00 WIB</option></select>
              <span className="mt-1 block font-normal text-gray-500">Tanggal produksi: {productionDateFromDate()}</span>
            </label>}
            <label className={`text-xs font-semibold text-gray-600 ${mode === "machine_issue" ? "sm:col-span-2" : ""}`}>Catatan
              <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Opsional" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal" />
            </label>
          </div>

          {mode === "machine_issue" && <button type="button" onClick={() => setScanOpen(true)} disabled={saving || checking || loading} className="ui-btn inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#D4A017] px-4 py-3 text-base font-bold text-[#2B2005] disabled:opacity-50"><QrCode size={19} /> {checking ? "Memeriksa label..." : "Scan label"}</button>}

          <div className="space-y-3">
            {lines.map((line, index) => {
              const term = line.itemSearch.trim();
              const suggestions = term ? activeItems.filter((item) => matchesSearch([item.brand, item.size, item.size_code, item.no_material], term)).slice(0, 8) : [];
              const item = itemMap.get(String(line.item_id));
              const available = balanceMap.get(`${line.item_id}:${sourceLocationId}`) || { bottom: 0, top: 0 };
              return <div key={line.key} className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-gray-50/60 p-3 sm:grid-cols-6">
                <div className="relative sm:col-span-3">
                  <label className="text-xs font-semibold text-gray-600">Item {index + 1} *</label>
                  <div className="relative mt-1.5"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={line.itemSearch} onChange={(event) => updateLine(line.key, { ...noLabel, itemSearch: event.target.value, item_id: "" })} placeholder={item ? `${item.brand} – ${item.size}` : "Cari brand / size / material"} className={`w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-9 pr-3 text-sm ${item && !term ? "brand-item-selected-field" : ""}`} /></div>
                  {term && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">{suggestions.length ? suggestions.map((option) => <button type="button" key={option.id} onClick={() => updateLine(line.key, { ...noLabel, item_id: String(option.id), itemSearch: "" })} className="brand-item-option block w-full border-b border-gray-100 px-3 py-2 text-left last:border-0 hover:bg-green-50"><span className="block text-xs font-semibold text-gray-800">{option.brand} – {option.size}</span><span className="text-[10px] text-gray-500">GSM {option.gsm || "-"} · Material {option.no_material || "-"}</span></button>) : <p className="p-3 text-xs text-gray-500">Item tidak ditemukan.</p>}</div>}
                  {line.label_code && <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-[#D4A017]/15 px-2 py-1 text-[11px] font-semibold text-[#5E4708]"><QrCode size={13} /> Dari label {line.label_code}</p>}
                  {item && <p className="mt-1 text-[10px] text-gray-500">Tersedia di asal: Bottom {formatNumber(available.bottom)} · Top {formatNumber(available.top)}</p>}
                </div>
                <label className="text-xs font-semibold text-gray-600 sm:col-span-1">Bottom *<NumericInput min="0" step="1" value={line.bottom_qty} onChange={(event) => updateLine(line.key, { bottom_qty: event.target.value })} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal" /></label>
                <label className="text-xs font-semibold text-gray-600 sm:col-span-1">Top *<NumericInput min="0" step="1" value={line.top_qty} onChange={(event) => updateLine(line.key, { top_qty: event.target.value })} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal" /></label>
                <button type="button" onClick={() => setLines((current) => current.length === 1 ? [createLine()] : current.filter((entry) => entry.key !== line.key))} className="self-end rounded-lg border border-gray-300 bg-white p-2.5 text-gray-500 hover:text-red-600" aria-label={`Hapus item ${index + 1}`}><X size={16} /></button>
              </div>;
            })}
            <button type="button" onClick={() => setLines((current) => [...current, createLine()])} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-green-400 px-3 py-2 text-sm font-semibold text-green-800 hover:bg-green-50"><Plus size={16} /> Tambah item</button>
          </div>
          <button type="submit" disabled={saving || loading} className="inline-flex items-center gap-2 rounded-lg bg-[#80D927] px-4 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C21F] disabled:opacity-50"><Send size={16} />{saving ? "Menyimpan..." : mode === "machine_issue" ? "Catat Pengiriman" : "Simpan Perpindahan"}</button>
        </form>}
      </section>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold text-gray-900">Riwayat Pergerakan</h2><p className="mt-1 text-xs text-gray-500">Termasuk kiriman per shift mesin dan status rekonsiliasi harian.</p></div>
          <div className="relative w-full sm:max-w-sm"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} placeholder="Cari nomor atau lokasi" className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm" /></div>
        </div>
        {loading ? <div className="p-10 text-center text-sm text-gray-500">Memuat pergerakan stok...</div> : visibleHistory.length === 0 ? <div className="p-10 text-center"><Package className="mx-auto text-gray-300" size={32} /><p className="mt-2 text-sm text-gray-500">Belum ada pergerakan stok.</p></div> : <div className="space-y-3 p-4">
          {visibleHistory.map((movement) => {
            const source = locationMap.get(String(movement.source_location_id));
            const destination = locationMap.get(String(movement.destination_location_id));
            const rows = detailMap.get(String(movement.id)) || [];
            const isIssue = movement.movement_type === "machine_issue";
            const isClose = movement.movement_type === "machine_close";
            const typeName = isIssue ? "Kirim ke mesin" : isClose ? "Pengembalian sisa" : "Pindah lokasi";
            return <article key={movement.id} className="overflow-hidden rounded-lg border border-gray-200">
              <div className="flex flex-col gap-2 bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3"><span className="rounded-lg bg-white p-2 text-[#426f21]">{isClose ? <ArrowDownLeft size={17} /> : isIssue ? <ArrowUpRight size={17} /> : <ArrowLeftRight size={17} />}</span><div>
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-gray-900">{movement.movement_no}</span><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold text-white ${isIssue ? "bg-blue-600" : isClose ? "bg-orange-500" : "bg-purple-600"}`}>{typeName}</span>{isIssue && <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${movement.status === "open" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`}>{movement.status === "open" ? "Menunggu hitung harian" : movement.machine_daily_close_id ? "Sudah dihitung harian" : "Sudah ditutup"}</span>}</div>
                  <p className="mt-1 text-xs text-gray-700">{source?.description || source?.code} <span className="px-1 text-gray-400">→</span> {destination?.description || destination?.code}</p>
                  <p className="mt-1 text-[11px] text-gray-500">Dibuat oleh {userName(userMap.get(movement.created_by), movement.created_by)} · {formatDate(movement.created_at)}{movement.shift ? ` · Mesin ${movement.shift}` : ""}{movement.production_date ? ` · Hari produksi ${movement.production_date}` : ""}</p>
                </div></div>
                {isClose && movement.reference_movement_id && <span className="text-xs text-gray-500">Pengiriman: {movements.find((entry) => entry.id === movement.reference_movement_id)?.movement_no || `#${movement.reference_movement_id}`}</span>}
              </div>
              <div className="divide-y divide-gray-100">{rows.map((detail) => {
                const item = itemMap.get(String(detail.item_id));
                return <div key={detail.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div><p className="text-sm font-medium text-gray-900">{item ? `${item.brand} – ${item.size}` : `Item #${detail.item_id}`}</p>{detail.notes && <p className="mt-0.5 text-xs text-gray-500">{detail.notes}</p>}</div>
                  {isClose ? <div className="text-xs text-gray-600 sm:text-right"><p>Sisa kembali: Bottom <b>{formatNumber(detail.bottom_qty)}</b> · Top <b>{formatNumber(detail.top_qty)}</b></p><p className="mt-1">Terpakai: Bottom <b>{formatNumber(detail.consumed_bottom)}</b> · Top <b>{formatNumber(detail.consumed_top)}</b></p></div> : <p className="text-xs text-gray-600">Bottom <b>{formatNumber(detail.bottom_qty)}</b> · Top <b>{formatNumber(detail.top_qty)}</b></p>}
                </div>;
              })}</div>
              {movement.notes && <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">Catatan: {movement.notes}</p>}
              {isIssue && movement.status === "open" && <p className="border-t border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800"><Clock3 size={13} className="mr-1 inline" />Belum masuk rekonsiliasi harian; saldo tetap berada di mesin.</p>}
            </article>;
          })}
        </div>}
      </section>
      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 p-4"><h2 className="font-semibold text-gray-900">Riwayat Hitung Sisa Harian</h2><p className="mt-1 text-xs text-gray-500">Ringkasan saldo fisik, pemakaian, sisa yang dikembalikan, dan sisa yang dibawa ke hari produksi berikutnya.</p></div>
        {dailyClosings.length === 0 ? <div className="p-8 text-center text-sm text-gray-500">Belum ada hitung sisa harian.</div> : <div className="space-y-3 p-4">
          {dailyClosings.filter((closing) => {
            const machine = locationMap.get(String(closing.machine_location_id));
            return matchesSearch([machine?.code, machine?.description, closing.production_date, closing.notes], historySearch);
          }).map((closing) => {
            const machine = locationMap.get(String(closing.machine_location_id));
            const rows = dailyClosingDetailMap.get(String(closing.id)) || [];
            return <article key={closing.id} className="overflow-hidden rounded-lg border border-gray-200">
              <div className="flex flex-col gap-2 bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div><div className="flex items-center gap-2"><CalendarDays size={15} className="text-green-800" /><span className="font-semibold text-gray-900">{machine?.code || `Mesin #${closing.machine_location_id}`} · Produksi {closing.production_date}</span></div><p className="mt-1 text-xs text-gray-500">Dihitung oleh {userName(userMap.get(closing.created_by), closing.created_by)} · {formatDate(closing.created_at)}</p></div>
              </div>
              <div className="divide-y divide-gray-100">{rows.map((detail) => {
                const item = itemMap.get(String(detail.item_id));
                return <div key={detail.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div><p className="text-sm font-medium text-gray-900">{item ? `${item.brand} – ${item.size}` : `Item #${detail.item_id}`}</p><p className="mt-0.5 text-xs text-gray-500">Status: {detail.disposition === "completed" ? "Produksi selesai" : "Produksi dilanjutkan"}</p></div>
                  <div className="text-xs text-gray-600 sm:text-right"><p>Fisik: Bottom <b>{formatNumber(detail.counted_bottom)}</b> · Top <b>{formatNumber(detail.counted_top)}</b></p><p className="mt-1">Terpakai: Bottom <b>{formatNumber(detail.consumed_bottom)}</b> · Top <b>{formatNumber(detail.consumed_top)}</b> · Kembali: <b>{formatNumber(detail.returned_bottom + detail.returned_top)}</b> · Dibawa: <b>{formatNumber(detail.retained_bottom + detail.retained_top)}</b></p></div>
                </div>;
              })}</div>
              {closing.notes && <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">Catatan: {closing.notes}</p>}
            </article>;
          })}
        </div>}
      </section>
    </div>
  );
}

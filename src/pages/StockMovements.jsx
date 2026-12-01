import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Package,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { sortLocations } from "../lib/locations";

const numberFormat = new Intl.NumberFormat("id-ID");
const formatNumber = (value) => numberFormat.format(Number(value) || 0);
const formatDate = (value) => value
  ? new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
  : "-";
const createLine = () => ({ key: `${Date.now()}-${Math.random()}`, item_id: "", itemSearch: "", bottom_qty: "0", top_qty: "0", notes: "" });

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
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState({ type: "", message: "" });
  const [mode, setMode] = useState("machine_issue");
  const [sourceLocationId, setSourceLocationId] = useState("");
  const [destinationLocationId, setDestinationLocationId] = useState("");
  const [shift, setShift] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState([createLine()]);
  const [selectedIssueId, setSelectedIssueId] = useState("");
  const [returnAmounts, setReturnAmounts] = useState({});
  const [historySearch, setHistorySearch] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [itemResult, locationResult, balanceResult, movementResult, detailResult, userResult] = await Promise.all([
        supabase.from("item_catalog").select("id, brand, size, size_code, gsm, no_material, is_active").eq("is_active", true).order("brand").order("size"),
        supabase.from("locations").select("id, code, description, location_type, is_active"),
        supabase.from("inventory_balances").select("item_id, location_id, bottom_good, top_good"),
        supabase.from("inventory_movements").select("*").order("created_at", { ascending: false }).limit(500),
        supabase.from("inventory_movement_details").select("*").order("line_no"),
        supabase.from("transaction_user_directory").select("id, full_name, username"),
      ]);
      for (const result of [itemResult, locationResult, balanceResult, movementResult, detailResult, userResult]) {
        if (result.error) throw result.error;
      }

      setItems(itemResult.data || []);
      setLocations(sortLocations(locationResult.data || []));
      setBalances(balanceResult.data || []);
      setMovements(movementResult.data || []);
      setDetails(detailResult.data || []);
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
  const openIssues = useMemo(() => movements.filter(
    (movement) => movement.movement_type === "machine_issue" && movement.status === "open",
  ), [movements]);
  const selectedIssue = openIssues.find((movement) => String(movement.id) === String(selectedIssueId));
  const selectedIssueDetails = selectedIssue ? detailMap.get(String(selectedIssue.id)) || [] : [];
  const storageLocations = locations.filter((location) => location.is_active && location.location_type !== "machine");
  const machineLocations = locations.filter((location) => location.is_active && location.location_type === "machine");
  const temporaryLocation = locations.find((location) => location.code === "PENERIMAAN");

  function updateLine(key, patch) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  }

  function resetMovementForm() {
    setLines([createLine()]);
    setNotes("");
    setShift("");
    setDestinationLocationId("");
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setNotice({ type: "", message: "" });
    if (nextMode === "machine_close") {
      setSelectedIssueId("");
      setReturnAmounts({});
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
      setNotice({ type: "error", message: "Pilih shift pengiriman." });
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
      payload.push({ item_id: Number(line.item_id), bottom_qty: bottom, top_qty: top, notes: line.notes.trim() || null });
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
      const { error } = await supabase.rpc("create_inventory_movement", {
        p_movement_type: mode,
        p_source_location_id: Number(sourceLocationId),
        p_destination_location_id: Number(destinationLocationId),
        p_shift: mode === "machine_issue" ? shift : null,
        p_notes: notes.trim() || null,
        p_details: payload,
      });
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

  function selectIssue(issueId) {
    setSelectedIssueId(issueId);
    const issueDetails = detailMap.get(String(issueId)) || [];
    setReturnAmounts(Object.fromEntries(issueDetails.map((detail) => [String(detail.id), { bottom_qty: "", top_qty: "" }])));
  }

  async function closeMachineIssue(event) {
    event.preventDefault();
    setNotice({ type: "", message: "" });
    if (!selectedIssue) {
      setNotice({ type: "error", message: "Pilih pengiriman ke mesin yang akan ditutup." });
      return;
    }
    const payload = [];
    for (const [index, detail] of selectedIssueDetails.entries()) {
      const amounts = returnAmounts[String(detail.id)] || {};
      if (amounts.bottom_qty === "" || amounts.top_qty === "") {
        setNotice({ type: "error", message: `Masukkan hasil hitung Bottom dan Top pada item baris ${index + 1}. Isi 0 jika tidak tersisa.` });
        return;
      }
      const bottom = Number(amounts.bottom_qty);
      const top = Number(amounts.top_qty);
      if (!Number.isInteger(bottom) || !Number.isInteger(top) || bottom < 0 || top < 0 || bottom > detail.bottom_qty || top > detail.top_qty) {
        setNotice({ type: "error", message: `Jumlah sisa pada baris ${index + 1} tidak valid atau melebihi jumlah pengiriman.` });
        return;
      }
      payload.push({ source_detail_id: detail.id, bottom_qty: bottom, top_qty: top });
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc("close_machine_movement", {
        p_movement_id: selectedIssue.id,
        p_details: payload,
        p_notes: null,
      });
      if (error) throw error;
      setNotice({ type: "success", message: "Shift ditutup. Sisa masuk ke PENERIMAAN dan pemakaian tercatat otomatis." });
      setSelectedIssueId("");
      setReturnAmounts({});
      await loadData();
    } catch (error) {
      setNotice({ type: "error", message: error.message || "Penutupan shift gagal disimpan." });
    } finally {
      setSaving(false);
    }
  }

  const visibleHistory = movements.filter((movement) => {
    const source = locationMap.get(String(movement.source_location_id));
    const destination = locationMap.get(String(movement.destination_location_id));
    const query = historySearch.trim().toLowerCase();
    if (!query) return true;
    return [movement.movement_no, source?.code, destination?.code, movement.notes]
      .filter(Boolean).join(" ").toLowerCase().includes(query);
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#548C20]"><ArrowLeftRight size={23} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Pergerakan Stok</h1>
            <p className="mt-1 text-sm text-gray-500">Kirim ke mesin, tutup shift, dan pindahkan stok antar lokasi.</p>
          </div>
        </div>
        <button type="button" onClick={loadData} disabled={loading} aria-label="Refresh pergerakan stok" title="Refresh" className="rounded-lg border border-gray-300 bg-white p-2.5 text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button>
      </header>

      {notice.message && <div role="status" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${notice.type === "success" ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-700"}`}>
        {notice.type === "success" ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <AlertCircle size={18} className="mt-0.5 shrink-0" />}
        <span>{notice.message}</span><button type="button" onClick={() => setNotice({ type: "", message: "" })} className="ml-auto" aria-label="Tutup pemberitahuan"><X size={16} /></button>
      </div>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Pengiriman menunggu tutup shift</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(openIssues.length)}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Saldo Bottom di mesin</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(balances.filter((row) => locationMap.get(String(row.location_id))?.location_type === "machine").reduce((sum, row) => sum + Number(row.bottom_good || 0), 0))}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Saldo Top di mesin</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(balances.filter((row) => locationMap.get(String(row.location_id))?.location_type === "machine").reduce((sum, row) => sum + Number(row.top_good || 0), 0))}</p></div>
      </div>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="grid grid-cols-3 border-b border-gray-200">
          <button type="button" onClick={() => changeMode("machine_issue")} className={`flex items-center justify-center gap-2 px-2 py-3 text-xs font-semibold sm:text-sm ${mode === "machine_issue" ? "border-b-2 border-[#80D927] text-gray-900" : "text-gray-500"}`}><Send size={16} /> Kirim ke Mesin</button>
          <button type="button" onClick={() => changeMode("machine_close")} className={`flex items-center justify-center gap-2 px-2 py-3 text-xs font-semibold sm:text-sm ${mode === "machine_close" ? "border-b-2 border-[#80D927] text-gray-900" : "text-gray-500"}`}><ClipboardCheck size={16} /> Tutup Shift</button>
          <button type="button" onClick={() => changeMode("transfer")} className={`flex items-center justify-center gap-2 px-2 py-3 text-xs font-semibold sm:text-sm ${mode === "transfer" ? "border-b-2 border-[#80D927] text-gray-900" : "text-gray-500"}`}><ArrowLeftRight size={16} /> Pindah Lokasi</button>
        </div>

        {mode === "machine_close" ? <form onSubmit={closeMachineIssue} className="space-y-4 p-4 sm:p-5">
          <div>
            <h2 className="font-semibold text-gray-900">Hitung sisa akhir shift</h2>
            <p className="mt-1 text-xs text-gray-500">Pilih pengiriman mesin, lalu catat sisa fisik. Sistem mengembalikan sisa ke PENERIMAAN dan menghitung pemakaian.</p>
          </div>
          <label className="block text-sm font-medium text-gray-700">Pengiriman terbuka
            <select value={selectedIssueId} onChange={(event) => selectIssue(event.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm">
              <option value="">Pilih nomor transaksi / mesin</option>
              {openIssues.map((issue) => <option key={issue.id} value={String(issue.id)}>{issue.movement_no} · {locationMap.get(String(issue.destination_location_id))?.description || locationMap.get(String(issue.destination_location_id))?.code} · {issue.shift} · {formatDate(issue.created_at)}</option>)}
            </select>
          </label>
          {selectedIssue && <div className="space-y-3">
            <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600">Asal: <b>{locationMap.get(String(selectedIssue.source_location_id))?.code}</b> · Mesin: <b>{locationMap.get(String(selectedIssue.destination_location_id))?.description}</b> · Shift: <b>{selectedIssue.shift}</b></div>
            {selectedIssueDetails.map((detail) => {
              const item = itemMap.get(String(detail.item_id));
              const amount = returnAmounts[String(detail.id)] || { bottom_qty: "", top_qty: "" };
              const consumedBottom = Math.max(0, Number(detail.bottom_qty) - (Number(amount.bottom_qty) || 0));
              const consumedTop = Math.max(0, Number(detail.top_qty) - (Number(amount.top_qty) || 0));
              return <div key={detail.id} className="rounded-lg border border-gray-200 p-3">
                <p className="text-sm font-semibold text-gray-900">{item ? `${item.brand} – ${item.size}` : `Item #${detail.item_id}`}</p>
                <p className="mt-1 text-xs text-gray-500">Dikirim: Bottom {formatNumber(detail.bottom_qty)} · Top {formatNumber(detail.top_qty)}</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <label className="text-xs font-medium text-gray-600">Sisa Bottom
                    <input type="number" min="0" max={detail.bottom_qty} step="1" value={amount.bottom_qty} onChange={(event) => setReturnAmounts((current) => ({ ...current, [String(detail.id)]: { ...current[String(detail.id)], bottom_qty: event.target.value } }))} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                  </label>
                  <label className="text-xs font-medium text-gray-600">Sisa Top
                    <input type="number" min="0" max={detail.top_qty} step="1" value={amount.top_qty} onChange={(event) => setReturnAmounts((current) => ({ ...current, [String(detail.id)]: { ...current[String(detail.id)], top_qty: event.target.value } }))} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                  </label>
                </div>
                <p className="mt-2 text-xs text-gray-500">Pemakaian terhitung: Bottom {formatNumber(consumedBottom)} · Top {formatNumber(consumedTop)}</p>
              </div>;
            })}
          </div>}
          <button type="submit" disabled={saving || loading || !selectedIssue} className="inline-flex items-center gap-2 rounded-lg bg-[#80D927] px-4 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C21F] disabled:opacity-50"><ClipboardCheck size={16} />{saving ? "Menyimpan..." : "Simpan Hasil Hitung"}</button>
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
            {mode === "machine_issue" && <label className="text-xs font-semibold text-gray-600">Shift *
              <select value={shift} onChange={(event) => setShift(event.target.value)} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="">Pilih shift</option><option>Shift 1</option><option>Shift 2</option></select>
            </label>}
            <label className={`text-xs font-semibold text-gray-600 ${mode === "machine_issue" ? "sm:col-span-2" : ""}`}>Catatan
              <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Opsional" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal" />
            </label>
          </div>

          <div className="space-y-3">
            {lines.map((line, index) => {
              const term = line.itemSearch.trim().toLowerCase();
              const suggestions = term ? items.filter((item) => [item.brand, item.size, item.size_code, item.no_material].filter(Boolean).join(" ").toLowerCase().includes(term)).slice(0, 8) : [];
              const item = itemMap.get(String(line.item_id));
              const available = balanceMap.get(`${line.item_id}:${sourceLocationId}`) || { bottom: 0, top: 0 };
              return <div key={line.key} className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-gray-50/60 p-3 sm:grid-cols-6">
                <div className="relative sm:col-span-3">
                  <label className="text-xs font-semibold text-gray-600">Item {index + 1} *</label>
                  <div className="relative mt-1.5"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={line.itemSearch} onChange={(event) => updateLine(line.key, { itemSearch: event.target.value, item_id: "" })} placeholder={item ? `${item.brand} – ${item.size}` : "Cari brand / size / material"} className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-9 pr-3 text-sm" /></div>
                  {term && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg">{suggestions.length ? suggestions.map((option) => <button type="button" key={option.id} onClick={() => updateLine(line.key, { item_id: String(option.id), itemSearch: "" })} className="block w-full border-b border-gray-100 px-3 py-2 text-left last:border-0 hover:bg-green-50"><span className="block text-xs font-semibold text-gray-800">{option.brand} – {option.size}</span><span className="text-[10px] text-gray-500">GSM {option.gsm || "-"} · Material {option.no_material || "-"}</span></button>) : <p className="p-3 text-xs text-gray-500">Item tidak ditemukan.</p>}</div>}
                  {item && <p className="mt-1 text-[10px] text-gray-500">Tersedia di asal: Bottom {formatNumber(available.bottom)} · Top {formatNumber(available.top)}</p>}
                </div>
                <label className="text-xs font-semibold text-gray-600 sm:col-span-1">Bottom *<input type="number" min="0" step="1" value={line.bottom_qty} onChange={(event) => updateLine(line.key, { bottom_qty: event.target.value })} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal" /></label>
                <label className="text-xs font-semibold text-gray-600 sm:col-span-1">Top *<input type="number" min="0" step="1" value={line.top_qty} onChange={(event) => updateLine(line.key, { top_qty: event.target.value })} className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal" /></label>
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
          <div><h2 className="font-semibold text-gray-900">Riwayat Pergerakan</h2><p className="mt-1 text-xs text-gray-500">Termasuk jumlah dikirim, sisa kembali, dan pemakaian per shift.</p></div>
          <div className="relative w-full sm:max-w-sm"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} placeholder="Cari nomor atau lokasi" className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm" /></div>
        </div>
        {loading ? <div className="p-10 text-center text-sm text-gray-500">Memuat pergerakan stok...</div> : visibleHistory.length === 0 ? <div className="p-10 text-center"><Package className="mx-auto text-gray-300" size={32} /><p className="mt-2 text-sm text-gray-500">Belum ada pergerakan stok.</p></div> : <div className="space-y-3 p-4">
          {visibleHistory.map((movement) => {
            const source = locationMap.get(String(movement.source_location_id));
            const destination = locationMap.get(String(movement.destination_location_id));
            const rows = detailMap.get(String(movement.id)) || [];
            const isIssue = movement.movement_type === "machine_issue";
            const isClose = movement.movement_type === "machine_close";
            const typeName = isIssue ? "Kirim ke mesin" : isClose ? "Tutup shift / pengembalian" : "Pindah lokasi";
            return <article key={movement.id} className="overflow-hidden rounded-lg border border-gray-200">
              <div className="flex flex-col gap-2 bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3"><span className="rounded-lg bg-white p-2 text-[#548C20]">{isClose ? <ArrowDownLeft size={17} /> : isIssue ? <ArrowUpRight size={17} /> : <ArrowLeftRight size={17} />}</span><div>
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-gray-900">{movement.movement_no}</span><span className="rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-semibold text-gray-700">{typeName}</span>{isIssue && <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${movement.status === "open" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`}>{movement.status === "open" ? "Menunggu tutup shift" : "Shift ditutup"}</span>}</div>
                  <p className="mt-1 text-xs text-gray-700">{source?.description || source?.code} <span className="px-1 text-gray-400">→</span> {destination?.description || destination?.code}</p>
                  <p className="mt-1 text-[11px] text-gray-500">Dibuat oleh {userName(userMap.get(movement.created_by), movement.created_by)} · {formatDate(movement.created_at)}{movement.shift ? ` · ${movement.shift}` : ""}</p>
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
              {isIssue && movement.status === "open" && <p className="border-t border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800"><Clock3 size={13} className="mr-1 inline" />Belum ditutup: stok masih tercatat di saldo mesin.</p>}
            </article>;
          })}
        </div>}
      </section>
    </div>
  );
}

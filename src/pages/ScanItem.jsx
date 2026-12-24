import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeftRight, Camera, PackageMinus, PackagePlus, PencilLine, Printer, QrCode, RefreshCw, Search, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import { sortLocations } from "../lib/locations";
import LabelPrintDialog from "../components/LabelPrintDialog";
import NoticeDialog from "../components/NoticeDialog";
import NumericInput from "../components/NumericInput";
import QrScanner from "../components/QrScanner";
import LocationPicker from "../components/LocationPicker";
import { labelFromParams, labelParams, parseLabelQr, stockLabelCode } from "../lib/qr";
import { matchesSearch } from "../lib/search";

function formatNumber(value) {
  return Number(value || 0).toLocaleString("id-ID");
}

const QR_STOCK_ROLES = ["super_admin", "supporting_admin", "supporting_operator"];

function toQty(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

function ActionDialog({ title, subtitle, busy, onClose, onSubmit, submitLabel, children }) {
  return createPortal(
    <div className="fixed inset-0 z-[105] flex items-end justify-center bg-black/50 sm:items-center sm:p-3" role="dialog" aria-modal="true">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        className="sheet-up max-h-[95dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-800">{title}</h2>
            {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="ui-btn rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Tutup"><X size={18} /></button>
        </div>
        {children}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="ui-btn flex-1 rounded-xl border border-gray-300 px-4 py-3 text-sm font-medium text-gray-700">Batal</button>
          <button type="submit" disabled={busy} className="ui-btn flex-[2] rounded-xl bg-[#80D927] px-4 py-3 text-base font-bold text-[#17220C] disabled:opacity-50">{busy ? "Menyimpan..." : submitLabel}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

const fieldClass = "w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base";

export default function ScanItem() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const canManage = QR_STOCK_ROLES.includes(profile?.role);
  const [allLocations, setAllLocations] = useState([]);
  const [action, setAction] = useState(null); // { type: "move" | "adjust", row }
  const [actionForm, setActionForm] = useState({});
  const [saving, setSaving] = useState(false);
  const itemId = searchParams.get("item");
  const moveMode = searchParams.get("action") === "move";

  const [scanningRequested, setScanningRequested] = useState(!itemId);
  const scanning = scanningRequested || !itemId;
  const setScanning = setScanningRequested;
  const [manualId, setManualId] = useState("");
  const [catalog, setCatalog] = useState([]);
  const [pickAction, setPickAction] = useState(null); // "move" | "adjust" | "print" saat item ada di >1 lokasi
  const autoOpenedRef = useRef("");
  const [item, setItem] = useState(null);
  const [balances, setBalances] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({ type: "", message: "" });
  const [labelJob, setLabelJob] = useState(null);
  const closeNotice = useCallback(() => setNotice({ type: "", message: "" }), []);

  const openItem = useCallback((id, label = null) => {
    setScanning(false);
    setPickAction(null);
    setManualId("");
    navigate(`/scan?${labelParams(label || { itemId: id })}${moveMode ? "&action=move" : ""}`);
  }, [navigate, moveMode]);

  // Daftar item untuk pencarian manual (tanpa scan).
  useEffect(() => {
    let active = true;
    supabase.from("item_catalog").select("id, brand, size, size_code, gsm, ream_per_box, no_material").eq("is_active", true).order("brand").order("size")
      .then(({ data }) => { if (active) setCatalog(data || []); });
    return () => { active = false; };
  }, []);

  const manualMatches = useMemo(() => {
    const keyword = manualId.trim();
    if (!keyword || /^\d+$/.test(keyword)) return [];
    return catalog.filter((entry) => matchesSearch([entry.brand, entry.size, entry.size_code, entry.gsm, entry.no_material], keyword)).slice(0, 15);
  }, [catalog, manualId]);

  const handleScanResult = useCallback((text) => {
    const label = parseLabelQr(text);
    if (label) {
      if (navigator.vibrate) navigator.vibrate(60);
      openItem(label.itemId, label);
    } else {
      setScanning(false);
      setNotice({ type: "error", message: "QR ini bukan label CCBOX." });
    }
  }, [openItem]);

  const loadItem = useCallback(async (id) => {
    setLoading(true);
    try {
      const [itemResult, balanceResult, locationResult] = await Promise.all([
        supabase.from("item_catalog").select("id, brand, size, size_code, gsm, ream_per_box, no_material, is_active").eq("id", id).maybeSingle(),
        supabase.from("inventory_balances").select("location_id, bottom_good, top_good").eq("item_id", id),
        supabase.from("locations").select("id, code, description, location_type, is_active"),
      ]);
      if (itemResult.error) throw itemResult.error;
      if (balanceResult.error) throw balanceResult.error;
      if (locationResult.error) throw locationResult.error;
      if (!itemResult.data) {
        setItem(null);
        setBalances([]);
        setNotice({ type: "error", message: `Item #${id} tidak ditemukan.` });
        return;
      }
      const locations = sortLocations(locationResult.data || []);
      const order = new Map(locations.map((location, index) => [location.id, index]));
      const byId = new Map(locations.map((location) => [location.id, location]));
      const rows = (balanceResult.data || [])
        .filter((row) => Number(row.bottom_good) + Number(row.top_good) > 0)
        .map((row) => ({ ...row, location: byId.get(row.location_id) }))
        .sort((a, b) => (order.get(a.location_id) ?? 0) - (order.get(b.location_id) ?? 0));
      setItem(itemResult.data);
      setBalances(rows);
      setAllLocations(locations.filter((location) => location.is_active && location.location_type !== "machine"));
    } catch (error) {
      setNotice({ type: "error", message: `Gagal memuat item: ${error?.message || error}` });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (itemId) loadItem(itemId);
  }, [itemId, loadItem]);

  // Mode "Pindah Lokasi" dari aksi cepat: setelah item terbaca, langsung buka form pindah.
  useEffect(() => {
    if (!moveMode || loading || !item || !canManage) return;
    if (autoOpenedRef.current === String(item.id)) return;
    autoOpenedRef.current = String(item.id);
    if (balances.length === 1) openAction("move", balances[0]);
    else if (balances.length > 1) setPickAction("move");
  }, [moveMode, loading, item, balances, canManage]);

  function printRow(row) {
    setLabelJob({
      code: stockLabelCode(row.location_id, item.id),
      item,
      bottom: row.bottom_good,
      top: row.top_good,
      line: row.location?.code || "",
      locationId: row.location_id,
      heading: `Stok di ${row.location?.code || row.location_id}`,
    });
  }

  // Tombol aksi besar: jika item hanya ada di 1 lokasi langsung jalan, jika lebih minta pilih lokasi.
  function startAction(type) {
    if (balances.length === 0) {
      setNotice({ type: "error", message: "Item ini tidak punya stok di lokasi mana pun." });
      return;
    }
    if (balances.length === 1) {
      setPickAction(null);
      if (type === "print") printRow(balances[0]);
      else openAction(type, balances[0]);
      return;
    }
    setPickAction(type);
  }

  function chooseRow(row) {
    const type = pickAction;
    setPickAction(null);
    if (type === "print") printRow(row);
    else openAction(type, row);
  }

  function openAction(type, row) {
    setAction({ type, row });
    setActionForm(type === "move"
      ? { destination: "", bottom: String(row.bottom_good), top: String(row.top_good), notes: "" }
      : { bottom: String(row.bottom_good), top: String(row.top_good), reason: "" });
  }

  async function submitAction() {
    const { type, row } = action;
    const bottom = toQty(actionForm.bottom);
    const top = toQty(actionForm.top);
    if (bottom === null || top === null) {
      setNotice({ type: "error", message: "Bottom dan Top harus angka bulat, tidak negatif." });
      return;
    }
    let rpc;
    let job;
    if (type === "move") {
      if (!actionForm.destination) {
        setNotice({ type: "error", message: "Pilih lokasi tujuan." });
        return;
      }
      if (bottom + top === 0) {
        setNotice({ type: "error", message: "Isi jumlah yang dipindah." });
        return;
      }
      if (bottom > Number(row.bottom_good) || top > Number(row.top_good)) {
        setNotice({ type: "error", message: "Jumlah melebihi stok di lokasi asal." });
        return;
      }
      const destination = allLocations.find((location) => String(location.id) === actionForm.destination);
      rpc = supabase.rpc("transfer_item_location", {
        p_item_id: Number(item.id),
        p_source_location_id: row.location_id,
        p_destination_location_id: Number(actionForm.destination),
        p_bottom_qty: bottom,
        p_top_qty: top,
        p_notes: actionForm.notes.trim() || null,
      });
      job = { item, bottom, top, line: destination?.code || "", locationId: actionForm.destination, heading: `Dipindah ke ${destination?.code || "-"}`, message: `Item berhasil dipindah dari ${row.location?.code} ke ${destination?.code}.\nBottom ${formatNumber(bottom)} · Top ${formatNumber(top)}` };
    } else {
      if (!actionForm.reason.trim()) {
        setNotice({ type: "error", message: "Alasan koreksi wajib diisi." });
        return;
      }
      if (bottom === Number(row.bottom_good) && top === Number(row.top_good)) {
        setNotice({ type: "error", message: "Jumlah baru sama dengan saldo saat ini." });
        return;
      }
      rpc = supabase.rpc("create_inventory_adjustment", {
        p_item_id: Number(item.id),
        p_location_id: row.location_id,
        p_new_bottom: bottom,
        p_new_top: top,
        p_reason: actionForm.reason.trim(),
      });
      job = { item, bottom, top, line: row.location?.code || "", locationId: row.location_id, heading: `Saldo baru di ${row.location?.code || "-"}`, message: `Saldo di ${row.location?.code} dikoreksi menjadi Bottom ${formatNumber(bottom)} · Top ${formatNumber(top)}.` };
    }

    setSaving(true);
    try {
      const { error } = await rpc;
      if (error) throw error;
      setAction(null);
      setNotice({ type: "success", message: job.message });
      if (job.bottom + job.top > 0) {
        setLabelJob({ ...job, code: stockLabelCode(job.locationId, job.item.id) });
      }
      await loadItem(item.id);
    } catch (error) {
      setNotice({ type: "error", message: error?.message || String(error) });
    } finally {
      setSaving(false);
    }
  }

  const totalBottom = balances.reduce((sum, row) => sum + Number(row.bottom_good || 0), 0);
  const totalTop = balances.reduce((sum, row) => sum + Number(row.top_good || 0), 0);

  const pickLabels = { move: "pindah", adjust: "koreksi", print: "cetak labelnya" };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`rounded-xl p-2.5 ${moveMode ? "bg-[#B08A5A]/15 text-[#7A5A35]" : "bg-green-50 text-[#426f21]"}`}>{moveMode ? <ArrowLeftRight size={25} /> : <QrCode size={25} />}</div>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">{moveMode ? "Pindah Lokasi" : "Scan QR"}</h1>
            <p className="text-sm text-gray-500">{moveMode ? "Scan label item yang akan dipindah." : "Scan label untuk melihat stok item."}</p>
          </div>
        </div>
        {!scanning && (
          <button type="button" onClick={() => setScanning(true)} className="ui-btn inline-flex items-center gap-2 rounded-lg bg-[#D4A017] px-3 py-2.5 text-sm font-semibold text-[#2B2005]">
            <Camera size={17} /> Scan
          </button>
        )}
      </div>

      {scanning && (
        <section className="space-y-3 rounded-xl border bg-white p-4">
          <QrScanner onResult={handleScanResult} />
          <form
            className="relative"
            onSubmit={(event) => {
              event.preventDefault();
              const keyword = manualId.trim();
              if (/^\d+$/.test(keyword)) openItem(keyword);
              else if (manualMatches.length === 1) openItem(manualMatches[0].id);
            }}
          >
            <Search size={16} className="absolute left-3 top-3.5 text-gray-400" />
            <input value={manualId} onChange={(event) => setManualId(event.target.value)} enterKeyHint="search" placeholder="Atau cari item: brand / size / GSM / nomor item" className="w-full rounded-lg border border-gray-300 py-3 pl-9 pr-3 text-sm outline-none focus:border-[#80D927]" />
            {manualMatches.length > 0 && (
              <div className="mt-1 max-h-72 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
                {manualMatches.map((entry) => (
                  <button key={entry.id} type="button" onClick={() => openItem(entry.id)} className="ui-btn flex w-full flex-col border-b border-gray-100 px-3 py-2.5 text-left last:border-0 hover:bg-green-50">
                    <span className="text-sm font-semibold text-gray-800">{entry.brand} – {entry.size}{entry.size_code ? ` (${entry.size_code})` : ""}</span>
                    <span className="text-xs text-gray-500">GSM {entry.gsm ?? "-"} · {entry.ream_per_box ?? "-"} R/B · Material {entry.no_material || "-"} · #{entry.id}</span>
                  </button>
                ))}
              </div>
            )}
            {manualId.trim() && !/^\d+$/.test(manualId.trim()) && manualMatches.length === 0 && <p className="mt-1 text-xs text-gray-500">Item tidak ditemukan.</p>}
          </form>
          {itemId && (
            <button type="button" onClick={() => setScanning(false)} className="ui-btn w-full rounded-lg border px-3 py-2.5 text-sm text-gray-700">Batal</button>
          )}
        </section>
      )}

      {!scanning && itemId && (
        <section className="space-y-4 rounded-xl border bg-white p-4">
          {loading && <p className="text-sm text-gray-500">Memuat item...</p>}
          {!loading && item && (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-gray-400">ITEM #{item.id}</p>
                  <h2 className="text-lg font-bold text-gray-800">{item.brand}</h2>
                  <p className="text-sm text-gray-600">
                    {item.size}{item.size_code ? ` (${item.size_code})` : ""} · {item.gsm} GSM · {item.ream_per_box} R/B
                  </p>
                </div>
                <button type="button" onClick={() => loadItem(item.id)} className="ui-btn rounded-lg border p-2 text-gray-600" aria-label="Muat ulang"><RefreshCw size={16} /></button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Total Bottom</p><p className="text-xl font-bold">{formatNumber(totalBottom)}</p></div>
                <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Total Top</p><p className="text-xl font-bold">{formatNumber(totalTop)}</p></div>
              </div>

              {pickAction && (
                <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-[#B08A5A] bg-[#B08A5A]/10 px-3 py-2.5 text-sm font-semibold text-[#5E4528]">
                  <span>Pilih lokasi asal yang mau {pickLabels[pickAction]} 👇</span>
                  <button type="button" onClick={() => setPickAction(null)} className="ui-btn rounded-lg p-1 text-[#7A5A35]" aria-label="Batal pilih"><X size={16} /></button>
                </div>
              )}

              <div>
                <p className="mb-2 text-sm font-semibold text-gray-700">Stok per lokasi</p>
                {balances.length === 0 && <p className="text-sm text-gray-500">Tidak ada stok di lokasi mana pun.</p>}
                <ul className="divide-y rounded-lg border">
                  {balances.map((row) => (
                    <li key={row.location_id} className={`flex items-center justify-between gap-3 p-3 ${pickAction ? "bg-[#B08A5A]/10" : ""}`}>
                      <div>
                        <p className="font-semibold text-gray-800">{row.location?.code || `Lokasi ${row.location_id}`}</p>
                        <p className="text-xs text-gray-500">
                          Bottom {formatNumber(row.bottom_good)} · Top {formatNumber(row.top_good)}
                        </p>
                      </div>
                      {pickAction ? (
                        <button type="button" onClick={() => chooseRow(row)} className="ui-btn shrink-0 rounded-lg bg-[#8F6D43] px-4 py-2.5 text-sm font-bold text-white">Pilih</button>
                      ) : (
                        <button type="button" onClick={() => printRow(row)} title="Cetak label" className="ui-btn inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-medium text-gray-700"><Printer size={15} /> Cetak</button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              {canManage && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-gray-500">Mau apa?</p>
                  <button type="button" onClick={() => startAction("move")} className="ui-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#8F6D43] py-3.5 text-base font-bold text-white shadow-md"><ArrowLeftRight size={20} /> Pindah Lokasi</button>
                  <button type="button" onClick={() => navigate(`/stock-out?${labelParams(labelFromParams(searchParams) || { itemId: item.id })}`)} className="ui-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#A9472A] py-3.5 text-base font-bold text-white shadow-md"><PackageMinus size={20} /> Stok Out item ini</button>
                  <div className="grid grid-cols-3 gap-2">
                    <button type="button" onClick={() => navigate(`/stock-in?item=${item.id}`)} className="ui-btn flex flex-col items-center gap-1 rounded-xl border-2 border-gray-200 py-2.5 text-xs font-semibold text-gray-700"><PackagePlus size={18} className="text-[#556B2F]" /> Stok In</button>
                    <button type="button" onClick={() => startAction("adjust")} className="ui-btn flex flex-col items-center gap-1 rounded-xl border-2 border-gray-200 py-2.5 text-xs font-semibold text-gray-700"><PencilLine size={18} className="text-amber-600" /> Koreksi saldo</button>
                    <button type="button" onClick={() => startAction("print")} className="ui-btn flex flex-col items-center gap-1 rounded-xl border-2 border-gray-200 py-2.5 text-xs font-semibold text-gray-700"><Printer size={18} /> Cetak ulang</button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {action?.type === "move" && (
        <ActionDialog
          title="Pindah Lokasi"
          subtitle={`${item?.brand} · dari ${action.row.location?.code} (Bottom ${formatNumber(action.row.bottom_good)} · Top ${formatNumber(action.row.top_good)})`}
          busy={saving}
          onClose={() => setAction(null)}
          onSubmit={submitAction}
          submitLabel="Pindahkan"
        >
          <div className="block space-y-1 text-sm">
            <span className="font-medium">Lokasi tujuan</span>
            <LocationPicker
              title="Pilih lokasi tujuan"
              placeholder="Pilih lokasi tujuan"
              value={actionForm.destination}
              onChange={(value) => setActionForm((f) => ({ ...f, destination: value }))}
              options={allLocations.filter((location) => location.id !== action.row.location_id).map((location) => ({ value: String(location.id), code: location.code, description: location.description }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-sm"><span className="font-medium">Bottom dipindah</span><NumericInput className={fieldClass} value={actionForm.bottom} onChange={(event) => setActionForm((f) => ({ ...f, bottom: event.target.value }))} /></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Top dipindah</span><NumericInput className={fieldClass} value={actionForm.top} onChange={(event) => setActionForm((f) => ({ ...f, top: event.target.value }))} /></label>
          </div>
          <label className="block space-y-1 text-sm"><span className="font-medium">Catatan (opsional)</span><input className={fieldClass} value={actionForm.notes} onChange={(event) => setActionForm((f) => ({ ...f, notes: event.target.value }))} /></label>
        </ActionDialog>
      )}

      {action?.type === "adjust" && (
        <ActionDialog
          title="Koreksi Saldo"
          subtitle={`${item?.brand} · ${action.row.location?.code} (saat ini Bottom ${formatNumber(action.row.bottom_good)} · Top ${formatNumber(action.row.top_good)})`}
          busy={saving}
          onClose={() => setAction(null)}
          onSubmit={submitAction}
          submitLabel="Simpan koreksi"
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-sm"><span className="font-medium">Bottom baru</span><NumericInput className={fieldClass} value={actionForm.bottom} onChange={(event) => setActionForm((f) => ({ ...f, bottom: event.target.value }))} /></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Top baru</span><NumericInput className={fieldClass} value={actionForm.top} onChange={(event) => setActionForm((f) => ({ ...f, top: event.target.value }))} /></label>
          </div>
          <label className="block space-y-1 text-sm"><span className="font-medium">Alasan koreksi (wajib)</span><textarea rows={2} className={fieldClass} value={actionForm.reason} onChange={(event) => setActionForm((f) => ({ ...f, reason: event.target.value }))} /></label>
          <p className="text-xs text-gray-500">Saldo di lokasi ini akan diganti dengan angka baru dan tercatat di riwayat koreksi.</p>
        </ActionDialog>
      )}

      {labelJob && <LabelPrintDialog job={labelJob} onClose={() => setLabelJob(null)} />}
      <NoticeDialog type={notice.type} message={notice.message} onClose={closeNotice} />
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeftRight, Camera, PencilLine, Printer, QrCode, RefreshCw, Search, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import { sortLocations } from "../lib/locations";
import StickerPrintDialog from "../components/StickerPrintDialog";
import NoticeDialog from "../components/NoticeDialog";
import NumericInput from "../components/NumericInput";

function formatNumber(value) {
  return Number(value || 0).toLocaleString("id-ID");
}

// Ambil item_id dari isi QR: URL ".../scan?item=12" atau angka saja.
function parseItemIdFromQr(text) {
  const raw = String(text || "").trim();
  if (/^\d+$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    const id = url.searchParams.get("item");
    if (id && /^\d+$/.test(id)) return id;
  } catch {
    // bukan URL
  }
  return null;
}

const QR_STOCK_ROLES = ["super_admin", "supporting_admin", "supporting_operator"];

function toQty(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

function ActionDialog({ title, subtitle, busy, onClose, onSubmit, submitLabel, children }) {
  return createPortal(
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        className="max-h-[95vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-800">{title}</h2>
            {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Tutup"><X size={18} /></button>
        </div>
        {children}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700">Batal</button>
          <button type="submit" disabled={busy} className="flex-1 rounded-lg bg-[#80D927] px-4 py-2.5 text-sm font-semibold text-[#17220C] disabled:opacity-50">{busy ? "Menyimpan..." : submitLabel}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

const fieldClass = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm";

function QrScanner({ onResult }) {
  const videoRef = useRef(null);
  const [status, setStatus] = useState("starting");

  useEffect(() => {
    let stream;
    let stopped = false;
    let timer;

    async function start() {
      if (!("BarcodeDetector" in window)) {
        setStatus("unsupported");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) return;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        setStatus("scanning");
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video);
            if (codes.length) {
              onResult(codes[0].rawValue);
              return;
            }
          } catch {
            // frame belum siap
          }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch (error) {
        setStatus(error?.name === "NotAllowedError" ? "denied" : "error");
      }
    }

    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onResult]);

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl bg-black">
        <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
        <div className="pointer-events-none absolute inset-[18%] rounded-xl border-4 border-white/80" />
      </div>
      {status === "starting" && <p className="text-center text-sm text-gray-500">Membuka kamera...</p>}
      {status === "scanning" && <p className="text-center text-sm text-gray-500">Arahkan kamera ke QR stiker.</p>}
      {status === "unsupported" && <p className="text-center text-sm text-amber-700">Browser ini tidak mendukung scan QR. Gunakan Chrome Android, atau ketik nomor item di bawah.</p>}
      {status === "denied" && <p className="text-center text-sm text-red-700">Izin kamera ditolak. Izinkan kamera untuk situs ini di pengaturan Chrome.</p>}
      {status === "error" && <p className="text-center text-sm text-red-700">Kamera tidak bisa dibuka.</p>}
    </div>
  );
}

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

  const [scanning, setScanning] = useState(!itemId);
  const [manualId, setManualId] = useState("");
  const [item, setItem] = useState(null);
  const [balances, setBalances] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({ type: "", message: "" });
  const [stickerJob, setStickerJob] = useState(null);
  const closeNotice = useCallback(() => setNotice({ type: "", message: "" }), []);

  const openItem = useCallback((id) => {
    setScanning(false);
    navigate(`/scan?item=${id}`);
  }, [navigate]);

  const handleScanResult = useCallback((text) => {
    const id = parseItemIdFromQr(text);
    if (id) {
      if (navigator.vibrate) navigator.vibrate(60);
      openItem(id);
    } else {
      setScanning(false);
      setNotice({ type: "error", message: "QR ini bukan stiker item CCBOX." });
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
      job = { item, bottom, top, heading: `Dipindah ke ${destination?.code || "-"}`, message: `Item berhasil dipindah dari ${row.location?.code} ke ${destination?.code}.\nBottom ${formatNumber(bottom)} · Top ${formatNumber(top)}` };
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
      job = { item, bottom, top, heading: `Saldo baru di ${row.location?.code || "-"}`, message: `Saldo di ${row.location?.code} dikoreksi menjadi Bottom ${formatNumber(bottom)} · Top ${formatNumber(top)}.` };
    }

    setSaving(true);
    try {
      const { error } = await rpc;
      if (error) throw error;
      setAction(null);
      setNotice({ type: "success", message: job.message });
      if (job.bottom + job.top > 0) {
        setStickerJob({ item: job.item, bottom: job.bottom, top: job.top, heading: job.heading });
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

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]"><QrCode size={25} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Scan QR</h1>
            <p className="text-sm text-gray-500">Scan stiker untuk melihat stok item.</p>
          </div>
        </div>
        {!scanning && (
          <button type="button" onClick={() => setScanning(true)} className="inline-flex items-center gap-2 rounded-lg bg-[#80D927] px-3 py-2.5 text-sm font-semibold text-[#17220C]">
            <Camera size={17} /> Scan
          </button>
        )}
      </div>

      {scanning && (
        <section className="space-y-3 rounded-xl border bg-white p-4">
          <QrScanner onResult={handleScanResult} />
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (/^\d+$/.test(manualId.trim())) openItem(manualId.trim());
            }}
          >
            <input value={manualId} onChange={(event) => setManualId(event.target.value)} inputMode="numeric" placeholder="Atau ketik nomor item" className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            <button type="submit" className="rounded-lg border px-3 py-2 text-gray-700" aria-label="Buka item"><Search size={17} /></button>
          </form>
          {itemId && (
            <button type="button" onClick={() => setScanning(false)} className="w-full rounded-lg border px-3 py-2 text-sm text-gray-700">Batal</button>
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
                <button type="button" onClick={() => loadItem(item.id)} className="rounded-lg border p-2 text-gray-600" aria-label="Muat ulang"><RefreshCw size={16} /></button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Total Bottom</p><p className="text-xl font-bold">{formatNumber(totalBottom)}</p></div>
                <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Total Top</p><p className="text-xl font-bold">{formatNumber(totalTop)}</p></div>
              </div>

              <div>
                <p className="mb-2 text-sm font-semibold text-gray-700">Stok per lokasi</p>
                {balances.length === 0 && <p className="text-sm text-gray-500">Tidak ada stok di lokasi mana pun.</p>}
                <ul className="divide-y rounded-lg border">
                  {balances.map((row) => (
                    <li key={row.location_id} className="flex items-center justify-between gap-3 p-3">
                      <div>
                        <p className="font-semibold text-gray-800">{row.location?.code || `Lokasi ${row.location_id}`}</p>
                        <p className="text-xs text-gray-500">
                          Bottom {formatNumber(row.bottom_good)} · Top {formatNumber(row.top_good)}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                      {canManage && (
                        <>
                          <button type="button" onClick={() => openAction("move", row)} title="Pindah lokasi" className="rounded-lg border p-2 text-blue-700"><ArrowLeftRight size={17} /></button>
                          <button type="button" onClick={() => openAction("adjust", row)} title="Koreksi saldo" className="rounded-lg border p-2 text-amber-700"><PencilLine size={17} /></button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setStickerJob({
                          item,
                          bottom: row.bottom_good,
                          top: row.top_good,
                          heading: `Stok di ${row.location?.code || row.location_id}`,
                        })}
                        title="Cetak stiker"
                        className="rounded-lg border p-2 text-gray-700"
                      >
                        <Printer size={17} />
                      </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              {canManage && <p className="text-xs text-gray-400">Tombol biru = pindah lokasi, kuning = koreksi saldo, printer = cetak stiker.</p>}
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
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Lokasi tujuan</span>
            <select className={fieldClass} value={actionForm.destination} onChange={(event) => setActionForm((f) => ({ ...f, destination: event.target.value }))}>
              <option value="">Pilih lokasi</option>
              {allLocations.filter((location) => location.id !== action.row.location_id).map((location) => (
                <option key={location.id} value={location.id}>{location.code}{location.description ? ` - ${location.description}` : ""}</option>
              ))}
            </select>
          </label>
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

      {stickerJob && <StickerPrintDialog job={stickerJob} onClose={() => setStickerJob(null)} />}
      <NoticeDialog type={notice.type} message={notice.message} onClose={closeNotice} />
    </div>
  );
}

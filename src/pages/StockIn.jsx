
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownToLine,
  Search,
  RefreshCw,
  Pencil,
  Ban,
  X,
  Save,
  PackagePlus,
  Printer,
  QrCode,
  ChevronDown,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import LocationPicker from "../components/LocationPicker";
import ScanItemDialog from "../components/ScanItemDialog";
import NoticeDialog from "../components/NoticeDialog";
import { supabase } from "../lib/supabase";
import { matchesSearch } from "../lib/search";
import { useAuth } from "../context/AuthContext";
import { sortLocations } from "../lib/locations";
import CurrentShiftHistory from "../components/CurrentShiftHistory";
import NumericInput from "../components/NumericInput";
import LabelPrintDialog from "../components/LabelPrintDialog";
import { stockLabelCode } from "../lib/qr";

const initialForm = {
  item_id: "",
  bottom_qty: "0",
  top_qty: "0",
  received_from: "",
  reference: "",
  notes: "",
  reason: "",
};

function formatDate(value) {
  if (!value) return "-";

  return new Date(value).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("id-ID");
}

function getErrorMessage(error) {
  return error?.message || "Terjadi kesalahan. Silakan coba kembali.";
}

export default function StockIn() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [locations, setLocations] = useState([]);
  const [transactionUsers, setTransactionUsers] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [showForm, setShowForm] = useState(true);
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [preferredLocationId, setPreferredLocationId] = useState("");
  const [locationsReady, setLocationsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [editingId, setEditingId] = useState(null);
  const [voidingTransaction, setVoidingTransaction] = useState(null);
  const [voidReason, setVoidReason] = useState("");
  const [searchItem, setSearchItem] = useState("");
  const [searchHistory, setSearchHistory] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [notice, setNotice] = useState({ type: "", message: "" });
  const [labelJob, setLabelJob] = useState(null);
  const closeNotice = useCallback(() => setNotice({ type: "", message: "" }), []);
  const [scanOpen, setScanOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  const loadData = useCallback(async () => {
    setLoading(true);

    try {
      const [itemsResult, locationsResult, transactionsResult, usersResult] = await Promise.all([
        supabase
          .from("item_catalog")
          .select(
            "id, brand, size, gsm, ream_per_box, sheets_per_ream, size_code, no_material, no_sc, is_active"
          )
          .eq("is_active", true)
          .order("brand", { ascending: true })
          .order("size", { ascending: true }),

        supabase
          .from("locations")
          .select("id, code, description, is_active, location_type")
          .order("code", { ascending: true }),

        supabase
          .from("stock_in_transactions")
          .select("*")
          .order("created_at", { ascending: false }),

        supabase
          .from("transaction_user_directory")
          .select("id, full_name, username"),
      ]);

      if (itemsResult.error) throw itemsResult.error;
      if (locationsResult.error) throw locationsResult.error;
      if (transactionsResult.error) throw transactionsResult.error;
      if (usersResult.error) throw usersResult.error;

      setItems(itemsResult.data || []);
      setLocations(sortLocations((locationsResult.data || []).filter((location) => location.location_type !== "machine")));
      setLocationsReady(true);
      setTransactions(transactionsResult.data || []);
      setTransactionUsers(usersResult.data || []);
    } catch (error) {
      setNotice({
        type: "error",
        message: `Gagal memuat data: ${getErrorMessage(error)}`,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Muat preferensi lokasi berdasarkan akun yang sedang login.
  // Default pertama kali adalah lokasi berkode PENERIMAAN.
  useEffect(() => {
    if (!locationsReady || !user?.id) return;

    const activeLocations = locations.filter((location) => location.is_active);
    const defaultLocation = activeLocations.find(
      (location) => location.code === "PENERIMAAN"
    );
    const storageKey = `stock_in_last_location_${user.id}`;
    const savedLocationId = window.localStorage.getItem(storageKey);
    const savedLocationIsValid = activeLocations.some(
      (location) => String(location.id) === String(savedLocationId)
    );
    const initialLocationId = savedLocationIsValid
      ? String(savedLocationId)
      : defaultLocation
        ? String(defaultLocation.id)
        : "";

    setPreferredLocationId(initialLocationId);
    setSelectedLocationId(initialLocationId);
  }, [locationsReady, locations, user?.id]);

  function handleLocationChange(value) {
    setSelectedLocationId(value);

    // Perubahan lokasi saat koreksi hanya berlaku untuk transaksi tersebut.
    // Preferensi operator hanya berubah ketika mengisi transaksi baru.
    if (!editingId && user?.id && value) {
      setPreferredLocationId(value);
      window.localStorage.setItem(`stock_in_last_location_${user.id}`, value);
    }
  }

  const itemMap = useMemo(() => {
    return new Map(items.map((item) => [String(item.id), item]));
  }, [items]);

  const locationMap = useMemo(() => {
    return new Map(locations.map((location) => [String(location.id), location]));
  }, [locations]);

  const transactionUserMap = useMemo(() => new Map(
    transactionUsers.map((transactionUser) => [transactionUser.id, transactionUser]),
  ), [transactionUsers]);

  const filteredItems = useMemo(() => {
    if (!searchItem.trim()) return items.slice(0, 30);

    return items
      .filter((item) => matchesSearch([
        item.brand,
        item.size,
        item.size_code,
        item.no_material,
        item.no_sc,
        item.gsm,
      ], searchItem))
      .slice(0, 50);
  }, [items, searchItem]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((transaction) => {
      const item = itemMap.get(String(transaction.item_id));
      const location = locationMap.get(String(transaction.location_id));

      const matchesSearchQuery = matchesSearch([
        transaction.transaction_no,
        location?.code,
        location?.description,
        transaction.received_from,
        transaction.reference,
        transaction.notes,
        item?.brand,
        item?.size,
        item?.size_code,
        item?.no_material,
        item?.no_sc,
      ], searchHistory);
      const matchesStatus =
        statusFilter === "all" || transaction.status === statusFilter;

      return matchesSearchQuery && matchesStatus;
    });
  }, [transactions, itemMap, locationMap, searchHistory, statusFilter]);

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const resetForm = useCallback(() => {
    setForm(initialForm);
    setEditingId(null);
    setSelectedLocationId(preferredLocationId);
    setSearchItem("");
    setShowForm(false);
  }, [preferredLocationId]);

  useEffect(() => {
    if (!showForm || saving) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") resetForm();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showForm, saving, resetForm]);

  function openCreateForm() {
    setForm(initialForm);
    setEditingId(null);
    setSelectedLocationId(preferredLocationId);
    setSearchItem("");
    setShowForm(true);
  }

  function startEdit(transaction) {
    if (transaction.status !== "posted") return;

    setEditingId(transaction.id);
    setSelectedLocationId(String(transaction.location_id || ""));
    setForm({
      item_id: String(transaction.item_id),
      bottom_qty: String(transaction.bottom_qty),
      top_qty: String(transaction.top_qty),
      received_from: transaction.received_from || "",
      reference: transaction.reference || "",
      notes: transaction.notes || "",
      reason: "",
    });

    setSearchItem("");
    setNotice({ type: "", message: "" });
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setNotice({ type: "", message: "" });

    const bottomQty = Number(form.bottom_qty);
    const topQty = Number(form.top_qty);

    if (!selectedLocationId) {
      setNotice({ type: "error", message: "Pilih lokasi Stock In terlebih dahulu." });
      return;
    }

    if (!form.item_id) {
      setNotice({ type: "error", message: "Pilih Brand dan Size terlebih dahulu." });
      return;
    }

    if (
      !Number.isInteger(bottomQty) ||
      !Number.isInteger(topQty) ||
      bottomQty < 0 ||
      topQty < 0 ||
      bottomQty + topQty <= 0
    ) {
      setNotice({
        type: "error",
        message: "Jumlah Bottom dan Top harus bilangan bulat, tidak negatif, dan total lebih dari nol.",
      });
      return;
    }

    if (editingId && !form.reason.trim()) {
      setNotice({
        type: "error",
        message: "Alasan koreksi wajib diisi.",
      });
      return;
    }

    setSaving(true);

    try {
      const commonPayload = {
        p_location_id: Number(selectedLocationId),
        p_item_id: Number(form.item_id),
        p_bottom_qty: bottomQty,
        p_top_qty: topQty,
        p_received_from: form.received_from.trim() || null,
        p_reference: form.reference.trim() || null,
        p_notes: form.notes.trim() || null,
      };

      let result;

      if (editingId) {
        result = await supabase.rpc("update_stock_in", {
          p_transaction_id: editingId,
          ...commonPayload,
          p_reason: form.reason.trim(),
        });
      } else {
        result = await supabase.rpc("create_stock_in", commonPayload);
      }

      if (result.error) throw result.error;

      const savedItem = itemMap.get(String(form.item_id));
      if (!editingId && savedItem) {
        // Kode label memakai nomor transaksi, sama dengan cetak ulang dari riwayat.
        const { data: saved } = await supabase
          .from("stock_in_transactions")
          .select("transaction_no")
          .eq("created_by", user.id)
          .eq("item_id", Number(form.item_id))
          .eq("location_id", Number(selectedLocationId))
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        setLabelJob({
          item: savedItem,
          bottom: bottomQty,
          top: topQty,
          line: locations.find((location) => String(location.id) === String(selectedLocationId))?.code || "",
          locationId: selectedLocationId,
          code: saved?.transaction_no || stockLabelCode(selectedLocationId, form.item_id),
          heading: "Stock In tersimpan. Cetak label untuk barang ini.",
        });
      }

      setNotice({
        type: "success",
        message: editingId
          ? "Transaksi Stock In berhasil dikoreksi."
          : "Stock In berhasil disimpan.",
      });

      resetForm();
      await loadData();
    } catch (error) {
      setNotice({
        type: "error",
        message: getErrorMessage(error),
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleVoid() {
    if (!voidingTransaction) return;

    if (!voidReason.trim()) {
      setNotice({
        type: "error",
        message: "Alasan pembatalan wajib diisi.",
      });
      return;
    }

    setSaving(true);

    try {
      const { error } = await supabase.rpc("void_stock_in", {
        p_transaction_id: voidingTransaction.id,
        p_reason: voidReason.trim(),
      });

      if (error) throw error;

      setVoidingTransaction(null);
      setVoidReason("");
      setNotice({
        type: "success",
        message: "Transaksi berhasil dibatalkan.",
      });

      await loadData();
    } catch (error) {
      setNotice({
        type: "error",
        message: getErrorMessage(error),
      });
    } finally {
      setSaving(false);
    }
  }

  const selectedItem = itemMap.get(String(form.item_id));

  // Dibuka dari hasil Scan ("Stok In item ini"): item langsung terisi.
  const prefillItemId = searchParams.get("item");
  useEffect(() => {
    if (!prefillItemId || !items.length) return;
    if (itemMap.has(String(prefillItemId))) {
      setEditingId(null);
      setForm({ ...initialForm, item_id: String(prefillItemId) });
      setSearchItem("");
      setShowForm(true);
    } else {
      setNotice({ type: "error", message: `Item #${prefillItemId} tidak ditemukan atau tidak aktif.` });
    }
    setSearchParams({}, { replace: true });
  }, [prefillItemId, items, itemMap, setSearchParams]);

  function handleScannedItem(id) {
    setScanOpen(false);
    if (!itemMap.has(String(id))) {
      setNotice({ type: "error", message: `Item #${id} tidak ditemukan atau tidak aktif.` });
      return;
    }
    updateForm("item_id", String(id));
    setSearchItem("");
  }

  const postedCount = transactions.filter(
    (transaction) => transaction.status === "posted"
  ).length;

  const voidCount = transactions.filter(
    (transaction) => transaction.status === "void"
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]">
            <ArrowDownToLine size={25} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Stock In</h1>
            <p className="mt-1 text-sm text-gray-500">
              Pencatatan penerimaan material Supporting Carton Box.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={openCreateForm} className="inline-flex items-center gap-2 rounded-lg bg-[#80D927] px-3 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C21F]"><PackagePlus size={17} /> Stock In</button>
          <button type="button" onClick={loadData} disabled={loading} aria-label="Refresh Stock In" title="Refresh" className="inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white p-2.5 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <NoticeDialog type={notice.type} message={notice.message} onClose={closeNotice} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-500">Total Transaksi</p>
          <p className="mt-1 text-2xl font-bold text-gray-800">
            {formatNumber(transactions.length)}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-500">Transaksi Posted</p>
          <p className="mt-1 text-2xl font-bold text-green-700">
            {formatNumber(postedCount)}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-500">Transaksi Void</p>
          <p className="mt-1 text-2xl font-bold text-red-600">
            {formatNumber(voidCount)}
          </p>
        </div>
      </div>

      {showForm && createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="stock-in-dialog-title" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) resetForm(); }}>
      <section className="h-full w-full max-w-5xl overflow-y-auto bg-white shadow-2xl sm:h-auto sm:max-h-[94dvh] sm:rounded-xl sm:border sm:border-gray-200">
        <div className="sticky top-0 z-20 flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-4 py-3 sm:px-5 sm:py-4">
          <div>
            <h2 id="stock-in-dialog-title" className="font-semibold text-gray-800">
              {editingId ? "Koreksi Stock In" : "Form Stock In"}
            </h2>
            <p className="mt-1 text-xs text-gray-500">
              {editingId
                ? "Periksa lokasi transaksi sebelum menyimpan koreksi."
                : "Isi lokasi penerimaan, item, dan jumlah barang yang diterima."}
            </p>
          </div>

          <button type="button" onClick={resetForm} className="shrink-0 rounded-lg p-2 text-gray-600 hover:bg-gray-100" aria-label="Tutup form Stock In" title="Tutup"><X size={20} /></button>
        </div>


        <CurrentShiftHistory type="stock_in" transactions={transactions} itemMap={itemMap} locationMap={locationMap} userMap={transactionUserMap} />

        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-600">
              Lokasi Stock In <span className="text-red-500">*</span>
            </label>
            <LocationPicker
              className="py-3"
              title="Pilih lokasi Stock In"
              placeholder={locationsReady ? "Pilih lokasi Stock In" : "Memuat lokasi..."}
              value={selectedLocationId}
              onChange={handleLocationChange}
              disabled={saving || !locationsReady}
              options={locations
                .filter((location) => location.is_active || String(location.id) === selectedLocationId)
                .map((location) => ({
                  value: String(location.id),
                  code: location.code,
                  description: `${location.description || ""}${!location.is_active ? " (Tidak aktif)" : ""}`,
                  disabled: !location.is_active,
                }))}
            />
            <p className="mt-1.5 text-xs text-gray-500">
              {editingId
                ? "Lokasi ini adalah lokasi transaksi yang sedang dikoreksi. Perubahan akan dicatat dalam audit."
                : "Lokasi pilihan akan digunakan untuk transaksi berikutnya dan diingat per akun operator."}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-600">
              Cari Brand / Size / No Material
            </label>
            <div className="flex gap-2">
            <div className="relative flex-1">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                value={searchItem}
                onChange={(event) => setSearchItem(event.target.value)}
                placeholder="Ketik nama Brand, Size, GSM, atau No Material..."
                className={`w-full rounded-lg border border-gray-300 py-3 pl-9 pr-3 text-sm outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20 ${selectedItem && !searchItem ? "brand-item-selected-field" : ""}`}
              />
            </div>
            <button type="button" onClick={() => setScanOpen(true)} disabled={saving} className="ui-btn inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#D4A017] px-3.5 text-sm font-bold text-[#2B2005] disabled:opacity-50" aria-label="Scan stiker untuk isi item"><QrCode size={18} /> Scan</button>
            </div>

            {(!selectedItem || searchItem.trim()) && <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border border-gray-200">
              {filteredItems.length === 0 ? (
                <p className="p-4 text-sm text-gray-500">
                  Item tidak ditemukan.
                </p>
              ) : (
                filteredItems.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => {
                      updateForm("item_id", String(item.id));
                      setSearchItem("");
                    }}
                    className={`brand-item-option flex w-full flex-col border-b border-gray-100 px-3 py-2.5 text-left last:border-0 hover:bg-gray-50 ${
                      String(form.item_id) === String(item.id)
                        ? "brand-item-option-selected"
                        : ""
                    }`}
                  >
                    <span className="text-sm font-semibold text-gray-800">
                      {item.brand} – {item.size}
                      {item.size_code ? ` (${item.size_code})` : ""}
                    </span>
                    <span className="mt-0.5 text-xs text-gray-500">
                      GSM {item.gsm ?? "-"} · {item.ream_per_box ?? "-"} Ream/Box
                      {item.no_material ? ` · Material: ${item.no_material}` : ""}
                    </span>
                  </button>
                ))
              )}
            </div>}

            {selectedItem && (
              <div className="brand-item-summary mt-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm">
                {!searchItem.trim() && <button type="button" onClick={() => updateForm("item_id", "")} className="ui-btn float-right text-xs font-semibold text-green-800 underline">Ganti</button>}
                <p className="font-semibold text-green-900">
                  {selectedItem.brand} – {selectedItem.size}
                  {selectedItem.size_code ? ` (${selectedItem.size_code})` : ""}
                </p>
                <p className="mt-1 text-xs text-green-800">
                  GSM {selectedItem.gsm ?? "-"} ·{" "}
                  {selectedItem.ream_per_box ?? "-"} Ream/Box · Material{" "}
                  {selectedItem.no_material || "-"}
                </p>
              </div>
            )}
          </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-600">
                Jumlah Bottom
              </label>
              <NumericInput
                min="0"
                step="1"
                value={form.bottom_qty}
                onChange={(event) =>
                  updateForm("bottom_qty", event.target.value)
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-3 text-center text-lg font-bold outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-600">
                Jumlah Top
              </label>
              <NumericInput
                min="0"
                step="1"
                value={form.top_qty}
                onChange={(event) => updateForm("top_qty", event.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-3 text-center text-lg font-bold outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
                required
              />
            </div>
          </div>

          <details className="rounded-lg border border-gray-200 px-3 py-2" open={Boolean(form.received_from || form.reference || form.notes) || undefined}>
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-gray-600">Diterima dari, no. referensi & catatan (opsional)<ChevronDown size={16} /></summary>
            <div className="mt-3 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-600">
                Diterima Dari
              </label>
              <input
                value={form.received_from}
                onChange={(event) =>
                  updateForm("received_from", event.target.value)
                }
                placeholder="Nama supplier / bagian pengirim"
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-600">
                No. Referensi
              </label>
              <input
                value={form.reference}
                onChange={(event) =>
                  updateForm("reference", event.target.value)
                }
                placeholder="No. surat jalan / dokumen"
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-600">
              Catatan
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(event) => updateForm("notes", event.target.value)}
              placeholder="Catatan tambahan (opsional)"
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
            />
          </div>

            </div>
          </details>

          {editingId && (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">
                Alasan Koreksi <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={2}
                value={form.reason}
                onChange={(event) => updateForm("reason", event.target.value)}
                placeholder="Jelaskan alasan perubahan transaksi..."
                className="w-full rounded-lg border border-amber-300 px-3 py-3 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                required
              />
            </div>
          )}

          <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-col-reverse gap-2 border-t border-gray-200 bg-white px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-6px_16px_rgba(0,0,0,0.06)] sm:flex-row sm:justify-end">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-gray-300 px-5 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Batal
              </button>
            )}

            <button
              type="submit"
              disabled={saving || loading || !locationsReady || !selectedLocationId}
              className="ui-btn inline-flex items-center justify-center gap-2 rounded-xl bg-[#6B8735] px-6 py-3.5 text-base font-bold text-white hover:bg-[#556B2F] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {editingId ? <Save size={18} /> : <PackagePlus size={18} />}
              {saving
                ? "Menyimpan..."
                : editingId
                  ? "Simpan Koreksi"
                  : "Simpan Stock In"}
            </button>
          </div>
        </form>
      </section></div>, document.body)}

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="font-semibold text-gray-800">Riwayat Stock In</h2>
          <p className="mt-1 text-xs text-gray-500">
            Daftar penerimaan barang, termasuk transaksi yang sudah dibatalkan.
          </p>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                value={searchHistory}
                onChange={(event) => setSearchHistory(event.target.value)}
                placeholder="Cari nomor transaksi, Brand, Size, referensi..."
                className="w-full rounded-lg border border-gray-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#80D927]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#80D927]"
            >
              <option value="all">Semua Status</option>
              <option value="posted">Posted</option>
              <option value="void">Void</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500">
            Memuat riwayat Stock In...
          </div>
        ) : filteredTransactions.length === 0 ? (
          <div className="p-10 text-center">
            <ArrowDownToLine className="mx-auto text-gray-300" size={32} />
            <p className="mt-2 text-sm font-medium text-gray-600">
              Belum ada transaksi Stock In.
            </p>
          </div>
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full min-w-[1180px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Transaksi</th>
                  <th className="px-4 py-3">Brand / Size</th>
                  <th className="px-4 py-3">Lokasi</th>
                  <th className="px-4 py-3 text-right">Bottom</th>
                  <th className="px-4 py-3 text-right">Top</th>
                  <th className="px-4 py-3">Diterima Dari</th>
                  <th className="px-4 py-3">Referensi</th>
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredTransactions.map((transaction) => {
                  const item = itemMap.get(String(transaction.item_id));
                  const location = locationMap.get(String(transaction.location_id));
                  const creator = transactionUserMap.get(transaction.created_by);
                  const isPosted = transaction.status === "posted";

                  return (
                    <tr key={transaction.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-gray-800">
                          {transaction.transaction_no}
                        </p>
                        <p className="mt-1 text-xs text-gray-600">
                          Transaksi dibuat oleh <span className="font-medium">{creator?.full_name || (creator?.username ? `@${creator.username}` : transaction.created_by ? `Pengguna ${String(transaction.created_by).slice(0, 8)}` : "Pengguna tidak diketahui")}</span>
                        </p>
                        <p className="mt-0.5 text-[10px] text-gray-400">ID transaksi: {transaction.id}</p>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-800">
                          {item?.brand || "Item tidak ditemukan"}
                        </p>
                        <p className="mt-1 text-xs text-gray-500">
                          {item?.size || "-"}
                          {item?.size_code ? ` (${item.size_code})` : ""}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-800">
                          {location?.code || `ID ${transaction.location_id}`}
                        </p>
                        <p className="mt-1 text-xs text-gray-500">
                          {location?.description || "Lokasi tidak ditemukan"}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {formatNumber(transaction.bottom_qty)}
                      </td>

                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {formatNumber(transaction.top_qty)}
                      </td>

                      <td className="px-4 py-3 text-gray-600">
                        {transaction.received_from || "-"}
                      </td>

                      <td className="px-4 py-3 text-gray-600">
                        {transaction.reference || "-"}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap text-gray-600">
                        {formatDate(transaction.created_at)}
                      </td>

                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                            isPosted
                              ? "bg-green-100 text-green-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {isPosted ? "Posted" : "Void"}
                        </span>
                        {!isPosted && transaction.void_reason && (
                          <p
                            className="mt-1 max-w-40 truncate text-xs text-gray-500"
                            title={transaction.void_reason}
                          >
                            {transaction.void_reason}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        {isPosted ? (
                          <div className="flex items-center justify-center gap-1">
                            {item && (
                              <button
                                type="button"
                                onClick={() => setLabelJob({
                                  item,
                                  bottom: transaction.bottom_qty,
                                  top: transaction.top_qty,
                                  line: locations.find((location) => String(location.id) === String(transaction.location_id))?.code || "",
                                  locationId: transaction.location_id,
                                  code: transaction.transaction_no,
                                  heading: `Cetak ulang ${transaction.transaction_no}`,
                                })}
                                title="Cetak label"
                                className="rounded-lg p-2 text-gray-700 hover:bg-gray-100"
                              >
                                <Printer size={17} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startEdit(transaction)}
                              title="Koreksi transaksi"
                              className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                            >
                              <Pencil size={17} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setVoidingTransaction(transaction);
                                setVoidReason("");
                              }}
                              title="Batalkan transaksi"
                              className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                            >
                              <Ban size={17} />
                            </button>
                          </div>
                        ) : (
                          <span className="block text-center text-xs text-gray-400">
                            Tidak ada aksi
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
          Menampilkan {filteredTransactions.length} dari {transactions.length} transaksi.
        </div>
      </section>

      {voidingTransaction && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-gray-800">
                  Batalkan Stock In
                </h3>
                <p className="mt-1 text-xs text-gray-500">
                  {voidingTransaction.transaction_no}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVoidingTransaction(null)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
                aria-label="Tutup"
              >
                <X size={19} />
              </button>
            </div>

            <div className="space-y-3 p-5">
              <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                Pembatalan akan mengoreksi saldo Stock In melalui database.
                Transaksi tetap tersimpan dalam riwayat audit.
              </div>

              <label className="block text-sm font-medium text-gray-700">
                Alasan Pembatalan <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={3}
                value={voidReason}
                onChange={(event) => setVoidReason(event.target.value)}
                placeholder="Jelaskan alasan pembatalan..."
                className="w-full rounded-lg border border-gray-300 px-3 py-3 text-sm outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVoidingTransaction(null)}
                  className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  onClick={handleVoid}
                  disabled={saving || !voidReason.trim()}
                  className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {saving ? "Memproses..." : "Konfirmasi Void"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {scanOpen && <ScanItemDialog onDetected={handleScannedItem} onClose={() => setScanOpen(false)} />}
      {labelJob && (
        <LabelPrintDialog job={labelJob} onClose={() => setLabelJob(null)} />
      )}
    </div>
  );
}

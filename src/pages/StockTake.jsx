
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { sortLocations } from "../lib/locations";
import { matchesSearch } from "../lib/search";
import NumericInput from "../components/NumericInput";
import {
  ClipboardList,
  MapPin,
  RefreshCw,
  Lock,
  Save,
  Send,
  Package,
  Plus,
  X,
  Calendar,
  CheckSquare,
  Pencil,
  Trash2,
  Search,
  Layers,
  RotateCcw,
  History,
  AlertCircle,
  CheckCircle,
} from "lucide-react";

function getToday() {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

function emptyEntryForm() {
  return {
    itemId: "",
    brand: "",
    size: "",
    gsm: "",
    ream: "",
    bottom: "0",
    top: "0",
    notes: "",
  };
}

const STATUS_LABEL = {
  pending: "Belum dikerjakan",
  in_progress: "Sedang dikerjakan",
  awaiting_verification: "Menunggu verifikasi",
  returned_for_correction: "Dikembalikan untuk koreksi",
  verified: "Terverifikasi",
};

const STATUS_STYLE = {
  pending: "bg-gray-100 text-gray-700",
  in_progress: "bg-blue-100 text-blue-700",
  awaiting_verification: "bg-amber-100 text-amber-700",
  returned_for_correction: "bg-red-100 text-red-700",
  verified: "bg-green-100 text-green-700",
};

const AUDIT_LABEL = {
  RETURNED_FOR_CORRECTION: "Dikembalikan untuk koreksi",
  RESUMED_FOR_CORRECTION: "Koreksi dilanjutkan operator",
  SUBMITTED: "Dikirim untuk verifikasi",
  RESUBMITTED: "Dikirim ulang untuk verifikasi",
  VERIFIED: "Diverifikasi",
};

export default function StockTake() {
  const { user, profile, isAdmin } = useAuth();

  const isSuperAdmin = profile?.role === "super_admin";

  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState("");
  const [tasks, setTasks] = useState([]);
  const [locations, setLocations] = useState([]);
  const [items, setItems] = useState([]);
  const [entries, setEntries] = useState([]);
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [taskAudits, setTaskAudits] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [showSessionForm, setShowSessionForm] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [sessionDate, setSessionDate] = useState(getToday());
  const [sessionType, setSessionType] = useState("periodic");
  const [selectedLocationIds, setSelectedLocationIds] = useState([]);

  const [showEntryForm, setShowEntryForm] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [entryForm, setEntryForm] = useState(emptyEntryForm());
  const [itemSearch, setItemSearch] = useState("");

  const [showReturnForm, setShowReturnForm] = useState(false);
  const [returningTask, setReturningTask] = useState(null);
  const [returnReason, setReturnReason] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [
        sessionResult,
        taskResult,
        locationResult,
        itemResult,
      ] = await Promise.all([
        supabase
          .from("stocktake_sessions")
          .select("*")
          .order("stocktake_date", { ascending: false }),

        supabase
          .from("stocktake_location_tasks")
          .select("*")
          .order("id"),

        supabase
          .from("locations")
          .select("id, code, description, is_active")
          .eq("is_active", true)
          .order("code"),

        supabase
          .from("item_catalog")
          .select("id, brand, size, size_code, gsm, ream_per_box")
          .eq("is_active", true)
          .order("brand"),
      ]);

      if (sessionResult.error) throw sessionResult.error;
      if (taskResult.error) throw taskResult.error;
      if (locationResult.error) throw locationResult.error;
      if (itemResult.error) throw itemResult.error;

      setSessions(sessionResult.data || []);
      setTasks(taskResult.data || []);
      setLocations(sortLocations(locationResult.data || []));
      setItems(itemResult.data || []);

      setSelectedSession((current) => {
        if (current) return current;
        return sessionResult.data?.length
          ? String(sessionResult.data[0].id)
          : "";
      });
    } catch (err) {
      setError(err.message || "Gagal memuat data Stock Take.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadEntries = useCallback(async (taskId) => {
    if (!taskId) {
      setEntries([]);
      return;
    }

    const { data, error } = await supabase
      .from("stocktake_entries")
      .select("*")
      .eq("task_id", taskId)
      .order("id", { ascending: true });

    if (error) throw error;

    setEntries(data || []);
  }, []);

  const loadTaskAudits = useCallback(async (taskId) => {
    if (!taskId) {
      setTaskAudits([]);
      return;
    }

    const { data, error } = await supabase
      .from("stocktake_task_audit")
      .select("*")
      .eq("task_id", taskId)
      .order("changed_at", { ascending: false });

    if (error) throw error;

    setTaskAudits(data || []);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const sessionTasks = useMemo(
    () =>
      tasks.filter(
        (task) => String(task.session_id) === selectedSession
      ),
    [tasks, selectedSession]
  );

  const selectedTask = sessionTasks.find(
    (task) => task.id === selectedTaskId
  );

  const currentEntries = entries.map((entry) => ({
    ...entry,
    item: items.find(
      (item) => Number(item.id) === Number(entry.item_id)
    ),
  }));

  const itemBrands = [
    ...new Set(items.map((item) => item.brand).filter(Boolean)),
  ].sort();

  const itemSizes = [
    ...new Set(items.map((item) => item.size).filter(Boolean)),
  ].sort();

  const isMyTask =
    selectedTask?.claimed_by === user?.id &&
    selectedTask?.status === "in_progress";

  const completeCount = sessionTasks.filter(
    (task) => task.status === "verified"
  ).length;

  function getLocationName(locationId) {
    return (
      locations.find((location) => location.id === locationId)?.code ||
      `Lokasi #${locationId}`
    );
  }

  function clearMessages() {
    setError("");
    setMessage("");
  }

  async function refreshSelectedTask() {
    if (!selectedTaskId) return;

    await Promise.all([
      loadEntries(selectedTaskId),
      loadTaskAudits(selectedTaskId),
    ]);
  }

  function openSessionForm() {
    setSessionName(`Stock Take ${getToday()}`);
    setSessionDate(getToday());
    setSessionType("periodic");
    setSelectedLocationIds([]);
    clearMessages();
    setShowSessionForm(true);
  }

  function toggleLocation(locationId) {
    setSelectedLocationIds((previous) =>
      previous.includes(locationId)
        ? previous.filter((id) => id !== locationId)
        : [...previous, locationId]
    );
  }

  function toggleAllLocations() {
    if (selectedLocationIds.length === locations.length) {
      setSelectedLocationIds([]);
    } else {
      setSelectedLocationIds(locations.map((item) => item.id));
    }
  }

  async function createSession(event) {
    event.preventDefault();

    if (!isAdmin) return;

    if (!sessionName.trim()) {
      setError("Nama sesi wajib diisi.");
      return;
    }

    if (!sessionDate) {
      setError("Tanggal Stock Take wajib dipilih.");
      return;
    }

    if (!selectedLocationIds.length) {
      setError("Pilih minimal satu lokasi.");
      return;
    }

    setSaving(true);
    clearMessages();

    let newSessionId = null;

    try {
      const { data: newSession, error: sessionError } =
        await supabase
          .from("stocktake_sessions")
          .insert({
            name: sessionName.trim(),
            stocktake_date: sessionDate,
            stocktake_type: sessionType,
            status: "planned",
            created_by: user.id,
          })
          .select("id")
          .single();

      if (sessionError) throw sessionError;

      newSessionId = newSession.id;

      const taskRows = selectedLocationIds.map((locationId) => ({
        session_id: newSessionId,
        location_id: locationId,
        status: "pending",
      }));

      const { error: taskError } = await supabase
        .from("stocktake_location_tasks")
        .insert(taskRows);

      if (taskError) {
        const { error: cleanupError } = await supabase
          .from("stocktake_sessions")
          .delete()
          .eq("id", newSessionId);

        if (cleanupError) {
          throw new Error(
            `Sesi dibuat tetapi pembagian lokasi gagal: ${taskError.message}. Penghapusan sesi juga gagal: ${cleanupError.message}`
          );
        }

        throw taskError;
      }

      setShowSessionForm(false);
      setSelectedTaskId(null);
      setEntries([]);
      setTaskAudits([]);
      setSelectedSession(String(newSessionId));

      await loadData();

      setSelectedSession(String(newSessionId));
      setMessage(
        `Sesi berhasil dibuat dengan ${taskRows.length} lokasi.`
      );
    } catch (err) {
      setError(err.message || "Gagal membuat sesi Stock Take.");
    } finally {
      setSaving(false);
    }
  }

  async function claimLocation(task) {
    clearMessages();
    setSaving(true);

    try {
      const { error } = await supabase.rpc(
        "claim_stocktake_location",
        { p_task_id: task.id }
      );

      if (error) throw error;

      setSelectedTaskId(task.id);

      await Promise.all([
        loadEntries(task.id),
        loadTaskAudits(task.id),
        loadData(),
      ]);

      setMessage(
        task.status === "returned_for_correction"
          ? "Tugas berhasil dibuka kembali. Silakan lakukan koreksi."
          : "Lokasi berhasil diklaim."
      );
    } catch (err) {
      setError(err.message || "Gagal mengambil lokasi.");
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function openTask(task) {
    clearMessages();
    setSelectedTaskId(task.id);

    try {
      await Promise.all([
        loadEntries(task.id),
        loadTaskAudits(task.id),
      ]);
    } catch (err) {
      setError(err.message || "Gagal memuat catatan Stock Take.");
    }
  }

  function openAddEntry() {
    setEditingEntry(null);
    setEntryForm(emptyEntryForm());
    setItemSearch("");
    clearMessages();
    setShowEntryForm(true);
  }

  function openEditEntry(entry) {
    const item = items.find(
      (value) => Number(value.id) === Number(entry.item_id)
    );

    setEditingEntry(entry);

    setEntryForm({
      itemId: String(entry.item_id),
      brand: item?.brand || "",
      size: item?.size || "",
      gsm: String(item?.gsm ?? ""),
      ream: String(item?.ream_per_box ?? ""),
      bottom: String(entry.bottom_good ?? 0),
      top: String(entry.top_good ?? 0),
      notes: entry.notes || "",
    });

    setItemSearch("");
    clearMessages();
    setShowEntryForm(true);
  }

  function updateForm(field, value) {
    setEntryForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  const matchingItems = useMemo(() => {
    const brand = normalize(entryForm.brand);
    const size = normalize(entryForm.size);
    const gsm = Number(entryForm.gsm);
    const ream = Number(entryForm.ream);

    if (!brand || !size || !gsm || !ream) return [];

    return items.filter(
      (item) =>
        normalize(item.brand) === brand &&
        normalize(item.size) === size &&
        Number(item.gsm) === gsm &&
        Number(item.ream_per_box) === ream
    );
  }, [
    items,
    entryForm.brand,
    entryForm.size,
    entryForm.gsm,
    entryForm.ream,
  ]);

  const filteredItems = useMemo(() => {
    if (!itemSearch.trim()) return items.slice(0, 30);

    return items
      .filter((item) => matchesSearch([
        item.brand,
        item.size,
        item.size_code,
        item.gsm,
        item.no_material,
        item.no_sc,
      ], itemSearch))
      .slice(0, 50);
  }, [items, itemSearch]);

  function selectExistingItem(item) {
    setEntryForm((previous) => ({
      ...previous,
      itemId: String(item.id),
      brand: item.brand || "",
      size: item.size || "",
      gsm: String(item.gsm ?? ""),
      ream: String(item.ream_per_box ?? ""),
    }));

    setItemSearch("");
  }

  async function resolveItemId() {
    const brand = entryForm.brand.trim();
    const size = entryForm.size.trim();
    const gsm = Number(entryForm.gsm);
    const ream = Number(entryForm.ream);

    if (!brand || !size) {
      throw new Error("Brand dan Size wajib diisi.");
    }

    if (!Number.isFinite(gsm) || gsm <= 0) {
      throw new Error("GSM harus lebih besar dari 0.");
    }

    if (!Number.isFinite(ream) || ream <= 0) {
      throw new Error("Ream per Box harus lebih besar dari 0.");
    }

    const existing = items.find(
      (item) =>
        normalize(item.brand) === normalize(brand) &&
        normalize(item.size) === normalize(size) &&
        Number(item.gsm) === gsm &&
        Number(item.ream_per_box) === ream
    );

    if (existing) return Number(existing.id);

    const { data, error } = await supabase.rpc(
      "create_stocktake_item",
      {
        p_brand_name: brand,
        p_size_name: size,
        p_gsm: gsm,
        p_ream_per_box: ream,
      }
    );

    if (error) throw error;

    const itemId = Number(data);

    if (!itemId) {
      throw new Error("Gagal mendapatkan ID Master Barang.");
    }

    return itemId;
  }

  function validateQuantity(value, label) {
    if (value === "" || value === null || value === undefined) {
      throw new Error(`${label} wajib diisi. Isi 0 jika tidak ada.`);
    }

    const number = Number(value);

    if (!Number.isInteger(number) || number < 0) {
      throw new Error(
        `${label} harus berupa bilangan bulat minimal 0.`
      );
    }

    return number;
  }

  async function saveEntry(event) {
    event.preventDefault();

    if (!selectedTask || !isMyTask || !user) {
      setError("Anda tidak memiliki akses untuk mengubah catatan ini.");
      return;
    }

    setSaving(true);
    clearMessages();

    try {
      const itemId = await resolveItemId();

      const bottom = validateQuantity(
        entryForm.bottom,
        "Bottom Good"
      );

      const top = validateQuantity(entryForm.top, "Top Good");

      const payload = {
        item_id: itemId,
        bottom_good: bottom,
        top_good: top,
        notes: entryForm.notes.trim() || null,
        updated_by: user.id,
      };

      if (editingEntry) {
        const { error } = await supabase
          .from("stocktake_entries")
          .update(payload)
          .eq("id", editingEntry.id)
          .eq("task_id", selectedTask.id);

        if (error) throw error;

        setMessage("Catatan Stock Take berhasil diperbarui.");
      } else {
        const { error } = await supabase
          .from("stocktake_entries")
          .insert({
            ...payload,
            task_id: selectedTask.id,
            created_by: user.id,
          });

        if (error) throw error;

        setMessage("Barang berhasil ditambahkan ke daftar hitungan.");
      }

      setShowEntryForm(false);
      setEditingEntry(null);
      setEntryForm(emptyEntryForm());

      await Promise.all([
        loadEntries(selectedTask.id),
        loadData(),
      ]);
    } catch (err) {
      setError(err.message || "Gagal menyimpan catatan.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteEntry(entry) {
    if (!selectedTask || !isMyTask) return;

    const item = items.find(
      (value) => Number(value.id) === Number(entry.item_id)
    );

    const confirmed = window.confirm(
      `Hapus catatan ${item?.brand || "barang"} - ${
        item?.size_code || ""
      }?\n\nPenghapusan akan tercatat di audit trail.`
    );

    if (!confirmed) return;

    setSaving(true);
    clearMessages();

    try {
      const { error } = await supabase
        .from("stocktake_entries")
        .delete()
        .eq("id", entry.id)
        .eq("task_id", selectedTask.id);

      if (error) throw error;

      await Promise.all([
        loadEntries(selectedTask.id),
        loadData(),
      ]);

      setMessage(
        "Catatan dihapus dan riwayat penghapusan dicatat."
      );
    } catch (err) {
      setError(err.message || "Gagal menghapus catatan.");
    } finally {
      setSaving(false);
    }
  }

  async function saveEntries() {
    if (!selectedTask || !isMyTask) return;

    setSaving(true);
    clearMessages();

    try {
      await loadEntries(selectedTask.id);
      setMessage("Daftar catatan berhasil diperbarui.");
    } catch (err) {
      setError(err.message || "Gagal memuat catatan.");
    } finally {
      setSaving(false);
    }
  }

  async function submitLocation() {
    if (!selectedTask || !isMyTask) return;

    if (entries.length === 0) {
      setError("Tambahkan minimal satu catatan barang sebelum mengirim.");
      return;
    }

    const confirmed = window.confirm(
      `Kirim ${entries.length} catatan Stock Take lokasi ${getLocationName(
        selectedTask.location_id
      )} untuk verifikasi?\n\nSetelah dikirim, operator tidak dapat mengubah catatan.`
    );

    if (!confirmed) return;

    setSaving(true);
    clearMessages();

    try {
      const { error } = await supabase.rpc(
        "submit_stocktake_location",
        { p_task_id: selectedTask.id }
      );

      if (error) throw error;

      setSelectedTaskId(null);
      setEntries([]);
      setTaskAudits([]);

      await loadData();

      setMessage(
        "Hasil Stock Take berhasil dikirim untuk verifikasi."
      );
    } catch (err) {
      setError(err.message || "Gagal mengirim hasil Stock Take.");
    } finally {
      setSaving(false);
    }
  }

  function openReturnForm(task) {
    setReturningTask(task);
    setReturnReason("");
    clearMessages();
    setShowReturnForm(true);
  }

  async function returnLocationForCorrection(event) {
    event.preventDefault();

    if (!returningTask || !isSuperAdmin) return;

    const reason = returnReason.trim();

    if (!reason) {
      setError("Alasan pengembalian wajib diisi.");
      return;
    }

    setSaving(true);
    clearMessages();

    try {
      const { error } = await supabase.rpc(
        "return_stocktake_location_for_correction",
        {
          p_task_id: returningTask.id,
          p_reason: reason,
        }
      );

      if (error) throw error;

      setShowReturnForm(false);
      setReturningTask(null);
      setReturnReason("");

      if (selectedTaskId === returningTask.id) {
        setSelectedTaskId(null);
        setEntries([]);
        setTaskAudits([]);
      }

      await loadData();

      setMessage(
        `Tugas lokasi ${getLocationName(
          returningTask.location_id
        )} berhasil dikembalikan untuk koreksi.`
      );
    } catch (err) {
      setError(err.message || "Gagal mengembalikan tugas.");
    } finally {
      setSaving(false);
    }
  }

  async function verifyLocation(task) {
    if (!isSuperAdmin) return;

    const confirmed = window.confirm(
      `Verifikasi hasil Stock Take lokasi ${getLocationName(
        task.location_id
      )}?\n\nHasil hitung akan diproses sesuai jenis sesi Stock Take.`
    );

    if (!confirmed) return;

    setSaving(true);
    clearMessages();

    try {
      const { error } = await supabase.rpc(
        "verify_stocktake_location",
        { p_task_id: task.id }
      );

      if (error) throw error;

      await loadData();

      if (selectedTaskId === task.id) {
        await loadTaskAudits(task.id);
      }

      setMessage(
        "Lokasi berhasil diverifikasi. Ringkasan hasil hitung telah disimpan."
      );
    } catch (err) {
      setError(err.message || "Gagal melakukan verifikasi.");
    } finally {
      setSaving(false);
    }
  }

  const selectedSessionData = sessions.find(
    (session) => String(session.id) === selectedSession
  );

  const summary = currentEntries.reduce(
    (total, entry) => ({
      bottom: total.bottom + Number(entry.bottom_good || 0),
      top: total.top + Number(entry.top_good || 0),
    }),
    { bottom: 0, top: 0 }
  );

  const latestReturn = taskAudits.find(
    (audit) => audit.action === "RETURNED_FOR_CORRECTION"
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Stock Take
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Pencatatan stok fisik Bottom dan Top per lokasi.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <button
              onClick={openSessionForm}
              className="flex items-center gap-2 rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800"
            >
              <Plus size={17} />
              Buat Sesi Stock Take
            </button>
          )}

          <button
            onClick={async () => {
              await loadData();
              if (selectedTaskId) {
                await refreshSelectedTask();
              }
            }}
            disabled={loading || saving}
            className="flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {message && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          {message}
        </div>
      )}

      <div className="rounded-xl border bg-white p-4">
        <label className="mb-2 block text-sm font-medium text-gray-700">
          Sesi Stock Take
        </label>

        <select
          value={selectedSession}
          onChange={(event) => {
            setSelectedSession(event.target.value);
            setSelectedTaskId(null);
            setEntries([]);
            setTaskAudits([]);
            clearMessages();
          }}
          className="w-full rounded-lg border px-3 py-3"
        >
          <option value="">Pilih sesi Stock Take</option>
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>
              {session.name} — {session.stocktake_date}
            </option>
          ))}
        </select>

        {selectedSessionData && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-gray-50 p-3">
              <p className="text-xs text-gray-500">Total lokasi</p>
              <p className="text-xl font-bold">
                {sessionTasks.length}
              </p>
            </div>

            <div className="rounded-lg bg-gray-50 p-3">
              <p className="text-xs text-gray-500">Terverifikasi</p>
              <p className="text-xl font-bold text-green-700">
                {completeCount}
              </p>
            </div>

            <div className="col-span-2 rounded-lg bg-gray-50 p-3 sm:col-span-1">
              <p className="text-xs text-gray-500">
                Belum terverifikasi
              </p>
              <p className="text-xl font-bold">
                {sessionTasks.length - completeCount}
              </p>
            </div>
          </div>
        )}
      </div>

      {!loading && sessions.length === 0 && (
        <div className="rounded-xl border bg-white p-6 text-center">
          <ClipboardList
            className="mx-auto mb-3 text-gray-400"
            size={36}
          />
          <h2 className="font-semibold">
            Belum ada sesi Stock Take
          </h2>
          <p className="mt-2 text-sm text-gray-500">
            {isAdmin
              ? "Buat sesi Stock Take dan pilih lokasi yang akan dihitung."
              : "Admin belum membuat sesi Stock Take."}
          </p>
        </div>
      )}

      {selectedSession && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="space-y-3">
            <h2 className="font-semibold text-gray-800">
              Daftar Lokasi
            </h2>

            {sessionTasks.map((task) => {
              const isMine = task.claimed_by === user?.id;
              const locationName = getLocationName(task.location_id);

              return (
                <div
                  key={task.id}
                  className={`rounded-xl border bg-white p-4 ${
                    selectedTaskId === task.id
                      ? "border-green-500 ring-1 ring-green-500"
                      : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="text-gray-500" size={19} />
                      <span className="font-semibold">
                        {locationName}
                      </span>
                    </div>

                    <span
                      className={`rounded-full px-2 py-1 text-xs font-medium ${
                        STATUS_STYLE[task.status] ||
                        "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {STATUS_LABEL[task.status] || task.status}
                    </span>
                  </div>

                  {task.claimed_by && (
                    <p className="mt-2 text-xs text-gray-500">
                      {isMine
                        ? "Tugas ini menjadi tanggung jawab Anda"
                        : "Sudah diklaim petugas lain"}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {(task.status === "pending" ||
                      (task.status === "in_progress" && isMine)) && (
                      <button
                        onClick={() => claimLocation(task)}
                        disabled={saving}
                        className="rounded-lg bg-green-700 px-3 py-2 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50"
                      >
                        {isMine ? "Lanjutkan" : "Ambil lokasi"}
                      </button>
                    )}

                    {task.status === "returned_for_correction" && (
                      <>
                        {isMine && (
                          <button
                            onClick={() => claimLocation(task)}
                            disabled={saving}
                            className="flex items-center gap-2 rounded-lg bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
                          >
                            <RotateCcw size={15} />
                            Lanjutkan Koreksi
                          </button>
                        )}

                        <button
                          onClick={() => openTask(task)}
                          className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50"
                        >
                          Lihat Catatan
                        </button>
                      </>
                    )}

                    {task.status === "in_progress" && !isMine && (
                      <span className="flex items-center gap-1 text-xs text-gray-500">
                        <Lock size={14} />
                        Dikunci petugas lain
                      </span>
                    )}

                    {task.status === "awaiting_verification" && (
                      <>
                        <button
                          onClick={() => openTask(task)}
                          className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50"
                        >
                          Lihat catatan
                        </button>

                        {isSuperAdmin && (
                          <>
                            <button
                              onClick={() => openReturnForm(task)}
                              disabled={saving}
                              className="flex items-center gap-2 rounded-lg bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
                            >
                              <RotateCcw size={15} />
                              Kembalikan untuk Koreksi
                            </button>

                            <button
                              onClick={() => verifyLocation(task)}
                              disabled={saving}
                              className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                            >
                              Verifikasi
                            </button>
                          </>
                        )}
                      </>
                    )}

                    {task.status === "verified" && (
                      <button
                        onClick={() => openTask(task)}
                        className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50"
                      >
                        Lihat catatan
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {!loading && sessionTasks.length === 0 && (
              <div className="rounded-xl border bg-white p-5 text-sm text-gray-500">
                Belum ada lokasi yang ditugaskan pada sesi ini.
              </div>
            )}
          </div>

          <div className="space-y-4">
            {selectedTask ? (
              <>
                <div className="rounded-xl border bg-white p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Package className="text-green-700" />
                      <div>
                        <h2 className="font-semibold">
                          Stock Take{" "}
                          {getLocationName(selectedTask.location_id)}
                        </h2>
                        <p className="text-xs text-gray-500">
                          Petugas:{" "}
                          {profile?.full_name || user?.email || "-"}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`rounded-full px-2 py-1 text-xs font-medium ${
                        STATUS_STYLE[selectedTask.status] ||
                        "bg-gray-100"
                      }`}
                    >
                      {STATUS_LABEL[selectedTask.status] ||
                        selectedTask.status}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="rounded-lg bg-gray-50 p-3">
                      <p className="text-xs text-gray-500">Catatan</p>
                      <p className="text-lg font-bold">
                        {currentEntries.length}
                      </p>
                    </div>

                    <div className="rounded-lg bg-gray-50 p-3">
                      <p className="text-xs text-gray-500">Bottom</p>
                      <p className="text-lg font-bold">
                        {summary.bottom.toLocaleString("id-ID")}
                      </p>
                    </div>

                    <div className="rounded-lg bg-gray-50 p-3">
                      <p className="text-xs text-gray-500">Top</p>
                      <p className="text-lg font-bold">
                        {summary.top.toLocaleString("id-ID")}
                      </p>
                    </div>
                  </div>
                </div>

                {selectedTask.status === "returned_for_correction" && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                    <div className="flex items-center gap-2 font-semibold text-red-800">
                      <AlertCircle size={18} />
                      Tugas dikembalikan untuk koreksi
                    </div>

                    <p className="mt-2 text-sm text-red-800">
                      {latestReturn?.reason ||
                        "Periksa riwayat tugas untuk melihat alasan pengembalian."}
                    </p>

                    <p className="mt-2 text-xs text-red-700">
                      Tugas hanya dapat dilanjutkan oleh operator yang
                      sebelumnya mengerjakannya.
                    </p>
                  </div>
                )}

                {isMyTask && (
                  <button
                    onClick={openAddEntry}
                    disabled={saving}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-700 px-4 py-3 font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                  >
                    <Plus size={19} />
                    Tambah Barang
                  </button>
                )}

                {currentEntries.length === 0 ? (
                  <div className="rounded-xl border bg-white p-8 text-center">
                    <Layers
                      className="mx-auto mb-3 text-gray-400"
                      size={36}
                    />
                    <h3 className="font-semibold">
                      Belum ada barang yang dihitung
                    </h3>
                    <p className="mt-2 text-sm text-gray-500">
                      {isMyTask
                        ? "Tekan Tambah Barang untuk mulai mencatat hasil hitungan."
                        : "Belum ada catatan barang pada lokasi ini."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {currentEntries.map((entry, index) => (
                      <div
                        key={entry.id}
                        className="rounded-xl border bg-white p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs text-gray-400">
                              Catatan #{index + 1}
                            </p>
                            <p className="mt-1 font-semibold text-gray-900">
                              {entry.item?.brand ||
                                `Item #${entry.item_id}`}
                            </p>
                            <p className="text-sm text-gray-500">
                              {entry.item?.size_code ||
                                entry.item?.size ||
                                ""}
                              {entry.item?.gsm
                                ? ` · ${entry.item.gsm} GSM`
                                : ""}
                              {entry.item?.ream_per_box
                                ? ` · ${entry.item.ream_per_box} Ream/Box`
                                : ""}
                            </p>
                          </div>

                          {isMyTask && (
                            <div className="flex shrink-0 gap-1">
                              <button
                                onClick={() => openEditEntry(entry)}
                                disabled={saving}
                                title="Edit catatan"
                                className="rounded-lg border p-2 text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                              >
                                <Pencil size={16} />
                              </button>

                              <button
                                onClick={() => deleteEntry(entry)}
                                disabled={saving}
                                title="Hapus catatan"
                                className="rounded-lg border p-2 text-red-600 hover:bg-red-50 disabled:opacity-50"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-3">
                          <div className="rounded-lg bg-gray-50 p-3">
                            <p className="text-xs text-gray-500">
                              Bottom Good
                            </p>
                            <p className="text-xl font-bold">
                              {Number(entry.bottom_good).toLocaleString(
                                "id-ID"
                              )}
                            </p>
                          </div>

                          <div className="rounded-lg bg-gray-50 p-3">
                            <p className="text-xs text-gray-500">
                              Top Good
                            </p>
                            <p className="text-xl font-bold">
                              {Number(entry.top_good).toLocaleString(
                                "id-ID"
                              )}
                            </p>
                          </div>
                        </div>

                        {entry.notes && (
                          <p className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
                            Catatan: {entry.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {isMyTask && (
                  <div className="sticky bottom-3 flex flex-wrap gap-2 rounded-xl border bg-white p-3 shadow-lg">
                    <button
                      onClick={saveEntries}
                      disabled={saving}
                      className="flex flex-1 items-center justify-center gap-2 rounded-lg border px-4 py-3 font-medium disabled:opacity-50"
                    >
                      <Save size={17} />
                      {saving ? "Memproses..." : "Refresh Catatan"}
                    </button>

                    <button
                      onClick={submitLocation}
                      disabled={saving || entries.length === 0}
                      className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-3 font-medium text-white disabled:opacity-50"
                    >
                      <Send size={17} />
                      Kirim Verifikasi
                    </button>
                  </div>
                )}

                {selectedTask.status === "awaiting_verification" && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    <Lock size={17} className="mb-2" />
                    Catatan telah dikirim dan terkunci selama menunggu
                    verifikasi.
                  </div>
                )}

                {selectedTask.status === "verified" && (
                  <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
                    <CheckCircle size={17} className="mb-2" />
                    Stock Take lokasi ini sudah diverifikasi dan terkunci.
                  </div>
                )}

                {/* RIWAYAT STATUS TUGAS */}
                <div className="rounded-xl border bg-white p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <History size={18} className="text-gray-600" />
                    <h3 className="font-semibold">
                      Riwayat Tugas
                    </h3>
                  </div>

                  {taskAudits.length === 0 ? (
                    <p className="text-sm text-gray-500">
                      Belum ada riwayat perubahan status.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {taskAudits.map((audit) => (
                        <div
                          key={audit.id}
                          className="border-l-2 border-gray-200 pl-3"
                        >
                          <p className="text-sm font-semibold text-gray-800">
                            {AUDIT_LABEL[audit.action] ||
                              audit.action}
                          </p>

                          <p className="mt-1 text-xs text-gray-500">
                            {new Date(audit.changed_at).toLocaleString(
                              "id-ID"
                            )}
                          </p>

                          {audit.reason && (
                            <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-800">
                              Alasan: {audit.reason}
                            </p>
                          )}

                          {audit.old_status && audit.new_status && (
                            <p className="mt-1 text-xs text-gray-500">
                              {STATUS_LABEL[audit.old_status] ||
                                audit.old_status}
                              {" → "}
                              {STATUS_LABEL[audit.new_status] ||
                                audit.new_status}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="rounded-xl border bg-white p-8 text-center">
                <ClipboardList
                  className="mx-auto mb-3 text-gray-400"
                  size={38}
                />
                <h2 className="font-semibold">
                  Pilih lokasi untuk mulai Stock Take
                </h2>
                <p className="mt-2 text-sm text-gray-500">
                  Pilih lokasi yang tersedia pada daftar di sebelah kiri.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {loading && (
        <div className="py-6 text-center text-sm text-gray-500">
          Memuat data Stock Take...
        </div>
      )}

      {/* FORM TAMBAH / EDIT CATATAN */}
      {showEntryForm && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b p-5">
              <div>
                <h2 className="text-lg font-bold">
                  {editingEntry
                    ? "Edit Catatan Barang"
                    : "Tambah Barang"}
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  Lokasi:{" "}
                  {getLocationName(selectedTask?.location_id)}
                </p>
              </div>

              <button
                onClick={() => setShowEntryForm(false)}
                disabled={saving}
                className="text-gray-400 hover:text-gray-700"
              >
                <X size={22} />
              </button>
            </div>

            <form onSubmit={saveEntry} className="space-y-4 p-5">
              {!editingEntry && (
                <div>
                  <label className="mb-2 block text-sm font-medium">
                    Cari barang yang sudah ada
                  </label>

                  <div className="relative">
                    <Search
                      size={17}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                    />
                    <input
                      value={itemSearch}
                      onChange={(event) =>
                        setItemSearch(event.target.value)
                      }
                      placeholder="Cari Brand, Size, atau kode barang..."
                      className="w-full rounded-lg border py-3 pl-10 pr-3"
                    />
                  </div>

                  {itemSearch && (
                    <div className="mt-2 max-h-44 overflow-y-auto rounded-lg border">
                      {filteredItems.length ? (
                        filteredItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => selectExistingItem(item)}
                            className={`brand-item-option block w-full border-b p-3 text-left last:border-0 hover:bg-green-50 ${entryForm.itemId === String(item.id) ? "brand-item-option-selected" : ""}`}
                          >
                            <p className="text-sm font-semibold">
                              {item.brand}
                            </p>
                            <p className="text-xs text-gray-500">
                              {item.size_code} · {item.gsm} GSM ·{" "}
                              {item.ream_per_box} Ream/Box
                            </p>
                          </button>
                        ))
                      ) : (
                        <p className="p-3 text-sm text-gray-500">
                          Barang tidak ditemukan. Isi Brand dan Size
                          secara manual.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-medium">
                  Brand
                </label>
                <input
                  required
                  list="stocktake-brands"
                  value={entryForm.brand}
                  onChange={(event) =>
                    updateForm("brand", event.target.value)
                  }
                  placeholder="Pilih atau ketik Brand baru"
                  className={`w-full rounded-lg border px-3 py-3 ${entryForm.itemId ? "brand-item-selected-field" : ""}`}
                />
                <datalist id="stocktake-brands">
                  {itemBrands.map((brand) => (
                    <option key={brand} value={brand} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium">
                  Size
                </label>
                <input
                  required
                  list="stocktake-sizes"
                  value={entryForm.size}
                  onChange={(event) =>
                    updateForm("size", event.target.value)
                  }
                  placeholder="Pilih atau ketik Size baru"
                  className="w-full rounded-lg border px-3 py-3"
                />
                <datalist id="stocktake-sizes">
                  {itemSizes.map((size) => (
                    <option key={size} value={size} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium">
                    GSM
                  </label>
                  <NumericInput
                    required
                    min="0.01"
                    step="any"
                    allowDecimal
                    value={entryForm.gsm}
                    onChange={(event) =>
                      updateForm("gsm", event.target.value)
                    }
                    placeholder="Contoh: 150"
                    className="w-full rounded-lg border px-3 py-3"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium">
                    Ream per Box
                  </label>
                  <NumericInput
                    required
                    min="0.01"
                    step="any"
                    allowDecimal
                    value={entryForm.ream}
                    onChange={(event) =>
                      updateForm("ream", event.target.value)
                    }
                    placeholder="Contoh: 10"
                    className="w-full rounded-lg border px-3 py-3"
                  />
                </div>
              </div>

              {matchingItems.length > 0 && (
                <p className="rounded-lg bg-green-50 p-3 text-xs text-green-700">
                  Varian barang sudah tersedia di Master Barang. Sistem
                  akan menggunakan data yang sudah ada.
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium">
                    Bottom Good
                  </label>
                  <NumericInput
                    required
                    min="0"
                    step="1"
                    value={entryForm.bottom}
                    onChange={(event) =>
                      updateForm("bottom", event.target.value)
                    }
                    className="w-full rounded-lg border px-3 py-3 text-lg"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium">
                    Top Good
                  </label>
                  <NumericInput
                    required
                    min="0"
                    step="1"
                    value={entryForm.top}
                    onChange={(event) =>
                      updateForm("top", event.target.value)
                    }
                    className="w-full rounded-lg border px-3 py-3 text-lg"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium">
                  Catatan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={entryForm.notes}
                  onChange={(event) =>
                    updateForm("notes", event.target.value)
                  }
                  placeholder="Tambahkan keterangan jika diperlukan..."
                  className="w-full rounded-lg border px-3 py-3"
                />
              </div>

              <div className="flex gap-2 border-t pt-4">
                <button
                  type="button"
                  onClick={() => setShowEntryForm(false)}
                  disabled={saving}
                  className="flex-1 rounded-lg border px-4 py-3 font-medium hover:bg-gray-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-3 font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                >
                  <Save size={17} />
                  {saving
                    ? "Menyimpan..."
                    : editingEntry
                      ? "Simpan Perubahan"
                      : "Simpan Barang"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FORM PENGEMBALIAN UNTUK KOREKSI */}
      {showReturnForm && returningTask && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b p-5">
              <div>
                <h2 className="text-lg font-bold">
                  Kembalikan untuk Koreksi
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  Lokasi:{" "}
                  {getLocationName(returningTask.location_id)}
                </p>
              </div>

              <button
                onClick={() => setShowReturnForm(false)}
                disabled={saving}
                className="text-gray-400 hover:text-gray-700"
              >
                <X size={22} />
              </button>
            </div>

            <form
              onSubmit={returnLocationForCorrection}
              className="space-y-4 p-5"
            >
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                Tugas akan dikembalikan kepada operator yang sebelumnya
                mengerjakannya. Operator harus memperbaiki catatan dan
                mengirim ulang untuk verifikasi.
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium">
                  Alasan Pengembalian
                  <span className="ml-1 text-red-600">*</span>
                </label>

                <textarea
                  required
                  rows={4}
                  value={returnReason}
                  onChange={(event) =>
                    setReturnReason(event.target.value)
                  }
                  placeholder="Jelaskan bagian yang harus diperiksa atau diperbaiki..."
                  className="w-full rounded-lg border px-3 py-3"
                />

                <p className="mt-1 text-xs text-gray-500">
                  Alasan ini akan terlihat oleh operator dan tersimpan
                  dalam riwayat audit.
                </p>
              </div>

              <div className="flex gap-2 border-t pt-4">
                <button
                  type="button"
                  onClick={() => setShowReturnForm(false)}
                  disabled={saving}
                  className="flex-1 rounded-lg border px-4 py-3 font-medium hover:bg-gray-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={saving || !returnReason.trim()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-3 font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  <RotateCcw size={17} />
                  {saving ? "Memproses..." : "Kembalikan Tugas"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FORM BUAT SESI */}
      {showSessionForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b p-5">
              <div>
                <h2 className="text-lg font-bold">
                  Buat Sesi Stock Take
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  Tentukan sesi dan lokasi yang akan dihitung.
                </p>
              </div>

              <button
                onClick={() => setShowSessionForm(false)}
                disabled={saving}
                className="text-gray-400 hover:text-gray-700"
              >
                <X size={22} />
              </button>
            </div>

            <form onSubmit={createSession} className="space-y-5 p-5">
              <div>
                <label className="mb-1.5 block text-sm font-medium">
                  Nama Sesi
                </label>
                <input
                  required
                  value={sessionName}
                  onChange={(event) =>
                    setSessionName(event.target.value)
                  }
                  placeholder="Contoh: Stock Take November 2026"
                  className="w-full rounded-lg border px-3 py-2.5"
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-medium">
                  <Calendar size={16} />
                  Tanggal Stock Take
                </label>
                <input
                  required
                  type="date"
                  value={sessionDate}
                  onChange={(event) =>
                    setSessionDate(event.target.value)
                  }
                  className="w-full rounded-lg border px-3 py-2.5"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium">
                  Jenis Stock Take
                </label>
                <select
                  value={sessionType}
                  onChange={(event) =>
                    setSessionType(event.target.value)
                  }
                  className="w-full rounded-lg border px-3 py-2.5"
                >
                  <option value="opening">Opening Stock Take</option>
                  <option value="periodic">Periodic Stock Take</option>
                  <option value="trial">Trial Stock Take</option>
                </select>
              </div>

              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-medium">
                    Pilih Lokasi
                  </label>

                  <button
                    type="button"
                    onClick={toggleAllLocations}
                    disabled={locations.length === 0}
                    className="text-xs font-medium text-green-700 hover:underline"
                  >
                    {selectedLocationIds.length === locations.length
                      ? "Batalkan semua"
                      : "Pilih semua lokasi"}
                  </button>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-lg border">
                  {locations.length === 0 ? (
                    <div className="p-5 text-center text-sm text-gray-500">
                      Belum ada lokasi aktif.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
                      {locations.map((location) => {
                        const checked = selectedLocationIds.includes(
                          location.id
                        );

                        return (
                          <label
                            key={location.id}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${
                              checked
                                ? "border-green-500 bg-green-50"
                                : "border-gray-200 hover:bg-gray-50"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleLocation(location.id)
                              }
                              className="h-4 w-4 accent-green-700"
                            />
                            <MapPin
                              size={15}
                              className="text-gray-500"
                            />
                            <span className="font-medium">
                              {location.code}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <p className="mt-2 text-xs text-gray-500">
                  {selectedLocationIds.length} dari {locations.length}{" "}
                  lokasi dipilih.
                </p>
              </div>

              <div className="flex flex-wrap gap-2 border-t pt-4">
                <button
                  type="button"
                  onClick={() => setShowSessionForm(false)}
                  disabled={saving}
                  className="flex-1 rounded-lg border px-4 py-3 text-sm font-medium hover:bg-gray-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={saving || locations.length === 0}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-3 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                >
                  <CheckSquare size={17} />
                  {saving ? "Membuat sesi..." : "Buat Sesi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import NoticeDialog from "../components/NoticeDialog";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { compareLocationCodes, sortLocations } from "../lib/locations";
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

function emptyEntryForm() {
  return {
    itemId: "",
    brand: "",
    size: "",
    gsm: "",
    ream: "",
    columnCode: "",
    rowNumber: "1",
    levelNumber: "1",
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
  cancelled: "Dibatalkan",
};

const STATUS_STYLE = {
  pending: "bg-gray-100 text-gray-700",
  in_progress: "bg-blue-100 text-blue-700",
  awaiting_verification: "bg-amber-100 text-amber-700",
  returned_for_correction: "bg-red-100 text-red-700",
  verified: "bg-green-100 text-green-700",
  cancelled: "bg-stone-200 text-stone-600 line-through",
};

const AUDIT_LABEL = {
  RETURNED_FOR_CORRECTION: "Dikembalikan untuk koreksi",
  RESUMED_FOR_CORRECTION: "Koreksi dilanjutkan operator",
  SUBMITTED: "Dikirim untuk verifikasi",
  RESUBMITTED: "Dikirim ulang untuk verifikasi",
  VERIFIED: "Diverifikasi",
  CANCELLED: "Dibatalkan",
  RECONCILIATION_REVERTED: "Rekonsiliasi dibatalkan",
};

export default function StockTake() {
  const { user, profile, isAdmin } = useAuth();

  const isSuperAdmin = profile?.role === "super_admin";

  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState("");
  const [tasks, setTasks] = useState([]);
  const [locations, setLocations] = useState([]);
  const [items, setItems] = useState([]);
  const [systemBalances, setSystemBalances] = useState([]);
  const [systemBalanceLocationId, setSystemBalanceLocationId] = useState(null);
  const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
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
  const [enableFullReplacement, setEnableFullReplacement] = useState(false);
  const [selectedLocationIds, setSelectedLocationIds] = useState([]);
  const [editingSessionId, setEditingSessionId] = useState(null);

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

  const sessionTasks = useMemo(() => {
    const locationById = new Map(locations.map((location) => [
      Number(location.id),
      location,
    ]));
    return tasks
      .filter((task) => String(task.session_id) === selectedSession)
      .sort((left, right) => compareLocationCodes(
        locationById.get(Number(left.location_id)) || { code: `#${left.location_id}` },
        locationById.get(Number(right.location_id)) || { code: `#${right.location_id}` },
      ));
  }, [locations, selectedSession, tasks]);

  const selectedTask = sessionTasks.find(
    (task) => task.id === selectedTaskId
  );
  const isSystemBalanceReady = Boolean(selectedTask?.location_id)
    && Number(systemBalanceLocationId) === Number(selectedTask.location_id);

  useEffect(() => {
    let active = true;

    async function loadSystemBalances() {
      if (!selectedTask?.location_id) {
        return;
      }

      const { data, error } = await supabase
        .from("inventory_balances")
        .select("item_id, bottom_good, top_good")
        .eq("location_id", selectedTask.location_id);

      if (!active) return;
      if (error) {
        setError(`Gagal memuat saldo sistem lokasi: ${error.message}`);
        setSystemBalances([]);
        setSystemBalanceLocationId(null);
        return;
      }
      setSystemBalances(data || []);
      setSystemBalanceLocationId(selectedTask.location_id);
    }

    loadSystemBalances();

    return () => {
      active = false;
    };
  }, [selectedTask?.location_id, balanceRefreshKey]);

  const currentEntries = entries.map((entry) => ({
    ...entry,
    item: items.find(
      (item) => Number(item.id) === Number(entry.item_id)
    ),
  }));

  const isMyTask =
    selectedTask?.claimed_by === user?.id &&
    selectedTask?.status === "in_progress";

  const systemBalancesByItem = useMemo(
    () => new Map((Number(systemBalanceLocationId) === Number(selectedTask?.location_id)
      ? systemBalances
      : []).map((balance) => [
      Number(balance.item_id),
      {
        bottom: Number(balance.bottom_good) || 0,
        top: Number(balance.top_good) || 0,
      },
    ])),
    [selectedTask?.location_id, systemBalanceLocationId, systemBalances]
  );

  const reconciliationPreview = useMemo(() => {
    const physicalByItem = new Map();
    const physicalByPosition = new Map();

    for (const entry of currentEntries) {
      const itemId = Number(entry.item_id);
      const physical = physicalByItem.get(itemId) || { bottom: 0, top: 0 };
      physical.bottom += Number(entry.bottom_good) || 0;
      physical.top += Number(entry.top_good) || 0;
      physicalByItem.set(itemId, physical);

      const positionKey = entry.position_id
        ? String(entry.position_id)
        : `${String(entry.column_code || "").trim().toUpperCase()}-${entry.row_number}-${entry.level_number}`;
      if (entry.position_id || (
        entry.column_code
        && Number(entry.row_number) >= 1
        && Number(entry.level_number) >= 1
        && Number(entry.level_number) <= 5
      )) {
        physicalByPosition.set(positionKey, true);
      }
    }

    const itemIds = new Set([
      ...physicalByItem.keys(),
      ...systemBalancesByItem.keys(),
    ]);

    const rows = [...itemIds].map((itemId) => {
      const physical = physicalByItem.get(itemId) || { bottom: 0, top: 0 };
      const system = systemBalancesByItem.get(itemId) || { bottom: 0, top: 0 };
      const item = items.find((value) => Number(value.id) === itemId);
      const isNew = (physical.bottom > 0 || physical.top > 0)
        && system.bottom === 0 && system.top === 0;
      const isMissing = (system.bottom > 0 || system.top > 0)
        && physical.bottom === 0 && physical.top === 0;

      return {
        itemId,
        name: item ? `${item.brand} · ${item.size_code || item.size}` : `Item #${itemId}`,
        physical,
        system,
        difference: {
          bottom: physical.bottom - system.bottom,
          top: physical.top - system.top,
        },
        isNew,
        isMissing,
      };
    }).sort((a, b) => a.name.localeCompare(b.name, "id"));

    return {
      rows,
      totalItems: physicalByItem.size,
      totalPositions: physicalByPosition.size,
      newItems: rows.filter((row) => row.isNew).length,
      missingItems: rows.filter((row) => row.isMissing).length,
      differenceBottom: rows.reduce((total, row) => total + row.difference.bottom, 0),
      differenceTop: rows.reduce((total, row) => total + row.difference.top, 0),
      totalPhysical: [...physicalByItem.values()]
        .reduce((total, balance) => total + balance.bottom + balance.top, 0),
    };
  }, [currentEntries, items, systemBalancesByItem]);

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
    setEditingSessionId(null);
    setSessionName(`Stock Take ${getToday()}`);
    setSessionDate(getToday());
    setSessionType("periodic");
    setEnableFullReplacement(false);
    setSelectedLocationIds([]);
    clearMessages();
    setShowSessionForm(true);
  }

  function openEditSessionForm() {
    if (!selectedSessionData) return;
    setEditingSessionId(selectedSessionData.id);
    setSessionName(selectedSessionData.name || "");
    setSessionDate(selectedSessionData.stocktake_date || getToday());
    setSessionType(selectedSessionData.stocktake_type || "periodic");
    setEnableFullReplacement(Boolean(selectedSessionData.allow_full_replacement));
    setSelectedLocationIds(sessionTasks.map((task) => task.location_id));
    clearMessages();
    setShowSessionForm(true);
  }

  async function runSessionCorrection(rpcName, params, successMessage, after) {
    setSaving(true);
    clearMessages();
    try {
      const { error } = await supabase.rpc(rpcName, params);
      if (error) throw error;
      if (after) after();
      await loadData();
      if (selectedTaskId) await refreshSelectedTask();
      setBalanceRefreshKey((current) => current + 1);
      setMessage(successMessage);
    } catch (err) {
      setError(err.message || "Gagal mengoreksi sesi Stock Take.");
    } finally {
      setSaving(false);
    }
  }

  function askReason(question) {
    const reason = window.prompt(`${question}\n\nTulis alasannya (wajib):`);
    if (reason === null) return null;
    if (!reason.trim()) {
      setError("Alasan wajib diisi.");
      return null;
    }
    return reason.trim();
  }

  function deleteSession() {
    if (!selectedSessionData) return;
    if (!window.confirm(`Hapus sesi "${selectedSessionData.name}"?\n\nSesi dan daftar lokasinya dihapus permanen. Hanya bisa jika belum ada yang menghitung.`)) return;
    runSessionCorrection(
      "delete_stocktake_session",
      { p_session_id: selectedSessionData.id },
      "Sesi Stock Take berhasil dihapus.",
      () => {
        setSelectedSession("");
        setSelectedTaskId(null);
        setEntries([]);
        setTaskAudits([]);
      }
    );
  }

  function cancelSession() {
    if (!selectedSessionData) return;
    const reason = askReason(`Batalkan sesi "${selectedSessionData.name}"?\nSemua line yang belum direkonsiliasi akan dibatalkan dan tidak bisa direkonsiliasi. Catatan hitung tetap disimpan.`);
    if (!reason) return;
    runSessionCorrection(
      "cancel_stocktake_session",
      { p_session_id: selectedSessionData.id, p_reason: reason },
      "Sesi Stock Take dibatalkan. Saldo stok tidak berubah."
    );
  }

  function cancelTask(task) {
    const reason = askReason(`Batalkan line ${getLocationName(task.location_id)} dari sesi ini?\nLine ini tidak bisa direkonsiliasi lagi. Catatan hitung tetap disimpan.`);
    if (!reason) return;
    runSessionCorrection(
      "cancel_stocktake_task",
      { p_task_id: task.id, p_reason: reason },
      `Line ${getLocationName(task.location_id)} dibatalkan. Saldo stok tidak berubah.`
    );
  }

  function revertReconciliation(task) {
    const reason = askReason(`Batalkan rekonsiliasi line ${getLocationName(task.location_id)}?\nSaldo dan posisi rak line ini dikembalikan seperti sebelum rekonsiliasi. Hanya bisa jika belum ada Stock In/Out/Pindah di line ini sesudahnya.`);
    if (!reason) return;
    runSessionCorrection(
      "revert_stocktake_reconciliation",
      { p_task_id: task.id, p_reason: reason },
      `Rekonsiliasi line ${getLocationName(task.location_id)} dibatalkan. Saldo dikembalikan seperti sebelumnya.`
    );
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

    if (editingSessionId) {
      await runSessionCorrection(
        "update_stocktake_session",
        {
          p_session_id: editingSessionId,
          p_name: sessionName.trim(),
          p_stocktake_date: sessionDate,
          p_stocktake_type: sessionType,
          p_allow_full_replacement: sessionType !== "trial" && enableFullReplacement,
          p_location_ids: selectedLocationIds,
        },
        "Sesi Stock Take berhasil diubah.",
        () => {
          setShowSessionForm(false);
          setEditingSessionId(null);
        }
      );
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
            ...(sessionType !== "trial" && enableFullReplacement
              ? { allow_full_replacement: true }
              : {}),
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

  // Baris & Tingkat terakhir yang disimpan pada line ini, agar input berikutnya
  // otomatis melanjutkan posisi sebelumnya.
  function getLastPosition(taskId) {
    try {
      const saved = JSON.parse(localStorage.getItem(`stocktake-last-pos-${taskId}`) || "null");
      if (saved?.rowNumber && saved?.levelNumber) return saved;
    } catch {
      // abaikan data rusak
    }
    const latest = entries
      .filter((entry) => Number(entry.task_id) === Number(taskId) && entry.row_number)
      .sort((a, b) => Number(b.id) - Number(a.id))[0];
    return latest
      ? { rowNumber: String(latest.row_number), levelNumber: String(latest.level_number ?? 1) }
      : null;
  }

  function rememberLastPosition(taskId, rowNumber, levelNumber) {
    try {
      localStorage.setItem(
        `stocktake-last-pos-${taskId}`,
        JSON.stringify({ rowNumber: String(rowNumber), levelNumber: String(levelNumber) })
      );
    } catch {
      // penyimpanan lokal tidak tersedia
    }
  }

  function openAddEntry() {
    setEditingEntry(null);
    const last = selectedTask ? getLastPosition(selectedTask.id) : null;
    setEntryForm({
      ...emptyEntryForm(),
      ...(last ? { rowNumber: last.rowNumber, levelNumber: last.levelNumber } : {}),
    });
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
      columnCode: entry.column_code || "",
      rowNumber: String(entry.row_number ?? "1"),
      levelNumber: String(entry.level_number ?? "1"),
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
      const itemId = Number(entryForm.itemId);
      if (!Number.isInteger(itemId) || !items.some((item) => Number(item.id) === itemId)) {
        throw new Error("Pilih barang yang tersedia pada Master Barang.");
      }

      // Kolom selalu = kode line tugas ini, agar posisi Mini Map tidak salah line.
      const columnCode = String(
        locations.find((location) => location.id === selectedTask.location_id)?.code || ""
      ).trim().toUpperCase();
      if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(columnCode)) {
        throw new Error("Kode line lokasi tugas tidak valid. Muat ulang halaman.");
      }

      const rowNumber = Number(entryForm.rowNumber);
      if (!Number.isInteger(rowNumber) || rowNumber < 1) {
        throw new Error("Baris harus berupa bilangan bulat minimal 1.");
      }

      const levelNumber = Number(entryForm.levelNumber);
      if (!Number.isInteger(levelNumber) || levelNumber < 1 || levelNumber > 5) {
        throw new Error("Tingkat harus berupa bilangan bulat dari 1 sampai 5.");
      }

      const duplicate = entries.some((entry) => {
        if (editingEntry && Number(entry.id) === Number(editingEntry.id)) return false;
        const sameItem = Number(entry.item_id) === itemId;
        const sameColumn = String(entry.column_code || "").trim().toUpperCase() === columnCode;
        return sameItem
          && sameColumn
          && Number(entry.row_number) === rowNumber
          && Number(entry.level_number) === levelNumber;
      });
      if (duplicate) {
        throw new Error("Item tersebut sudah dicatat pada posisi yang sama.");
      }

      const bottom = validateQuantity(
        entryForm.bottom,
        "Bottom Good"
      );

      const top = validateQuantity(entryForm.top, "Top Good");

      const payload = {
        item_id: itemId,
        column_code: columnCode,
        row_number: rowNumber,
        level_number: levelNumber,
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

      rememberLastPosition(selectedTask.id, rowNumber, levelNumber);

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

    const confirmed = window.confirm(
      entries.length === 0
        ? `Kirim hitungan kosong untuk lokasi ${getLocationName(selectedTask.location_id)}?\n\nJika hasil ini diverifikasi dan direkonsiliasi, saldo lama lokasi ini akan diganti menjadi kosong.`
        : `Kirim ${entries.length} catatan Stock Take lokasi ${getLocationName(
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

  async function reconcileLocation(task) {
    if (!isSuperAdmin || task.status !== "verified" || task.reconciled_at) return;
    if (!selectedSessionData?.allow_full_replacement) {
      setError("Sesi ini tidak mengaktifkan Full Replacement.");
      return;
    }
    if (!isSystemBalanceReady) {
      setError("Tunggu saldo sistem lokasi selesai dimuat sebelum rekonsiliasi.");
      return;
    }
    if (selectedSessionData?.stocktake_type === "trial") {
      setError("Sesi Trial tidak dapat mengubah saldo aktif.");
      return;
    }

    const confirmed = window.confirm(
      `Rekonsiliasi penuh lokasi ${getLocationName(task.location_id)}?\n\nSaldo dan posisi aktif lama pada lokasi ini akan diganti sepenuhnya dengan hasil fisik sesi ini. Lokasi lain dan riwayat transaksi tidak berubah.\n\nItem baru: ${reconciliationPreview.newItems}. Item tidak ditemukan: ${reconciliationPreview.missingItems}. Selisih Bottom: ${reconciliationPreview.differenceBottom.toLocaleString("id-ID")}. Selisih Top: ${reconciliationPreview.differenceTop.toLocaleString("id-ID")}.`
    );
    if (!confirmed) return;

    setSaving(true);
    clearMessages();
    try {
      const { error } = await supabase.rpc(
        "reconcile_stocktake_location",
        { p_task_id: task.id }
      );
      if (error) throw error;

      await Promise.all([
        loadData(),
        loadEntries(task.id),
        loadTaskAudits(task.id),
      ]);
      setBalanceRefreshKey((current) => current + 1);
      setMessage(
        `Rekonsiliasi penuh lokasi ${getLocationName(task.location_id)} berhasil.`
      );
    } catch (err) {
      setError(err.message || "Gagal menjalankan rekonsiliasi penuh.");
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
            Pencatatan stok fisik Bottom dan Top berdasarkan posisi gudang.
          </p>
          <p className="mt-0.5 text-[10px] text-gray-400">
            Versi {__BUILD_ID__}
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

      <NoticeDialog
        type={error ? "error" : "success"}
        message={error || message}
        onClose={() => { setError(""); setMessage(""); }}
      />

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
              {session.status === "cancelled" ? " (Dibatalkan)" : ""}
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

        {selectedSessionData?.status === "cancelled" && (
          <p className="mt-3 rounded-lg bg-stone-100 p-3 text-sm text-stone-700">
            Sesi ini dibatalkan
            {selectedSessionData.cancel_reason ? `: ${selectedSessionData.cancel_reason}` : "."}
          </p>
        )}

        {isSuperAdmin && selectedSessionData && (() => {
          const notStarted = sessionTasks.length > 0
            && selectedSessionData.status === "planned"
            && sessionTasks.every((task) => task.status === "pending");
          const canCancel = sessionTasks.some(
            (task) => task.status !== "cancelled" && !task.reconciled_at
          );
          if (!notStarted && !canCancel) return null;
          return (
            <div className="mt-3 flex flex-wrap gap-2">
              {notStarted && (
                <>
                  <button
                    onClick={openEditSessionForm}
                    disabled={saving}
                    className="rounded-lg border border-green-700 px-3 py-2 text-sm font-medium text-green-800 hover:bg-green-50 disabled:opacity-50"
                  >
                    Ubah sesi
                  </button>
                  <button
                    onClick={deleteSession}
                    disabled={saving}
                    className="rounded-lg border border-red-600 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Hapus sesi
                  </button>
                </>
              )}
              {!notStarted && canCancel && (
                <button
                  onClick={cancelSession}
                  disabled={saving}
                  className="rounded-lg border border-amber-700 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                >
                  Batalkan sesi
                </button>
              )}
            </div>
          );
        })()}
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
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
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
                      <>
                        <button
                          onClick={() => openTask(task)}
                          className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50"
                        >
                          Lihat catatan
                        </button>
                        {!task.reconciled_at
                          && selectedSessionData?.allow_full_replacement
                          && (isSuperAdmin ? (
                            <button
                              onClick={() => openTask(task)}
                              className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-medium text-white hover:bg-amber-800"
                            >
                              Buka Preview Rekonsiliasi Full Replacement
                            </button>
                          ) : (
                            <span className="flex items-center gap-1 text-xs text-amber-800">
                              <Lock size={14} />
                              Rekonsiliasi hanya tersedia untuk Super Admin
                            </span>
                          ))}
                        {task.reconciled_at && (
                          <span className="rounded-lg bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                            Sudah direkonsiliasi
                          </span>
                        )}
                      </>
                    )}

                    {task.status === "cancelled" && (
                      <button
                        onClick={() => openTask(task)}
                        className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50"
                      >
                        Lihat catatan
                      </button>
                    )}

                    {isSuperAdmin && task.status !== "cancelled" && !task.reconciled_at
                      && selectedSessionData?.status !== "cancelled"
                      && !sessionTasks.every((item) => item.status === "pending") && (
                        <button
                          onClick={() => cancelTask(task)}
                          disabled={saving}
                          className="rounded-lg border border-amber-700 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                        >
                          Batalkan line
                        </button>
                      )}

                    {isSuperAdmin && task.status !== "cancelled" && task.reconciled_at && (
                      <button
                        onClick={() => revertReconciliation(task)}
                        disabled={saving}
                        className="rounded-lg border border-red-600 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        Batalkan rekonsiliasi
                      </button>
                    )}
                  </div>

                  {task.status === "cancelled" && task.cancel_reason && (
                    <p className="mt-2 text-xs text-stone-600">
                      Alasan batal: {task.cancel_reason}
                    </p>
                  )}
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
                            <p className="mt-1 text-xs font-semibold text-green-800">
                              Posisi: {entry.column_code || "Belum diisi"}
                              {" · Baris "}{entry.row_number ?? "-"}
                              {" · Tingkat "}{entry.level_number ?? "-"}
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

                {(currentEntries.length > 0
                  || ["awaiting_verification", "verified"].includes(selectedTask.status)) && (
                  <section className="rounded-xl border border-blue-200 bg-white p-4">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 shrink-0 text-blue-700" size={18} />
                      <div>
                        <h3 className="font-semibold text-gray-900">
                          Preview Rekonsiliasi Penuh
                        </h3>
                        <p className="mt-1 text-xs text-gray-600">
                          Perbandingan dengan saldo sistem lokasi ini. Belum mengubah saldo.
                        </p>
                      </div>
                    </div>

                    {!isSystemBalanceReady ? (
                      <p className="mt-3 text-sm text-gray-500">
                        Memuat saldo sistem lokasi untuk perbandingan...
                      </p>
                    ) : (
                    <>
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {[
                        ["Total item fisik", reconciliationPreview.totalItems],
                        ["Total posisi", reconciliationPreview.totalPositions],
                        ["Item baru", reconciliationPreview.newItems],
                        ["Item tidak ditemukan", reconciliationPreview.missingItems],
                        ["Selisih Bottom", reconciliationPreview.differenceBottom.toLocaleString("id-ID")],
                        ["Selisih Top", reconciliationPreview.differenceTop.toLocaleString("id-ID")],
                      ].map(([label, value]) => (
                        <div key={label} className="rounded-lg bg-gray-50 p-3">
                          <p className="text-xs text-gray-500">{label}</p>
                          <p className="mt-1 font-bold text-gray-900">{value}</p>
                        </div>
                      ))}
                      <div className="col-span-2 rounded-lg bg-green-50 p-3 sm:col-span-3">
                        <p className="text-xs text-green-700">Total stok fisik Bottom + Top</p>
                        <p className="mt-1 font-bold text-green-900">
                          {reconciliationPreview.totalPhysical.toLocaleString("id-ID")}
                        </p>
                      </div>
                    </div>

                    {/* HP: daftar kartu agar halaman tidak melebar dari layar. */}
                    <div className="mt-4 space-y-2 sm:hidden">
                      {reconciliationPreview.rows.map((row) => {
                        const status = row.isNew
                          ? "Item baru"
                          : row.isMissing
                            ? "Tidak ditemukan"
                            : row.difference.bottom || row.difference.top
                              ? "Ada selisih"
                              : "Sesuai";
                        const fmtPair = (pair) => `${pair.bottom.toLocaleString("id-ID")} / ${pair.top.toLocaleString("id-ID")}`;
                        return (
                          <div key={row.itemId} className="rounded-lg border p-3 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 break-words font-medium text-gray-800">{row.name}</p>
                              <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-700">{status}</span>
                            </div>
                            <div className="mt-2 grid grid-cols-3 gap-2 text-gray-600">
                              <div><p className="text-[10px] text-gray-400">Sistem B/T</p><p>{fmtPair(row.system)}</p></div>
                              <div><p className="text-[10px] text-gray-400">Fisik B/T</p><p>{fmtPair(row.physical)}</p></div>
                              <div><p className="text-[10px] text-gray-400">Selisih B/T</p><p>{fmtPair(row.difference)}</p></div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-4 hidden overflow-x-auto rounded-lg border sm:block">
                      <table className="w-full min-w-[620px] text-left text-xs">
                        <thead className="bg-gray-50 text-gray-600">
                          <tr>
                            <th className="p-2">Item</th>
                            <th className="p-2">Sistem B/T</th>
                            <th className="p-2">Fisik B/T</th>
                            <th className="p-2">Selisih B/T</th>
                            <th className="p-2">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reconciliationPreview.rows.map((row) => (
                            <tr key={row.itemId} className="border-t">
                              <td className="p-2 font-medium text-gray-800">{row.name}</td>
                              <td className="p-2">
                                {row.system.bottom.toLocaleString("id-ID")} / {row.system.top.toLocaleString("id-ID")}
                              </td>
                              <td className="p-2">
                                {row.physical.bottom.toLocaleString("id-ID")} / {row.physical.top.toLocaleString("id-ID")}
                              </td>
                              <td className="p-2">
                                {row.difference.bottom.toLocaleString("id-ID")} / {row.difference.top.toLocaleString("id-ID")}
                              </td>
                              <td className="p-2">
                                {row.isNew
                                  ? "Item baru"
                                  : row.isMissing
                                    ? "Tidak ditemukan"
                                    : row.difference.bottom || row.difference.top
                                      ? "Ada selisih"
                                      : "Sesuai"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    </>
                    )}
                  </section>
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
                      disabled={saving}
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
                  <div className="space-y-3 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
                    <div>
                      <CheckCircle size={17} className="mb-2" />
                      Stock Take lokasi ini sudah diverifikasi dan terkunci.
                      {selectedTask.reconciled_at && (
                        <p className="mt-2 text-xs">
                          Direkonsiliasi pada{" "}
                          {new Date(selectedTask.reconciled_at).toLocaleString("id-ID")}.
                        </p>
                      )}
                    </div>
                    {isSuperAdmin
                      && selectedSessionData?.allow_full_replacement
                      && !selectedTask.reconciled_at && (
                        <button
                          onClick={() => reconcileLocation(selectedTask)}
                          disabled={saving || !isSystemBalanceReady}
                          className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-700 px-4 py-3 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                        >
                          <CheckCircle size={17} />
                          {saving ? "Memproses rekonsiliasi..." : "Rekonsiliasi Full Replacement"}
                        </button>
                      )}
                    {selectedSessionData?.stocktake_type === "trial" && (
                      <p className="text-xs">Sesi Trial hanya simulasi dan tidak dapat mengubah saldo aktif.</p>
                    )}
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
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-xl bg-white shadow-xl">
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
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Pilih Barang dari Master Item
                </label>

                <div className="relative">
                  <Search
                    size={17}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                  />
                  <input
                    value={itemSearch}
                    onChange={(event) => setItemSearch(event.target.value)}
                    placeholder="Cari Brand, Size, GSM, atau kode barang..."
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
                          <p className="text-sm font-semibold">{item.brand}</p>
                          <p className="text-xs text-gray-500">
                            {item.size_code || item.size} · {item.gsm} GSM ·{" "}
                            {item.ream_per_box} Ream/Box
                          </p>
                        </button>
                      ))
                    ) : (
                      <p className="p-3 text-sm text-gray-500">
                        Barang tidak ditemukan. Tambahkan dahulu melalui Master Item.
                      </p>
                    )}
                  </div>
                )}

                {entryForm.itemId ? (
                  <div className="mt-2 rounded-lg bg-green-50 p-3 text-sm text-green-800">
                    <span className="font-semibold">{entryForm.brand}</span>
                    {" · "}{entryForm.size}
                    {" · "}{entryForm.gsm} GSM
                    {" · "}{entryForm.ream} Ream/Box
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-gray-500">
                    Data barang diambil dari Master Item. Stock Take tidak membuat master baru.
                  </p>
                )}
              </div>

              {!editingEntry && (
                <p className="-mb-2 text-xs text-green-800">
                  Baris & Tingkat otomatis mengikuti catatan terakhir. Ubah bila pindah posisi.
                </p>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium">Kolom</label>
                  <input
                    required
                    readOnly
                    value={getLocationName(selectedTask?.location_id)}
                    title="Otomatis sesuai line lokasi tugas"
                    className="w-full cursor-not-allowed rounded-lg border bg-gray-100 px-3 py-3 font-semibold uppercase text-gray-700"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium">Baris</label>
                  <NumericInput
                    required
                    min="1"
                    step="1"
                    value={entryForm.rowNumber}
                    onChange={(event) => updateForm("rowNumber", event.target.value)}
                    className="w-full rounded-lg border px-3 py-3"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium">Tingkat</label>
                  <NumericInput
                    required
                    min="1"
                    max="5"
                    step="1"
                    value={entryForm.levelNumber}
                    onChange={(event) => updateForm("levelNumber", event.target.value)}
                    className="w-full rounded-lg border px-3 py-3"
                  />
                </div>
              </div>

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

              <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex gap-2 border-t bg-white px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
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
      {showSessionForm && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stocktake-session-dialog-title"
        >
          <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b p-5">
              <div>
                <h2 id="stocktake-session-dialog-title" className="text-lg font-bold">
                  {editingSessionId ? "Ubah Sesi Stock Take" : "Buat Sesi Stock Take"}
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
                  onChange={(event) => {
                    const nextType = event.target.value;
                    setSessionType(nextType);
                    if (nextType === "trial") setEnableFullReplacement(false);
                  }}
                  className="w-full rounded-lg border px-3 py-2.5"
                >
                  <option value="opening">Opening Stock Take</option>
                  <option value="periodic">Periodic Stock Take</option>
                  <option value="trial">Trial Stock Take</option>
                </select>
              </div>

              <label className={`flex items-start gap-3 rounded-lg border p-3 ${
                sessionType === "trial" ? "cursor-not-allowed bg-gray-50 opacity-60" : "cursor-pointer"
              }`}>
                <input
                  type="checkbox"
                  checked={enableFullReplacement}
                  disabled={sessionType === "trial"}
                  onChange={(event) => setEnableFullReplacement(event.target.checked)}
                  className="mt-1 h-4 w-4 accent-amber-700"
                />
                <span>
                  <span className="block text-sm font-medium text-gray-800">
                    Aktifkan Rekonsiliasi Full Replacement
                  </span>
                  <span className="mt-1 block text-xs text-gray-600">
                    Setelah hitungan lokasi diverifikasi, Super Admin dapat mengganti seluruh saldo lokasi dengan hasil fisik sesi ini. Pilihan ini tidak mengatur jadwal berulang.
                  </span>
                  {sessionType === "trial" && (
                    <span className="mt-1 block text-xs text-amber-800">
                      Tidak tersedia untuk sesi Trial.
                    </span>
                  )}
                </span>
              </label>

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
                  {editingSessionId
                    ? (saving ? "Menyimpan..." : "Simpan Perubahan")
                    : (saving ? "Membuat sesi..." : "Buat Sesi")}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

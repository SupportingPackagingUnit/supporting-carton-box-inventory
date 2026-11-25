
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import {
  ClipboardList,
  MapPin,
  RefreshCw,
  Lock,
  CheckCircle2,
  Save,
  Send,
  Package,
  Plus,
  X,
  Calendar,
  CheckSquare,
} from "lucide-react";

function getToday() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function StockTake() {
  const { user, profile, isAdmin, isSupervisor } = useAuth();

  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState("");
  const [tasks, setTasks] = useState([]);
  const [locations, setLocations] = useState({});
  const [activeLocations, setActiveLocations] = useState([]);
  const [items, setItems] = useState([]);
  const [entries, setEntries] = useState({});
  const [selectedTask, setSelectedTask] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [showSessionForm, setShowSessionForm] = useState(false);
  const [sessionName, setSessionName] = useState(
    "Stock Take 28 November 2026"
  );
  const [sessionDate, setSessionDate] = useState("2026-11-28");
  const [selectedLocationIds, setSelectedLocationIds] = useState([]);

  const canVerify = isAdmin || isSupervisor;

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
          .select("id, code, is_active")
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

      const locationMap = {};

      locationResult.data.forEach((location) => {
        locationMap[location.id] = location.code;
      });

      setSessions(sessionResult.data || []);
      setTasks(taskResult.data || []);
      setLocations(locationMap);
      setActiveLocations(locationResult.data || []);
      setItems(itemResult.data || []);

      setSelectedSession((current) => {
        if (current) return current;
        return sessionResult.data?.length
          ? String(sessionResult.data[0].id)
          : "";
      });
    } catch (err) {
      setError(err.message || "Gagal memuat data Stock Take");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const sessionTasks = tasks.filter(
    (task) => String(task.session_id) === selectedSession
  );

  const statusLabel = {
    pending: "Belum dikerjakan",
    in_progress: "Sedang dikerjakan",
    awaiting_verification: "Menunggu verifikasi",
    verified: "Terverifikasi",
  };

  const statusStyle = {
    pending: "bg-gray-100 text-gray-700",
    in_progress: "bg-blue-100 text-blue-700",
    awaiting_verification: "bg-amber-100 text-amber-700",
    verified: "bg-green-100 text-green-700",
  };

  function openSessionForm() {
    setSessionName("Stock Take 28 November 2026");
    setSessionDate("2026-11-28");
    setSelectedLocationIds([]);
    setError("");
    setMessage("");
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
    if (selectedLocationIds.length === activeLocations.length) {
      setSelectedLocationIds([]);
    } else {
      setSelectedLocationIds(activeLocations.map((item) => item.id));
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

    if (selectedLocationIds.length === 0) {
      setError("Pilih minimal satu lokasi.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    let newSessionId = null;

    try {
      const { data: newSession, error: sessionError } = await supabase
        .from("stocktake_sessions")
        .insert({
          name: sessionName.trim(),
          stocktake_date: sessionDate,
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
        // Batalkan sesi jika pembagian lokasi gagal.
        const { error: cleanupError } = await supabase
          .from("stocktake_sessions")
          .delete()
          .eq("id", newSessionId);

        if (cleanupError) {
          throw new Error(
            `Sesi berhasil dibuat, tetapi pembagian lokasi gagal: ${taskError.message}. Penghapusan sesi juga gagal: ${cleanupError.message}`
          );
        }

        throw taskError;
      }

      setShowSessionForm(false);
      setSelectedTask(null);
      setEntries({});
      setSelectedSession(String(newSessionId));
      setMessage(
        `Sesi berhasil dibuat dengan ${taskRows.length} lokasi.`
      );

      await loadData();
      setSelectedSession(String(newSessionId));
    } catch (err) {
      setError(err.message || "Gagal membuat sesi Stock Take");
    } finally {
      setSaving(false);
    }
  }

  async function claimLocation(task) {
    setError("");
    setMessage("");

    try {
      const { error } = await supabase.rpc(
        "claim_stocktake_location",
        { p_task_id: task.id }
      );

      if (error) throw error;

      const { data, error: entryError } = await supabase
        .from("stocktake_entries")
        .select("*")
        .eq("task_id", task.id);

      if (entryError) throw entryError;

      const entryMap = {};

      (data || []).forEach((entry) => {
        entryMap[entry.item_id] = {
          bottom: entry.bottom_good,
          top: entry.top_good,
        };
      });

      setEntries(entryMap);
      setSelectedTask(task);

      await loadData();

      setMessage("Lokasi berhasil diklaim.");
    } catch (err) {
      setError(err.message || "Gagal mengambil lokasi");
      await loadData();
    }
  }

  function updateEntry(itemId, component, value) {
    const quantity =
      value === "" ? "" : Math.max(0, Number(value));

    setEntries((previous) => ({
      ...previous,
      [itemId]: {
        bottom: previous[itemId]?.bottom ?? 0,
        top: previous[itemId]?.top ?? 0,
        [component]: quantity,
      },
    }));
  }

  async function persistEntries() {
    if (!selectedTask || !user) {
      throw new Error("Pilih lokasi terlebih dahulu.");
    }

    // Simpan semua item, termasuk jumlah nol.
    // Ini penting agar hasil Stock Take nol tidak terlewat.
    const rows = items.map((item) => {
      const value = entries[item.id] || {};

      return {
        task_id: selectedTask.id,
        item_id: Number(item.id),
        bottom_good: Number(value.bottom || 0),
        top_good: Number(value.top || 0),
        created_by: user.id,
        updated_by: user.id,
      };
    });

    if (rows.length === 0) {
      throw new Error(
        "Master Item belum tersedia. Import data barang terlebih dahulu."
      );
    }

    const { error } = await supabase
      .from("stocktake_entries")
      .upsert(rows, {
        onConflict: "task_id,item_id",
      });

    if (error) throw error;
  }

  async function saveEntries() {
    if (!selectedTask) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      await persistEntries();
      setMessage("Data Stock Take berhasil disimpan.");
      await loadData();
    } catch (err) {
      setError(err.message || "Gagal menyimpan data");
    } finally {
      setSaving(false);
    }
  }

  async function submitLocation() {
    if (!selectedTask) return;

    if (items.length === 0) {
      setError(
        "Master Item belum tersedia. Import data barang sebelum mengirim Stock Take."
      );
      return;
    }

    const confirmed = window.confirm(
      "Kirim hasil Stock Take lokasi ini untuk verifikasi? Setelah dikirim, operator tidak dapat mengubah pencatatan."
    );

    if (!confirmed) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      // Pastikan penyimpanan berhasil sebelum mengirim verifikasi.
      await persistEntries();

      const { error } = await supabase.rpc(
        "submit_stocktake_location",
        { p_task_id: selectedTask.id }
      );

      if (error) throw error;

      setSelectedTask(null);
      setEntries({});
      setMessage(
        "Hasil Stock Take berhasil dikirim untuk verifikasi."
      );

      await loadData();
    } catch (err) {
      setError(err.message || "Gagal mengirim hasil");
    } finally {
      setSaving(false);
    }
  }

  async function verifyLocation(task) {
    const confirmed = window.confirm(
      `Verifikasi hasil Stock Take lokasi ${locations[task.location_id]}? Saldo persediaan akan diperbarui.`
    );

    if (!confirmed) return;

    setError("");
    setMessage("");

    try {
      const { error } = await supabase.rpc(
        "verify_stocktake_location",
        { p_task_id: task.id }
      );

      if (error) throw error;

      setMessage(
        "Lokasi berhasil diverifikasi dan saldo diperbarui."
      );

      await loadData();
    } catch (err) {
      setError(err.message || "Gagal melakukan verifikasi");
    }
  }

  const selectedSessionData = sessions.find(
    (session) => String(session.id) === selectedSession
  );

  const currentTask = selectedTask
    ? sessionTasks.find((task) => task.id === selectedTask.id)
    : null;

  const isMyTask =
    currentTask?.claimed_by === user?.id &&
    currentTask?.status === "in_progress";

  const completeCount = sessionTasks.filter(
    (task) => task.status === "verified"
  ).length;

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
            onClick={loadData}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm font-medium hover:bg-gray-50"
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
          onChange={(e) => {
            setSelectedSession(e.target.value);
            setSelectedTask(null);
            setEntries({});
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
              const locationName =
                locations[task.location_id] ||
                `Lokasi #${task.location_id}`;

              return (
                <div
                  key={task.id}
                  className={`rounded-xl border bg-white p-4 ${
                    selectedTask?.id === task.id
                      ? "border-green-500 ring-1 ring-green-500"
                      : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin
                        className="text-gray-500"
                        size={19}
                      />
                      <span className="font-semibold">
                        {locationName}
                      </span>
                    </div>

                    <span
                      className={`rounded-full px-2 py-1 text-xs font-medium ${
                        statusStyle[task.status] ||
                        "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {statusLabel[task.status] || task.status}
                    </span>
                  </div>

                  {task.claimed_by && (
                    <p className="mt-2 text-xs text-gray-500">
                      {isMine
                        ? "Sedang Anda kerjakan"
                        : "Sudah diklaim petugas lain"}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {(task.status === "pending" ||
                      (task.status === "in_progress" && isMine)) && (
                      <button
                        onClick={() => claimLocation(task)}
                        className="rounded-lg bg-green-700 px-3 py-2 text-sm font-medium text-white hover:bg-green-800"
                      >
                        {isMine ? "Lanjutkan" : "Ambil lokasi"}
                      </button>
                    )}

                    {task.status === "in_progress" && !isMine && (
                      <span className="flex items-center gap-1 text-xs text-gray-500">
                        <Lock size={14} />
                        Dikunci petugas lain
                      </span>
                    )}

                    {task.status === "awaiting_verification" &&
                      canVerify && (
                        <button
                          onClick={() => verifyLocation(task)}
                          className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white"
                        >
                          Verifikasi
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
            {selectedTask && isMyTask ? (
              <>
                <div className="rounded-xl border bg-white p-4">
                  <div className="flex items-center gap-2">
                    <Package className="text-green-700" />
                    <div>
                      <h2 className="font-semibold">
                        Pencatatan{" "}
                        {locations[selectedTask.location_id]}
                      </h2>
                      <p className="text-xs text-gray-500">
                        Petugas:{" "}
                        {profile?.full_name || user?.email}
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-gray-500">
                    Masukkan jumlah Good Bottom dan Good Top.
                    Barang rusak tidak dicatat.
                  </p>
                </div>

                <div className="space-y-3">
                  {items.map((item) => {
                    const value = entries[item.id] || {
                      bottom: 0,
                      top: 0,
                    };

                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border bg-white p-4"
                      >
                        <div className="mb-3">
                          <p className="font-semibold text-gray-900">
                            {item.brand}
                          </p>
                          <p className="text-sm text-gray-500">
                            {item.size_code}
                            {item.gsm
                              ? ` · ${item.gsm} GSM`
                              : ""}
                            {` · ${item.ream_per_box} Ream/Box`}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="mb-1 block text-sm font-medium">
                              Bottom Good
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={value.bottom}
                              onChange={(e) =>
                                updateEntry(
                                  item.id,
                                  "bottom",
                                  e.target.value
                                )
                              }
                              className="w-full rounded-lg border px-3 py-3 text-lg"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-sm font-medium">
                              Top Good
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={value.top}
                              onChange={(e) =>
                                updateEntry(
                                  item.id,
                                  "top",
                                  e.target.value
                                )
                              }
                              className="w-full rounded-lg border px-3 py-3 text-lg"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {items.length === 0 && (
                    <div className="rounded-xl border bg-white p-5 text-sm text-gray-500">
                      Belum ada Master Item. Data barang akan tersedia setelah import Excel.
                    </div>
                  )}
                </div>

                <div className="sticky bottom-3 flex flex-wrap gap-2 rounded-xl border bg-white p-3 shadow-lg">
                  <button
                    onClick={saveEntries}
                    disabled={saving || items.length === 0}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg border px-4 py-3 font-medium disabled:opacity-50"
                  >
                    <Save size={17} />
                    {saving ? "Menyimpan..." : "Simpan sementara"}
                  </button>

                  <button
                    onClick={submitLocation}
                    disabled={saving || items.length === 0}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-3 font-medium text-white disabled:opacity-50"
                  >
                    <Send size={17} />
                    Kirim verifikasi
                  </button>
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
                  onChange={(e) => setSessionName(e.target.value)}
                  placeholder="Contoh: Stock Take November 2026"
                  className="w-full rounded-lg border px-3 py-2.5 outline-none focus:ring-2 focus:ring-green-500"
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
                  onChange={(e) => setSessionDate(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2.5 outline-none focus:ring-2 focus:ring-green-500"
                />
              </div>

              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-medium">
                    Pilih Lokasi
                  </label>

                  <button
                    type="button"
                    onClick={toggleAllLocations}
                    disabled={activeLocations.length === 0}
                    className="text-xs font-medium text-green-700 hover:underline"
                  >
                    {selectedLocationIds.length ===
                    activeLocations.length
                      ? "Batalkan semua"
                      : "Pilih semua lokasi"}
                  </button>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-lg border">
                  {activeLocations.length === 0 ? (
                    <div className="p-5 text-center text-sm text-gray-500">
                      Belum ada lokasi aktif. Tambahkan lokasi melalui Master Lokasi terlebih dahulu.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
                      {activeLocations.map((location) => {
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
                  {selectedLocationIds.length} dari{" "}
                  {activeLocations.length} lokasi dipilih.
                </p>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {error}
                </div>
              )}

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
                  disabled={saving || activeLocations.length === 0}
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

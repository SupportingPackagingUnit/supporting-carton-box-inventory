import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, FileSpreadsheet, Laptop, RefreshCw, Smartphone } from "lucide-react";
import { supabase } from "../lib/supabase";
import { buildXlsx, downloadBlob } from "../lib/xlsx";
import NoticeDialog from "../components/NoticeDialog";

const PAGE_SIZE = 1000;
const MAX_ROWS = 10000;
const TZ = "Asia/Jakarta";

const EVENTS = {
  login: { label: "Login", cls: "bg-[#E7F6D9] text-[#2C5B12]" },
  open: { label: "Buka aplikasi", cls: "bg-blue-50 text-blue-800" },
  logout: { label: "Logout", cls: "bg-gray-100 text-gray-700" },
  login_failed: { label: "Login gagal", cls: "bg-red-50 text-red-700" },
};

const ROLE_LABELS = {
  super_admin: "Super Admin",
  supporting_admin: "Supporting Admin",
  supporting_operator: "Supporting Operator",
  forklift_operator: "Operator Forklift",
  supervisor: "Supervisor",
};

const dayKeyFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabelFmt = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, weekday: "long", day: "numeric", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const shortDateFmt = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, day: "numeric", month: "short" });

const dayKey = (date) => dayKeyFmt.format(date);
const todayKey = () => dayKey(new Date());
function addDays(key, days) {
  const date = new Date(`${key}T12:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return dayKey(date);
}

const deviceCode = (row) => (row.app_devices?.no ? `HP-${row.app_devices.no}` : "");
const userKey = (row) => row.user_id || `?${row.username || ""}`;
const displayName = (row) => row.full_name || row.username || "(user dihapus)";
const deviceText = (row) => [row.model, row.os, row.browser].filter(Boolean).join(" · ") || "Perangkat tidak dikenal";
const isPhone = (row) => /android|ios/i.test(row.os || "");

function relative(date) {
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return "baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.round(hours / 24)} hari lalu`;
}

function EventTag({ event }) {
  const info = EVENTS[event] || { label: event, cls: "bg-gray-100 text-gray-700" };
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${info.cls}`}>{info.label}</span>;
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm transition ${active ? "border-[#65B924] bg-[#80D927] font-semibold text-[#17220C]" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}
    >
      {children}
    </button>
  );
}

function countText(counts) {
  return [
    counts.login && `${counts.login} login`,
    counts.open && `${counts.open}x buka`,
    counts.logout && `${counts.logout} logout`,
  ].filter(Boolean).join(" · ");
}

export default function ActivityLog() {
  const [tab, setTab] = useState("history");
  const [range, setRange] = useState("today");
  const [pickedDay, setPickedDay] = useState(todayKey);
  const [userFilter, setUserFilter] = useState("");
  const [eventFilter, setEventFilter] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [notice, setNotice] = useState(null);

  const bounds = useMemo(() => {
    const today = todayKey();
    const from = range === "today" ? today : range === "week" ? addDays(today, -6) : pickedDay;
    const to = range === "day" ? pickedDay : today;
    return {
      from,
      to,
      start: new Date(`${from}T00:00:00+07:00`).toISOString(),
      end: new Date(`${addDays(to, 1)}T00:00:00+07:00`).toISOString(),
    };
  }, [range, pickedDay]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const all = [];
      for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
        const { data, error: queryError } = await supabase
          .from("app_activity_logs")
          .select("id, created_at, user_id, username, full_name, role, event, device_id, model, os, browser, ip, app_devices(no)")
          .gte("created_at", bounds.start)
          .lt("created_at", bounds.end)
          .order("created_at", { ascending: false })
          .range(offset, offset + PAGE_SIZE - 1);
        if (queryError) throw queryError;
        all.push(...(data || []));
        if (!data || data.length < PAGE_SIZE) break;
      }
      setRows(all);
      setTruncated(all.length >= MAX_ROWS);
    } catch (loadError) {
      const message = loadError.message || "";
      setError(/app_activity_logs|schema cache|does not exist/i.test(message)
        ? `Tabel log belum dipasang atau belum dikenali. Jalankan file SQL 20261218050000_app_activity_logs.sql di SQL Editor Supabase. (Detail: ${message})`
        : `Gagal memuat log: ${message}`);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [bounds]);

  useEffect(() => { load(); }, [load]);

  const users = useMemo(() => {
    const map = new Map();
    for (const row of rows) if (!map.has(userKey(row))) map.set(userKey(row), displayName(row));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
  }, [rows]);

  const filtered = useMemo(() => rows.filter((row) =>
    (!userFilter || userKey(row) === userFilter) && (!eventFilter || row.event === eventFilter)), [rows, userFilter, eventFilter]);

  const byDay = useMemo(() => {
    const groups = [];
    for (const row of filtered) {
      const date = new Date(row.created_at);
      const key = dayKey(date);
      if (groups.at(-1)?.key !== key) groups.push({ key, label: dayLabelFmt.format(date), rows: [] });
      groups.at(-1).rows.push(row);
    }
    return groups;
  }, [filtered]);

  const perUser = useMemo(() => {
    const map = new Map();
    for (const row of rows) {
      const key = userKey(row);
      if (!map.has(key)) map.set(key, { key, name: displayName(row), role: row.role, last: null, lastOk: null, counts: {}, devices: new Map() });
      const entry = map.get(key);
      const date = new Date(row.created_at);
      if (!entry.last) entry.last = date;
      if (!entry.lastOk && row.event !== "login_failed") entry.lastOk = date;
      entry.counts[row.event] = (entry.counts[row.event] || 0) + 1;
      if (row.device_id && !entry.devices.has(row.device_id)) entry.devices.set(row.device_id, `${deviceCode(row)}${row.model ? ` (${row.model})` : ""}`);
    }
    return [...map.values()].sort((a, b) => b.last - a.last);
  }, [rows]);

  const perDevice = useMemo(() => {
    const map = new Map();
    for (const row of rows) {
      const key = row.device_id || "?";
      if (!map.has(key)) map.set(key, { key, code: deviceCode(row) || "Tanpa kode", row, last: new Date(row.created_at), users: new Map() });
      const entry = map.get(key);
      if (!entry.users.has(userKey(row))) entry.users.set(userKey(row), displayName(row));
    }
    return [...map.values()].sort((a, b) => b.last - a.last);
  }, [rows]);

  function showUser(key) {
    setUserFilter(key);
    setEventFilter("");
    setTab("history");
  }

  function handleExport() {
    if (!filtered.length) {
      setNotice({ type: "error", title: "Tidak ada data", message: "Tidak ada log pada pilihan ini." });
      return;
    }
    const sheet = {
      name: "Log Aktivitas",
      columns: [
        { header: "Tanggal", width: 12 }, { header: "Jam (WIB)", width: 10 }, { header: "Nama", width: 22 },
        { header: "Username", width: 16 }, { header: "Peran", width: 20 }, { header: "Kejadian", width: 15 },
        { header: "Kode HP", width: 9 }, { header: "Model", width: 20 }, { header: "Sistem", width: 12 },
        { header: "Browser", width: 14 }, { header: "IP", width: 16 },
      ],
      rows: filtered.map((row) => {
        const date = new Date(row.created_at);
        return [dayKey(date), timeFmt.format(date), displayName(row), row.username || "", ROLE_LABELS[row.role] || row.role || "",
          EVENTS[row.event]?.label || row.event, deviceCode(row), row.model || "", row.os || "", row.browser || "", row.ip || ""];
      }),
    };
    downloadBlob(buildXlsx([sheet]), `log-aktivitas_${bounds.from}_${bounds.to}.xlsx`);
    setNotice({ type: "success", title: "Export berhasil", message: `${filtered.length} baris log sudah diunduh. Cek folder Download.` });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]"><Activity size={25} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Log Aktivitas</h1>
            <p className="mt-1 text-sm text-gray-500">Khusus super admin. Siapa membuka aplikasi, kapan, dan pakai perangkat apa.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={handleExport} disabled={loading || !filtered.length} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <FileSpreadsheet size={16} /> Excel
          </button>
          <button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Muat ulang
          </button>
        </div>
      </header>

      <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap gap-2">
          <Chip active={tab === "history"} onClick={() => setTab("history")}>Riwayat</Chip>
          <Chip active={tab === "users"} onClick={() => setTab("users")}>Per user</Chip>
          <Chip active={tab === "devices"} onClick={() => setTab("devices")}>Per HP</Chip>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
          <Chip active={range === "today"} onClick={() => setRange("today")}>Hari ini</Chip>
          <Chip active={range === "week"} onClick={() => setRange("week")}>7 hari</Chip>
          <Chip active={range === "day"} onClick={() => setRange("day")}>Pilih tanggal</Chip>
          {range === "day" && (
            <input type="date" value={pickedDay} max={todayKey()} onChange={(event) => event.target.value && setPickedDay(event.target.value)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm" />
          )}
        </div>
        {tab === "history" && (
          <div className="grid grid-cols-2 gap-2">
            <select value={userFilter} onChange={(event) => setUserFilter(event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
              <option value="">Semua user</option>
              {users.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
            <select value={eventFilter} onChange={(event) => setEventFilter(event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
              <option value="">Semua kejadian</option>
              {Object.entries(EVENTS).map(([key, info]) => <option key={key} value={key}>{info.label}</option>)}
            </select>
          </div>
        )}
      </section>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {truncated && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Hanya {MAX_ROWS.toLocaleString("id-ID")} log terbaru yang ditampilkan. Pilih rentang yang lebih pendek.</div>}
      {loading && <p className="py-6 text-center text-sm text-gray-500">Memuat log...</p>}

      {!loading && !error && tab === "history" && (
        byDay.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">Belum ada log pada pilihan ini.</p> : (
          <div className="space-y-4">
            {byDay.map((group) => (
              <div key={group.key}>
                <p className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-gray-500">{group.label} · {group.rows.length} log</p>
                <div className="space-y-2">
                  {group.rows.map((row) => (
                    <div key={row.id} className="rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" onClick={() => showUser(userKey(row))} className="text-left font-bold text-gray-900">{displayName(row)}</button>
                        <EventTag event={row.event} />
                      </div>
                      <p className="mt-1 text-gray-500">{ROLE_LABELS[row.role] || row.role || "-"} · <b className="text-gray-700">{timeFmt.format(new Date(row.created_at))} WIB</b></p>
                      <p className="mt-1 flex items-center gap-1.5 text-gray-600">
                        {isPhone(row) ? <Smartphone size={14} /> : <Laptop size={14} />} {deviceText(row)}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500">{[deviceCode(row), row.ip && `IP ${row.ip}`].filter(Boolean).join(" · ")}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {!loading && !error && tab === "users" && (
        perUser.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">Belum ada log pada pilihan ini.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {perUser.map((entry) => {
              const recent = entry.lastOk && Date.now() - entry.lastOk.getTime() < 60 * 60 * 1000;
              const devices = [...entry.devices.values()];
              return (
                <button key={entry.key} type="button" onClick={() => showUser(entry.key)} className="rounded-xl border border-gray-200 bg-white p-3 text-left text-sm shadow-sm hover:border-[#80B94C]">
                  <div className="flex items-center justify-between gap-2">
                    <b className="flex items-center gap-1.5 text-gray-900"><span className={`h-2.5 w-2.5 rounded-full ${recent ? "bg-[#65B924]" : "bg-gray-300"}`} />{entry.name}</b>
                    <span className="text-xs text-gray-500">{dayKey(entry.last) === todayKey() ? timeFmt.format(entry.last) : shortDateFmt.format(entry.last)}</span>
                  </div>
                  <p className="mt-1 text-gray-500">{ROLE_LABELS[entry.role] || entry.role || "-"}</p>
                  {entry.lastOk ? <p className="mt-1 text-gray-600">Terakhir aktif {relative(entry.lastOk)}</p> : <p className="mt-1 text-gray-600">Belum berhasil login</p>}
                  {countText(entry.counts) && <p className="text-gray-600">{countText(entry.counts)}</p>}
                  {entry.counts.login_failed > 0 && <p className="font-semibold text-red-700">{entry.counts.login_failed}x login gagal</p>}
                  <p className="mt-1 text-gray-600">
                    Pakai: {devices.length > 1 ? <b className="text-amber-700">{devices.length} perangkat</b> : null} {devices.join(", ") || "-"}
                  </p>
                </button>
              );
            })}
          </div>
        )
      )}

      {!loading && !error && tab === "devices" && (
        perDevice.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">Belum ada log pada pilihan ini.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {perDevice.map((entry) => (
              <div key={entry.key} className="rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <b className="flex items-center gap-1.5 text-gray-900">{isPhone(entry.row) ? <Smartphone size={15} /> : <Laptop size={15} />}{entry.code}</b>
                  <span className="text-xs text-gray-500">{relative(entry.last)}</span>
                </div>
                <p className="mt-1 text-gray-600">{deviceText(entry.row)}</p>
                <p className="mt-1 text-gray-600">
                  Dipakai: {entry.users.size > 1 ? <b className="text-amber-700">{entry.users.size} akun</b> : null} {[...entry.users.values()].join(", ")}
                </p>
              </div>
            ))}
          </div>
        )
      )}

      {notice && <NoticeDialog {...notice} onClose={() => setNotice(null)} />}
    </div>
  );
}

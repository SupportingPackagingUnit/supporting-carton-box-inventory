import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  History,
  RefreshCw,
  Search,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { matchesSearch } from "../lib/search";
import { useAuth } from "../context/AuthContext";
import { localDateString, shiftFromDate } from "../lib/shift";

const numberFormat = new Intl.NumberFormat("id-ID");

function number(value) {
  return numberFormat.format(Number(value) || 0);
}

function dateTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  });
}

function localDate(value) {
  return value ? localDateString(new Date(value)) : "";
}

function shiftFor(transaction) {
  if (transaction.shift) return transaction.shift;
  return shiftFromDate(new Date(transaction.created_at));
}

function statusLabel(status) {
  return status === "posted" ? "POSTED" : "VOID";
}

function userLabel(user, id) {
  if (user?.full_name) return user.full_name;
  if (user?.username) return `@${user.username}`;
  return id ? `Pengguna ${String(id).slice(0, 8)}` : "Pengguna tidak diketahui";
}

function snapshotValue(label, value, itemMap, locationMap) {
  if (value == null || value === "") return null;
  if (label === "item_id") {
    const item = itemMap.get(String(value));
    return item ? `${item.brand} – ${item.size}` : `Item #${value}`;
  }
  if (label === "location_id") {
    const location = locationMap.get(String(value));
    return location ? `${location.code} – ${location.description || ""}` : `Lokasi #${value}`;
  }
  if (label === "status") return value === "posted" ? "Aktif" : value === "void" ? "Dibatalkan" : value;
  if (["bottom_qty", "top_qty"].includes(label)) return number(value);
  if (["transaction_date", "created_at", "updated_at", "voided_at"].includes(label)) return dateTime(value);
  return String(value);
}

const SNAPSHOT_FIELDS = [
  ["transaction_no", "Nomor transaksi"], ["transaction_date", "Tanggal transaksi"],
  ["shift", "Shift"], ["location_id", "Lokasi"], ["item_id", "Item"],
  ["destination", "Tujuan"], ["bottom_qty", "Jumlah Bottom"], ["top_qty", "Jumlah Top"],
  ["received_from", "Diterima dari"], ["reference", "Nomor referensi"],
  ["notes", "Catatan"], ["status", "Status"], ["void_reason", "Alasan pembatalan"],
  ["voided_at", "Waktu pembatalan"],
];

function SnapshotSection({ title, snapshot, itemMap, locationMap }) {
  if (!snapshot) return null;
  const header = snapshot.header || snapshot;
  const details = Array.isArray(snapshot.details) ? snapshot.details : [];
  const fields = SNAPSHOT_FIELDS
    .map(([key, label]) => [label, snapshotValue(key, header[key], itemMap, locationMap)])
    .filter(([, value]) => value != null);

  return <section className="rounded-lg border border-gray-200 bg-white p-3">
    <h4 className="mb-2 text-xs font-semibold text-gray-700">{title}</h4>
    {fields.length > 0 && <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">{fields.map(([label, value]) => <div key={label}>
      <dt className="text-[10px] text-gray-500">{label}</dt><dd className="break-words text-xs text-gray-800">{value}</dd>
    </div>)}</dl>}
    {details.length > 0 && <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Rincian item</p>
      {details.map((detail, index) => {
        const item = itemMap.get(String(detail.item_id));
        const location = locationMap.get(String(detail.location_id));
        return <div key={`${detail.item_id}-${detail.location_id}-${index}`} className="rounded-md bg-gray-50 p-2 text-xs">
          <p className="font-medium text-gray-800">{item ? `${item.brand} – ${item.size}` : `Item #${detail.item_id ?? "-"}`}</p>
          <p className="mt-1 text-gray-600">Lokasi: {location ? `${location.code} – ${location.description || ""}` : `Lokasi #${detail.location_id ?? "-"}`}</p>
          <p className="mt-1 text-gray-600">{detail.destination ? `Tujuan: ${detail.destination} · ` : ""}Bottom: {number(detail.bottom_qty)} · Top: {number(detail.top_qty)}</p>
          {(detail.received_from || detail.notes) && <p className="mt-1 text-gray-600">{detail.received_from ? `Diterima dari: ${detail.received_from}` : `Catatan: ${detail.notes}`}</p>}
        </div>;
      })}
    </div>}
    {fields.length === 0 && details.length === 0 && <p className="text-xs text-gray-500">Tidak ada rincian perubahan yang tersedia.</p>}
  </section>;
}

async function fetchAllRows(makeQuery) {
  const rows = [];
  const pageSize = 1000;

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await makeQuery().range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

function buildTransactionRows(stockIn, stockOut, details) {
  const detailMap = new Map();
  for (const detail of details) {
    const rows = detailMap.get(String(detail.transaction_id)) || [];
    rows.push(detail);
    detailMap.set(String(detail.transaction_id), rows);
  }

  const incoming = stockIn.map((transaction) => ({
    ...transaction,
    type: "stock_in",
    details: [{
      item_id: transaction.item_id,
      location_id: transaction.location_id,
      bottom_qty: transaction.bottom_qty,
      top_qty: transaction.top_qty,
      notes: transaction.notes,
      received_from: transaction.received_from,
    }],
  }));

  const outgoing = stockOut.map((transaction) => {
    const rows = detailMap.get(String(transaction.id));
    return {
      ...transaction,
      type: "stock_out",
      details: rows?.length
        ? rows
        : transaction.item_id
          ? [{
              item_id: transaction.item_id,
              location_id: transaction.location_id,
              destination: transaction.destination,
              bottom_qty: transaction.bottom_qty,
              top_qty: transaction.top_qty,
              notes: transaction.notes,
            }]
          : [],
    };
  });

  return [...incoming, ...outgoing].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at),
  );
}

export default function Transactions() {
  const { isAdmin, isSupportingOperator } = useAuth();
  const [transactions, setTransactions] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [items, setItems] = useState([]);
  const [locations, setLocations] = useState([]);
  const [transactionUsers, setTransactionUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [shiftFilter, setShiftFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const results = await Promise.all([
        fetchAllRows(() => supabase.from("stock_in_transactions").select("*").order("created_at", { ascending: false })),
        fetchAllRows(() => supabase.from("stock_out_transactions").select("*").order("created_at", { ascending: false })),
        fetchAllRows(() => supabase.from("stock_out_transaction_details").select("*").order("line_no", { ascending: true })),
        fetchAllRows(() => supabase.from("item_catalog").select("id, brand, size, size_code, gsm, ream_per_box, no_material, no_sc")),
        fetchAllRows(() => supabase.from("locations").select("id, code, description")),
        fetchAllRows(() => supabase.from("transaction_user_directory").select("id, full_name, username")),
        isAdmin
          ? fetchAllRows(() => supabase.from("transaction_audit_logs").select("*").order("changed_at", { ascending: false }))
          : Promise.resolve([]),
      ]);

      const [incoming, outgoing, details, catalog, locationRows, userRows, auditRows] = results;

      setTransactions(buildTransactionRows(
        incoming,
        outgoing,
        details,
      ));
      setItems(catalog);
      setLocations(locationRows);
      setTransactionUsers(userRows);
      setAuditLogs(auditRows);
    } catch (loadError) {
      setError(loadError.message || "Gagal memuat riwayat transaksi.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const itemMap = useMemo(() => new Map(items.map((item) => [String(item.id), item])), [items]);
  const locationMap = useMemo(() => new Map(locations.map((location) => [String(location.id), location])), [locations]);
  const userMap = useMemo(() => new Map(transactionUsers.map((transactionUser) => [transactionUser.id, transactionUser])), [transactionUsers]);
  const auditMap = useMemo(() => {
    const map = new Map();
    for (const audit of auditLogs) {
      const key = `${audit.transaction_type}:${audit.transaction_id}`;
      const rows = map.get(key) || [];
      rows.push(audit);
      map.set(key, rows);
    }
    return map;
  }, [auditLogs]);

  const filteredTransactions = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return transactions.filter((transaction) => {
      if (typeFilter !== "all" && transaction.type !== typeFilter) return false;
      if (statusFilter !== "all" && transaction.status !== statusFilter) return false;
      const transactionDate = transaction.transaction_date || localDate(transaction.created_at);
      if (dateFrom && transactionDate < dateFrom) return false;
      if (dateTo && transactionDate > dateTo) return false;
      if (shiftFilter !== "all" && shiftFor(transaction) !== shiftFilter) return false;
      if (!keyword) return true;

      const creator = userMap.get(transaction.created_by);
      const searchable = [
        transaction.transaction_no,
        transaction.reference,
        transaction.notes,
        transaction.shift,
        transaction.transaction_date,
        transaction.received_from,
        creator?.full_name,
        creator?.username,
        ...transaction.details.flatMap((detail) => {
          const item = itemMap.get(String(detail.item_id));
          const location = locationMap.get(String(detail.location_id));
          return [item?.brand, item?.size, item?.size_code, item?.no_material, item?.no_sc,
            location?.code, location?.description, detail.destination, detail.notes];
        }),
      ];
      return matchesSearch(searchable, keyword);
    });
  }, [transactions, search, typeFilter, statusFilter, shiftFilter, dateFrom, dateTo, itemMap, locationMap, userMap]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#548C20]"><History size={25} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Riwayat Transaksi</h1>
            <p className="mt-1 text-sm text-gray-500">Rincian Stock In dan Stock Out untuk pemeriksaan dan audit.</p>
          </div>
        </div>
        <button type="button" onClick={loadData} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Perbarui
        </button>
      </header>

      {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={18} className="mt-0.5 shrink-0" />{error}</div>}

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="space-y-3 border-b border-gray-100 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <label className="text-xs text-gray-500">Dari tanggal<input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="mt-1 block rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-800" /></label>
            <label className="text-xs text-gray-500">Sampai tanggal<input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="mt-1 block rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-800" /></label>
            <select value={shiftFilter} onChange={(event) => setShiftFilter(event.target.value)} className="self-end rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"><option value="all">Semua Shift</option><option value="Shift 1">Shift 1</option><option value="Shift 2">Shift 2</option><option value="Di luar shift">Di luar shift</option></select>
          </div>
          {!isSupportingOperator && <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nomor, brand, lokasi, referensi, operator..." className="w-full rounded-lg border border-gray-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#80D927]" />
            </div>
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm">
              <option value="all">Semua Jenis</option><option value="stock_in">Stock In</option><option value="stock_out">Stock Out</option>
            </select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm">
              <option value="all">Semua Status</option><option value="posted">Posted</option><option value="void">Void</option>
            </select>
          </div>}
          {isAdmin ? (
            <p className="text-xs text-gray-500">Riwayat menampilkan snapshot sebelum/sesudah koreksi, alasan perubahan, dan operator yang melakukan aksi.</p>
          ) : (
            <p className="text-xs text-gray-500">Jejak audit lengkap dan snapshot perubahan hanya tersedia untuk admin sesuai kebijakan akses database.</p>
          )}
        </div>

        {loading ? <div className="p-10 text-center text-sm text-gray-500">Memuat riwayat transaksi...</div> : filteredTransactions.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">Tidak ada transaksi yang cocok dengan filter.</div>
        ) : <div className="space-y-3 p-4">
          {filteredTransactions.map((transaction) => {
            const isIncoming = transaction.type === "stock_in";
            const Icon = isIncoming ? ArrowDownToLine : ArrowUpFromLine;
            const creator = userMap.get(transaction.created_by);
            const relatedAudits = auditMap.get(`${transaction.type}:${transaction.id}`) || [];
            return <article key={`${transaction.type}-${transaction.id}`} className="overflow-hidden rounded-xl border border-gray-200">
              <div className="flex flex-col gap-3 bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className={`mt-0.5 rounded-lg p-2 ${isIncoming ? "bg-green-100 text-green-800" : "bg-orange-100 text-orange-800"}`}><Icon size={17} /></span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-gray-900">{transaction.transaction_no}</span>
                      <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-gray-700">{isIncoming ? "Stock In" : "Stock Out"}</span>
                      {!isSupportingOperator && <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${transaction.status === "posted" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>{statusLabel(transaction.status)}</span>}
                    </div>
                    <p className="mt-1 text-xs text-gray-700">Transaksi dibuat oleh <span className="font-medium">{creator?.username ? `@${creator.username}` : userLabel(creator, transaction.created_by)}</span></p>
                    <p className="mt-0.5 text-xs text-gray-500">{transaction.transaction_date || localDate(transaction.created_at)} · {shiftFor(transaction)} · {dateTime(transaction.created_at)}</p>
                  </div>
                </div>
                {!isSupportingOperator && <div className="text-xs text-gray-500 sm:text-right">
                  <p>{isIncoming ? "Diterima dari" : `${transaction.transaction_date ? `Tanggal ${transaction.transaction_date} · ` : ""}${transaction.shift || "Shift -"}`}</p>
                  <p className="mt-1 font-medium text-gray-700">{isIncoming ? transaction.received_from || "-" : transaction.reference ? `Referensi: ${transaction.reference}` : "Tanpa referensi"}</p>
                </div>}
              </div>

              <div className="max-h-[55vh] overflow-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="bg-white text-[10px] uppercase tracking-wide text-gray-500"><tr>
                    <th className="px-4 py-2.5">Brand / Size</th><th className="px-4 py-2.5">Lokasi</th>
                    {!isSupportingOperator && <th className="px-4 py-2.5">Tujuan / Pengirim</th>}<th className="px-4 py-2.5 text-right">Bottom</th>
                    <th className="px-4 py-2.5 text-right">Top</th>{!isSupportingOperator && <th className="px-4 py-2.5">Catatan</th>}
                  </tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {transaction.details.map((detail, index) => {
                      const item = itemMap.get(String(detail.item_id));
                      const location = locationMap.get(String(detail.location_id));
                      return <tr key={`${transaction.id}-${index}`}>
                        <td className="px-4 py-3"><p className="font-semibold text-gray-800">{item ? `${item.brand} – ${item.size}` : `Item #${detail.item_id}`}</p><p className="mt-0.5 text-[10px] text-gray-500">GSM {item?.gsm ?? "-"} · {item?.ream_per_box ?? "-"} R/B · {item?.size_code || "-"}</p></td>
                        <td className="px-4 py-3">{location ? `${location.code} – ${location.description || ""}` : `Lokasi #${detail.location_id}`}</td>
                        {!isSupportingOperator && <td className="px-4 py-3">{isIncoming ? detail.received_from || "-" : detail.destination || "-"}</td>}
                        <td className="px-4 py-3 text-right tabular-nums">{number(detail.bottom_qty)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{number(detail.top_qty)}</td>
                        {!isSupportingOperator && <td className="px-4 py-3">{detail.notes || "-"}</td>}
                      </tr>;
                    })}
                    {transaction.details.length === 0 && <tr><td colSpan={6} className="px-4 py-5 text-center text-gray-500">Detail item tidak tersedia.</td></tr>}
                  </tbody>
                </table>
              </div>

              {!isSupportingOperator && transaction.notes && <p className="border-t border-gray-100 px-4 py-2.5 text-xs text-gray-600">Catatan transaksi: {transaction.notes}</p>}
              {!isSupportingOperator && transaction.status === "void" && <p className="border-t border-red-100 bg-red-50 px-4 py-2.5 text-xs text-red-700">Dibatalkan {dateTime(transaction.voided_at)} · Alasan: {transaction.void_reason || "Tidak dicatat"}</p>}

              {isAdmin && <div className="border-t border-gray-100 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Jejak Audit ({relatedAudits.length} aksi)</h3>
                {relatedAudits.length === 0 ? <p className="mt-2 text-xs text-gray-500">Belum ada event audit yang tercatat.</p> : <ol className="mt-3 space-y-3 border-l border-gray-200 pl-4">
                  {relatedAudits.map((audit) => {
                    const actor = userMap.get(audit.changed_by);
                    const action = { created: "Transaksi dibuat", updated: "Transaksi dikoreksi", voided: "Transaksi dibatalkan" }[audit.action_type] || audit.action_type;
                    return <li key={audit.id} className="relative text-xs">
                      <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#80D927]" />
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><span className="font-semibold text-gray-800">{action}</span><time className="text-gray-500">{dateTime(audit.changed_at)}</time></div>
                      <p className="mt-1 text-gray-600">{audit.action_type === "created" ? "Transaksi dibuat oleh" : "Aksi dilakukan oleh"} {userLabel(actor, audit.changed_by)}{audit.reason ? ` · Alasan: ${audit.reason}` : ""}</p>
                      {(audit.old_values || audit.new_values) && <details className="mt-2 rounded-lg bg-gray-50 p-3">
                        <summary className="cursor-pointer font-medium text-gray-700">Lihat ringkasan perubahan</summary>
                        <div className="mt-3 grid gap-3 lg:grid-cols-2">
                          <SnapshotSection title="Sebelum" snapshot={audit.old_values} itemMap={itemMap} locationMap={locationMap} />
                          <SnapshotSection title="Sesudah" snapshot={audit.new_values} itemMap={itemMap} locationMap={locationMap} />
                        </div>
                      </details>}
                    </li>;
                  })}
                </ol>}
              </div>}
            </article>;
          })}
        </div>}
        {!loading && <div className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500">Menampilkan {filteredTransactions.length} dari {transactions.length} transaksi.</div>}
      </section>
    </div>
  );
}

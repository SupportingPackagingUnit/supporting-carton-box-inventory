import { useState } from "react";
import { localDateString, shiftFromDate } from "../lib/shift";

export default function CurrentShiftHistory({ type, transactions, details = [], itemMap, locationMap, userMap }) {
  const [now] = useState(() => new Date());
  const today = localDateString(now);
  const activeShift = shiftFromDate(now);
  const detailMap = new Map();
  for (const detail of details) {
    const rows = detailMap.get(String(detail.transaction_id)) || [];
    rows.push(detail);
    detailMap.set(String(detail.transaction_id), rows);
  }
  const rows = transactions.filter((transaction) => {
    if (transaction.status && transaction.status !== "posted") return false;
    const date = transaction.transaction_date || localDateString(new Date(transaction.created_at));
    const shift = transaction.shift || shiftFromDate(new Date(transaction.created_at));
    return date === today && shift === activeShift;
  });
  const title = type === "stock_in" ? "Stock In" : "Stock Out";

  return <section className="mx-5 mt-4 rounded-lg border border-blue-200 bg-blue-50/60 p-3">
    <div className="flex items-center justify-between gap-3">
      <div><h3 className="text-sm font-semibold text-gray-800">Riwayat {title} shift berjalan</h3><p className="mt-0.5 text-xs text-gray-500">{today} · {activeShift}</p></div>
      <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-gray-700">{rows.length} transaksi</span>
    </div>
    {rows.length === 0 ? <p className="mt-2 text-xs text-gray-500">Belum ada transaksi pada shift ini.</p> : <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto">
      {rows.map((transaction) => {
        const detailRows = type === "stock_in"
          ? [{ item_id: transaction.item_id, location_id: transaction.location_id, bottom_qty: transaction.bottom_qty, top_qty: transaction.top_qty }]
          : detailMap.get(String(transaction.id)) || (transaction.item_id ? [{ item_id: transaction.item_id, location_id: transaction.location_id, bottom_qty: transaction.bottom_qty, top_qty: transaction.top_qty }] : []);
        const user = userMap?.get(transaction.created_by);
        return <div key={transaction.id} className="rounded-md bg-white px-2.5 py-2 text-xs">
          <p className="font-medium text-gray-800">{transaction.transaction_no} · {user?.username ? `@${user.username}` : user?.full_name || "Pengguna"}</p>
          {detailRows.map((detail, index) => {
            const item = itemMap.get(String(detail.item_id));
            const location = locationMap.get(String(detail.location_id));
            return <p key={`${transaction.id}-${index}`} className="mt-0.5 text-gray-600">{item ? `${item.brand} / ${item.size}` : "Item"} · {location?.code || "Lokasi"} · B {Number(detail.bottom_qty || 0).toLocaleString("id-ID")} / T {Number(detail.top_qty || 0).toLocaleString("id-ID")}</p>;
          })}
        </div>;
      })}
    </div>}
  </section>;
}

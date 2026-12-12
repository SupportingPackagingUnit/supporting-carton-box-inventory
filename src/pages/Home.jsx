import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeftRight, ClipboardList, PackageMinus, PackagePlus, RefreshCw, Search } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { localDateString, shiftFromDate } from "../lib/shift";

const fmt = (value) => Number(value || 0).toLocaleString("id-ID");
const timeOf = (value) => new Date(value).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

const TILES = [
  { label: "Stok In", hint: "Barang datang + stiker", path: "/stock-in", Icon: PackagePlus, className: "bg-gradient-to-br from-[#6CC21C] to-[#4E9A12] text-white" },
  { label: "Stok Out", hint: "Keluar ke tujuan", path: "/stock-out", Icon: PackageMinus, className: "bg-gradient-to-br from-red-500 to-red-700 text-white" },
  { label: "Pindah Lokasi", hint: "Scan stiker → pindah", path: "/scan?action=move", Icon: ArrowLeftRight, className: "bg-gradient-to-br from-purple-500 to-purple-700 text-white" },
  { label: "Stock Take", hint: "Hitung fisik", path: "/stock-take", Icon: ClipboardList, className: "bg-gradient-to-br from-blue-500 to-blue-700 text-white" },
];

export default function Home() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [totals, setTotals] = useState(null);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const shift = shiftFromDate();
  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError("");
    try {
      const today = localDateString();
      const [itemRes, balRes, locRes, inRes, outRes] = await Promise.all([
        supabase.from("item_catalog").select("id, brand, size, gsm").eq("is_active", true),
        supabase.from("inventory_balances").select("item_id, bottom_good, top_good"),
        supabase.from("locations").select("id, code"),
        supabase.from("stock_in_transactions").select("id, transaction_no, item_id, location_id, bottom_qty, top_qty, status, created_at, transaction_date").eq("created_by", userId).order("created_at", { ascending: false }).limit(8),
        supabase.from("stock_out_transactions").select("id, transaction_no, status, created_at, transaction_date").eq("created_by", userId).order("created_at", { ascending: false }).limit(8),
      ]);
      for (const result of [itemRes, balRes, locRes, inRes, outRes]) if (result.error) throw result.error;

      const items = new Map((itemRes.data || []).map((item) => [String(item.id), item]));
      const locations = new Map((locRes.data || []).map((location) => [String(location.id), location]));
      let bottom = 0;
      let top = 0;
      for (const row of balRes.data || []) {
        if (!items.has(String(row.item_id))) continue;
        bottom += Number(row.bottom_good) || 0;
        top += Number(row.top_good) || 0;
      }
      setTotals({ bottom, top, sets: Math.min(bottom, top) });

      const outTx = (outRes.data || []).filter((tx) => tx.status === "posted" && (tx.transaction_date || localDateString(new Date(tx.created_at))) === today);
      let outDetails = [];
      if (outTx.length) {
        const { data, error: detailError } = await supabase.from("stock_out_transaction_details").select("transaction_id, item_id, location_id, destination, bottom_qty, top_qty").in("transaction_id", outTx.map((tx) => tx.id));
        if (detailError) throw detailError;
        outDetails = data || [];
      }
      const describe = (itemId) => {
        const item = items.get(String(itemId));
        return item ? `${item.brand} ${item.size} · ${item.gsm} GSM` : `Item #${itemId}`;
      };
      const rows = [
        ...(inRes.data || [])
          .filter((tx) => tx.status === "posted" && (tx.transaction_date || localDateString(new Date(tx.created_at))) === today)
          .map((tx) => ({ key: `in-${tx.id}`, type: "in", title: describe(tx.item_id), sub: `Stok In · ${locations.get(String(tx.location_id))?.code || "-"} · ${timeOf(tx.created_at)}`, bottom: tx.bottom_qty, top: tx.top_qty, at: tx.created_at })),
        ...outTx.flatMap((tx) => outDetails.filter((detail) => detail.transaction_id === tx.id).map((detail, index) => ({
          key: `out-${tx.id}-${index}`, type: "out", title: describe(detail.item_id), sub: `Stok Out · ${locations.get(String(detail.location_id))?.code || "-"} → ${detail.destination || "-"} · ${timeOf(tx.created_at)}`, bottom: detail.bottom_qty, top: detail.top_qty, at: tx.created_at,
        }))),
      ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 6);
      setRecent(rows);
    } catch (loadError) {
      setError(loadError?.message || "Gagal memuat data.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const name = profile?.full_name || profile?.username || "Operator";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Halo, {name.split(" ")[0]}</h1>
          <p className="mt-1 text-sm text-gray-500">{shift === "Di luar shift" ? "Di luar jam shift" : shift} · Mau kerjakan apa?</p>
        </div>
        <button type="button" onClick={load} disabled={loading} aria-label="Muat ulang" className="ui-btn rounded-lg border border-gray-300 bg-white p-2.5 text-gray-700 disabled:opacity-50">
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <section>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-gray-500">Aksi cepat</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TILES.map(({ label, hint, path, Icon, className }) => (
            <Link key={path} to={path} className={`flex min-h-[104px] flex-col justify-between rounded-2xl p-4 shadow-md shadow-black/10 transition active:scale-[0.97] ${className}`}>
              <Icon size={28} />
              <span>
                <span className="block text-base font-extrabold leading-tight">{label}</span>
                <span className="block text-[11px] opacity-90">{hint}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-3 divide-x divide-gray-100 rounded-2xl border border-gray-200 bg-white py-3 text-center">
        {[["Bottom", totals?.bottom], ["Top", totals?.top], ["Set lengkap", totals?.sets]].map(([label, value]) => (
          <div key={label}>
            <p className="text-[11px] text-gray-500">{label}</p>
            <p className="text-lg font-extrabold tabular-nums text-gray-900">{totals ? fmt(value) : "..."}</p>
          </div>
        ))}
      </section>

      <form onSubmit={(event) => { event.preventDefault(); navigate(`/inventory${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`); }} className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} enterKeyHint="search" placeholder="Cari stok: brand / size / GSM…" className="w-full rounded-xl border border-gray-300 bg-white py-3.5 pl-10 pr-20 text-sm outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20" />
        <button type="submit" className="ui-btn absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg bg-[#171B19] px-3.5 py-2 text-xs font-semibold text-white">Cari</button>
      </form>

      <section>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-gray-500">Input saya hari ini</p>
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {!error && !loading && recent.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 bg-white p-4 text-center text-sm text-gray-500">Belum ada Stok In / Stok Out dari akun Anda hari ini.</p>}
        <div className="space-y-2">
          {recent.map((row) => (
            <div key={row.key} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${row.type === "in" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                {row.type === "in" ? <PackagePlus size={20} /> : <PackageMinus size={20} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-gray-800">{row.title}</p>
                <p className="truncate text-xs text-gray-500">{row.sub}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${row.type === "in" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>
                {row.type === "in" ? "+" : "−"}B {fmt(row.bottom)} / T {fmt(row.top)}
              </span>
            </div>
          ))}
        </div>
        <Link to="/transactions" className="mt-2 block text-center text-xs font-semibold text-[#3d6b1b]">Lihat semua riwayat →</Link>
      </section>
    </div>
  );
}

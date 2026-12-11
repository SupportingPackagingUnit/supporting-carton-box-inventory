import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabase";

const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const formatNumber = (value) => formatter.format(Number(value) || 0);

// Tampilan info dasar item untuk orang yang membuka link QR tanpa akun.
export default function PublicItemInfo({ itemId }) {
  const location = useLocation();
  const [state, setState] = useState({ loading: true, info: null, error: "" });

  useEffect(() => {
    let active = true;
    supabase
      .rpc("get_public_item_info", { p_item_id: Number(itemId) })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setState({ loading: false, info: null, error: "Info item tidak dapat dimuat." });
        else if (!data) setState({ loading: false, info: null, error: "Item tidak ditemukan." });
        else setState({ loading: false, info: data, error: "" });
      });
    return () => {
      active = false;
    };
  }, [itemId]);

  const { loading, info, error } = state;

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <section className="w-full max-w-sm space-y-5 rounded-2xl border bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <img src="/brand-logo-192.png" alt="" className="h-10 w-10" />
          <p className="text-sm font-semibold uppercase tracking-wide text-gray-500">Supporting Carton Box</p>
        </div>

        {loading && <p className="text-sm text-gray-500">Memuat info item...</p>}
        {!loading && error && <p className="text-sm text-red-700">{error}</p>}

        {!loading && info && (
          <>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{info.brand}</h1>
              <p className="mt-1 text-base text-gray-600">
                {info.size} - {info.gsm} GSM - {info.ream_per_box} R/B
              </p>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold text-gray-700">Qty</p>
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-xl bg-gray-50 p-4">
                  <p className="text-xs text-gray-500">Bottom</p>
                  <p className="text-2xl font-bold tabular-nums">{formatNumber(info.bottom)}</p>
                </div>
                <div className="rounded-xl bg-gray-50 p-4">
                  <p className="text-xs text-gray-500">Top</p>
                  <p className="text-2xl font-bold tabular-nums">{formatNumber(info.top)}</p>
                </div>
              </div>
            </div>
          </>
        )}

        <Link
          to="/login"
          state={{ from: location }}
          className="block rounded-lg border border-gray-300 px-4 py-2.5 text-center text-sm font-medium text-gray-700"
        >
          Login untuk detail lengkap
        </Link>
      </section>
    </main>
  );
}

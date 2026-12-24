import { useCallback, useState } from "react";
import { loadLabelState, planLabelScan } from "./labelUsage";

/**
 * Alur setelah scan label: cek pemakaian, tampilkan peringatan bila perlu,
 * lalu panggil apply(plan).
 * stockByLocation = sisa stok item per lokasi di luar baris form lain.
 */
export function useLabelScan({ usageType, onError }) {
  const [warning, setWarning] = useState(null);
  const [checking, setChecking] = useState(false);

  const checkLabel = useCallback(async ({ label, stockByLocation, ignoreStockOutId, apply }) => {
    setChecking(true);
    try {
      const { usages, position } = await loadLabelState(label);
      const plan = planLabelScan({
        label,
        usageType,
        position,
        stockByLocation,
        usages: usages.filter((usage) => !ignoreStockOutId || usage.stock_out_id !== ignoreStockOutId),
      });
      if (plan.status === "ok") apply(plan);
      else setWarning({ title: plan.title, message: plan.message, onConfirm: plan.status === "confirm" ? () => { setWarning(null); apply(plan); } : undefined });
    } catch (error) {
      onError(error?.message || "Label gagal diperiksa. Coba scan lagi.");
    } finally {
      setChecking(false);
    }
  }, [usageType, onError]);

  return { checkLabel, checking, warning, showWarning: setWarning, closeWarning: () => setWarning(null) };
}

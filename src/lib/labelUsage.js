import { supabase } from "./supabase";

export const USAGE_NAMES = { stock_out: "Stock Out", machine_issue: "Kirim ke Mesin" };
const fmt = (value) => Number(value || 0).toLocaleString("id-ID");
const fmtTime = (value) => new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const usageText = (usage) => `${USAGE_NAMES[usage.usage_type]} ${usage.transaction_no || ""}\n${fmtTime(usage.used_at)}${usage.used_by ? ` oleh ${usage.used_by}` : ""}\nBottom ${fmt(usage.bottom_qty)} · Top ${fmt(usage.top_qty)}`;

// Riwayat pemakaian label dan isi raknya saat ini.
export async function loadLabelState(label) {
  const [usageResult, positionResult] = await Promise.all([
    supabase.rpc("get_label_usage", { p_label_code: label.code }),
    label.positionId
      ? supabase.from("inventory_position_balances").select("qty_bottom, qty_top").eq("position_id", label.positionId).eq("item_id", label.itemId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (usageResult.error?.code === "PGRST202") throw new Error("Fitur scan label belum aktif di database. Jalankan file SQL label QR terlebih dahulu.");
  if (usageResult.error) throw usageResult.error;
  if (positionResult.error) throw positionResult.error;
  return {
    usages: usageResult.data || [],
    position: label.positionId
      ? { bottom: Number(positionResult.data?.qty_bottom || 0), top: Number(positionResult.data?.qty_top || 0) }
      : null,
  };
}

/**
 * Tentukan hasil scan label untuk satu form.
 * stockByLocation: [{ locationId, code, bottom, top }] = sisa stok item yang masih bisa diambil.
 * Hasil: { status: "blocked" | "confirm" | "ok", title, message, locationId, bottom, top }
 */
export function planLabelScan({ label, usageType, usages, position, stockByLocation }) {
  const blocked = (title, message) => ({ status: "blocked", title, message });

  const other = usages.find((usage) => usage.usage_type !== usageType);
  if (other) {
    return blocked(
      `Label sudah di-scan di ${USAGE_NAMES[other.usage_type]}`,
      `${usageText(other)}\n\nBarang ini tidak bisa dicatat lagi di ${USAGE_NAMES[usageType]}, supaya stok tidak terpotong dua kali.`,
    );
  }

  const left = {
    bottom: Math.max(0, label.bottom - usages.reduce((sum, usage) => sum + Number(usage.bottom_qty || 0), 0)),
    top: Math.max(0, label.top - usages.reduce((sum, usage) => sum + Number(usage.top_qty || 0), 0)),
  };
  if (usages.length && left.bottom + left.top === 0) {
    return blocked("Label ini sudah habis dipakai", `${usageText(usages[0])}\n\nSemua isi label sudah tercatat keluar.`);
  }

  const warnings = [];
  if (usages.length) warnings.push(`Label ini pernah dipakai:\n${usageText(usages[0])}\nSisa di label: Bottom ${fmt(left.bottom)} · Top ${fmt(left.top)}.`);

  const stocked = stockByLocation.filter((row) => row.bottom + row.top > 0);
  if (!stocked.length) return blocked("Stok item ini kosong", "Saldo item ini sudah 0 di semua line, atau sudah dimasukkan di baris lain.");
  let source = stocked.find((row) => String(row.locationId) === String(label.locationId));
  const atLabelLocation = Boolean(source);
  if (!source && stocked.length === 1) {
    [source] = stocked;
    warnings.push(`Stok di line pada label sudah kosong. Stok item ini sekarang ada di ${source.code}.`);
  } else if (!source) {
    warnings.push(`Stok di line pada label sudah kosong. Pilih lokasi sumbernya: ${stocked.map((row) => row.code).join(", ")}.`);
  }

  let limit = source || left;
  if (atLabelLocation && position) {
    if (position.bottom + position.top > 0) {
      limit = { bottom: Math.min(limit.bottom, position.bottom), top: Math.min(limit.top, position.top) };
    } else {
      warnings.push("Rak pada label ini tercatat sudah kosong. Pastikan barangnya memang masih ada.");
    }
  }

  return {
    status: warnings.length ? "confirm" : "ok",
    title: usages.length ? "Label ini pernah di-scan" : "Periksa dulu",
    message: warnings.join("\n\n"),
    locationId: source ? String(source.locationId) : "",
    bottom: Math.min(left.bottom, limit.bottom),
    top: Math.min(left.top, limit.top),
  };
}

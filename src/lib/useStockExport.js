import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase";
import { compareLocationCodes } from "./locations";

// Data stok per line/rak dan pilihan area, dipakai Export Excel dan Export Label.

const PAGE_SIZE = 1000;

async function fetchAll(buildQuery) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

function itemSort(a, b) {
  return String(a.brand || "").localeCompare(String(b.brand || ""), "id")
    || String(a.size || "").localeCompare(String(b.size || ""), "id", { numeric: true });
}

export function useStockExport() {
  const [locations, setLocations] = useState([]);
  const [rowsByLocation, setRowsByLocation] = useState(new Map());
  const [selected, setSelected] = useState(new Set());
  const [mode, setMode] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [locationRes, balances, positionBalances] = await Promise.all([
        supabase.from("locations").select("id, code, location_type, is_active").eq("is_active", true).in("location_type", ["storage", "temporary"]),
        fetchAll(() => supabase.from("inventory_balances").select("item_id, location_id, bottom_good, top_good").order("item_id").order("location_id")),
        fetchAll(() => supabase
          .from("inventory_position_balances")
          .select("id, position_id, item_id, qty_bottom, qty_top, storage_positions!inner(location_id, column_code, row_number, level_number)")
          .order("id")),
      ]);
      if (locationRes.error) throw locationRes.error;
      const locationRows = [...(locationRes.data || [])].sort(compareLocationCodes);
      const locationMap = new Map(locationRows.map((location) => [Number(location.id), location]));

      const itemIds = new Set();
      balances.forEach((row) => itemIds.add(Number(row.item_id)));
      positionBalances.forEach((row) => itemIds.add(Number(row.item_id)));
      const ids = [...itemIds];
      const items = [];
      for (let offset = 0; offset < ids.length; offset += 300) {
        const { data, error: itemError } = await supabase
          .from("item_catalog")
          .select("id, brand, size, size_code, gsm, ream_per_box")
          .in("id", ids.slice(offset, offset + 300));
        if (itemError) throw itemError;
        items.push(...(data || []));
      }
      const itemMap = new Map(items.map((item) => [Number(item.id), item]));

      // Baris per posisi rak/tumpukan.
      const result = new Map();
      const positioned = new Map(); // `${location}:${item}` -> { bottom, top }
      for (const row of positionBalances) {
        const position = Array.isArray(row.storage_positions) ? row.storage_positions[0] : row.storage_positions;
        const bottom = Number(row.qty_bottom) || 0;
        const top = Number(row.qty_top) || 0;
        if (!position || (bottom <= 0 && top <= 0)) continue;
        const locationId = Number(position.location_id);
        const location = locationMap.get(locationId);
        const item = itemMap.get(Number(row.item_id));
        if (!location || !item) continue;
        const list = result.get(locationId) || [];
        list.push({
          positionId: row.position_id,
          labelCode: `RAK-${row.id}`,
          line: position.column_code || location.code,
          rak: Number(position.row_number) || "",
          no: Number(position.level_number) || "",
          item,
          bottom,
          top,
          note: "",
        });
        result.set(locationId, list);
        const key = `${locationId}:${item.id}`;
        const sum = positioned.get(key) || { bottom: 0, top: 0 };
        sum.bottom += bottom;
        sum.top += top;
        positioned.set(key, sum);
      }

      // Sisa stok di line yang belum punya posisi rak.
      for (const row of balances) {
        const locationId = Number(row.location_id);
        const location = locationMap.get(locationId);
        const item = itemMap.get(Number(row.item_id));
        if (!location || !item) continue;
        const sum = positioned.get(`${locationId}:${item.id}`) || { bottom: 0, top: 0 };
        const bottom = Math.max(0, (Number(row.bottom_good) || 0) - sum.bottom);
        const top = Math.max(0, (Number(row.top_good) || 0) - sum.top);
        if (bottom <= 0 && top <= 0) continue;
        const list = result.get(locationId) || [];
        list.push({ positionId: "", labelCode: `LN-${locationId}-${item.id}`, line: location.code, rak: "", no: "", item, bottom, top, note: "Belum ada posisi rak" });
        result.set(locationId, list);
      }

      for (const [locationId, list] of result) {
        result.set(locationId, list.sort((a, b) => {
          const aNo = a.rak === "" ? 1 : 0;
          const bNo = b.rak === "" ? 1 : 0;
          return aNo - bNo
            || (Number(a.rak) || 0) - (Number(b.rak) || 0)
            || (Number(a.no) || 0) - (Number(b.no) || 0)
            || itemSort(a.item, b.item);
        }));
      }

      setLocations(locationRows);
      setRowsByLocation(result);
      setSelected((current) => (current.size
        ? current
        : new Set(locationRows.filter((location) => location.location_type === "storage").map((location) => Number(location.id)))));
    } catch (loadError) {
      setError(loadError.message || "Gagal memuat data stok.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const storageIds = useMemo(
    () => locations.filter((location) => location.location_type === "storage").map((location) => Number(location.id)),
    [locations],
  );
  const chosenIds = useMemo(() => {
    const ids = mode === "all" ? storageIds : locations.map((location) => Number(location.id)).filter((id) => selected.has(id));
    return ids;
  }, [mode, storageIds, locations, selected]);

  const summary = useMemo(() => {
    let rows = 0;
    let bottom = 0;
    let top = 0;
    let unplaced = 0;
    for (const id of chosenIds) {
      for (const row of rowsByLocation.get(id) || []) {
        rows += 1;
        bottom += row.bottom;
        top += row.top;
        if (row.note) unplaced += 1;
      }
    }
    return { rows, bottom, top, unplaced, lines: chosenIds.filter((id) => rowsByLocation.get(id)?.length).length };
  }, [chosenIds, rowsByLocation]);

  const chosenLocations = useMemo(
    () => locations.filter((location) => chosenIds.includes(Number(location.id))),
    [locations, chosenIds],
  );

  // Bagian nama file: cakupan line dan waktu export (WIB).
  const fileSuffix = () => {
    const stamp = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).format(new Date()).replace(/[-:]/g, "").replace(" ", "-");
    const scope = mode === "all"
      ? "semua-line"
      : chosenLocations.length <= 3 ? chosenLocations.map((location) => location.code).join("-") : `${chosenLocations.length}-line`;
    return `${scope}_${stamp}`;
  };

  return {
    locations, rowsByLocation, selected, setSelected, mode, setMode,
    loading, error, load, chosenLocations, summary, fileSuffix,
  };
}

import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Footprints, LocateFixed, MapPin, Minus, Plus, RefreshCw, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";

const numberFormat = new Intl.NumberFormat("id-ID");
const formatNumber = (value) => numberFormat.format(Number(value) || 0);

const standardAreaCodes = [
  ...Array.from({ length: 12 }, (_, index) => `L${12 - index}`),
  ...Array.from({ length: 18 }, (_, index) => `E${18 - index}`),
  ...Array.from({ length: 13 }, (_, index) => `J${13 - index}`),
];
const llAreaCodes = Array.from({ length: 7 }, (_, index) => `LL-${7 - index}`);

const clampZoom = (value) => Math.min(8, Math.max(0.25, value));

// Nama brand singkat: 4 huruf kata pertama + huruf awal kata berikutnya (FORESTWAY BLUE -> FORE·B).
function shortBrand(brand) {
  const words = String(brand || "").replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const rest = words.slice(1).map((word) => word[0]).join("");
  return rest ? `${words[0].slice(0, 4)}·${rest}` : words[0].slice(0, 4);
}

// Pencarian bebas: setiap kata yang diketik harus ada di data barang/posisi,
// urutan bebas, tidak peduli spasi ganda, titik, strip, atau huruf besar/kecil.
// Contoh: "kaunet b", "kau blue", "blue a4", "kaunetblue" semuanya cocok ke KAUNET BLUE A4.
const normalizeText = (value) => String(value ?? "")
  .toLocaleLowerCase("id")
  .normalize("NFKD")
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .trim();

function searchTokens(query) {
  return normalizeText(query).split(" ").filter(Boolean);
}

function textMatches(values, query) {
  const tokens = searchTokens(query);
  if (!tokens.length) return false;
  const haystack = normalizeText(values.join(" "));
  const compact = haystack.replace(/ /g, "");
  return tokens.every((token) => haystack.includes(token) || compact.includes(token))
    || compact.includes(tokens.join(""));
}

function itemFields(item) {
  return [item.brand, shortBrand(item.brand), item.size, item.size_code, item.gsm, item.ream_per_box];
}

function itemMatchesSearch(item, query) {
  return textMatches(itemFields(item), query);
}

// Cocok jika satu barang di posisi ini (digabung dengan kode lokasi/kolom/rak) memuat semua kata.
function positionMatchesSearch(position, query) {
  const place = [
    position.location_code,
    position.column_code,
    `rak ${position.row_number}`,
    `b${position.row_number}`,
    `t${position.level_number}`,
  ];
  if (!position.items.length) return textMatches(place, query);
  return position.items.some((item) => textMatches([...itemFields(item), ...place], query));
}

export default function MiniMap() {
  const { user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState("");
  // Kotak ketik selalu didahulukan; penanda di denah menyusul sesaat kemudian.
  const search = useDeferredValue(searchInput);
  const [selectedRackKey, setSelectedRackKey] = useState(null);
  const [positions, setPositions] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  // anchor = titik denah yang harus tetap di bawah jari/kursor setelah zoom berubah.
  const [view, setView] = useState({ zoom: 1, anchor: null });
  const { zoom } = view;
  const [layoutSize, setLayoutSize] = useState({ width: 0, height: 0 });
  const searchInputRef = useRef(null);
  const viewportRef = useRef(null);
  const layoutRef = useRef(null);
  const frameRef = useRef(null);
  const zoomLabelRef = useRef(null);
  const zoomRef = useRef(1);

  const isSignedIn = Boolean(user?.id && profile?.is_active);

  const loadMapData = useCallback(async () => {
    setRefreshing(true);
    setError("");

    try {
      let locationRows = [];
      const balanceRows = [];
      let publicItems = null;

      if (isSignedIn) {
        const locationResult = await supabase
          .from("locations")
          .select("id, code, description, location_type, is_active")
          .eq("is_active", true)
          .eq("location_type", "storage")
          .order("code");
        if (locationResult.error) throw locationResult.error;
        locationRows = locationResult.data || [];

        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error: balanceError } = await supabase
            .from("inventory_position_balances")
            .select("id, position_id, item_id, qty_bottom, qty_top, storage_positions!inner(id, location_id, column_code, row_number, level_number)")
            .order("id")
            .range(offset, offset + pageSize - 1);
          if (balanceError) throw balanceError;
          balanceRows.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }
      } else {
        // Tanpa login: data baca-saja lewat fungsi publik.
        const { data, error: publicError } = await supabase.rpc("get_public_mini_map");
        if (publicError) throw publicError;
        locationRows = data?.locations || [];
        balanceRows.push(...(data?.balances || []));
        publicItems = data?.items || [];
      }

      const locationMap = new Map(locationRows.map((location) => [
        Number(location.id),
        location,
      ]));
      setLocations(locationRows);

      const activeBalanceRows = balanceRows.filter((row) => {
        const position = Array.isArray(row.storage_positions)
          ? row.storage_positions[0]
          : row.storage_positions;
        return position
          && locationMap.has(Number(position.location_id))
          && (Number(row.qty_bottom) > 0 || Number(row.qty_top) > 0);
      });
      const itemIds = [...new Set(activeBalanceRows.map((row) => Number(row.item_id)))];
      const catalogRows = publicItems ? [...publicItems] : [];
      for (let offset = 0; !publicItems && offset < itemIds.length; offset += 500) {
        const ids = itemIds.slice(offset, offset + 500);
        const { data, error: itemError } = await supabase
          .from("item_catalog")
          .select("id, brand, size, size_code, gsm, ream_per_box")
          .in("id", ids);
        if (itemError) throw itemError;
        catalogRows.push(...(data || []));
      }
      const itemMap = new Map(catalogRows.map((item) => [Number(item.id), item]));

      const positionMap = new Map();
      for (const balance of activeBalanceRows) {
        const storagePosition = Array.isArray(balance.storage_positions)
          ? balance.storage_positions[0]
          : balance.storage_positions;
        const location = locationMap.get(Number(storagePosition.location_id));
        const item = itemMap.get(Number(balance.item_id));
        if (!location || !item) continue;

        const position = positionMap.get(Number(balance.position_id)) || {
          id: Number(balance.position_id),
          location_id: Number(storagePosition.location_id),
          location_code: location.code,
          column_code: storagePosition.column_code,
          row_number: Number(storagePosition.row_number),
          level_number: Number(storagePosition.level_number),
          items: [],
          bottom_qty: 0,
          top_qty: 0,
        };
        const itemBalance = {
          ...item,
          item_id: Number(balance.item_id),
          bottom_qty: Number(balance.qty_bottom) || 0,
          top_qty: Number(balance.qty_top) || 0,
        };
        position.items.push(itemBalance);
        position.bottom_qty += itemBalance.bottom_qty;
        position.top_qty += itemBalance.top_qty;
        positionMap.set(position.id, position);
      }

      const sortedPositions = [...positionMap.values()]
        .map((position) => ({
          ...position,
          items: position.items.sort((a, b) => String(a.brand || "").localeCompare(String(b.brand || ""), "id")
            || String(a.size || "").localeCompare(String(b.size || ""), "id")),
        }))
        .sort((a, b) => String(a.location_code).localeCompare(String(b.location_code), "id")
          || String(a.column_code).localeCompare(String(b.column_code), "id")
          || a.row_number - b.row_number
          || a.level_number - b.level_number);

      setPositions(sortedPositions);
    } catch (loadError) {
      setPositions([]);
      setLocations([]);
      setError(loadError.message || "Gagal memuat data posisi gudang.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    if (!authLoading) loadMapData();
  }, [authLoading, loadMapData]);

  useEffect(() => {
    const refreshOnFocus = () => {
      if (document.visibilityState === "visible") loadMapData();
    };
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => document.removeEventListener("visibilitychange", refreshOnFocus);
  }, [loadMapData]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Supporting Mini Map";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    const layout = layoutRef.current;
    if (!layout) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setLayoutSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(layout);
    return () => observer.disconnect();
  }, []);

  // Titik denah (skala 100%) yang sedang berada di koordinat layar ini.
  const anchorAt = useCallback((clientX, clientY) => {
    const rect = frameRef.current.getBoundingClientRect();
    return {
      mapX: (clientX - rect.left) / zoomRef.current,
      mapY: (clientY - rect.top) / zoomRef.current,
      clientX,
      clientY,
    };
  }, []);

  const zoomTo = useCallback((nextZoom, anchor) => {
    zoomRef.current = clampZoom(nextZoom);
    setView({ zoom: zoomRef.current, anchor });
  }, []);

  // Setelah ukuran denah berubah, geser agar titik anchor tetap di tempatnya.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const { anchor } = view;
    if (!viewport) return;
    // Buang sisa transform sementara dari gerakan cubit.
    layoutRef.current.style.transform = `scale(${view.zoom})`;
    if (!anchor) return;
    const rect = frameRef.current.getBoundingClientRect();
    viewport.scrollLeft += rect.left + anchor.mapX * view.zoom - anchor.clientX;
    viewport.scrollTop += rect.top + anchor.mapY * view.zoom - anchor.clientY;
  }, [view]);

  const zoomAtCenter = (factor) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    zoomTo(zoomRef.current * factor, anchorAt(rect.left + rect.width / 2, rect.top + rect.height / 2));
  };

  // Geser satu jari ditangani browser (touch-action: pan-x pan-y) supaya mulus dan
  // tetap meluncur setelah jari diangkat. Di sini hanya cubit dua jari dan roda mouse.
  // Listener dipasang manual karena listener React untuk touchmove/wheel bersifat
  // pasif sehingga preventDefault() tidak berlaku.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (authLoading || !viewport) return undefined;
    let pinch = null;

    const readTouches = ([a, b]) => ({
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    });
    // Selama dicubit, denah hanya di-transform (dikerjakan GPU): tanpa render React,
    // tanpa mengubah ukuran, tanpa scroll. Zoom sebenarnya diterapkan saat jari diangkat.
    const onTouchStart = (event) => {
      if (event.touches.length !== 2) return;
      const { x, y, distance } = readTouches(event.touches);
      const box = viewport.getBoundingClientRect();
      const frame = frameRef.current.getBoundingClientRect();
      const padding = getComputedStyle(viewport);
      pinch = {
        distance,
        zoom: zoomRef.current,
        anchor: anchorAt(x, y),
        frame,
        width: frame.width / zoomRef.current,
        height: frame.height / zoomRef.current,
        minLeft: box.left + parseFloat(padding.paddingLeft),
        maxRight: box.left + viewport.clientWidth - parseFloat(padding.paddingRight),
        minTop: box.top + parseFloat(padding.paddingTop),
        maxBottom: box.top + viewport.clientHeight - parseFloat(padding.paddingBottom),
      };
      layoutRef.current.style.willChange = "transform";
    };
    const onTouchMove = (event) => {
      if (!pinch || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const { x, y, distance } = readTouches(event.touches);
      const nextZoom = clampZoom(pinch.zoom * distance / pinch.distance);
      pinch.anchor = { ...pinch.anchor, clientX: x, clientY: y };
      zoomRef.current = nextZoom;

      // Batas geser dibuat sama dengan batas scroll supaya denah tidak melompat saat jari diangkat.
      const { frame, minLeft, maxRight, minTop, maxBottom } = pinch;
      const width = pinch.width * nextZoom;
      const height = pinch.height * nextZoom;
      const left = width <= maxRight - minLeft
        ? (minLeft + maxRight - width) / 2
        : Math.min(minLeft, Math.max(maxRight - width, x - pinch.anchor.mapX * nextZoom));
      const top = height <= maxBottom - minTop
        ? minTop
        : Math.min(minTop, Math.max(maxBottom - height, y - pinch.anchor.mapY * nextZoom));
      layoutRef.current.style.transform = `translate(${left - frame.left}px, ${top - frame.top}px) scale(${nextZoom})`;
      zoomLabelRef.current.textContent = `${Math.round(nextZoom * 100)}%`;
    };
    const onTouchEnd = (event) => {
      if (!pinch || event.touches.length >= 2) return;
      const { anchor } = pinch;
      pinch = null;
      layoutRef.current.style.willChange = "";
      zoomTo(zoomRef.current, anchor);
    };
    const onWheel = (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomTo(zoomRef.current * factor, anchorAt(event.clientX, event.clientY));
    };

    viewport.addEventListener("touchstart", onTouchStart, { passive: true });
    viewport.addEventListener("touchmove", onTouchMove, { passive: false });
    viewport.addEventListener("touchend", onTouchEnd);
    viewport.addEventListener("touchcancel", onTouchEnd);
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      viewport.removeEventListener("touchstart", onTouchStart);
      viewport.removeEventListener("touchmove", onTouchMove);
      viewport.removeEventListener("touchend", onTouchEnd);
      viewport.removeEventListener("touchcancel", onTouchEnd);
      viewport.removeEventListener("wheel", onWheel);
    };
  }, [authLoading, anchorAt, zoomTo]);

  // Satu kartu per Rak: tumpukan (tingkat) di kolom + baris yang sama disatukan.
  const racks = useMemo(() => {
    const map = new Map();
    for (const position of positions) {
      const key = `${position.location_code}|${position.column_code}|${position.row_number}`;
      const rack = map.get(key) || {
        key,
        location_code: position.location_code,
        column_code: position.column_code,
        row_number: position.row_number,
        positions: [],
        itemMap: new Map(),
        bottom_qty: 0,
        top_qty: 0,
      };
      rack.positions.push(position);
      rack.bottom_qty += position.bottom_qty;
      rack.top_qty += position.top_qty;
      for (const item of position.items) {
        const merged = rack.itemMap.get(item.item_id) || { ...item, bottom_qty: 0, top_qty: 0 };
        merged.bottom_qty += item.bottom_qty;
        merged.top_qty += item.top_qty;
        rack.itemMap.set(item.item_id, merged);
      }
      map.set(key, rack);
    }
    return [...map.values()].map(({ itemMap, ...rack }) => ({ ...rack, items: [...itemMap.values()] }));
  }, [positions]);

  const selectedRack = racks.find((rack) => rack.key === selectedRackKey);

  const racksByLocation = useMemo(() => {
    const map = new Map();
    for (const rack of racks) {
      const current = map.get(rack.location_code) || [];
      current.push(rack);
      map.set(rack.location_code, current);
    }
    return map;
  }, [racks]);

  const areaCodes = useMemo(() => {
    const knownCodes = new Set([...standardAreaCodes, ...llAreaCodes]);
    const extraCodes = locations
      .map((location) => location.code)
      .filter((code) => !knownCodes.has(code))
      .sort((a, b) => a.localeCompare(b, "id"));
    return [...standardAreaCodes, ...extraCodes];
  }, [locations]);

  const highlightedPositions = useMemo(
    () => new Set(positions
      .filter((position) => (
        positionMatchesSearch(position, search)
      ))
      .map((position) => position.id)),
    [positions, search],
  );

  const highlightedRacks = useMemo(
    () => new Set(racks
      .filter((rack) => rack.positions.some((position) => highlightedPositions.has(position.id)))
      .map((rack) => rack.key)),
    [racks, highlightedPositions],
  );

  const highlightedLocationCodes = useMemo(
    () => new Set(locations
      .filter((location) => location.code.toLocaleLowerCase("id")
        .includes(search.trim().toLocaleLowerCase("id")))
      .map((location) => location.code)),
    [locations, search],
  );

  const columnTotals = useMemo(() => {
    const totals = new Map();
    for (const position of positions) {
      const current = totals.get(position.column_code) || { bottom: 0, top: 0 };
      current.bottom += position.bottom_qty;
      current.top += position.top_qty;
      totals.set(position.column_code, current);
    }
    return [...totals.entries()]
      .map(([columnCode, total]) => ({ columnCode, ...total }))
      .sort((a, b) => a.columnCode.localeCompare(b.columnCode, "id"));
  }, [positions]);

  const resetMapView = () => {
    zoomTo(1, null);
    requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
    });
  };

  if (authLoading) {
    return (
      <main className="fixed inset-0 grid place-items-center bg-[#f5f7f4] p-6 text-sm text-gray-600">
        Memuat akses Mini Map...
      </main>
    );
  }

  return (
    <main className="mini-map-screen">
      {isSignedIn && (
        <button
          type="button"
          className="mini-map-back"
          onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"))}
          aria-label="Kembali ke aplikasi"
        >
          <ArrowLeft size={15} /> Kembali
        </button>
      )}
      <h1 className={`mini-map-title ${isSignedIn ? "mini-map-title-shifted" : ""}`}>Supporting Mini Map</h1>
      {/* Enter di keyboard HP = selesai mengetik: lepas fokus supaya keyboard tertutup. */}
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          searchInputRef.current?.blur();
        }}
      >
        <label className="mini-map-search">
          <Search size={19} className="shrink-0 text-gray-500" />
          <input
            ref={searchInputRef}
            autoComplete="off"
            enterKeyHint="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Cari barang atau area"
            aria-label="Cari barang atau area"
          />
          {searchInput && <button type="button" onClick={() => setSearchInput("")} aria-label="Hapus pencarian"><X size={18} /></button>}
          <button type="button" onClick={loadMapData} disabled={refreshing} aria-label="Refresh posisi gudang">
            <RefreshCw size={17} className={refreshing ? "animate-spin" : ""} />
          </button>
        </label>
      </form>

      <div className="mini-map-column-totals" aria-label="Total stok per kolom">
        <span className="mini-map-column-totals-title">Total kolom</span>
        {loading && <span className="mini-map-column-empty">Memuat...</span>}
        {!loading && columnTotals.length === 0 && (
          <span className="mini-map-column-empty">Belum ada saldo posisi aktif</span>
        )}
        {columnTotals.map((column) => (
          <span key={column.columnCode} className="mini-map-column-total">
            {column.columnCode}: B {formatNumber(column.bottom)} · T {formatNumber(column.top)}
          </span>
        ))}
      </div>

      {error && <div className="mini-map-data-error" role="alert">{error}</div>}

      <div ref={viewportRef} className="mini-map-viewport" aria-label="Denah gudang mini map">
        <div ref={frameRef} className="warehouse-map-frame" style={{ width: layoutSize.width ? `${layoutSize.width * zoom}px` : `calc(min(1200px, 100vw - 24px) * ${zoom})`, minWidth: `calc(760px * ${zoom})`, height: layoutSize.height ? `${layoutSize.height * zoom}px` : undefined }}>
          <div ref={layoutRef} className="warehouse-layout" style={{ transform: `scale(${zoom})` }}>
            <WarehouseFloor
              areaCodes={areaCodes}
              racksByLocation={racksByLocation}
              highlightedRacks={highlightedRacks}
              highlightedLocationCodes={highlightedLocationCodes}
              search={search}
              onSelectRack={setSelectedRackKey}
            />
        </div>
        </div>
      </div>

      <div className="mini-map-zoom-controls" aria-label="Kontrol zoom peta">
        <button type="button" onClick={resetMapView} aria-label="Kembali ke tampilan awal"><LocateFixed size={19} /></button>
        <span className="mini-map-control-divider" />
        <button type="button" onClick={() => zoomAtCenter(1.2)} aria-label="Perbesar peta"><Plus size={20} /></button>
        <span ref={zoomLabelRef} aria-live="polite">{`${Math.round(zoom * 100)}%`}</span>
        <button type="button" onClick={() => zoomAtCenter(1 / 1.2)} aria-label="Perkecil peta"><Minus size={20} /></button>
      </div>

      {selectedRack && <div className="mini-map-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedRackKey(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="mini-map-position-title" className="mini-map-dialog">
          <header className="mini-map-dialog-header">
            <span className="mini-map-dialog-grab" aria-hidden="true" />
            <div>
              <p className="mini-map-dialog-eyebrow">
                LOKASI {selectedRack.location_code} · KOLOM {selectedRack.column_code}
              </p>
              <h2 id="mini-map-position-title">Rak {selectedRack.row_number}</h2>
            </div>
            <button type="button" onClick={() => setSelectedRackKey(null)} aria-label="Tutup detail"><X size={19} /></button>
          </header>
          <div className="mini-map-dialog-items">
            {selectedRack.positions.map((position) => (
              <div key={position.id} className="mini-map-dialog-stack">
                <p className="mini-map-dialog-stack-title">Tumpukan {position.level_number}</p>
                {position.items.map((item) => (
                  <article key={item.item_id} className="mini-map-dialog-item">
                    <h3>{item.brand}</h3>
                    <p>{item.size_code || item.size} · {formatNumber(item.gsm)} GSM · {formatNumber(item.ream_per_box)} Ream/Box</p>
                    <div className="mini-map-dialog-quantities">
                      <Detail label="Bottom" value={formatNumber(item.bottom_qty)} />
                      <Detail label="Top" value={formatNumber(item.top_qty)} />
                    </div>
                  </article>
                ))}
              </div>
            ))}
          </div>
          <p className="mini-map-dialog-note">
            Total rak: Bottom {formatNumber(selectedRack.bottom_qty)} · Top {formatNumber(selectedRack.top_qty)}
          </p>
        </section>
      </div>}

      <style>{`
        .mini-map-screen { position: fixed; inset: 0; overflow: hidden; background: #f5f7f4; color: #242824; color-scheme: light; }
        .mini-map-title { position: absolute; z-index: 20; top: max(68px, calc(env(safe-area-inset-top) + 68px)); left: max(14px, env(safe-area-inset-left)); margin: 0; padding: 6px 10px; border: 1px solid #e3e8e2; border-radius: 12px; background: #fff; box-shadow: 0 3px 12px #20352218; color: #405344; font-size: 11px; font-weight: 750; line-height: 1.2; text-transform: none; white-space: nowrap; pointer-events: none; }
        .mini-map-back { position: absolute; z-index: 21; top: max(68px, calc(env(safe-area-inset-top) + 68px)); left: max(14px, env(safe-area-inset-left)); display: flex; height: 28px; align-items: center; gap: 4px; padding: 0 10px 0 8px; border: 1px solid #e3e8e2; border-radius: 12px; background: #fff; box-shadow: 0 3px 12px #20352218; color: #405344; font-size: 11px; font-weight: 750; }
        .mini-map-back:active { background: #f0f4f0; }
        .mini-map-title-shifted { left: calc(max(14px, env(safe-area-inset-left)) + 96px); }
        .mini-map-column-totals { position: absolute; z-index: 20; top: max(106px, calc(env(safe-area-inset-top) + 106px)); left: 50%; display: flex; width: min(760px, calc(100% - 24px)); height: 34px; transform: translateX(-50%); align-items: center; gap: 7px; overflow-x: auto; padding: 0 8px; border: 1px solid #e3e8e2; border-radius: 10px; background: #fff; box-shadow: 0 3px 12px #20352212; white-space: nowrap; }
        .mini-map-column-totals-title { position: sticky; left: 0; z-index: 1; padding-right: 4px; background: #fff; color: #405344; font-size: 10px; font-weight: 800; }
        .mini-map-column-total, .mini-map-column-empty { border-radius: 7px; background: #f1f5ef; padding: 5px 7px; color: #4a594c; font-size: 9px; font-weight: 650; }
        .mini-map-data-error { position: absolute; z-index: 25; top: max(146px, calc(env(safe-area-inset-top) + 146px)); left: 50%; width: min(760px, calc(100% - 24px)); transform: translateX(-50%); border: 1px solid #fecaca; border-radius: 10px; background: #fef2f2; padding: 9px 12px; color: #b91c1c; font-size: 12px; }
        .mini-map-search { position: absolute; z-index: 20; top: max(12px, env(safe-area-inset-top)); left: 50%; display: flex; width: min(560px, calc(100% - 28px)); height: 52px; transform: translateX(-50%); align-items: center; gap: 12px; padding: 0 16px; border: 1px solid #e3e8e2; border-radius: 18px; background: #fff; box-shadow: 0 3px 12px #20352218; color: #242824; color-scheme: light; }
        .mini-map-search .text-gray-500 { color: #677168; }
        .mini-map-search input { min-width: 0; flex: 1; border: 0; outline: 0; background: transparent; color: #242824; font-size: 15px; }
        .mini-map-screen .mini-map-search input:not([type="checkbox"]) { background-color: transparent; background-image: none; border-color: transparent; box-shadow: none; color: #242824; color-scheme: light; -webkit-text-fill-color: #242824; }
        .mini-map-screen .mini-map-search input:not([type="checkbox"]):focus { background-color: transparent; background-image: none; border-color: transparent; box-shadow: none; }
        .mini-map-screen .mini-map-search input:not([type="checkbox"])::placeholder { color: #767f77; opacity: 1; }
        .mini-map-search button { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 50%; color: #5b625d; }
        .mini-map-dialog-header button { display: grid; width: 36px; height: 36px; place-items: center; border-radius: 50%; color: #5b625d; }
        .mini-map-search button:hover, .mini-map-dialog-header button:hover { background: #f0f2f0; }
        .mini-map-search:focus-within { border-color: #9cbe80; box-shadow: 0 0 0 3px #79b94720, 0 3px 12px #20352218; }
        .mini-map-viewport { position: absolute; inset: 0; overflow: auto; overscroll-behavior: contain; padding: 148px 12px 24px; touch-action: pan-x pan-y; }
        .warehouse-map-frame { position: relative; margin: 0 auto; }
        .warehouse-layout { width: min(1200px, calc(100vw - 24px)); min-width: 760px; transform-origin: top left; border-radius: 18px; background: #fbfcfa; box-shadow: 0 3px 12px #2035220c; }
        .mini-map-zoom-controls { position: absolute; z-index: 20; right: max(14px, env(safe-area-inset-right)); bottom: max(20px, env(safe-area-inset-bottom)); display: grid; justify-items: center; gap: 2px; padding: 6px; border: 1px solid #e0e5df; border-radius: 14px; background: white; box-shadow: 0 4px 14px #20352220; }
        .mini-map-zoom-controls button { display: grid; width: 42px; height: 42px; place-items: center; border-radius: 9px; color: #405344; }
        .mini-map-zoom-controls button:hover { background: #f0f4f0; }
        .mini-map-zoom-controls span { color: #707970; font-size: 10px; font-weight: 750; }
        .mini-map-control-divider { width: 28px; height: 1px; background: #e7ebe6; }
        .warehouse-top { display: grid; grid-template-columns: 220px minmax(0, 1fr) 220px; gap: 18px; min-height: 112px; align-items: start; }
        .warehouse-tps { justify-self: center; margin-top: 42px; width: 128px; padding: 23px 12px; border-radius: 28px; background: #fff0ed; color: #a54b40; text-align: center; font-weight: 800; letter-spacing: .08em; }
        .warehouse-sortir { justify-self: center; width: 205px; padding: 25px 12px; border-radius: 34px; background: #e6f2f1; color: #365e5b; text-align: center; font-weight: 700; }
        .warehouse-facilities { display: grid; justify-items: stretch; gap: 7px; }
        .facility-row { position: relative; display: flex; justify-content: flex-end; gap: 4px; padding-bottom: 24px; }
        .facility-pill { border-radius: 28px; background: #e6f2f1; padding: 10px 12px; color: #365e5b; text-align: center; font-size: 11px; font-weight: 700; white-space: nowrap; }
        .warehouse-location-marker { position: absolute; top: 24px; left: 31%; z-index: 2; display: grid; width: 30px; height: 30px; place-items: start center; transform: translateX(-50%); color: #ed1c24; filter: drop-shadow(0 2px 2px #0003); }
        .warehouse-location-marker svg { stroke: white; }
        .office-warehouse { background: #eaf1f8; color: #46647e; padding: 19px 10px; }
        .warehouse-body { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 25px minmax(95px, .58fr) 25px 220px; gap: 8px; align-items: stretch; }
        .warehouse-body::before { position: absolute; z-index: 1; top: -12px; right: auto; left: auto; grid-column: 2 / 5; width: auto; height: 12px; background: #dcefe1; content: ""; }
        .warehouse-area-list { display: grid; gap: 3px; }
        .warehouse-ll-list { display: grid; grid-template-rows: repeat(12, 45px); gap: 3px; align-items: stretch; }
        .warehouse-ll-area { display: grid; grid-template-columns: 42px minmax(0, 1fr); gap: 6px; min-height: 45px; }
        .warehouse-area { display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 6px; align-items: stretch; width: 100%; min-height: 45px; }
        .warehouse-area-j5 { grid-template-columns: 40px minmax(0, 1fr); }
        .warehouse-area-paired-ll { display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 6px; align-items: stretch; min-width: 0; }
        .warehouse-area-code { align-self: center; color: #58625a; font-size: 14px; font-weight: 700; text-align: right; }
        .warehouse-area-block { min-height: 45px; border-radius: 7px; background: #e7ebe7; transition: background-color .15s, box-shadow .15s; }
        .warehouse-area-highlight .warehouse-area-block { background: #e4f2d8; box-shadow: inset 0 0 0 2px #79b947; }
        .warehouse-position-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); align-content: start; align-items: start; gap: 5px; width: 100%; min-width: 0; min-height: 45px; padding: 5px; border-radius: 8px; background: #e7ebe7; }
        .warehouse-position-grid-single { grid-template-columns: minmax(0, 1fr); }
        .warehouse-position-card { display: grid; width: 100%; min-width: 0; min-height: 42px; align-content: start; gap: 3px; overflow: hidden; padding: 5px; border: 1px solid #dfe5de; border-top: 2px solid #aeb8af; border-radius: 5px; background: #fff; text-align: left; box-shadow: 0 1px 3px #20352212; transition: border-color .15s, background-color .15s, box-shadow .15s; cursor: pointer; }
        .warehouse-position-card:hover, .warehouse-position-highlight { border-color: #5b941e; background: #f4faec; box-shadow: inset 0 0 0 1px #80d927, 0 2px 5px #20352220; }
        .warehouse-position-highlight { position: relative; z-index: 3; border-color: #5b941e; background: #f4faec; box-shadow: inset 0 0 0 1px #80d927, 0 2px 5px #20352220; }
        .warehouse-position-coordinate { color: #314532; font-size: 8px; font-weight: 850; line-height: 1.15; }
        .warehouse-position-item-list { display: grid; gap: 2px; min-width: 0; }
        .warehouse-position-item { overflow: hidden; color: #405344; font-size: 7px; font-weight: 650; line-height: 1.15; text-overflow: ellipsis; white-space: nowrap; }
        .warehouse-position-total { display: flex; gap: 4px; color: #526055; font-size: 7px; font-weight: 700; }
        .warehouse-position-grid { grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); }
        .warehouse-rack-card { border-top: 3px solid #a0714f; gap: 2px; padding: 5px 6px; }
        .warehouse-rack-card.warehouse-position-highlight { border-top-color: #5b941e; }
        .warehouse-rack-dimmed { opacity: .45; }
        .warehouse-rack-head { display: flex; align-items: baseline; justify-content: space-between; gap: 4px; color: #314532; font-size: 10px; font-weight: 850; line-height: 1.15; }
        .warehouse-rack-head small { color: #8a8175; font-size: 7.5px; font-weight: 650; white-space: nowrap; }
        .warehouse-rack-item { display: flex; min-width: 0; justify-content: space-between; gap: 4px; color: #405344; font-size: 8.5px; font-weight: 700; line-height: 1.2; }
        .warehouse-rack-item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .warehouse-rack-item em { flex-shrink: 0; color: #6b6358; font-size: 8px; font-style: normal; white-space: nowrap; }
        .warehouse-rack-item-full span { color: #24461a; font-weight: 850; white-space: normal; }
        .mini-map-dialog-stack { display: grid; gap: 6px; }
        .mini-map-dialog-stack-title { color: #657267; font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; }
        .warehouse-position-card:focus-visible { outline: 2px solid #426f21; outline-offset: 1px; }
        .warehouse-corridor { position: relative; min-height: 100%; background: #dcefe1; }
        .warehouse-corridor span { position: sticky; top: 50%; display: flex; align-items: center; gap: 5px; padding: 8px 2px; color: #4a7754; font-size: 10px; font-weight: 800; letter-spacing: .05em; text-align: center; writing-mode: vertical-rl; transform: rotate(180deg); }
        .warehouse-temp-zone { position: relative; align-self: start; margin-top: 56px; }
        .warehouse-temp-area { display: grid; min-height: 160px; place-content: center; border: 1px dashed #c5cec5; border-radius: 8px; background: #f0f2ef; color: #788078; font-size: 12px; font-weight: 750; line-height: 1.35; text-align: center; }
        .warehouse-temp-walkway { position: absolute; top: 100%; right: 0; left: -33px; height: 14px; background: #dcefe1; }
        .mini-map-dialog-backdrop { position: fixed; z-index: 40; inset: 0; display: grid; place-items: center; padding: 16px; background: #111a165c; }
        .mini-map-dialog { width: min(360px, 100%); overflow: hidden; border-radius: 18px; background: white; box-shadow: 0 16px 48px #00000038; }
        .mini-map-dialog-header { position: relative; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 22px 18px 14px; border-bottom: 1px solid #edf0ed; }
        .mini-map-dialog-grab { position: absolute; top: 8px; left: 50%; width: 34px; height: 4px; transform: translateX(-50%); border-radius: 5px; background: #d6ddd6; }
        .mini-map-dialog-eyebrow { color: #657267; font-size: 10px; font-weight: 700; letter-spacing: .1em; }
        .mini-map-dialog-header h2 { margin-top: 5px; font-size: 19px; font-weight: 800; }
        .mini-map-dialog-items { display: grid; max-height: 55vh; gap: 8px; overflow-y: auto; padding: 14px 18px; }
        .mini-map-dialog-item { border-radius: 10px; background: #f5f7f5; padding: 11px; }
        .mini-map-dialog-item h3 { color: #202820; font-size: 14px; font-weight: 800; }
        .mini-map-dialog-item > p { margin-top: 3px; color: #69736a; font-size: 11px; }
        .mini-map-dialog-quantities { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-top: 9px; }
        .mini-map-dialog-note { padding: 0 18px 16px; color: #788078; font-size: 10px; }
        .mini-map-detail { border-radius: 9px; background: #f5f7f5; padding: 10px; }
        .mini-map-detail-label { color: #69736a; font-size: 9px; font-weight: 700; text-transform: uppercase; }
        .mini-map-detail-value { margin-top: 4px; color: #202820; font-size: 13px; font-weight: 750; }
        @media (max-width: 640px) {
          .mini-map-viewport { padding: 148px 8px 16px; }
          .warehouse-layout { width: 760px; min-width: 760px; }
          .warehouse-top { grid-template-columns: 100px minmax(100px, 1fr) 180px; gap: 10px; }
          .warehouse-body { grid-template-columns: minmax(112px, 1fr) 12px minmax(100px, .58fr) 12px 180px; gap: 5px; }
          .warehouse-body::before { top: -10px; height: 10px; }
          .warehouse-temp-zone { margin-top: 38px; }
          .warehouse-temp-area { min-height: 110px; font-size: 9px; }
          .warehouse-temp-walkway { left: -16px; height: 10px; }
          .warehouse-ll-area { grid-template-columns: 38px minmax(0, 1fr); gap: 4px; }
          .warehouse-area { grid-template-columns: 34px minmax(0, 1fr); gap: 5px; }
          .warehouse-corridor span { font-size: 8px; }
          .warehouse-position-card { padding: 2px; }
          .mini-map-dialog-backdrop { align-items: end; padding: 8px 8px max(8px, env(safe-area-inset-bottom)); }
          .mini-map-dialog { width: 100%; max-height: 76vh; overflow-y: auto; border-radius: 22px 22px 16px 16px; padding-bottom: env(safe-area-inset-bottom); }
        }
      `}</style>
    </main>
  );
}

function Detail({ label, value }) {
  return <div className="mini-map-detail"><p className="mini-map-detail-label">{label}</p><p className="mini-map-detail-value">{value}</p></div>;
}

// Isi denah dipisah dan di-memo supaya zoom dan buka detail tidak menggambar ulang semua kartu Rak.
const WarehouseFloor = memo(function WarehouseFloor({
  areaCodes,
  racksByLocation,
  highlightedRacks,
  highlightedLocationCodes,
  search,
  onSelectRack,
}) {
  const searchActive = search.trim() !== "";
  return (
    <>
      <div className="warehouse-top">
        <div className="warehouse-tps">TPS</div>
        <div className="warehouse-sortir">Sortir Area</div>
        <div className="warehouse-facilities">
          <div className="facility-row"><div className="facility-pill">TOILET</div><div className="facility-pill">MUSHOLA</div><div className="warehouse-location-marker" aria-label="Lokasi office"><MapPin size={26} fill="currentColor" strokeWidth={2.2} /></div></div>
          <div className="facility-pill">OFFICE SUPPORTING</div>
          <div className="facility-pill office-warehouse">OFFICE WAREHOUSE</div>
        </div>
      </div>
      <div className="warehouse-body">
        <div className="warehouse-area-list" aria-label="Area penyimpanan">
          {areaCodes.map((code) => {
            const areaRacks = racksByLocation.get(code) || [];
            const positionMatches = areaRacks.some((rack) => highlightedRacks.has(rack.key));
            const highlighted = positionMatches || highlightedLocationCodes.has(code);

            return <div key={code} className={`warehouse-area ${code === "J5" ? "warehouse-area-j5" : ""} ${highlighted ? "warehouse-area-highlight" : ""}`}>
              <span className="warehouse-area-code">{code}</span>
              {areaRacks.length > 0 ? <div className="warehouse-position-grid" aria-label={`Posisi aktif di ${code}`}>
                {areaRacks.map((rack) => <WarehouseRackCard
                  key={rack.key}
                  rack={rack}
                  search={highlightedRacks.has(rack.key) ? search : ""}
                  highlighted={highlightedRacks.has(rack.key)}
                  dimmed={searchActive && !highlightedRacks.has(rack.key)}
                  onSelect={onSelectRack}
                />)}
              </div> : <div className="warehouse-area-block" />}
            </div>;
          })}
        </div>
        <div className="warehouse-corridor warehouse-corridor-inner" aria-label="Walking Way" />
        <div className="warehouse-ll-list" aria-label="Area LL">
          {llAreaCodes.map((code, index) => {
            const areaRacks = racksByLocation.get(code) || [];
            const positionMatches = areaRacks.some((rack) => highlightedRacks.has(rack.key));
            const highlighted = positionMatches || highlightedLocationCodes.has(code);
            return <div key={code} className={`warehouse-ll-area ${highlighted ? "warehouse-area-highlight" : ""}`} style={{ gridRow: index + 6 }}>
              <span className="warehouse-area-code">{code}</span>
              {areaRacks.length ? <div className="warehouse-position-grid warehouse-position-grid-single">
                {areaRacks.map((rack) => <WarehouseRackCard
                  key={rack.key}
                  rack={rack}
                  search={highlightedRacks.has(rack.key) ? search : ""}
                  highlighted={highlightedRacks.has(rack.key)}
                  dimmed={searchActive && !highlightedRacks.has(rack.key)}
                  onSelect={onSelectRack}
                />)}
              </div> : <div className="warehouse-area-block" />}
            </div>;
          })}
        </div>
        <div className="warehouse-corridor warehouse-corridor-outer" aria-label="Walking Way"><span><Footprints size={14} aria-hidden="true" />Walking Way</span></div>
        <div className="warehouse-temp-zone" aria-label="Penyimpanan sementara">
          <div className="warehouse-temp-area">PENYIMPANAN<br />SEMENTARA</div>
          <div className="warehouse-temp-walkway" aria-hidden="true" />
        </div>
      </div>
    </>
  );
});

const WarehouseRackCard = memo(function WarehouseRackCard({ rack, search, highlighted, dimmed, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(rack.key)}
      className={`warehouse-position-card warehouse-rack-card ${highlighted ? "warehouse-position-highlight" : ""} ${dimmed ? "warehouse-rack-dimmed" : ""}`}
      aria-label={`Lokasi ${rack.location_code}, kolom ${rack.column_code}, rak ${rack.row_number}. ${rack.positions.length} tumpukan. Bottom ${formatNumber(rack.bottom_qty)}, Top ${formatNumber(rack.top_qty)}. Buka detail.`}
    >
      <span className="warehouse-rack-head">
        <span>{rack.column_code !== rack.location_code ? `${rack.column_code} · ` : ""}Rak {rack.row_number}</span>
        <small>{rack.positions.length} tumpuk</small>
      </span>
      {rack.items.map((item) => {
        const full = highlighted && itemMatchesSearch(item, search);
        const size = item.size_code || item.size;
        return (
          <span key={item.item_id} className={`warehouse-rack-item ${full ? "warehouse-rack-item-full" : ""}`}>
            <span>{full ? `${item.brand} ${size} ${item.gsm ?? ""}`.trim() : `${shortBrand(item.brand)} ${size}`}</span>
            <em>{formatNumber(item.bottom_qty)}/{formatNumber(item.top_qty)}</em>
          </span>
        );
      })}
    </button>
  );
});

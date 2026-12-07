import { useEffect, useMemo, useRef, useState } from "react";
import { Footprints, LocateFixed, MapPin, Minus, Plus, Search, X } from "lucide-react";

const numberFormat = new Intl.NumberFormat("id-ID");
const formatNumber = (value) => numberFormat.format(Number(value) || 0);

// Active storage-location codes observed in Supabase. Item rows are fictional
// preview data; they are not connected to production inventory.
const standardAreaCodes = [
  ...Array.from({ length: 12 }, (_, index) => `L${12 - index}`),
  ...Array.from({ length: 18 }, (_, index) => `E${18 - index}`),
  ...Array.from({ length: 13 }, (_, index) => `J${13 - index}`),
];
const llAreaCodes = Array.from({ length: 7 }, (_, index) => `LL-${7 - index}`);

const j5PreviewRows = Array.from({ length: 15 }, (_, index) => {
  const brands = ["Brand A", "Brand B", "Brand C", "Brand D", "Brand E"];
  const quantities = [240, 80, 0, 160, 320];
  return {
    item_id: `demo-j5-${index + 1}`,
    location_code: "J5",
    storage_position: `Preview ${String(index + 1).padStart(2, "0")}`,
    brand: `Contoh ${brands[index % brands.length]}`,
    size: ["A4", "F4", "A3"][index % 3],
    gsm: [75, 70, 80][index % 3],
    ream_per_box: [5, 10, 5][index % 3],
    top_qty: quantities[index % quantities.length],
    bottom_qty: [120, 160, 90, 210, 250][index % 5],
  };
});

const previewRows = [
  { item_id: "demo-a", location_code: "E14", brand: "Contoh Brand A", size: "A3", gsm: 75, ream_per_box: 5, top_qty: 500, bottom_qty: 250 },
  { item_id: "demo-b", location_code: "J11", brand: "Contoh Brand B", size: "F4", gsm: 70, ream_per_box: 10, top_qty: 0, bottom_qty: 320 },
  ...j5PreviewRows,
  { item_id: "demo-c", location_code: "L2", brand: "Contoh Brand A", size: "A4", gsm: 80, ream_per_box: 5, top_qty: 180, bottom_qty: 120 },
];

function matchesSearch(item, query) {
  const normalizedQuery = query.trim().toLocaleLowerCase("id");
  if (!normalizedQuery) return false;
  return [item.brand, item.size, item.gsm, item.ream_per_box, item.location_code]
    .some((value) => String(value ?? "").toLocaleLowerCase("id").includes(normalizedQuery));
}

export default function MiniMap() {
  const [search, setSearch] = useState("");
  const [selectedItem, setSelectedItem] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [layoutSize, setLayoutSize] = useState({ width: 0, height: 0 });
  const viewportRef = useRef(null);
  const layoutRef = useRef(null);
  const pinchRef = useRef(null);
  const clampZoom = (value) => Math.min(8, Math.max(0.25, value));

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

  const zoomAround = (nextZoom, clientX, clientY) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const mapX = (viewport.scrollLeft + x) / zoom;
    const mapY = (viewport.scrollTop + y) / zoom;
    setZoom(nextZoom);
    requestAnimationFrame(() => {
      viewport.scrollLeft = mapX * nextZoom - x;
      viewport.scrollTop = mapY * nextZoom - y;
    });
  };

  const zoomAtCenter = (factor) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    zoomAround(clampZoom(zoom * factor), rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  const onMapWheel = (event) => {
    if (event.target.closest("input, .mini-map-zoom-controls")) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAround(clampZoom(zoom * factor), event.clientX, event.clientY);
  };

  const touchDistance = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  const onMapTouchStart = (event) => {
    if (event.target.closest("input") || (event.touches.length === 1 && event.target.closest("button"))) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (event.touches.length === 1) {
      const touch = event.touches[0];
      pinchRef.current = { type: "pan", x: touch.clientX, y: touch.clientY, scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop };
    } else if (event.touches.length === 2) {
      const rect = viewport.getBoundingClientRect();
      const x = (event.touches[0].clientX + event.touches[1].clientX) / 2 - rect.left;
      const y = (event.touches[0].clientY + event.touches[1].clientY) / 2 - rect.top;
      pinchRef.current = {
        type: "pinch",
        distance: touchDistance(event.touches),
        zoom,
        mapX: (viewport.scrollLeft + x) / zoom,
        mapY: (viewport.scrollTop + y) / zoom,
      };
    }
  };
  const onMapTouchMove = (event) => {
    const viewport = viewportRef.current;
    const gesture = pinchRef.current;
    if (!viewport || !gesture) return;
    event.preventDefault();
    if (event.touches.length === 1 && gesture.type === "pan") {
      const touch = event.touches[0];
      viewport.scrollLeft = gesture.scrollLeft + gesture.x - touch.clientX;
      viewport.scrollTop = gesture.scrollTop + gesture.y - touch.clientY;
    } else if (event.touches.length === 2) {
      const rect = viewport.getBoundingClientRect();
      const x = (event.touches[0].clientX + event.touches[1].clientX) / 2 - rect.left;
      const y = (event.touches[0].clientY + event.touches[1].clientY) / 2 - rect.top;
      const nextZoom = clampZoom(gesture.zoom * touchDistance(event.touches) / gesture.distance);
      setZoom(nextZoom);
      viewport.scrollLeft = gesture.mapX * nextZoom - x;
      viewport.scrollTop = gesture.mapY * nextZoom - y;
    }
  };
  const highlightedItems = useMemo(
    () => new Set(previewRows.filter((item) => matchesSearch(item, search)).map((item) => item.item_id)),
    [search],
  );

  const resetMapView = () => {
    setZoom(1);
    requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
    });
  };

  return (
    <main className="mini-map-screen">
      <h1 className="mini-map-title">Supporting Mini Map</h1>
      <label className="mini-map-search">
        <Search size={19} className="shrink-0 text-gray-500" />
        <input
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Cari barang atau area"
          aria-label="Cari barang atau area"
        />
        {search && <button type="button" onClick={() => setSearch("")} aria-label="Hapus pencarian"><X size={18} /></button>}
      </label>

      <div ref={viewportRef} className="mini-map-viewport" aria-label="Denah gudang mini map" onWheel={onMapWheel} onTouchStart={onMapTouchStart} onTouchMove={onMapTouchMove} onTouchEnd={() => { pinchRef.current = null; }} onTouchCancel={() => { pinchRef.current = null; }}>
        <div className="warehouse-map-frame" style={{ width: layoutSize.width ? `${layoutSize.width * zoom}px` : `calc(min(1200px, 100vw - 24px) * ${zoom})`, minWidth: `calc(760px * ${zoom})`, height: layoutSize.height ? `${layoutSize.height * zoom}px` : undefined }}>
          <div ref={layoutRef} className="warehouse-layout" style={{ transform: `scale(${zoom})`, "--map-zoom": zoom, "--map-label-scale": Math.sqrt(zoom) }}>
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
              {standardAreaCodes.map((code) => {
                const areaItems = previewRows.filter((item) => item.location_code === code);
                const areaMatchesQuery = code.toLocaleLowerCase("id").includes(search.trim().toLocaleLowerCase("id"));
                const highlighted = areaItems.some((item) => highlightedItems.has(item.item_id)) || (search.trim() && areaMatchesQuery);

                return <div key={code} className={`warehouse-area ${code === "J5" ? "warehouse-area-j5" : ""} ${highlighted ? "warehouse-area-highlight" : ""}`}>
                  <span className="warehouse-area-code">{code}</span>
                  {code === "J5" && areaItems.length > 0 ? <div className="warehouse-position-grid" aria-label="Contoh posisi di J5">
                    {areaItems.map((item) => <WarehousePositionCard
                      key={item.item_id}
                      item={item}
                      highlighted={highlightedItems.has(item.item_id)}
                      onSelect={() => setSelectedItem(item)}
                    />)}
                  </div> : <div className="warehouse-area-block" />}
                </div>;
              })}
            </div>
            <div className="warehouse-corridor warehouse-corridor-inner" aria-label="Walking Way" />
            <div className="warehouse-ll-list" aria-label="Area LL">
              {llAreaCodes.map((code, index) => {
                const areaItems = previewRows.filter((item) => item.location_code === code);
                const areaMatchesQuery = code.toLocaleLowerCase("id").includes(search.trim().toLocaleLowerCase("id"));
                const highlighted = areaItems.some((item) => highlightedItems.has(item.item_id)) || (search.trim() && areaMatchesQuery);
                return <div key={code} className={`warehouse-ll-area ${highlighted ? "warehouse-area-highlight" : ""}`} style={{ gridRow: index + 6 }}>
                  <span className="warehouse-area-code">{code}</span>
                  {areaItems.length ? <div className="warehouse-position-grid warehouse-position-grid-single">
                    {areaItems.map((item) => <WarehousePositionCard
                      key={item.item_id}
                      item={item}
                      highlighted={highlightedItems.has(item.item_id)}
                      onSelect={() => setSelectedItem(item)}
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
        </div>
        </div>
      </div>

      <div className="mini-map-zoom-controls" aria-label="Kontrol zoom peta">
        <button type="button" onClick={resetMapView} aria-label="Kembali ke tampilan awal"><LocateFixed size={19} /></button>
        <span className="mini-map-control-divider" />
        <button type="button" onClick={() => zoomAtCenter(1.2)} aria-label="Perbesar peta"><Plus size={20} /></button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => zoomAtCenter(1 / 1.2)} aria-label="Perkecil peta"><Minus size={20} /></button>
      </div>

      {selectedItem && <div className="mini-map-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedItem(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="mini-map-item-title" className="mini-map-dialog">
          <header className="mini-map-dialog-header">
            <span className="mini-map-dialog-grab" aria-hidden="true" />
            <div><p className="mini-map-dialog-eyebrow">AREA {selectedItem.location_code} · {selectedItem.storage_position}</p><h2 id="mini-map-item-title">{selectedItem.brand}</h2></div>
            <button type="button" onClick={() => setSelectedItem(null)} aria-label="Tutup detail"><X size={19} /></button>
          </header>
          <div className="mini-map-dialog-grid">
            <Detail label="Size / Variant" value={selectedItem.size} />
            <Detail label="GSM" value={formatNumber(selectedItem.gsm)} />
            <Detail label="Ream per Box" value={formatNumber(selectedItem.ream_per_box)} />
            <Detail label="BOTTOM (B)" value={formatNumber(selectedItem.bottom_qty)} />
            <Detail label="TOP (T)" value={formatNumber(selectedItem.top_qty)} />
          </div>
          <p className="mini-map-dialog-note">Data posisi dan stok hanya contoh preview.</p>
        </section>
      </div>}

      <style>{`
        .mini-map-screen { position: fixed; inset: 0; overflow: hidden; background: #f5f7f4; color: #242824; color-scheme: light; }
        .mini-map-title { position: absolute; z-index: 20; top: max(68px, calc(env(safe-area-inset-top) + 68px)); left: max(14px, env(safe-area-inset-left)); margin: 0; padding: 6px 10px; border: 1px solid #e3e8e2; border-radius: 12px; background: #fff; box-shadow: 0 3px 12px #20352218; color: #405344; font-size: 11px; font-weight: 750; line-height: 1.2; text-transform: none; white-space: nowrap; pointer-events: none; }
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
        .mini-map-viewport { position: absolute; inset: 0; overflow: auto; overscroll-behavior: contain; padding: 82px 12px 24px; touch-action: none; }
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
        .warehouse-position-grid { display: grid; grid-template-columns: repeat(15, minmax(0, 1fr)); gap: 5px; width: 100%; min-width: 0; min-height: 45px; padding: 5px; border-radius: 8px; background: #e7ebe7; }
        .warehouse-position-grid-single { grid-template-columns: minmax(0, 1fr); }
        .warehouse-position-card { display: grid; width: 100%; min-width: 0; min-height: 32px; align-content: center; gap: 2px; overflow: hidden; padding: 3px 2px; border: 1px solid #dfe5de; border-top: 2px solid #aeb8af; border-radius: 5px; background: #fff; text-align: center; box-shadow: 0 1px 3px #20352212; transition: transform .15s, border-color .15s, background-color .15s, box-shadow .15s; cursor: pointer; }
        .warehouse-position-card-empty { border-top-color: #aeb8af; background: #f4f6f3; }
        .warehouse-position-card-empty .warehouse-position-qty-row { background: #e9ede9; color: #68736a; }
        .warehouse-position-card:hover, .warehouse-position-highlight { border-color: #5b941e; background: #f4faec; box-shadow: inset 0 0 0 1px #80d927, 0 2px 5px #20352220; }
        .warehouse-position-highlight { position: relative; z-index: 3; width: clamp(76px, 11vw, 112px); min-height: 46px; gap: 3px; transform: scale(1.08); }
        .warehouse-position-card:focus-visible { outline: 2px solid #426f21; outline-offset: 1px; }
        .warehouse-position-brand { display: block; min-width: 0; overflow: hidden; color: #274321; font-size: calc(8px * var(--map-label-scale) / var(--map-zoom)); font-weight: 900; line-height: 1.1; text-overflow: ellipsis; white-space: nowrap; }
        .warehouse-position-label { display: block; min-width: 0; overflow: hidden; color: #26352a; font-size: calc(6.5px * var(--map-label-scale) / var(--map-zoom)); font-weight: 800; line-height: 1.1; text-overflow: ellipsis; white-space: nowrap; }
        .warehouse-position-qty { display: grid; min-width: 0; gap: 1px; color: #35443a; font-size: calc(5.5px * var(--map-label-scale) / var(--map-zoom)); font-weight: 750; line-height: 1.1; }
        .warehouse-position-qty-row { display: flex; min-width: 0; align-items: center; justify-content: center; gap: 2px; overflow: hidden; padding: 1px 2px; border-radius: 3px; white-space: nowrap; }
        .warehouse-position-bottom { background: #edf3f8; color: #46647e; }
        .warehouse-position-top { background: #eff7e8; color: #426f21; }
        .warehouse-position-qty-type { flex: 0 0 auto; font-size: .9em; font-weight: 900; }
        .warehouse-position-qty-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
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
        .mini-map-dialog-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 14px 18px; }
        .mini-map-dialog-note { padding: 0 18px 16px; color: #788078; font-size: 10px; }
        .mini-map-detail { border-radius: 9px; background: #f5f7f5; padding: 10px; }
        .mini-map-detail-label { color: #69736a; font-size: 9px; font-weight: 700; text-transform: uppercase; }
        .mini-map-detail-value { margin-top: 4px; color: #202820; font-size: 13px; font-weight: 750; }
        @media (max-width: 640px) {
          .mini-map-viewport { padding: 76px 8px 16px; }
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

function WarehousePositionCard({ item, highlighted, onSelect }) {
  const hasStock = Number(item.bottom_qty) > 0 || Number(item.top_qty) > 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`warehouse-position-card ${hasStock ? "" : "warehouse-position-card-empty"} ${highlighted ? "warehouse-position-highlight" : ""}`}
      aria-label={`${item.brand}, BOTTOM ${formatNumber(item.bottom_qty)}, TOP ${formatNumber(item.top_qty)}. Buka detail`}
    >
      {highlighted && <span className="warehouse-position-brand">{item.brand}</span>}
      <span className="warehouse-position-label">{item.size} · {formatNumber(item.gsm)}g</span>
      <span className="warehouse-position-qty">
        <span className="warehouse-position-qty-row warehouse-position-bottom">
          <span className="warehouse-position-qty-type">B</span>
          <span className="warehouse-position-qty-value">{formatNumber(item.bottom_qty)}</span>
        </span>
        <span className="warehouse-position-qty-row warehouse-position-top">
          <span className="warehouse-position-qty-type">T</span>
          <span className="warehouse-position-qty-value">{formatNumber(item.top_qty)}</span>
        </span>
      </span>
    </button>
  );
}

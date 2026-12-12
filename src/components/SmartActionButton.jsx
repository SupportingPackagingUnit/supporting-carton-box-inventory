import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { ArrowLeftRight, Boxes, ClipboardList, PackageMinus, PackagePlus, QrCode, X } from "lucide-react";

const SIZE = 58;
const EDGE = 8;
const DRAG_THRESHOLD = 6;
const STORAGE_KEY = "ccbox_smart_button_position";

const SMART_ACTIONS = [
  { key: "in", label: "Stok In", path: "/stock-in", Icon: PackagePlus, color: "bg-gradient-to-br from-[#7C9A3D] to-[#556B2F] text-white" },
  { key: "out", label: "Stok Out", path: "/stock-out", Icon: PackageMinus, color: "bg-gradient-to-br from-[#C2552D] to-[#8B3A1E] text-white" },
  { key: "move", label: "Pindah Lokasi", path: "/scan?action=move", Icon: ArrowLeftRight, color: "bg-gradient-to-br from-[#B08A5A] to-[#7A5A35] text-white" },
  { key: "scan", label: "Scan QR", path: "/scan", Icon: QrCode, color: "bg-[#D4A017] text-[#2B2005]" },
  { key: "take", label: "Stock Take", path: "/stock-take", Icon: ClipboardList, color: "bg-gradient-to-br from-[#2F6F7E] to-[#1D4A55] text-white" },
  { key: "stock", label: "Cek Stok", path: "/inventory", Icon: Boxes, color: "bg-white text-[#171B19]" },
];

function bottomReserve() {
  // Sisakan ruang untuk menu bawah di HP.
  return window.matchMedia("(min-width: 1024px)").matches ? EDGE : 92;
}

function clampY(y) {
  const max = window.innerHeight - SIZE - bottomReserve();
  return Math.min(Math.max(y, 72), Math.max(72, max));
}

function readSaved() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && (saved.side === "left" || saved.side === "right") && typeof saved.yRatio === "number") return saved;
  } catch {
    // abaikan
  }
  return { side: "right", yRatio: 0.8 };
}

function toPoint({ side, yRatio }) {
  return {
    x: side === "left" ? EDGE : window.innerWidth - SIZE - EDGE,
    y: clampY(yRatio * window.innerHeight),
  };
}

/**
 * Tombol pintar melayang (mirip AssistiveTouch): bisa digeser ke mana saja,
 * menempel ke tepi kiri/kanan saat dilepas, posisinya diingat di HP ini.
 * Tap = buka menu aksi cepat.
 */
export default function SmartActionButton() {
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState(readSaved);
  const [point, setPoint] = useState(() => toPoint(readSaved()));
  const [dragging, setDragging] = useState(false);
  const [open, setOpen] = useState(false);
  const drag = useRef(null);

  useEffect(() => {
    const onResize = () => setPoint(toPoint(anchor));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [anchor]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const onPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, originX: point.x, originY: point.y, moved: false };
  };

  const onPointerMove = (event) => {
    const state = drag.current;
    if (!state) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    state.moved = true;
    setDragging(true);
    setPoint({
      x: Math.min(Math.max(state.originX + dx, 0), window.innerWidth - SIZE),
      y: Math.min(Math.max(state.originY + dy, 0), window.innerHeight - SIZE),
    });
  };

  const finish = useCallback((event) => {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    if (!state.moved) {
      setOpen(true);
      return;
    }
    setDragging(false);
    const centerX = (event?.clientX ?? point.x + SIZE / 2);
    const side = centerX < window.innerWidth / 2 ? "left" : "right";
    const y = clampY(state.originY + ((event?.clientY ?? state.startY) - state.startY));
    const next = { side, yRatio: y / window.innerHeight };
    setAnchor(next);
    setPoint(toPoint(next));
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* abaikan */ }
  }, [point.x]);

  function go(path) {
    setOpen(false);
    navigate(path);
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          aria-label="Aksi cepat: Stok In, Stok Out, Pindah Lokasi"
          title="Aksi cepat (bisa digeser)"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finish}
          onPointerCancel={finish}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(true); } }}
          style={{ left: point.x, top: point.y, width: SIZE, height: SIZE, touchAction: "none" }}
          className={`ui-btn fixed z-[90] flex select-none items-center justify-center rounded-[20px] bg-[#171B19]/80 shadow-xl shadow-black/30 backdrop-blur-md ${dragging ? "scale-110 opacity-100" : "opacity-85 transition-[left,top] duration-300 ease-out"}`}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white/40 bg-white/15">
            <span className="h-7 w-7 rounded-full bg-gradient-to-br from-[#A3BD5B] to-[#556B2F] shadow-inner" />
          </span>
        </button>
      )}

      {open && createPortal(
        <div className="notice-backdrop fixed inset-0 z-[95] flex items-center justify-center bg-black/45 p-6 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Aksi cepat" onClick={() => setOpen(false)}>
          <div className="notice-pop w-full max-w-[330px] rounded-[28px] bg-[#171B19]/95 p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#80D927]">Aksi cepat</p>
              <button type="button" onClick={() => setOpen(false)} className="ui-btn rounded-full bg-white/10 p-2 text-white" aria-label="Tutup aksi cepat"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-3 gap-x-3 gap-y-4">
              {SMART_ACTIONS.map(({ key, label, path, Icon, color }, index) => (
                <button key={key} type="button" onClick={() => go(path)} style={{ animationDelay: `${index * 35}ms` }} className="ui-btn smart-menu-item flex flex-col items-center gap-1.5 text-center">
                  <span className={`flex h-16 w-16 items-center justify-center rounded-2xl shadow-lg ${color}`}><Icon size={28} /></span>
                  <span className="text-xs font-semibold leading-tight text-white">{label}</span>
                </button>
              ))}
            </div>
            <p className="mt-4 text-center text-[11px] text-white/50">Tip: tahan & geser tombol bulat untuk memindah posisinya.</p>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

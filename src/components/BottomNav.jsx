import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { Boxes, History, Home, Menu, QrCode } from "lucide-react";

const linkClass = ({ isActive }) =>
  `flex w-16 flex-col items-center gap-0.5 pt-2 text-[11px] font-medium ${isActive ? "text-[#3d6b1b]" : "text-gray-500"}`;

/** Menu bawah untuk HP: selalu terlihat, tombol SCAN besar di tengah. */
const isTypingTarget = (el) =>
  el instanceof HTMLElement &&
  (el.tagName === "TEXTAREA" ||
    el.isContentEditable ||
    (el.tagName === "INPUT" && !["button", "checkbox", "radio", "submit", "reset", "file", "range", "color"].includes(el.type)));

export default function BottomNav({ onMore }) {
  // Saat keyboard HP terbuka, menu bawah disembunyikan agar tidak ikut naik di atas keyboard.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const onIn = (e) => setTyping(isTypingTarget(e.target));
    const onOut = () => setTimeout(() => setTyping(isTypingTarget(document.activeElement)), 0);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  if (typing) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Menu utama">
      <div className="relative mx-auto flex h-16 max-w-lg items-start justify-around">
        <NavLink to="/" end className={linkClass}>
          {({ isActive }) => <><Home size={22} strokeWidth={isActive ? 2.6 : 2} />Beranda</>}
        </NavLink>
        <NavLink to="/inventory" className={linkClass}>
          {({ isActive }) => <><Boxes size={22} strokeWidth={isActive ? 2.6 : 2} />Stok</>}
        </NavLink>
        <div className="w-20" aria-hidden="true" />
        <NavLink to="/transactions" className={linkClass}>
          {({ isActive }) => <><History size={22} strokeWidth={isActive ? 2.6 : 2} />Riwayat</>}
        </NavLink>
        <button type="button" onClick={onMore} className="ui-btn flex w-16 flex-col items-center gap-0.5 pt-2 text-[11px] font-medium text-gray-500">
          <Menu size={22} /><span className="text-[11px]">Lainnya</span>
        </button>
        <NavLink
          to="/scan"
          aria-label="Scan QR"
          className={({ isActive }) => `absolute -top-6 left-1/2 flex h-[70px] w-[70px] -translate-x-1/2 flex-col items-center justify-center rounded-full border-[5px] border-[#F4F6F3] text-[10px] font-extrabold tracking-wide text-[#2B2005] shadow-lg shadow-black/25 ${isActive ? "bg-[#C29113]" : "bg-[#D4A017]"}`}
        >
          <QrCode size={26} />
          SCAN
        </NavLink>
      </div>
    </nav>
  );
}

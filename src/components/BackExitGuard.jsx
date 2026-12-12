import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const EXIT_WINDOW_MS = 2000;
const SENTINEL_KEY = "__ccboxExitSentinel";
const INSTALLED_KEY = "ccbox-exit-guard";

/**
 * Tekan tombol back 2x untuk keluar aplikasi.
 *
 * Cara kerja: di bawah halaman pertama dipasang satu entri riwayat "penjaga"
 * (URL sama). Saat back sampai ke penjaga, aplikasi maju lagi dan tampil
 * pesan "Tekan sekali lagi untuk keluar". Back kedua dalam 2 detik = keluar.
 *
 * Penjaga dipasang saat sentuhan/klik pertama, karena Chrome Android
 * melewati entri riwayat yang dibuat tanpa interaksi pengguna.
 */
export default function BackExitGuard() {
  const [visible, setVisible] = useState(false);
  const lastBackRef = useRef(0);
  const hideTimerRef = useRef(null);

  useEffect(() => {
    let installed = false;
    try {
      installed = sessionStorage.getItem(INSTALLED_KEY) === "1";
    } catch {
      installed = false;
    }

    const install = () => {
      if (installed) return;
      installed = true;
      const state = window.history.state;
      if (state && state[SENTINEL_KEY]) return;
      window.history.replaceState({ ...(state || {}), [SENTINEL_KEY]: true }, "");
      window.history.pushState(state, "");
      try {
        sessionStorage.setItem(INSTALLED_KEY, "1");
      } catch {
        // abaikan (mode privat)
      }
      removeInstallListeners();
    };

    const installEvents = ["pointerdown", "keydown", "touchstart"];
    const removeInstallListeners = () => {
      installEvents.forEach((name) => window.removeEventListener(name, install, true));
    };
    if (!installed) {
      installEvents.forEach((name) => window.addEventListener(name, install, true));
    }

    const onPopState = (event) => {
      if (!event.state || !event.state[SENTINEL_KEY]) return;

      const now = Date.now();
      if (now - lastBackRef.current < EXIT_WINDOW_MS) {
        // Back kedua: keluar (lewati penjaga).
        try {
          sessionStorage.removeItem(INSTALLED_KEY);
        } catch {
          // abaikan
        }
        window.history.back();
        return;
      }

      // Back pertama: tetap di aplikasi, tampilkan pesan.
      lastBackRef.current = now;
      window.history.forward();
      setVisible(true);
      if (navigator.vibrate) navigator.vibrate(40);
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => setVisible(false), EXIT_WINDOW_MS);
    };

    window.addEventListener("popstate", onPopState);
    return () => {
      removeInstallListeners();
      window.removeEventListener("popstate", onPopState);
      clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (!visible) return null;

  return createPortal(
    <div
      className="exit-toast pointer-events-none fixed inset-x-0 bottom-24 z-[200] flex justify-center px-4"
      role="status"
      aria-live="polite"
    >
      <div className="rounded-full bg-gray-900/90 px-5 py-3 text-sm font-medium text-white shadow-lg">
        Tekan sekali lagi untuk keluar
      </div>
    </div>,
    document.body
  );
}

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

const CHECK_EVERY_MS = 5 * 60 * 1000;

/**
 * Mengecek /version.json di server. Bila berbeda dengan versi yang sedang
 * berjalan, tampilkan pemberitahuan "Versi baru tersedia" di bagian atas layar.
 * Dicek saat aplikasi dibuka, saat kembali ke tab/aplikasi, dan tiap 5 menit.
 */
export default function UpdateNotice() {
  const [hasUpdate, setHasUpdate] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV) return undefined;
    let stopped = false;

    async function check() {
      if (stopped || document.visibilityState === "hidden") return;
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!stopped && data?.version && data.version !== __BUILD_VERSION__) setHasUpdate(true);
      } catch {
        // Offline atau jaringan putus: coba lagi di pengecekan berikutnya.
      }
    }

    check();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    window.addEventListener("pageshow", check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      window.removeEventListener("pageshow", check);
    };
  }, []);

  if (!hasUpdate) return null;

  return (
    <div className="fixed inset-x-0 top-0 z-[200] flex justify-center px-3 pt-[max(10px,env(safe-area-inset-top))]" role="status">
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="ui-btn notice-pop flex w-full max-w-md items-center gap-3 rounded-2xl bg-[#1D4A55] px-4 py-3 text-left text-white shadow-2xl shadow-black/30"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15">
          <RefreshCw size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">Versi baru tersedia</span>
          <span className="block text-xs text-white/80">Ketuk untuk memperbarui aplikasi</span>
        </span>
        <span className="shrink-0 rounded-lg bg-[#D4A017] px-3 py-1.5 text-xs font-extrabold text-[#2B2005]">Perbarui</span>
      </button>
    </div>
  );
}

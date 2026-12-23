
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Boxes,
  ClipboardList,
  Tags,
  MapPin,
  History,
  Users,
  LogOut,
  Menu,
  X,
  Settings2,
  ChevronDown,
  ArrowLeftRight,
  CalendarDays,
  Home,
  PackagePlus,
  PackageMinus,
  QrCode,
  FileSpreadsheet,
  FileText,
  Map as MapIcon,
  Activity,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import BottomNav from "../components/BottomNav";
import SmartActionButton from "../components/SmartActionButton";

const menuItems = [
  { label: "Beranda", path: "/", icon: Home, stockOperatorOnly: true },
  { label: "Stock Inventory", path: "/inventory", icon: Boxes, stockOperatorOnly: true },
  { label: "Stock In", path: "/stock-in", icon: PackagePlus, stockOperatorOnly: true },
  { label: "Stock Out", path: "/stock-out", icon: PackageMinus, stockOperatorOnly: true },
  { label: "Scan QR", path: "/scan", icon: QrCode, stockOperatorOnly: true },
  { label: "Pergerakan Stok", path: "/stock-movements", icon: ArrowLeftRight, movementOperatorOnly: true },
  { label: "Stock Take", path: "/stock-take", icon: ClipboardList, stockOperatorOnly: true },
  { label: "Riwayat Transaksi", path: "/transactions", icon: History, stockOperatorOnly: true },
  { label: "Mini Map", path: "/mini-map", icon: MapIcon, allLoggedIn: true },
];

const managementItems = [
  { label: "User Management", path: "/users", icon: Users, adminOnly: true },
  { label: "Master Brand & Size", path: "/master-items", icon: Tags, adminOnly: true },
  {
    label: "Master Lokasi",
    path: "/master-locations",
    icon: MapPin,
    adminOnly: true,
  },
  { label: "Export Stok (Excel)", path: "/export-stock", icon: FileSpreadsheet, superAdminOnly: true },
  { label: "Export Label (PDF)", path: "/export-label", icon: FileText, superAdminOnly: true },
  { label: "Log Aktivitas", path: "/activity-log", icon: Activity, superAdminOnly: true },
];

export default function MainLayout() {
  const { profile, user, logout, isAdmin, isSuperAdmin, canManageInventoryMovements } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [managementOpen, setManagementOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const managementActive = managementItems.some((item) => item.path === location.pathname);
  const managementExpanded = managementOpen || managementActive;
  const canManageStock = ["super_admin", "supporting_admin", "supporting_operator"].includes(profile?.role);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const pageTitles = {
    "/": "Beranda",
    "/inventory": "Stock Inventory",
    "/scan": "Scan QR",
    "/stock-in": "Stock In",
    "/stock-out": "Stock Out",
    "/stock-take": "Stock Take",
    "/stock-movements": "Pergerakan Stok",
    "/transactions": "Riwayat Transaksi",
    "/users": "User Management",
    "/master-items": "Master Brand & Size",
    "/master-locations": "Master Lokasi",
    "/export-stock": "Export Stok",
    "/export-label": "Export Label",
    "/activity-log": "Log Aktivitas",
  };
  const formattedDate = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta",
  }).format(now);
  const formattedTime = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Jakarta",
  }).format(now);

  async function handleLogout() {
    setLoggingOut(true);

    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Logout gagal:", error.message);
      setLoggingOut(false);
    }
  }

  return (
    <div className="app-shell min-h-screen bg-[#F4F6F3]">
      {sidebarOpen && (
        <button
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-label="Tutup menu"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-[#171B19] text-white transition-transform ${
          sidebarOpen ? "translate-x-0" : desktopSidebarOpen ? "-translate-x-full lg:translate-x-0" : "-translate-x-full lg:-translate-x-full"
        }`}
      >
        <div className="flex h-20 items-center justify-between border-b border-white/10 px-5">
          <div className="flex items-center gap-3">
            <img src="/brand-logo-192.png" alt="Supporting Packaging Unit" className="h-10 w-10 rounded-xl object-cover shadow-[0_4px_16px_rgba(128,217,39,0.18)]" />

            <div>
              <p className="font-bold tracking-wide">SUPPORTING</p>
              <p className="text-[10px] tracking-[0.2em] text-[#80D927]">
                CARTON BOX
              </p>
            </div>
          </div>

          <button
            onClick={() => setSidebarOpen(false)}
            className="text-gray-300 lg:hidden"
            aria-label="Tutup menu"
          >
            <X size={22} />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-4">
          <p className="px-3 py-3 text-[10px] uppercase tracking-widest text-gray-400">
            Menu utama
          </p>

          {menuItems
            .filter((item) => {
              if (item.allLoggedIn) return true;
              if (profile?.role === "forklift_operator") return item.path === "/stock-movements";
              if (item.superAdminOnly) return isSuperAdmin;
              if (item.movementOperatorOnly) return canManageInventoryMovements;
              if (item.stockOperatorOnly) return canManageStock;
              if (item.adminOnly) return isAdmin;
              return true;
            })
            .map((item) => {
              const Icon = item.icon;

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === "/"}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition ${
                      isActive
                        ? "border border-[#9BEE56]/30 bg-gradient-to-r from-[#80D927] to-[#72C51F] font-semibold text-[#17220C] shadow-[0_5px_18px_rgba(128,217,39,0.14)]"
                        : "text-gray-300 hover:bg-white/[0.07] hover:text-white"
                    }`
                  }
                >
                  <Icon size={19} />
                  {item.label}
                </NavLink>
              );
            })}

          {(isAdmin || isSuperAdmin) && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setManagementOpen((open) => !open)}
                aria-expanded={managementExpanded}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm transition ${
                  managementActive
                    ? "bg-white/10 font-semibold text-white"
                    : "text-gray-300 hover:bg-white/10"
                }`}
              >
                <Settings2 size={19} />
                <span className="flex-1">Management Setting</span>
                <ChevronDown size={16} className={`transition-transform ${managementExpanded ? "rotate-180" : ""}`} />
              </button>

              {managementExpanded && (
                <div className="ml-4 mt-1 space-y-1 border-l border-white/10 pl-3">
                  {managementItems
                    .filter((item) => {
                      if (profile?.role === "forklift_operator") return false;
                      if (item.superAdminOnly) return isSuperAdmin;
                      if (item.adminOnly) return isAdmin;
                      return true;
                    })
                    .map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.path}
                          to={item.path}
                          onClick={() => setSidebarOpen(false)}
                          className={({ isActive }) =>
                            `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
                              isActive
                                ? "bg-[#80D927] font-semibold text-[#17220C]"
                                : "text-gray-400 hover:bg-white/10 hover:text-white"
                            }`
                          }
                        >
                          <Icon size={17} />
                          {item.label}
                        </NavLink>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </nav>

        <div className="border-t border-white/10 p-4">
          <p className="truncate text-sm font-medium">
            {profile?.full_name || profile?.username || user?.email}
          </p>

          <p className="mb-4 mt-1 text-xs text-gray-400">
            {profile?.role?.replaceAll("_", " ")}
          </p>

          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-300 hover:bg-white/10 disabled:opacity-50"
          >
            <LogOut size={18} />
            {loggingOut ? "Keluar..." : "Logout"}
          </button>
        </div>
      </aside>

      <div className={`flex min-h-screen flex-col transition-[margin] duration-200 ${desktopSidebarOpen ? "lg:ml-72" : "lg:ml-0"}`}>
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-gray-200 bg-white/95 px-3 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <button
              onClick={() => {
                if (window.matchMedia("(min-width: 1024px)").matches) setDesktopSidebarOpen((open) => !open);
                else setSidebarOpen(true);
              }}
              className="shrink-0 rounded-lg p-2 text-gray-700 transition hover:bg-gray-100"
              aria-label="Buka atau tutup menu"
            >
              <Menu size={23} />
            </button>

            <div className="min-w-0">
              <div className="truncate text-sm font-semibold uppercase text-gray-800">{pageTitles[location.pathname] || "Supporting Carton Box"}</div>
              <div className="hidden truncate text-xs text-gray-500 sm:block">Supporting Carton Box / Inventory System</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 shadow-sm sm:gap-3 sm:px-3" aria-live="off">
            <CalendarDays className="hidden text-[#426f21] sm:block" size={17} />
            <div className="text-right">
              <div className="text-[10px] font-semibold capitalize leading-4 text-gray-500 sm:text-[11px]">{formattedDate}</div>
              <div className="flex items-baseline justify-end gap-1">
                <time className="font-mono text-sm font-bold tabular-nums tracking-wide text-gray-800" dateTime={now.toISOString()}>{formattedTime}</time>
                <span className="text-[9px] font-semibold tracking-wider text-[#426f21]">WIB</span>
              </div>
            </div>
          </div>
        </header>

        <main className={`flex-1 p-3 sm:p-5 lg:p-6 ${canManageStock ? "pb-28 lg:pb-6" : ""}`}>
          <div key={location.pathname} className="app-page-enter">
            <Outlet />
          </div>
        </main>
      </div>

      {canManageStock && <BottomNav onMore={() => setSidebarOpen(true)} />}
      {canManageStock && <SmartActionButton />}
    </div>
  );
}

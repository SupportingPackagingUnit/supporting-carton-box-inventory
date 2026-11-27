
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Boxes,
  ClipboardList,
  PackagePlus,
  PackageMinus,
  Tags,
  MapPin,
  History,
  Users,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { useState } from "react";
import { useAuth } from "../context/AuthContext";

const menuItems = [
  { label: "Stock Inventory", path: "/", icon: Boxes },
  { label: "Stock Take", path: "/stock-take", icon: ClipboardList },
  { label: "Stock In", path: "/stock-in", icon: PackagePlus },
  { label: "Stock Out", path: "/stock-out", icon: PackageMinus },
  { label: "Master Brand & Size", path: "/master-items", icon: Tags },
  {
    label: "Master Lokasi",
    path: "/master-locations",
    icon: MapPin,
    adminOnly: true,
  },
  { label: "Riwayat Transaksi", path: "/transactions", icon: History },
  {
    label: "User Management",
    path: "/users",
    icon: Users,
    superAdminOnly: true,
  },
];

export default function MainLayout() {
  const { profile, user, logout, isAdmin, isSuperAdmin } = useAuth();
  const navigate = useNavigate();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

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
    <div className="min-h-screen bg-[#F4F6F3]">
      {sidebarOpen && (
        <button
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-label="Tutup menu"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-[#171B19] text-white transition-transform lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-20 items-center justify-between border-b border-white/10 px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#80D927]">
              <Boxes className="text-[#17220C]" size={23} />
            </div>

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
          <p className="px-3 py-3 text-[10px] uppercase tracking-widest text-gray-500">
            Menu utama
          </p>

          {menuItems
            .filter((item) => {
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
                  end={item.path === "/"}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition ${
                      isActive
                        ? "bg-[#80D927] font-semibold text-[#17220C]"
                        : "text-gray-300 hover:bg-white/10"
                    }`
                  }
                >
                  <Icon size={19} />
                  {item.label}
                </NavLink>
              );
            })}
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

      <div className="flex min-h-screen flex-col lg:ml-72">
        <header className="flex h-16 items-center gap-4 border-b border-gray-200 bg-white px-4 sm:px-6">
          <button
            onClick={() => setSidebarOpen(true)}
            className="text-gray-700 lg:hidden"
            aria-label="Buka menu"
          >
            <Menu size={23} />
          </button>

          <div className="text-sm text-gray-500">
            Supporting Carton Box / Inventory System
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}


import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Boxes,
  ClipboardList,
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
  { label: "Stock Out", path: "/stock-out", icon: PackageMinus },
  { label: "Master Brand & Size", path: "/master-items", icon: Tags },
  {
  label: "Master Lokasi",
  path: "/master-locations",
  icon: MapPin,
  adminOnly: true,
},
  { label: "Riwayat Transaksi", path: "/transactions", icon: History },
  { label: "User Management", path: "/users", icon: Users, adminOnly: true },
];

export default function MainLayout() {
  const { profile, user, logout, isAdmin } = useAuth();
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
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-[#171B19] text-white flex flex-col transition-transform lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="h-20 px-5 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#80D927] rounded-lg flex items-center justify-center">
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
            className="lg:hidden text-gray-300"
            aria-label="Tutup menu"
          >
            <X size={22} />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          <p className="text-[10px] uppercase tracking-widest text-gray-500 px-3 py-3">
            Menu utama
          </p>

          {menuItems
            .filter((item) => !item.adminOnly || isAdmin)
            .map((item) => {
              const Icon = item.icon;

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === "/"}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-3 rounded-lg text-sm transition ${
                      isActive
                        ? "bg-[#80D927] text-[#17220C] font-semibold"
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

        <div className="p-4 border-t border-white/10">
          <p className="text-sm font-medium truncate">
            {profile?.full_name || user?.email}
          </p>
          <p className="text-xs text-gray-400 mt-1 mb-4">
            {profile?.role?.replaceAll("_", " ")}
          </p>

          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-gray-300 hover:bg-white/10"
          >
            <LogOut size={18} />
            {loggingOut ? "Keluar..." : "Logout"}
          </button>
        </div>
      </aside>

      <div className="lg:ml-72 min-h-screen flex flex-col">
        <header className="h-16 bg-white border-b border-gray-200 px-4 sm:px-6 flex items-center gap-4">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden text-gray-700"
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

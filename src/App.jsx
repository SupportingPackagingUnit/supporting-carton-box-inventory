
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { supabaseConfigured } from "./lib/supabase";

import Login from "./pages/Login";
import MainLayout from "./layouts/MainLayout";
import Inventory from "./pages/Inventory";
import StockTake from "./pages/StockTake";
import StockIn from "./pages/StockIn";
import StockOut from "./pages/StockOut";
import MasterLocations from "./pages/MasterLocations";
import UserManagement from "./pages/UserManagement";
import Transactions from "./pages/Transactions";
import MasterItems from "./pages/MasterItems";
import StockMovements from "./pages/StockMovements";
import MiniMap from "./pages/MiniMap";
import ScanItem from "./pages/ScanItem";
import PublicItemInfo from "./pages/PublicItemInfo";
import Home from "./pages/Home";
import ExportStock from "./pages/ExportStock";
import ExportLabel from "./pages/ExportLabel";
import ActivityLog from "./pages/ActivityLog";
import BackExitGuard from "./components/BackExitGuard";
import UpdateNotice from "./components/UpdateNotice";

const STOCK_ROLES = ["super_admin", "supporting_admin", "supporting_operator"];

function ProtectedRoute({
  children,
  adminOnly = false,
  superAdminOnly = false,
  stockOperatorOnly = false,
  movementOperatorOnly = false,
  supportingOperatorOnly = false,
}) {
  const { user, profile, loading, isAdmin, isSuperAdmin, canManageInventoryMovements } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        Memuat aplikasi...
      </div>
    );
  }

  // Link QR (/scan?item=ID) dibuka orang tanpa akun atau tanpa akses stok:
  // tampilkan info dasar saja.
  const publicItemId = location.pathname === "/scan"
    ? new URLSearchParams(location.search).get("item")
    : null;
  if (
    publicItemId && /^\d+$/.test(publicItemId) &&
    (!user || !profile?.is_active || !STOCK_ROLES.includes(profile?.role))
  ) {
    return <PublicItemInfo itemId={publicItemId} />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!profile || !profile.is_active) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        Akun belum aktif atau profil tidak ditemukan.
      </div>
    );
  }

  if (
    profile.role === "forklift_operator" &&
    !movementOperatorOnly &&
    location.pathname !== "/stock-movements"
  ) {
    return <Navigate to="/stock-movements" replace />;
  }

  if (superAdminOnly && !isSuperAdmin) {
    return <Navigate to="/" replace />;
  }

  if (adminOnly && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  if (stockOperatorOnly && !["super_admin", "supporting_admin", "supporting_operator"].includes(profile.role)) {
    return <Navigate to={canManageInventoryMovements ? "/stock-movements" : "/login"} replace />;
  }

  if (supportingOperatorOnly && profile.role !== "supporting_operator") {
    return <Navigate to="/" replace />;
  }

  if (movementOperatorOnly && !canManageInventoryMovements) {
    return <Navigate to="/" replace />;
  }

  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/mini-map" element={<MiniMap />} />
      <Route path="/login" element={<Login />} />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <MainLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<ProtectedRoute stockOperatorOnly><Home /></ProtectedRoute>} />

        <Route path="inventory" element={<ProtectedRoute stockOperatorOnly><Inventory /></ProtectedRoute>} />

        <Route path="stock-take" element={<ProtectedRoute stockOperatorOnly><StockTake /></ProtectedRoute>} />

        <Route path="stock-in" element={<ProtectedRoute stockOperatorOnly><StockIn /></ProtectedRoute>} />

        <Route path="stock-out" element={<ProtectedRoute stockOperatorOnly><StockOut /></ProtectedRoute>} />

        <Route path="scan" element={<ProtectedRoute stockOperatorOnly><ScanItem /></ProtectedRoute>} />

        <Route path="stock-movements" element={<ProtectedRoute movementOperatorOnly><StockMovements /></ProtectedRoute>} />

        <Route
          path="master-items"
          element={
            <ProtectedRoute adminOnly>
              <MasterItems />
            </ProtectedRoute>
          }
        />

        <Route
          path="master-locations"
          element={
            <ProtectedRoute adminOnly>
              <MasterLocations />
            </ProtectedRoute>
          }
        />

        <Route
          path="transactions"
          element={<ProtectedRoute stockOperatorOnly><Transactions /></ProtectedRoute>}
        />

        <Route
          path="export-stock"
          element={
            <ProtectedRoute superAdminOnly>
              <ExportStock />
            </ProtectedRoute>
          }
        />

        <Route
          path="export-label"
          element={
            <ProtectedRoute superAdminOnly>
              <ExportLabel />
            </ProtectedRoute>
          }
        />

        <Route
          path="activity-log"
          element={
            <ProtectedRoute superAdminOnly>
              <ActivityLog />
            </ProtectedRoute>
          }
        />

        <Route
          path="users"
          element={
            <ProtectedRoute adminOnly>
              <UserManagement />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  if (!supabaseConfigured) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 px-6 py-12">
        <section className="w-full max-w-xl rounded-2xl border border-amber-200 bg-white p-8 shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">
            Konfigurasi belum lengkap
          </p>
          <h1 className="mt-2 text-2xl font-bold text-gray-900">
            Hubungkan aplikasi ke Supabase
          </h1>
          <p className="mt-3 text-sm leading-6 text-gray-600">
            Halaman Inventory memerlukan URL project dan publishable/anon key.
            Buat file <code className="rounded bg-gray-100 px-1.5 py-0.5">.env.local</code> di
            folder utama project, lalu isi:
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg bg-gray-900 p-4 text-sm text-gray-100">
{`VITE_SUPABASE_URL=https://project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key`}
          </pre>
          <p className="mt-4 text-sm leading-6 text-gray-600">
            Ambil kedua nilai itu dari pengaturan API project Supabase. Simpan
            file secara lokal dan mulai ulang server Vite; jangan gunakan
            service_role key di aplikasi browser.
          </p>
        </section>
      </main>
    );
  }

  return (
    <AuthProvider>
      <AppRoutes />
      <BackExitGuard />
      <UpdateNotice />
    </AuthProvider>
  );
}

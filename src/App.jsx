
import { Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";

import Login from "./pages/Login";
import MainLayout from "./layouts/MainLayout";
import Inventory from "./pages/Inventory";
import StockTake from "./pages/StockTake";
import StockIn from "./pages/StockIn";
import MasterLocations from "./pages/MasterLocations";
import UserManagement from "./pages/UserManagement";

function ProtectedRoute({
  children,
  adminOnly = false,
  superAdminOnly = false,
}) {
  const { user, profile, loading, isAdmin, isSuperAdmin } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        Memuat aplikasi...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!profile || !profile.is_active) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        Akun belum aktif atau profil tidak ditemukan.
      </div>
    );
  }

  if (superAdminOnly && !isSuperAdmin) {
    return <Navigate to="/" replace />;
  }

  if (adminOnly && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <MainLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Inventory />} />

        <Route path="stock-take" element={<StockTake />} />

        <Route path="stock-in" element={<StockIn />} />

        <Route
          path="stock-out"
          element={<div>Halaman Stock Out sedang disiapkan.</div>}
        />

        <Route
          path="master-items"
          element={<div>Master Brand & Size sedang disiapkan.</div>}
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
          element={<div>Riwayat Transaksi sedang disiapkan.</div>}
        />

        <Route
          path="users"
          element={
            <ProtectedRoute superAdminOnly>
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
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}

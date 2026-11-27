
import { useState } from "react";
import { Navigate } from "react-router-dom";
import {
  Package,
  Eye,
  EyeOff,
  LoaderCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Login() {
  const { login, user, profile, loading } = useAuth();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!loading && user && profile) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err.message || "Login gagal. Silakan coba kembali.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F4F6F3] p-4">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-gray-200 bg-white p-7 shadow-sm sm:p-9">
          <div className="mb-9 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#80D927]">
              <Package size={27} className="text-[#17220C]" />
            </div>

            <div>
              <h1 className="font-bold tracking-wide text-gray-900">
                SUPPORTING
              </h1>
              <p className="text-xs font-semibold tracking-[0.2em] text-[#5FA91C]">
                CARTON BOX
              </p>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-gray-900">
            Login
          </h2>

          <p className="mb-7 mt-2 text-sm text-gray-500">
            Masuk untuk mengakses sistem persediaan Supporting Carton Box.
          </p>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Username
              </label>

              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Masukkan username"
                className="w-full rounded-lg border border-gray-300 px-4 py-3 outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Password
              </label>

              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="Masukkan password"
                  className="w-full rounded-lg border border-gray-300 px-4 py-3 pr-12 outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500"
                  aria-label={
                    showPassword
                      ? "Sembunyikan password"
                      : "Tampilkan password"
                  }
                >
                  {showPassword ? (
                    <EyeOff size={19} />
                  ) : (
                    <Eye size={19} />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#80D927] py-3 font-semibold text-[#17220C] hover:bg-[#70C51D] disabled:opacity-60"
            >
              {submitting && (
                <LoaderCircle size={18} className="animate-spin" />
              )}
              {submitting ? "Memproses..." : "Masuk"}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-gray-400">
          Supporting Carton Box Inventory System
        </p>
      </div>
    </main>
  );
}

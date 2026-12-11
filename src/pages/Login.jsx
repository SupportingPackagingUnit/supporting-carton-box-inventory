
import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import {
  Eye,
  EyeOff,
  LoaderCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Login() {
  const { login, user, profile, loading } = useAuth();
  const location = useLocation();
  const from = location.state?.from;
  const redirectTo = from?.pathname ? `${from.pathname}${from.search || ""}` : "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!loading && user && profile) {
    return <Navigate to={redirectTo} replace />;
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
    <main className="login-screen relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f4f7f1] p-4 sm:p-8">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-[#80D927]/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-28 h-[30rem] w-[30rem] rounded-full bg-emerald-900/10 blur-3xl" />

      <div className="login-card relative w-full max-w-md overflow-hidden rounded-[2rem] border border-white/80 bg-white shadow-[0_30px_90px_-35px_rgba(25,45,17,0.35)]">
        <section className="flex items-center justify-center px-6 py-8 sm:px-10 sm:py-10">
          <div className="w-full">
            <div className="mb-8 flex items-center gap-4">
              <img src="/brand-logo-512.png" alt="Supporting Packaging Unit" className="h-16 w-16 rounded-2xl object-cover shadow-md" />
              <h1 className="text-2xl font-bold tracking-[0.12em] text-gray-900">LOGIN</h1>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-semibold uppercase tracking-wide text-gray-700">
                USERNAME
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
                className="w-full rounded-xl border border-gray-200 bg-gray-50/70 px-4 py-3.5 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#80D927] focus:bg-white focus:ring-4 focus:ring-[#80D927]/15"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold uppercase tracking-wide text-gray-700">
                PASSWORD
              </label>

              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="Masukkan password"
                  className="w-full rounded-xl border border-gray-200 bg-gray-50/70 px-4 py-3.5 pr-12 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#80D927] focus:bg-white focus:ring-4 focus:ring-[#80D927]/15"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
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
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#76c928] py-3.5 font-semibold text-[#17351f] shadow-lg shadow-[#76c928]/20 transition hover:bg-[#68b821] hover:shadow-xl hover:shadow-[#76c928]/25 focus:outline-none focus:ring-4 focus:ring-[#80D927]/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && (
                <LoaderCircle size={18} className="animate-spin" />
              )}
              {submitting ? "Memproses..." : "MASUK"}
            </button>
            </form>

            <p className="mt-8 text-center text-xs text-gray-400">
              Supporting Carton Box Inventory System
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}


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
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f4f7f1] p-4 sm:p-8">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-[#80D927]/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-28 h-[30rem] w-[30rem] rounded-full bg-emerald-900/10 blur-3xl" />

      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-white/80 bg-white shadow-[0_30px_90px_-35px_rgba(25,45,17,0.35)] md:grid-cols-[1.05fr_0.95fr]">
        <section className="relative hidden min-h-[640px] flex-col justify-between overflow-hidden bg-[#17351f] p-12 text-white md:flex">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_15%_15%,rgba(128,217,39,0.28),transparent_35%),linear-gradient(145deg,transparent_25%,rgba(0,0,0,0.3))]" />
          <div className="absolute -bottom-24 -right-28 h-96 w-96 rounded-full border border-white/10" />
          <div className="absolute -bottom-12 -right-16 h-72 w-72 rounded-full border border-white/10" />

          <div className="relative flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#80D927] shadow-lg shadow-black/20">
              <Package size={25} className="text-[#17351f]" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-[0.16em]">SUPPORTING</p>
              <p className="text-[11px] font-semibold tracking-[0.24em] text-[#a9e878]">CARTON BOX</p>
            </div>
          </div>

          <div className="relative max-w-md pb-6">
            <span className="mb-5 inline-flex rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium tracking-wide text-[#c8e9b0]">
              INVENTORY MANAGEMENT SYSTEM
            </span>
            <h2 className="text-4xl font-semibold leading-tight tracking-tight">
              Supporting Packaging Unit
            </h2>
            <p className="mt-5 max-w-sm text-sm leading-6 text-white/65">
              Sistem pencatatan dan pemantauan stok Carton Box Supporting Packaging Unit.
            </p>
          </div>

          <p className="relative text-xs text-white/45">Supporting Carton Box · Inventory System</p>
        </section>

        <section className="flex items-center justify-center px-6 py-10 sm:px-12 md:px-10 lg:px-14">
          <div className="w-full max-w-md">
            <div className="mb-9 flex items-center gap-3 md:hidden">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#80D927]">
                <Package size={24} className="text-[#17351f]" />
              </div>
              <div>
                <p className="text-sm font-bold tracking-wide text-gray-900">SUPPORTING</p>
                <p className="text-[10px] font-semibold tracking-[0.2em] text-[#5FA91C]">CARTON BOX</p>
              </div>
            </div>

            <div className="mb-8">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#5FA91C]">Selamat datang</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">Masuk ke akun Anda</h1>
              <p className="mt-2 text-sm leading-6 text-gray-500">
                Masukkan username dan password untuk mengakses sistem persediaan.
              </p>
            </div>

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
                className="w-full rounded-xl border border-gray-200 bg-gray-50/70 px-4 py-3.5 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#80D927] focus:bg-white focus:ring-4 focus:ring-[#80D927]/15"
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
              {submitting ? "Memproses..." : "Masuk"}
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


import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import { supabase } from "../lib/supabase";
import { logActivity, logFailedLogin, logOpenIfIdle, markActive } from "../lib/activity";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  // Beri tahu splash di index.html bahwa status login sudah diketahui.
  useEffect(() => {
    if (!loading) window.__appReady?.();
  }, [loading]);

  async function loadProfile(currentUser) {
    if (!currentUser) {
      setProfile(null);
      return null;
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", currentUser.id)
      .single();

    if (error) {
      console.error("Gagal mengambil profil:", error.message);
      setProfile(null);
      return null;
    }

    setProfile(data);
    return data;
  }

  useEffect(() => {
    let mounted = true;

    async function initialize() {
      try {
        const { data, error } = await supabase.auth.getSession();

        if (error) throw error;
        if (!mounted) return;

        const currentSession = data?.session ?? null;

        setSession(currentSession);
        setUser(currentSession?.user ?? null);

        if (currentSession?.user) {
          await loadProfile(currentSession.user);
        }
      } catch (error) {
        console.error("Gagal memuat sesi:", error.message);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initialize();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!mounted) return;

      setSession(newSession);
      setUser(newSession?.user ?? null);

      if (!newSession) {
        setProfile(null);
        setLoading(false);
        return;
      }

      setTimeout(() => {
        if (!mounted) return;

        loadProfile(newSession.user).finally(() => {
          if (mounted) setLoading(false);
        });
      }, 0);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  async function login(username, password) {
    const { data, error } = await supabase.functions.invoke(
      "login-username",
      {
        body: {
          username: username.trim().toLowerCase(),
          password,
        },
      }
    );

    if (error) {
      let message = "Gagal menghubungi layanan login.";

      try {
        const responseData = await error.context?.json();
        if (responseData?.error) {
          message = responseData.error;
        }
      } catch {
        // Gunakan pesan umum jika respons tidak dapat dibaca.
      }

      if (error.context?.status === 401) logFailedLogin(username);
      throw new Error(message);
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    if (
      !data?.session?.access_token ||
      !data?.session?.refresh_token
    ) {
      throw new Error("Respons login tidak valid.");
    }

    // Tandai aktif dulu supaya login tidak juga tercatat sebagai "Buka aplikasi".
    markActive();

    const { data: sessionData, error: sessionError } =
      await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });

    if (sessionError) throw sessionError;

    logActivity("login");

    return sessionData;
  }

  async function logout() {
    await logActivity("logout");

    const { error } = await supabase.auth.signOut();

    if (error) throw error;
  }

  // Catat "Buka aplikasi" saat aplikasi dibuka / kembali dipakai setelah 30 menit.
  const activeUserId = user && profile?.is_active ? user.id : null;
  useEffect(() => {
    if (!activeUserId) return undefined;

    logOpenIfIdle();

    function onVisibility() {
      if (document.visibilityState === "visible") logOpenIfIdle();
      else markActive();
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") markActive();
    }, 60 * 1000);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeUserId]);

  const value = {
    session,
    user,
    profile,
    loading,
    login,
    logout,
    isAdmin:
      profile?.role === "super_admin" ||
      profile?.role === "supporting_admin",
    isSuperAdmin: profile?.role === "super_admin",
    isSupervisor: profile?.role === "supervisor",
    isForkliftOperator: profile?.role === "forklift_operator",
    isSupportingOperator: profile?.role === "supporting_operator",
    canManageInventoryMovements:
      profile?.role === "super_admin" ||
      profile?.role === "supporting_admin" ||
      profile?.role === "supporting_operator" ||
      profile?.role === "forklift_operator",
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth harus digunakan di dalam AuthProvider");
  }

  return context;
}

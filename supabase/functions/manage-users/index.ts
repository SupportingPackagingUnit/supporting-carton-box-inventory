
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const allowedRoles = [
  "supporting_admin",
  "supporting_operator",
];

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return response({ error: "Method tidak diizinkan" }, 405);
  }

  try {
    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return response({ error: "Sesi login tidak ditemukan" }, 401);
    }

    const token = authorization.replace("Bearer ", "");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const adminClient = createClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token);

    if (authError || !authData.user) {
      return response({ error: "Sesi login tidak valid" }, 401);
    }

    const currentUserId = authData.user.id;

    const { data: currentProfile, error: profileError } =
      await adminClient
        .from("profiles")
        .select("id, role, is_active")
        .eq("id", currentUserId)
        .single();
    console.log("AUTH USER ID:", currentUserId);
    console.log("PROFILE DATA:", currentProfile);
    console.log("PROFILE ERROR:", profileError);
    console.log("MANAGE_USERS_AUTH_CHECK", {
  currentUserId,
  profileId: currentProfile?.id ?? null,
  role: currentProfile?.role ?? null,
  isActive: currentProfile?.is_active ?? null,
  profileError: profileError?.message ?? null,
});

    if (
      profileError ||
      !currentProfile ||
      currentProfile.role !== "super_admin" ||
      !currentProfile.is_active
    ) {
      return response({
        error: "Hanya superadmin yang boleh mengelola pengguna",
      }, 403);
    }

    const body = await req.json();
    const { action } = body;

    // DAFTAR PENGGUNA
    if (action === "list") {
      const { data, error } = await adminClient
        .from("profiles")
        .select("id, username, full_name, role, is_active, created_at")
        .order("created_at", { ascending: false });

      if (error) throw error;

      return response({ users: data });
    }

    // MEMBUAT PENGGUNA
    if (action === "create") {
      const username = String(body.username || "").trim().toLowerCase();
      const fullName = String(body.full_name || "").trim();
      const password = String(body.password || "");
      const role = String(body.role || "");

      if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
        return response({
          error: "Username harus 3-30 karakter dan hanya boleh menggunakan huruf kecil, angka, titik, garis bawah, atau tanda minus",
        }, 400);
      }

      if (!fullName) {
        return response({ error: "Nama lengkap wajib diisi" }, 400);
      }

      if (password.length < 8) {
        return response({
          error: "Password minimal 8 karakter",
        }, 400);
      }

      if (!allowedRoles.includes(role)) {
        return response({ error: "Role tidak diizinkan" }, 400);
      }

      const { data: existing } = await adminClient
        .from("profiles")
        .select("id")
        .ilike("username", username)
        .maybeSingle();

      if (existing) {
        return response({ error: "Username sudah digunakan" }, 409);
      }

      // Email internal, tidak digunakan untuk menerima email.
      const internalEmail =
        `${username}@accounts.supporting-carton-box.invalid`;

      const { data: created, error: createError } =
        await adminClient.auth.admin.createUser({
          email: internalEmail,
          password,
          email_confirm: true,
          user_metadata: {
            username,
            full_name: fullName,
          },
        });

      if (createError) throw createError;

      if (!created.user) {
        throw new Error("Gagal membuat akun pengguna");
      }

      const { error: updateError } = await adminClient
        .from("profiles")
        .update({
          username,
          full_name: fullName,
          role,
          is_active: true,
        })
        .eq("id", created.user.id);

      if (updateError) {
        await adminClient.auth.admin.deleteUser(created.user.id);
        throw updateError;
      }

      return response({
        message: "Pengguna berhasil dibuat",
        user: {
          id: created.user.id,
          username,
          full_name: fullName,
          role,
          is_active: true,
        },
      });
    }

    // UBAH DATA PENGGUNA
    if (action === "update") {
      const userId = String(body.user_id || "");

      if (!userId || userId === currentUserId) {
        return response({
          error: "Pengguna tidak valid atau tidak boleh mengubah akun sendiri melalui menu ini",
        }, 400);
      }

      const { data: target } = await adminClient
        .from("profiles")
        .select("id, role")
        .eq("id", userId)
        .single();

      if (!target || !allowedRoles.includes(target.role)) {
        return response({
          error: "Pengguna tidak ditemukan atau tidak dapat diubah",
        }, 404);
      }

      const changes: Record<string, unknown> = {};

      if (body.full_name !== undefined) {
        const fullName = String(body.full_name).trim();

        if (!fullName) {
          return response({ error: "Nama lengkap wajib diisi" }, 400);
        }

        changes.full_name = fullName;
      }

      if (body.role !== undefined) {
        if (!allowedRoles.includes(body.role)) {
          return response({ error: "Role tidak diizinkan" }, 400);
        }

        changes.role = body.role;
      }

      if (body.is_active !== undefined) {
        if (typeof body.is_active !== "boolean") {
          return response({ error: "Status akun tidak valid" }, 400);
        }

        changes.is_active = body.is_active;
      }

      if (Object.keys(changes).length === 0) {
        return response({ error: "Tidak ada perubahan data" }, 400);
      }

      const { error } = await adminClient
        .from("profiles")
        .update(changes)
        .eq("id", userId);

      if (error) throw error;

      return response({ message: "Data pengguna berhasil diperbarui" });
    }

    // RESET PASSWORD
    if (action === "reset_password") {
      const userId = String(body.user_id || "");
      const password = String(body.password || "");

      if (!userId || userId === currentUserId) {
        return response({ error: "Pengguna tidak valid" }, 400);
      }

      if (password.length < 8) {
        return response({
          error: "Password minimal 8 karakter",
        }, 400);
      }

      const { data: target } = await adminClient
        .from("profiles")
        .select("id, role")
        .eq("id", userId)
        .single();

      if (!target || !allowedRoles.includes(target.role)) {
        return response({
          error: "Pengguna tidak ditemukan atau tidak dapat diubah",
        }, 404);
      }

      const { error } = await adminClient.auth.admin.updateUserById(
        userId,
        { password },
      );

      if (error) throw error;

      return response({ message: "Password berhasil diperbarui" });
    }

    return response({ error: "Aksi tidak dikenal" }, 400);
  } catch (error) {
    console.error("Manage users error:", error);

    return response({
      error: "Terjadi kesalahan saat mengelola pengguna",
    }, 500);
  }
});

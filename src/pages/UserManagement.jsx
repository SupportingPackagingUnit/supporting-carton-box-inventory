
import { useCallback, useEffect, useState } from "react";
import {
  Users,
  UserPlus,
  RefreshCw,
  Pencil,
  KeyRound,
  Power,
  X,
  LoaderCircle,
  Search,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";

const roleOptions = [
  {
    value: "supporting_admin",
    label: "Supporting Admin",
  },
  {
    value: "supporting_operator",
    label: "Supporting Operator",
  },
  {
    value: "forklift_operator",
    label: "Operator Forklift",
  },
];

const initialForm = {
  username: "",
  full_name: "",
  password: "",
  role: "supporting_operator",
};

async function callManageUsers(body) {
  const { data, error } = await supabase.functions.invoke(
    "manage-users",
    { body }
  );

  if (error) {
    let message = "Gagal menghubungi layanan User Management.";

    try {
      const responseData = await error.context?.json();

      if (responseData?.error) {
        message = responseData.error;
      }
    } catch {
      // Gunakan pesan umum jika respons tidak dapat dibaca.
    }

    throw new Error(message);
  }

  if (data?.error) {
    throw new Error(data.error);
  }

  return data;
}

function getRoleLabel(role) {
  const found = roleOptions.find((item) => item.value === role);

  if (found) return found.label;

  return role?.replaceAll("_", " ") || "-";
}

function getRoleStyle(role) {
  if (role === "super_admin") {
    return "bg-purple-100 text-purple-700";
  }

  if (role === "supporting_admin") {
    return "bg-blue-100 text-blue-700";
  }

  if (role === "forklift_operator") {
    return "bg-amber-100 text-amber-800";
  }

  return "bg-gray-100 text-gray-700";
}

export default function UserManagement() {
  const { user, isSuperAdmin } = useAuth();

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(initialForm);

  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: "",
    role: "supporting_operator",
  });

  const [passwordUser, setPasswordUser] = useState(null);
  const [newPassword, setNewPassword] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const data = await callManageUsers({
        action: "list",
      });

      setUsers(data.users || []);
    } catch (err) {
      setError(err.message || "Gagal mengambil daftar pengguna.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  function clearMessages() {
    setError("");
    setSuccess("");
  }

  async function handleCreate(event) {
    event.preventDefault();
    clearMessages();

    if (createForm.password.length < 8) {
      setError("Password minimal 8 karakter.");
      return;
    }

    setProcessing(true);

    try {
      const data = await callManageUsers({
        action: "create",
        username: createForm.username.trim().toLowerCase(),
        full_name: createForm.full_name.trim(),
        password: createForm.password,
        role: createForm.role,
      });

      setSuccess(data.message || "Pengguna berhasil dibuat.");
      setCreateForm(initialForm);
      setShowCreate(false);

      await loadUsers();
    } catch (err) {
      setError(err.message || "Gagal membuat pengguna.");
    } finally {
      setProcessing(false);
    }
  }

  function openEdit(userData) {
    clearMessages();

    setEditingUser(userData);
    setEditForm({
      full_name: userData.full_name || "",
      role: userData.role,
    });
  }

  async function handleUpdate(event) {
    event.preventDefault();
    clearMessages();

    if (!editingUser) return;

    setProcessing(true);

    try {
      const data = await callManageUsers({
        action: "update",
        user_id: editingUser.id,
        full_name: editForm.full_name.trim(),
        role: editForm.role,
      });

      setSuccess(data.message || "Data pengguna berhasil diperbarui.");
      setEditingUser(null);

      await loadUsers();
    } catch (err) {
      setError(err.message || "Gagal memperbarui pengguna.");
    } finally {
      setProcessing(false);
    }
  }

  async function handleToggleStatus(userData) {
    clearMessages();

    const nextStatus = !userData.is_active;

    const confirmation = window.confirm(
      nextStatus
        ? `Aktifkan kembali akun ${userData.username}?`
        : `Nonaktifkan akun ${userData.username}?`
    );

    if (!confirmation) return;

    setProcessing(true);

    try {
      const data = await callManageUsers({
        action: "update",
        user_id: userData.id,
        is_active: nextStatus,
      });

      setSuccess(
        data.message ||
          (nextStatus
            ? "Akun berhasil diaktifkan."
            : "Akun berhasil dinonaktifkan.")
      );

      await loadUsers();
    } catch (err) {
      setError(err.message || "Gagal mengubah status akun.");
    } finally {
      setProcessing(false);
    }
  }

  function openPasswordReset(userData) {
    clearMessages();

    setPasswordUser(userData);
    setNewPassword("");
  }

  async function handlePasswordReset(event) {
    event.preventDefault();
    clearMessages();

    if (!passwordUser) return;

    if (newPassword.length < 8) {
      setError("Password minimal 8 karakter.");
      return;
    }

    setProcessing(true);

    try {
      const data = await callManageUsers({
        action: "reset_password",
        user_id: passwordUser.id,
        password: newPassword,
      });

      setSuccess(data.message || "Password berhasil diperbarui.");
      setPasswordUser(null);
      setNewPassword("");
    } catch (err) {
      setError(err.message || "Gagal mengubah password.");
    } finally {
      setProcessing(false);
    }
  }

  const filteredUsers = users.filter((item) => {
    const keyword = search.trim().toLowerCase();

    if (!keyword) return true;

    return (
      item.username?.toLowerCase().includes(keyword) ||
      item.full_name?.toLowerCase().includes(keyword) ||
      item.role?.toLowerCase().includes(keyword)
    );
  });

  const activeCount = users.filter((item) => item.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            User Management
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Kelola akun Supporting Admin dan Supporting Operator.
          </p>
        </div>

        <button
          onClick={() => {
            clearMessages();
            setCreateForm(initialForm);
            setShowCreate(true);
            setEditingUser(null);
            setPasswordUser(null);
          }}
          className="flex items-center justify-center gap-2 rounded-lg bg-[#80D927] px-4 py-3 text-sm font-semibold text-[#17220C] hover:bg-[#70C51D]"
        >
          <UserPlus size={18} />
          Tambah Pengguna
        </button>
      </div>

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Tutup pesan">
            <X size={18} />
          </button>
        </div>
      )}

      {success && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          <span>{success}</span>
          <button onClick={() => setSuccess("")} aria-label="Tutup pesan">
            <X size={18} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-50 p-3 text-blue-600">
              <Users size={22} />
            </div>
            <div>
              <p className="text-sm text-gray-500">Total Pengguna</p>
              <p className="text-2xl font-bold text-gray-900">
                {users.length}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-green-50 p-3 text-green-600">
              <Power size={22} />
            </div>
            <div>
              <p className="text-sm text-gray-500">Akun Aktif</p>
              <p className="text-2xl font-bold text-gray-900">
                {activeCount}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-gray-100 p-3 text-gray-600">
              <Users size={22} />
            </div>
            <div>
              <p className="text-sm text-gray-500">Akun Nonaktif</p>
              <p className="text-2xl font-bold text-gray-900">
                {users.length - activeCount}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center">
          <h2 className="font-semibold text-gray-900">
            Daftar Pengguna
          </h2>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari username atau nama..."
                className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-[#80D927] sm:w-64"
              />
            </div>

            <button
              onClick={loadUsers}
              disabled={loading}
              className="flex items-center justify-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              <RefreshCw
                size={16}
                className={loading ? "animate-spin" : ""}
              />
              Refresh
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-gray-500">
            <LoaderCircle size={20} className="animate-spin" />
            Memuat daftar pengguna...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-500">
            {users.length === 0
              ? "Belum ada data pengguna."
              : "Pengguna tidak ditemukan."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-5 py-4">Pengguna</th>
                  <th className="px-5 py-4">Role</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4">Tanggal Dibuat</th>
          {isSuperAdmin && <th className="px-5 py-4 text-right">Aksi</th>}
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredUsers.map((item) => {
                  const isCurrentUser = item.id === user?.id;
                  const isProtectedRole = item.role === "super_admin";

                  return (
                    <tr key={item.id} className="hover:bg-gray-50">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-gray-900">
                          {item.full_name || "-"}
                        </p>
                        <p className="mt-1 text-xs text-gray-500">
                          @{item.username}
                          {isCurrentUser ? " (Anda)" : ""}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getRoleStyle(item.role)}`}
                        >
                          {getRoleLabel(item.role)}
                        </span>
                      </td>

                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                            item.is_active
                              ? "bg-green-100 text-green-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {item.is_active ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-gray-500">
                        {item.created_at
                          ? new Date(item.created_at).toLocaleDateString(
                              "id-ID",
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              }
                            )
                          : "-"}
                      </td>

                      {isSuperAdmin && <td className="px-5 py-4">
                        {isProtectedRole || isCurrentUser ? (
                          <p className="text-right text-xs text-gray-400">
                            Dilindungi
                          </p>
                        ) : (
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => openEdit(item)}
                              disabled={processing}
                              title="Edit pengguna"
                              className="rounded-lg border border-gray-200 p-2 text-blue-600 hover:bg-blue-50 disabled:opacity-50"
                            >
                              <Pencil size={16} />
                            </button>

                            <button
                              onClick={() => openPasswordReset(item)}
                              disabled={processing}
                              title="Reset password"
                              className="rounded-lg border border-gray-200 p-2 text-amber-600 hover:bg-amber-50 disabled:opacity-50"
                            >
                              <KeyRound size={16} />
                            </button>

                            <button
                              onClick={() => handleToggleStatus(item)}
                              disabled={processing}
                              title={
                                item.is_active
                                  ? "Nonaktifkan akun"
                                  : "Aktifkan akun"
                              }
                              className={`rounded-lg border border-gray-200 p-2 disabled:opacity-50 ${
                                item.is_active
                                  ? "text-red-600 hover:bg-red-50"
                                  : "text-green-600 hover:bg-green-50"
                              }`}
                            >
                              <Power size={16} />
                            </button>
                          </div>
                        )}
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/40 p-4">
          <div className="my-auto w-full max-w-lg rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 p-5">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  Tambah Pengguna
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  Buat akun baru untuk tim Supporting.
                </p>
              </div>

              <button
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">
                  Username
                </label>
                <input
                  value={createForm.username}
                  onChange={(event) =>
                    setCreateForm({
                      ...createForm,
                      username: event.target.value,
                    })
                  }
                  required
                  minLength={3}
                  maxLength={30}
                  autoComplete="off"
                  placeholder="Contoh: operator01"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 outline-none focus:border-[#80D927]"
                />
                <p className="mt-1 text-xs text-gray-400">
                  3-30 karakter: huruf kecil, angka, titik, garis bawah, atau minus.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">
                  Nama Lengkap
                </label>
                <input
                  value={createForm.full_name}
                  onChange={(event) =>
                    setCreateForm({
                      ...createForm,
                      full_name: event.target.value,
                    })
                  }
                  required
                  placeholder="Nama lengkap pengguna"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 outline-none focus:border-[#80D927]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">
                  Role
                </label>
                <select
                  value={createForm.role}
                  onChange={(event) =>
                    setCreateForm({
                      ...createForm,
                      role: event.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 outline-none focus:border-[#80D927]"
                >
                  {roleOptions.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">
                  Password
                </label>
                <input
                  type="password"
                  value={createForm.password}
                  onChange={(event) =>
                    setCreateForm({
                      ...createForm,
                      password: event.target.value,
                    })
                  }
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Minimal 8 karakter"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 outline-none focus:border-[#80D927]"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  disabled={processing}
                  className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={processing}
                  className="flex items-center gap-2 rounded-lg bg-[#80D927] px-4 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C51D] disabled:opacity-50"
                >
                  {processing && (
                    <LoaderCircle size={16} className="animate-spin" />
                  )}
                  Simpan Pengguna
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingUser && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/40 p-4">
          <div className="my-auto w-full max-w-lg rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 p-5">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  Edit Pengguna
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  @{editingUser.username}
                </p>
              </div>

              <button
                onClick={() => setEditingUser(null)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleUpdate} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">
                  Nama Lengkap
                </label>
                <input
                  value={editForm.full_name}
                  onChange={(event) =>
                    setEditForm({
                      ...editForm,
                      full_name: event.target.value,
                    })
                  }
                  required
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 outline-none focus:border-[#80D927]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">
                  Role
                </label>
                <select
                  value={editForm.role}
                  onChange={(event) =>
                    setEditForm({
                      ...editForm,
                      role: event.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 outline-none focus:border-[#80D927]"
                >
                  {roleOptions.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  disabled={processing}
                  className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={processing}
                  className="flex items-center gap-2 rounded-lg bg-[#80D927] px-4 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C51D] disabled:opacity-50"
                >
                  {processing && (
                    <LoaderCircle size={16} className="animate-spin" />
                  )}
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {passwordUser && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/40 p-4">
          <div className="my-auto w-full max-w-lg rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 p-5">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  Reset Password
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  Pengguna: @{passwordUser.username}
                </p>
              </div>

              <button
                onClick={() => setPasswordUser(null)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handlePasswordReset} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">
                  Password Baru
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Minimal 8 karakter"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 outline-none focus:border-[#80D927]"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={() => setPasswordUser(null)}
                  disabled={processing}
                  className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={processing}
                  className="flex items-center gap-2 rounded-lg bg-[#80D927] px-4 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C51D] disabled:opacity-50"
                >
                  {processing && (
                    <LoaderCircle size={16} className="animate-spin" />
                  )}
                  Simpan Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

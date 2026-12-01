
import { useEffect, useState } from "react";
import {
  MapPin,
  Plus,
  RefreshCw,
  Pencil,
  Power,
  X,
  Save,
  Search,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { sortLocations } from "../lib/locations";

export default function MasterLocations() {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [form, setForm] = useState({
    code: "",
    description: "",
  });

  async function loadLocations() {
    setLoading(true);
    setErrorMessage("");

    const { data, error } = await supabase
      .from("locations")
      .select("*")
      .order("code", { ascending: true });

    if (error) {
      setErrorMessage(error.message);
      setLocations([]);
    } else {
      setLocations(sortLocations(data || []));
    }

    setLoading(false);
  }

  useEffect(() => {
    loadLocations();
  }, []);

  function openAddForm() {
    setEditingId(null);
    setForm({ code: "", description: "" });
    setErrorMessage("");
    setShowForm(true);
  }

  function openEditForm(location) {
    setEditingId(location.id);
    setForm({
      code: location.code,
      description: location.description || "",
    });
    setErrorMessage("");
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setForm({ code: "", description: "" });
    setErrorMessage("");
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const code = form.code.trim().toUpperCase();
    const description = form.description.trim();

    if (!code) {
      setErrorMessage("Kode lokasi wajib diisi.");
      return;
    }

    setSaving(true);
    setErrorMessage("");
    setSuccessMessage("");

    const payload = {
      code,
      description: description || null,
    };

    let result;

    if (editingId) {
      result = await supabase
        .from("locations")
        .update(payload)
        .eq("id", editingId);
    } else {
      result = await supabase
        .from("locations")
        .insert(payload);
    }

    if (result.error) {
      setErrorMessage(
        result.error.code === "23505"
          ? "Kode lokasi tersebut sudah terdaftar."
          : result.error.message
      );
      setSaving(false);
      return;
    }

    closeForm();
    setSuccessMessage(
      editingId
        ? "Lokasi berhasil diperbarui."
        : "Lokasi berhasil ditambahkan."
    );

    await loadLocations();
    setSaving(false);
  }

  async function toggleStatus(location) {
    const nextStatus = !location.is_active;

    const confirmed = window.confirm(
      `${nextStatus ? "Aktifkan" : "Nonaktifkan"} lokasi ${location.code}?`
    );

    if (!confirmed) return;

    setErrorMessage("");
    setSuccessMessage("");

    const { error } = await supabase
      .from("locations")
      .update({ is_active: nextStatus })
      .eq("id", location.id);

    if (error) {
      setErrorMessage(error.message);
      return;
    }

    setSuccessMessage(
      `Lokasi ${location.code} berhasil ${
        nextStatus ? "diaktifkan" : "dinonaktifkan"
      }.`
    );

    await loadLocations();
  }

  const filteredLocations = sortLocations(locations).filter((location) => {
    const keyword = search.toLowerCase();

    return (
      location.code.toLowerCase().includes(keyword) ||
      (location.description || "").toLowerCase().includes(keyword)
    );
  });

  const activeCount = locations.filter((item) => item.is_active).length;
  const inactiveCount = locations.length - activeCount;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <MapPin className="text-[#5FA91C]" size={25} />
            <h1 className="text-2xl font-bold text-gray-900">
              Master Lokasi
            </h1>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Pengaturan lokasi penyimpanan Carton Box.
          </p>
        </div>

        <button
          onClick={openAddForm}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#80D927] text-[#17220C] font-semibold text-sm hover:bg-[#70c51d]"
        >
          <Plus size={18} />
          Tambah Lokasi
        </button>
      </div>

      {successMessage && (
        <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-green-700 text-sm">
          {successMessage}
        </div>
      )}

      {errorMessage && !showForm && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <p className="text-sm text-gray-500">Total Lokasi</p>
          <p className="text-3xl font-bold mt-2">{locations.length}</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <p className="text-sm text-gray-500">Lokasi Aktif</p>
          <p className="text-3xl font-bold text-green-600 mt-2">
            {activeCount}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <p className="text-sm text-gray-500">Lokasi Nonaktif</p>
          <p className="text-3xl font-bold text-gray-400 mt-2">
            {inactiveCount}
          </p>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-gray-200 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
          <h2 className="font-semibold text-gray-800">
            Daftar Lokasi Penyimpanan
          </h2>

          <div className="flex gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari kode lokasi..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#80D927]"
              />
            </div>

            <button
              onClick={loadLocations}
              className="p-2 border border-gray-300 rounded-lg hover:bg-gray-50"
              title="Refresh"
            >
              <RefreshCw size={18} />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-gray-500">
            Memuat data lokasi...
          </div>
        ) : filteredLocations.length === 0 ? (
          <div className="p-12 text-center">
            <MapPin className="mx-auto text-gray-300" size={40} />
            <p className="font-medium text-gray-700 mt-3">
              {search
                ? "Lokasi tidak ditemukan."
                : "Belum ada lokasi terdaftar."}
            </p>
            <p className="text-sm text-gray-500 mt-1">
              Tambahkan lokasi penyimpanan untuk memulai Stock Take.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">No.</th>
                  <th className="text-left px-5 py-3 font-medium">
                    Kode Lokasi
                  </th>
                  <th className="text-left px-5 py-3 font-medium">
                    Deskripsi
                  </th>
                  <th className="text-center px-5 py-3 font-medium">
                    Status
                  </th>
                  <th className="text-right px-5 py-3 font-medium">
                    Aksi
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredLocations.map((location, index) => (
                  <tr key={location.id} className="hover:bg-gray-50">
                    <td className="px-5 py-4 text-gray-500">
                      {index + 1}
                    </td>

                    <td className="px-5 py-4 font-bold text-gray-900">
                      {location.code}
                    </td>

                    <td className="px-5 py-4 text-gray-600">
                      {location.description || "-"}
                    </td>

                    <td className="px-5 py-4 text-center">
                      <span
                        className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
                          location.is_active
                            ? "bg-green-100 text-green-700"
                            : "bg-gray-100 text-gray-500"
                        }`}
                      >
                        {location.is_active ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => openEditForm(location)}
                          className="p-2 rounded-lg text-blue-600 hover:bg-blue-50"
                          title="Edit lokasi"
                        >
                          <Pencil size={17} />
                        </button>

                        <button
                          onClick={() => toggleStatus(location)}
                          className={`p-2 rounded-lg ${
                            location.is_active
                              ? "text-red-600 hover:bg-red-50"
                              : "text-green-600 hover:bg-green-50"
                          }`}
                          title={
                            location.is_active
                              ? "Nonaktifkan lokasi"
                              : "Aktifkan lokasi"
                          }
                        >
                          <Power size={17} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <div className="fixed inset-0 z-[100] bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-md shadow-xl">
            <div className="flex items-center justify-between p-5 border-b border-gray-200">
              <h2 className="font-bold text-lg">
                {editingId ? "Edit Lokasi" : "Tambah Lokasi"}
              </h2>

              <button
                onClick={closeForm}
                className="text-gray-400 hover:text-gray-700"
              >
                <X size={21} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Kode Lokasi
                </label>
                <input
                  autoFocus
                  required
                  value={form.code}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      code: event.target.value.toUpperCase(),
                    })
                  }
                  placeholder="Contoh: J1"
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#80D927]"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Deskripsi Lokasi
                </label>
                <input
                  value={form.description}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      description: event.target.value,
                    })
                  }
                  placeholder="Contoh: Area Rak J - Tingkat 1"
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#80D927]"
                />
              </div>

              {errorMessage && (
                <div className="p-3 rounded-lg bg-red-50 text-red-700 text-sm">
                  {errorMessage}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={saving}
                  className="flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#80D927] text-[#17220C] font-semibold hover:bg-[#70c51d] disabled:opacity-60"
                >
                  <Save size={17} />
                  {saving ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

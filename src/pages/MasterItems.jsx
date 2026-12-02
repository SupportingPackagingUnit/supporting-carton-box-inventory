import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Plus,
  RefreshCw,
  Ruler,
  Search,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { matchesSearch } from "../lib/search";
import NumericInput from "../components/NumericInput";

const initialForm = {
  brand: "",
  size: "",
  width_mm: "",
  height_mm: "",
  gsm: "",
  ream_per_box: "",
  sheets_per_ream: "500",
  no_material: "",
  no_sc: "",
};

const numberFormat = new Intl.NumberFormat("id-ID");
const normalize = (value) => String(value || "").trim().toLocaleLowerCase("id-ID");
const formatNumber = (value) => numberFormat.format(Number(value) || 0);

export default function MasterItems() {
  const [brands, setBrands] = useState([]);
  const [sizes, setSizes] = useState([]);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    const [brandResult, sizeResult, itemResult] = await Promise.all([
      supabase.from("brands").select("id, name, is_active").order("name"),
      supabase.from("sizes").select("id, name, width_mm, height_mm, area_mm2, is_active").order("name"),
      supabase.from("item_catalog").select("id, brand, size, size_code, gsm, ream_per_box, sheets_per_ream, no_material, no_sc, is_active").order("brand").order("size"),
    ]);

    const failed = [brandResult, sizeResult, itemResult].find((result) => result.error);
    if (failed) {
      setError(failed.error.message || "Gagal memuat data master item.");
    } else {
      setBrands(brandResult.data || []);
      setSizes(sizeResult.data || []);
      setItems(itemResult.data || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredItems = useMemo(() => {
    if (!search.trim()) return items;
    return items.filter((item) => matchesSearch([item.brand, item.size, item.size_code, item.no_material, item.no_sc, item.gsm, item.ream_per_box], search));
  }, [items, search]);

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setError("");
    setSuccess("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSuccess("");

    const brandName = form.brand.trim();
    const sizeName = form.size.trim();
    const width = Number(form.width_mm);
    const height = Number(form.height_mm);
    const gsm = Number(form.gsm);
    const ream = Number(form.ream_per_box);
    const sheets = Number(form.sheets_per_ream);

    if (!brandName || !sizeName) {
      setError("Brand dan nama size wajib diisi.");
      return;
    }
    if (![width, height, gsm, ream, sheets].every(Number.isFinite) || [width, height, gsm, ream, sheets].some((value) => value <= 0)) {
      setError("Dimensi, GSM, Ream/Box, dan Sheets/Ream harus berupa angka lebih dari nol.");
      return;
    }

    setSaving(true);
    try {
      let brand = brands.find((row) => normalize(row.name) === normalize(brandName));
      if (!brand) {
        const { data, error: insertBrandError } = await supabase
          .from("brands")
          .insert({ name: brandName })
          .select("id, name, is_active")
          .single();
        if (insertBrandError) throw insertBrandError;
        brand = data;
      }

      let size = sizes.find((row) => normalize(row.name) === normalize(sizeName));
      if (size) {
        const savedWidth = Number(size.width_mm) || null;
        const savedHeight = Number(size.height_mm) || null;
        if ((savedWidth && savedWidth !== width) || (savedHeight && savedHeight !== height)) {
          throw new Error(`Size ${size.name} sudah memiliki dimensi ${size.width_mm ?? "-"} × ${size.height_mm ?? "-"} mm. Gunakan nama size berbeda atau samakan dimensinya.`);
        }
        if (!savedWidth || !savedHeight) {
          const { data, error: updateSizeError } = await supabase
            .from("sizes")
            .update({ width_mm: width, height_mm: height, area_mm2: width * height })
            .eq("id", size.id)
            .select("id, name, width_mm, height_mm, area_mm2, is_active")
            .single();
          if (updateSizeError) throw updateSizeError;
          size = data;
        }
      } else {
        const { data, error: insertSizeError } = await supabase
          .from("sizes")
          .insert({ name: sizeName, width_mm: width, height_mm: height, area_mm2: width * height })
          .select("id, name, width_mm, height_mm, area_mm2, is_active")
          .single();
        if (insertSizeError) throw insertSizeError;
        size = data;
      }

      let duplicateQuery = supabase
        .from("items")
        .select("id")
        .eq("brand_id", brand.id)
        .eq("size_id", size.id)
        .eq("gsm", gsm)
        .eq("ream_per_box", ream);
      duplicateQuery = form.no_material.trim()
        ? duplicateQuery.eq("no_material", form.no_material.trim())
        : duplicateQuery.is("no_material", null);
      const { data: duplicate, error: duplicateError } = await duplicateQuery.maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) throw new Error("Kombinasi Brand, Size, GSM, Ream/Box, dan No. Material tersebut sudah terdaftar.");

      const { error: insertItemError } = await supabase.from("items").insert({
        brand_id: brand.id,
        size_id: size.id,
        gsm,
        ream_per_box: ream,
        sheets_per_ream: sheets,
        no_material: form.no_material.trim() || null,
        no_sc: form.no_sc.trim() || null,
      });
      if (insertItemError) throw insertItemError;

      setForm(initialForm);
      setSuccess(`Item ${brand.name} – ${size.name} berhasil ditambahkan.`);
      await loadData();
    } catch (saveError) {
      setError(saveError.code === "23505"
        ? "Brand, size, atau item dengan nilai tersebut sudah terdaftar. Periksa kembali data master."
        : saveError.message || "Gagal menyimpan item baru.");
    } finally {
      setSaving(false);
    }
  }

  const activeItems = items.filter((item) => item.is_active).length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-green-50 p-2.5 text-[#426f21]"><Box size={25} /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Master Brand &amp; Size</h1>
            <p className="mt-1 text-sm text-gray-500">Tambah brand dan varian item beserta spesifikasi material dan ukuran.</p>
          </div>
        </div>
        <button type="button" onClick={loadData} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Perbarui data
        </button>
      </header>

      {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={18} className="mt-0.5 shrink-0" />{error}<button type="button" onClick={() => setError("")} className="ml-auto" aria-label="Tutup"><X size={16} /></button></div>}
      {success && <div role="status" className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"><CheckCircle2 size={18} className="mt-0.5 shrink-0" />{success}</div>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-sm text-gray-500">Jumlah Brand</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(brands.length)}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-sm text-gray-500">Jumlah Size</p><p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(sizes.length)}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-sm text-gray-500">Item Aktif</p><p className="mt-1 text-2xl font-bold text-green-700">{formatNumber(activeItems)}</p></div>
      </div>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="font-semibold text-gray-900">Tambah Brand / Varian Baru</h2>
          <p className="mt-1 text-xs text-gray-500">Brand dan size yang sudah ada akan digunakan kembali; spesifikasi size harus sesuai ukuran yang tersimpan.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-xs font-semibold text-gray-600">Brand *
              <input value={form.brand} onChange={(event) => updateForm("brand", event.target.value)} list="master-brand-options" required maxLength={100} placeholder="Nama brand" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
              <datalist id="master-brand-options">{brands.filter((brand) => brand.is_active).map((brand) => <option key={brand.id} value={brand.name} />)}</datalist>
            </label>
            <label className="text-xs font-semibold text-gray-600">Nama Size / Varian *
              <input value={form.size} onChange={(event) => updateForm("size", event.target.value)} list="master-size-options" required maxLength={100} placeholder="Contoh: 500 × 700" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
              <datalist id="master-size-options">{sizes.filter((size) => size.is_active).map((size) => <option key={size.id} value={size.name} />)}</datalist>
            </label>
            <label className="text-xs font-semibold text-gray-600">GSM *
              <NumericInput min="0.01" step="any" allowDecimal value={form.gsm} onChange={(event) => updateForm("gsm", event.target.value)} required placeholder="Contoh: 250" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
            </label>
            <label className="text-xs font-semibold text-gray-600">Ream / Box *
              <NumericInput min="0.01" step="any" allowDecimal value={form.ream_per_box} onChange={(event) => updateForm("ream_per_box", event.target.value)} required placeholder="Contoh: 5" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
            </label>
            <label className="text-xs font-semibold text-gray-600">Sheets / Ream *
              <NumericInput min="1" step="1" value={form.sheets_per_ream} onChange={(event) => updateForm("sheets_per_ream", event.target.value)} required className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
            </label>
            <div className="flex items-end rounded-lg bg-blue-50 px-3 py-2.5 text-xs text-blue-800"><Ruler size={16} className="mr-2 shrink-0" />Masukkan panjang dan lebar size dalam milimeter (mm).</div>
            <label className="text-xs font-semibold text-gray-600">Panjang (mm) *
              <NumericInput min="0.01" step="any" allowDecimal value={form.width_mm} onChange={(event) => updateForm("width_mm", event.target.value)} required placeholder="Panjang dalam mm" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
            </label>
            <label className="text-xs font-semibold text-gray-600">Lebar (mm) *
              <NumericInput min="0.01" step="any" allowDecimal value={form.height_mm} onChange={(event) => updateForm("height_mm", event.target.value)} required placeholder="Lebar dalam mm" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
            </label>
            <label className="text-xs font-semibold text-gray-600">No. Material
              <input value={form.no_material} onChange={(event) => updateForm("no_material", event.target.value)} maxLength={100} placeholder="Opsional" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
            </label>
            <label className="text-xs font-semibold text-gray-600 sm:col-span-2 lg:col-span-1">No. SC
              <input value={form.no_sc} onChange={(event) => updateForm("no_sc", event.target.value)} maxLength={100} placeholder="Opsional" className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#80D927]" />
            </label>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => { setForm(initialForm); setError(""); setSuccess(""); }} disabled={saving} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Reset form</button>
            <button type="submit" disabled={saving || loading} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#80D927] px-5 py-2.5 text-sm font-semibold text-[#17220C] hover:bg-[#70C21F] disabled:cursor-not-allowed disabled:opacity-50"><Plus size={17} />{saving ? "Menyimpan..." : "Simpan Item"}</button>
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div><h2 className="font-semibold text-gray-900">Daftar Brand &amp; Size</h2><p className="mt-1 text-xs text-gray-500">Informasi master yang tersedia untuk Stock In dan Stock Out.</p></div>
          <div className="relative w-full sm:max-w-sm"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari brand, size, GSM, material..." className="w-full rounded-lg border border-gray-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#80D927]" /></div>
        </div>
        {loading ? <div className="p-10 text-center text-sm text-gray-500">Memuat master item...</div> : filteredItems.length === 0 ? <div className="p-10 text-center text-sm text-gray-500">Item belum tersedia atau tidak ditemukan.</div> : <div className="max-h-[70vh] overflow-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase text-gray-500"><tr><th className="px-4 py-3">Brand</th><th className="px-4 py-3">Size</th><th className="px-4 py-3 text-right">GSM</th><th className="px-4 py-3 text-right">Ream / Box</th><th className="px-4 py-3 text-right">Sheets / Ream</th><th className="px-4 py-3">No. Material</th><th className="px-4 py-3">No. SC</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{filteredItems.map((item) => {
              const size = sizes.find((row) => row.name === item.size);
              return <tr key={item.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-semibold text-gray-800">{item.brand}</td>
                <td className="px-4 py-3"><p className="font-medium text-gray-800">{item.size}</p><p className="text-xs text-gray-500">{size?.width_mm ?? "-"} × {size?.height_mm ?? "-"} mm</p></td>
                <td className="px-4 py-3 text-right tabular-nums">{formatNumber(item.gsm)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatNumber(item.ream_per_box)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatNumber(item.sheets_per_ream)}</td>
                <td className="px-4 py-3">{item.no_material || "-"}</td><td className="px-4 py-3">{item.no_sc || "-"}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
        {!loading && <div className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500">Menampilkan {formatNumber(filteredItems.length)} dari {formatNumber(items.length)} item.</div>}
      </section>
    </div>
  );
}

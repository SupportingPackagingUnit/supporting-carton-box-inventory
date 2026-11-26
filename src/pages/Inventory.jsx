
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Boxes,
  PackageCheck,
  Layers3,
  Scale,
  Search,
  RefreshCw,
  AlertCircle,
  Weight,
  Filter,
  X,
  MapPin,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { supabase } from "../lib/supabase";

const numberFormat = new Intl.NumberFormat("id-ID");

const weightFormat = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

function formatNumber(value) {
  return numberFormat.format(Number(value) || 0);
}

function formatWeight(value) {
  return weightFormat.format(Number(value) || 0);
}

export default function Inventory() {
  const [items, setItems] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [sizeFilter, setSizeFilter] = useState("");
  const [expandedItems, setExpandedItems] = useState([]);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      // 1. Ambil lokasi yang sudah diverifikasi Opening Stock Take.
      const { data: openedLocations, error: locationError } =
        await supabase
          .from("location_opening_balances")
          .select("location_id");

      if (locationError) throw locationError;

      const locationIds = [
        ...new Set(
          (openedLocations || []).map((row) => row.location_id)
        ),
      ];

      // 2. Ambil master lokasi resmi.
      let locationMaster = [];

      if (locationIds.length > 0) {
        const { data, error: masterLocationError } =
          await supabase
            .from("locations")
            .select("id, code, description")
            .in("id", locationIds)
            .order("code", { ascending: true });

        if (masterLocationError) throw masterLocationError;

        locationMaster = data || [];
      }

      setLocations(locationMaster);

      // 3. Ambil master item aktif.
      const { data: catalog, error: catalogError } =
        await supabase
          .from("item_catalog")
          .select("*")
          .eq("is_active", true)
          .order("brand", { ascending: true });

      if (catalogError) throw catalogError;

      // 4. Ambil luas ukuran.
      const { data: sizes, error: sizesError } =
        await supabase
          .from("sizes")
          .select("name, width_mm, height_mm, area_mm2");

      if (sizesError) throw sizesError;

      const sizeMap = new Map(
        (sizes || []).map((size) => [
          size.name,
          Number(size.area_mm2) || null,
        ])
      );

      // 5. Ambil saldo per lokasi.
      let balances = [];

      if (locationIds.length > 0) {
        const { data, error: balanceError } =
          await supabase
            .from("inventory_balances")
            .select("item_id, bottom_good, top_good, location_id")
            .in("location_id", locationIds);

        if (balanceError) throw balanceError;

        balances = data || [];
      }

      // 6. Kelompokkan saldo berdasarkan item dan lokasi.
      const balanceMap = new Map();

      for (const row of balances) {
        const key = `${row.item_id}-${row.location_id}`;

        const current = balanceMap.get(key) || {
          bottom: 0,
          top: 0,
        };

        current.bottom += Number(row.bottom_good) || 0;
        current.top += Number(row.top_good) || 0;

        balanceMap.set(key, current);
      }

      // 7. Gabungkan master item, lokasi, saldo, dan Weight.
      const result = (catalog || []).map((item) => {
        const area = sizeMap.get(item.size) ?? null;
        const gsm = Number(item.gsm);
        const ream = Number(item.ream_per_box);
        const sheets = Number(item.sheets_per_ream);

        const validWeight =
          area !== null &&
          Number.isFinite(gsm) &&
          gsm > 0 &&
          Number.isFinite(ream) &&
          ream > 0 &&
          Number.isFinite(sheets) &&
          sheets > 0;

        const weightPerBox = validWeight
          ? (area * gsm * sheets * ream) / 1_000_000_000_000
          : null;

        const itemLocations = locationMaster.map((location) => {
          const key = `${item.id}-${location.id}`;
          const balance = balanceMap.get(key) || {
            bottom: 0,
            top: 0,
          };

          const bottomWeight =
            weightPerBox === null
              ? null
              : weightPerBox * balance.bottom;

          const topWeight =
            weightPerBox === null
              ? null
              : weightPerBox * balance.top;

          return {
            ...location,
            bottom: balance.bottom,
            top: balance.top,
            completeSets: Math.min(
              balance.bottom,
              balance.top
            ),
            bottomWeight,
            topWeight,
            totalWeight:
              bottomWeight === null || topWeight === null
                ? null
                : bottomWeight + topWeight,
          };
        });

        const bottom = itemLocations.reduce(
          (total, location) => total + location.bottom,
          0
        );

        const top = itemLocations.reduce(
          (total, location) => total + location.top,
          0
        );

        const bottomWeight =
          weightPerBox === null
            ? null
            : weightPerBox * bottom;

        const topWeight =
          weightPerBox === null
            ? null
            : weightPerBox * top;

        return {
          ...item,
          area,
          weightPerBox,
          bottom,
          top,
          completeSets: Math.min(bottom, top),
          bottomWeight,
          topWeight,
          totalWeight:
            bottomWeight === null || topWeight === null
              ? null
              : bottomWeight + topWeight,
          locations: itemLocations,
        };
      });

      setItems(result);
      setExpandedItems([]);
    } catch (err) {
      console.error("Gagal mengambil inventory:", err);
      setError(err.message || "Gagal memuat data persediaan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  // Pilihan filter.
  const brands = useMemo(
    () =>
      [...new Set(items.map((item) => item.brand).filter(Boolean))].sort(),
    [items]
  );

  const sizes = useMemo(
    () =>
      [...new Set(items.map((item) => item.size).filter(Boolean))].sort(),
    [items]
  );

  // Filter item.
  const filteredItems = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return items.filter((item) => {
      const matchesSearch =
        !keyword ||
        [
          item.brand,
          item.size,
          item.gsm,
          item.ream_per_box,
          item.no_material,
          item.no_sc,
          item.size_code,
        ]
          .filter(Boolean)
          .some((value) =>
            String(value).toLowerCase().includes(keyword)
          );

      const matchesBrand =
        !brandFilter || item.brand === brandFilter;

      const matchesSize =
        !sizeFilter || item.size === sizeFilter;

      return matchesSearch && matchesBrand && matchesSize;
    });
  }, [items, search, brandFilter, sizeFilter]);

  // Ringkasan keseluruhan.
  const summary = useMemo(() => {
    return items.reduce(
      (total, item) => ({
        totalItems: total.totalItems + 1,
        totalBottom: total.totalBottom + item.bottom,
        totalTop: total.totalTop + item.top,
        totalBottomWeight:
          total.totalBottomWeight + (item.bottomWeight ?? 0),
        totalTopWeight:
          total.totalTopWeight + (item.topWeight ?? 0),
        unknownWeightItems:
          total.unknownWeightItems +
          (item.weightPerBox === null ? 1 : 0),
      }),
      {
        totalItems: 0,
        totalBottom: 0,
        totalTop: 0,
        totalBottomWeight: 0,
        totalTopWeight: 0,
        unknownWeightItems: 0,
      }
    );
  }, [items]);

  const totalWeight =
    summary.totalBottomWeight + summary.totalTopWeight;

  const filteredWeight = filteredItems.reduce(
    (total, item) => total + (item.totalWeight ?? 0),
    0
  );

  const hasFilters = search || brandFilter || sizeFilter;

  const clearFilters = () => {
    setSearch("");
    setBrandFilter("");
    setSizeFilter("");
  };

  const toggleItem = (itemId) => {
    setExpandedItems((current) =>
      current.includes(itemId)
        ? current.filter((id) => id !== itemId)
        : [...current, itemId]
    );
  };

  const summaryCards = [
    {
      title: "Total Item",
      value: formatNumber(summary.totalItems),
      unit: "Jenis barang aktif",
      icon: Boxes,
    },
    {
      title: "Total Bottom",
      value: formatNumber(summary.totalBottom),
      unit: "Box Good",
      icon: Layers3,
    },
    {
      title: "Total Top",
      value: formatNumber(summary.totalTop),
      unit: "Box Good",
      icon: PackageCheck,
    },
    {
      title: "Complete Sets",
      value: formatNumber(
        Math.min(summary.totalBottom, summary.totalTop)
      ),
      unit: "Set tersedia",
      icon: Scale,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Stock Inventory
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Monitoring persediaan Carton Box Supporting.
          </p>
        </div>

        <button
          onClick={loadInventory}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw
            size={16}
            className={loading ? "animate-spin" : ""}
          />
          Refresh
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={19} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">
              Gagal memuat persediaan
            </p>
            <p className="mt-1">{error}</p>
          </div>
        </div>
      )}

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;

          return (
            <div
              key={card.title}
              className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-gray-500 sm:text-sm">
                  {card.title}
                </p>

                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#80D927]/15">
                  <Icon size={19} className="text-[#5FA91C]" />
                </div>
              </div>

              <p className="mt-4 text-2xl font-bold text-gray-900 tabular-nums sm:text-3xl">
                {loading ? "..." : card.value}
              </p>

              <p className="mt-1 text-xs text-gray-400">
                {card.unit}
              </p>
            </div>
          );
        })}
      </div>

      {/* Weight Summary */}
      <div className="rounded-xl border border-gray-200 bg-white p-5">
        <div className="mb-4 flex items-center gap-2">
          <Weight size={20} className="text-[#5FA91C]" />
          <div>
            <h2 className="font-semibold text-gray-900">
              Weight Inventory
            </h2>
            <p className="text-xs text-gray-500">
              Total berat persediaan berdasarkan GSM dan ukuran fisik.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg bg-gray-50 p-4">
            <p className="text-sm text-gray-500">Weight Bottom</p>
            <p className="mt-2 text-2xl font-bold text-gray-900 tabular-nums">
              {loading ? "..." : formatWeight(summary.totalBottomWeight)}
            </p>
            <p className="text-xs text-gray-400">Metric Ton (MT)</p>
          </div>

          <div className="rounded-lg bg-gray-50 p-4">
            <p className="text-sm text-gray-500">Weight Top</p>
            <p className="mt-2 text-2xl font-bold text-gray-900 tabular-nums">
              {loading ? "..." : formatWeight(summary.totalTopWeight)}
            </p>
            <p className="text-xs text-gray-400">Metric Ton (MT)</p>
          </div>

          <div className="rounded-lg bg-[#80D927]/10 p-4">
            <p className="text-sm text-gray-600">
              Total Weight Inventory
            </p>
            <p className="mt-2 text-2xl font-bold text-[#477F13] tabular-nums">
              {loading ? "..." : formatWeight(totalWeight)}
            </p>
            <p className="text-xs text-gray-500">Metric Ton (MT)</p>
          </div>
        </div>

        {!loading && summary.unknownWeightItems > 0 && (
          <p className="mt-4 text-xs text-amber-700">
            {summary.unknownWeightItems} item tidak dapat dihitung
            Weight-nya karena luas ukuran atau data perhitungan belum
            tersedia. Item tersebut tidak dimasukkan ke total Weight.
          </p>
        )}
      </div>

      {/* Inventory Table */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="space-y-4 border-b border-gray-200 p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold text-gray-900">
                Daftar Persediaan
              </h2>
              <p className="mt-1 text-xs text-gray-500">
                Saldo gabungan dari lokasi yang telah diverifikasi.
              </p>
            </div>

            <div className="inline-flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <MapPin size={15} />
              {locations.length} lokasi resmi
            </div>
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="relative">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari Brand, Size, GSM..."
                className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
              />
            </div>

            <select
              value={brandFilter}
              onChange={(event) => setBrandFilter(event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#80D927]"
            >
              <option value="">Semua Brand</option>
              {brands.map((brand) => (
                <option key={brand} value={brand}>
                  {brand}
                </option>
              ))}
            </select>

            <select
              value={sizeFilter}
              onChange={(event) => setSizeFilter(event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#80D927]"
            >
              <option value="">Semua Size</option>
              {sizes.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>

          {hasFilters && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-gray-500">
                Weight hasil filter:{" "}
                <strong>{formatWeight(filteredWeight)} MT</strong>
              </p>

              <button
                onClick={clearFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
              >
                <X size={14} />
                Hapus filter
              </button>
            </div>
          )}
        </div>

        {/* Table */}
        {loading ? (
          <div className="py-16 text-center text-sm text-gray-500">
            Memuat data persediaan...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-16 text-center">
            <Filter size={38} className="mx-auto text-gray-300" />
            <p className="mt-4 text-sm font-medium text-gray-600">
              Data tidak ditemukan
            </p>
            <p className="mt-2 text-xs text-gray-400">
              Periksa kata pencarian atau filter yang digunakan.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1350px] text-sm">
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-4 py-3 text-left">No.</th>
                    <th className="px-4 py-3 text-left">Brand</th>
                    <th className="px-4 py-3 text-left">Size</th>
                    <th className="px-4 py-3 text-right">GSM</th>
                    <th className="px-4 py-3 text-right">Ream/Box</th>
                    <th className="px-4 py-3 text-right">Bottom</th>
                    <th className="px-4 py-3 text-right">Top</th>
                    <th className="px-4 py-3 text-right">Complete Sets</th>
                    <th className="px-4 py-3 text-right">Weight Bottom</th>
                    <th className="px-4 py-3 text-right">Weight Top</th>
                    <th className="px-4 py-3 text-right">Total Weight</th>
                    <th className="px-4 py-3 text-center">Detail</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {filteredItems.map((item, index) => {
                    const isExpanded = expandedItems.includes(item.id);

                    return (
                      <>
                        <tr
                          key={item.id}
                          className="hover:bg-gray-50"
                        >
                          <td className="px-4 py-3 text-gray-400">
                            {index + 1}
                          </td>

                          <td className="px-4 py-3 font-medium text-gray-800">
                            {item.brand}
                          </td>

                          <td className="px-4 py-3 text-gray-600">
                            {item.size}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatNumber(item.gsm)}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatNumber(item.ream_per_box)}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatNumber(item.bottom)}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatNumber(item.top)}
                          </td>

                          <td className="px-4 py-3 text-right font-semibold text-[#4D8D12] tabular-nums">
                            {formatNumber(item.completeSets)}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            {item.bottomWeight === null
                              ? "N/A"
                              : formatWeight(item.bottomWeight)}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            {item.topWeight === null
                              ? "N/A"
                              : formatWeight(item.topWeight)}
                          </td>

                          <td className="px-4 py-3 text-right font-semibold tabular-nums">
                            {item.totalWeight === null
                              ? "N/A"
                              : formatWeight(item.totalWeight)}
                          </td>

                          <td className="px-4 py-3 text-center">
                            <button
                              onClick={() => toggleItem(item.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
                            >
                              {isExpanded ? (
                                <ChevronDown size={15} />
                              ) : (
                                <ChevronRight size={15} />
                              )}
                              {isExpanded ? "Tutup" : "Lokasi"}
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr key={`${item.id}-locations`}>
                            <td
                              colSpan={12}
                              className="bg-gray-50 px-5 py-5"
                            >
                              <div className="mb-3 flex items-center gap-2">
                                <MapPin
                                  size={17}
                                  className="text-[#5FA91C]"
                                />
                                <div>
                                  <h3 className="font-semibold text-gray-800">
                                    Rincian Lokasi: {item.brand} - {item.size}
                                  </h3>
                                  <p className="text-xs text-gray-500">
                                    Saldo masing-masing lokasi penyimpanan.
                                  </p>
                                </div>
                              </div>

                              {item.locations.length === 0 ? (
                                <p className="rounded-lg bg-white p-4 text-sm text-gray-500">
                                  Belum ada lokasi dengan Opening Stock Take
                                  terverifikasi.
                                </p>
                              ) : (
                                <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
                                  <table className="w-full min-w-[850px] text-sm">
                                    <thead className="bg-gray-100 text-xs text-gray-500">
                                      <tr>
                                        <th className="px-4 py-3 text-left">
                                          Lokasi
                                        </th>
                                        <th className="px-4 py-3 text-right">
                                          Bottom
                                        </th>
                                        <th className="px-4 py-3 text-right">
                                          Top
                                        </th>
                                        <th className="px-4 py-3 text-right">
                                          Complete Sets
                                        </th>
                                        <th className="px-4 py-3 text-right">
                                          Weight Bottom (MT)
                                        </th>
                                        <th className="px-4 py-3 text-right">
                                          Weight Top (MT)
                                        </th>
                                        <th className="px-4 py-3 text-right">
                                          Total Weight (MT)
                                        </th>
                                      </tr>
                                    </thead>

                                    <tbody className="divide-y divide-gray-100">
                                      {item.locations.map((location) => (
                                        <tr key={location.id}>
                                          <td className="px-4 py-3">
                                            <p className="font-semibold text-gray-800">
                                              {location.code}
                                            </p>
                                            <p className="text-xs text-gray-500">
                                              {location.description || "-"}
                                            </p>
                                          </td>

                                          <td className="px-4 py-3 text-right tabular-nums">
                                            {formatNumber(location.bottom)}
                                          </td>

                                          <td className="px-4 py-3 text-right tabular-nums">
                                            {formatNumber(location.top)}
                                          </td>

                                          <td className="px-4 py-3 text-right font-semibold text-[#4D8D12] tabular-nums">
                                            {formatNumber(location.completeSets)}
                                          </td>

                                          <td className="px-4 py-3 text-right tabular-nums">
                                            {location.bottomWeight === null
                                              ? "N/A"
                                              : formatWeight(location.bottomWeight)}
                                          </td>

                                          <td className="px-4 py-3 text-right tabular-nums">
                                            {location.topWeight === null
                                              ? "N/A"
                                              : formatWeight(location.topWeight)}
                                          </td>

                                          <td className="px-4 py-3 text-right font-semibold tabular-nums">
                                            {location.totalWeight === null
                                              ? "N/A"
                                              : formatWeight(location.totalWeight)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="border-t border-gray-200 px-5 py-3 text-xs text-gray-500">
              Menampilkan {filteredItems.length} dari {items.length} item aktif.
              Weight ditampilkan dalam MT.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

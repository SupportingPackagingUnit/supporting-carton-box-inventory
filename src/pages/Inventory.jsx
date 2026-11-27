
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  ImagePlus,
  Images,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Star,
  Trash2,
  Info,
  CheckCircle2,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";

const numberFormat = new Intl.NumberFormat("id-ID");
const weightFormat = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

const STORAGE_BUCKET = "item-designs";
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

function formatNumber(value) {
  return numberFormat.format(Number(value) || 0);
}

function formatWeight(value) {
  return weightFormat.format(Number(value) || 0);
}

function getImageUrl(path) {
  if (!path) return "";

  return supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(path).data.publicUrl;
}

function getItemDescription(item) {
  return [
    item.brand,
    item.size,
    `${formatNumber(item.gsm)} GSM`,
    `${formatNumber(item.ream_per_box)} Ream/Box`,
  ].join(" • ");
}

function Modal({ children, onClose, wide = false }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`relative max-h-[92vh] w-full overflow-y-auto rounded-2xl bg-white shadow-2xl ${
          wide ? "max-w-5xl" : "max-w-2xl"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function EmptyImage({ small = false }) {
  return (
    <div
      className={`flex items-center justify-center bg-gray-100 text-gray-400 ${
        small ? "h-14 w-14 rounded-lg" : "h-40 w-full rounded-xl"
      }`}
    >
      <Images size={small ? 20 : 34} />
    </div>
  );
}

export default function Inventory() {
  const {
    isSuperAdmin,
    session,
    loading: authLoading,
  } = useAuth();

  const fileInputRef = useRef(null);

  const [items, setItems] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [sizeFilter, setSizeFilter] = useState("");
  const [gsmFilter, setGsmFilter] = useState("");
  const [stockFilter, setStockFilter] = useState("all");

  const [selectedItem, setSelectedItem] = useState(null);
  const [imageViewer, setImageViewer] = useState(null);
  const [zoom, setZoom] = useState(1);

  const [uploading, setUploading] = useState(false);
  const [deletingImageId, setDeletingImageId] = useState(null);
  const [primaryImageId, setPrimaryImageId] = useState(null);

  // Memuat seluruh data persediaan.
  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      // Pastikan sesi login sudah tersedia.
      const {
        data: { session: currentSession },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!currentSession?.user) {
        throw new Error(
          "Sesi login tidak tersedia. Silakan login kembali."
        );
      }

      // 1. Lokasi yang sudah memiliki Opening Stock Take terverifikasi.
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

      // 2. Master lokasi resmi.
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

      // 3. Master item aktif.
      const { data: catalog, error: catalogError } =
        await supabase
          .from("item_catalog")
          .select("*")
          .eq("is_active", true)
          .order("brand", { ascending: true });

      if (catalogError) throw catalogError;

      const catalogItems = catalog || [];
      const itemIds = catalogItems.map((item) => item.id);

      // 4. Luas ukuran.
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

      // 5. Saldo per lokasi.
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

      // 6. Foto setiap varian.
      let imageRows = [];

      if (itemIds.length > 0) {
        const { data, error: imageError } =
          await supabase
            .from("item_images")
            .select(
              "id, item_id, storage_path, is_primary, sort_order, created_at"
            )
            .in("item_id", itemIds)
            .order("sort_order", { ascending: true })
            .order("created_at", { ascending: true });

        if (imageError) {
          console.error("Gagal mengambil item_images:", {
            message: imageError.message,
            code: imageError.code,
            details: imageError.details,
            hint: imageError.hint,
            currentUser: currentSession.user.id,
          });

          throw imageError;
        }

        imageRows = data || [];
      }

      const imageMap = new Map();

      for (const image of imageRows) {
        const current = imageMap.get(image.item_id) || [];

        current.push({
          ...image,
          url: getImageUrl(image.storage_path),
        });

        imageMap.set(image.item_id, current);
      }

      // 7. Kelompokkan saldo berdasarkan item dan lokasi.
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

      // 8. Gabungkan item, lokasi, saldo, foto, dan Weight.
      const result = catalogItems.map((item) => {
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
          weightPerBox === null ? null : weightPerBox * bottom;

        const topWeight =
          weightPerBox === null ? null : weightPerBox * top;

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
          images: imageMap.get(item.id) || [],
        };
      });

      setItems(result);

      setSelectedItem((current) => {
        if (!current) return null;

        return (
          result.find((item) => item.id === current.id) || null
        );
      });

      setImageViewer((current) => {
        if (!current) return null;

        const refreshed = result.find(
          (item) => item.id === current.item.id
        );

        if (!refreshed) return null;

        const index = refreshed.images.findIndex(
          (image) => image.id === current.image.id
        );

        return index >= 0
          ? { item: refreshed, index }
          : null;
      });
    } catch (err) {
      console.error("Gagal mengambil inventory:", err);

      setError(
        err.message || "Gagal memuat data persediaan."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Tunggu AuthContext selesai memulihkan sesi login.
  useEffect(() => {
    if (authLoading) return;

    if (!session?.user) {
      setLoading(false);
      setError(
        "Sesi login tidak tersedia. Silakan login kembali."
      );
      return;
    }

    loadInventory();
  }, [authLoading, session, loadInventory]);

  // Pilihan filter.
  const brands = useMemo(
    () =>
      [...new Set(items.map((item) => item.brand).filter(Boolean))]
        .sort(),
    [items]
  );

  const sizes = useMemo(
    () =>
      [...new Set(items.map((item) => item.size).filter(Boolean))]
        .sort(),
    [items]
  );

  const gsms = useMemo(
    () =>
      [
        ...new Set(
          items.map((item) => String(item.gsm)).filter(Boolean)
        ),
      ].sort((a, b) => Number(a) - Number(b)),
    [items]
  );

  // Search dan filter dashboard.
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
          .filter(
            (value) => value !== null && value !== undefined
          )
          .some((value) =>
            String(value).toLowerCase().includes(keyword)
          );

      const matchesBrand =
        !brandFilter || item.brand === brandFilter;

      const matchesSize =
        !sizeFilter || item.size === sizeFilter;

      const matchesGsm =
        !gsmFilter || String(item.gsm) === gsmFilter;

      let matchesStock = true;

      if (stockFilter === "bottom") {
        matchesStock = item.bottom > 0;
      } else if (stockFilter === "top") {
        matchesStock = item.top > 0;
      } else if (stockFilter === "both") {
        matchesStock = item.bottom > 0 && item.top > 0;
      } else if (stockFilter === "complete") {
        matchesStock = item.completeSets > 0;
      } else if (stockFilter === "empty") {
        matchesStock = item.bottom === 0 && item.top === 0;
      }

      return (
        matchesSearch &&
        matchesBrand &&
        matchesSize &&
        matchesGsm &&
        matchesStock
      );
    });
  }, [
    items,
    search,
    brandFilter,
    sizeFilter,
    gsmFilter,
    stockFilter,
  ]);

  // Ringkasan seluruh item aktif.
  const summary = useMemo(
    () =>
      items.reduce(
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
      ),
    [items]
  );

  const totalWeight =
    summary.totalBottomWeight + summary.totalTopWeight;

  const filteredWeight = filteredItems.reduce(
    (total, item) => total + (item.totalWeight ?? 0),
    0
  );

  const hasFilters =
    Boolean(search) ||
    Boolean(brandFilter) ||
    Boolean(sizeFilter) ||
    Boolean(gsmFilter) ||
    stockFilter !== "all";

  const clearFilters = () => {
    setSearch("");
    setBrandFilter("");
    setSizeFilter("");
    setGsmFilter("");
    setStockFilter("all");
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

  const openImageViewer = (item, index = 0) => {
    if (!item.images.length) return;

    setZoom(1);
    setImageViewer({ item, index });
  };

  const moveImage = (direction) => {
    if (!imageViewer) return;

    const total = imageViewer.item.images.length;

    if (total <= 1) return;

    const nextIndex =
      (imageViewer.index + direction + total) % total;

    setZoom(1);

    setImageViewer({
      ...imageViewer,
      index: nextIndex,
    });
  };

  // Upload beberapa foto sekaligus.
  const handleUploadImages = async (event) => {
    const files = Array.from(event.target.files || []);

    event.target.value = "";

    if (!selectedItem || files.length === 0) return;

    setActionError("");
    setSuccessMessage("");

    if (!isSuperAdmin) {
      setActionError(
        "Hanya Super Admin yang dapat mengelola foto."
      );
      return;
    }

    const invalidFiles = files.filter(
      (file) =>
        !ACCEPTED_TYPES.includes(file.type) ||
        file.size > MAX_FILE_SIZE
    );

    if (invalidFiles.length > 0) {
      setActionError(
        "Foto harus berformat JPG, PNG, atau WebP dan ukuran setiap file maksimal 5 MB."
      );
      return;
    }

    setUploading(true);

    const itemId = selectedItem.id;
    const currentImages = selectedItem.images || [];

    let uploadedCount = 0;

    try {
      for (const file of files) {
        const extension =
          file.type === "image/jpeg"
            ? "jpg"
            : file.type === "image/png"
              ? "png"
              : "webp";

        const storagePath = `${itemId}/${crypto.randomUUID()}.${extension}`;

        const { error: uploadError } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(storagePath, file, {
            contentType: file.type,
            upsert: false,
          });

        if (uploadError) throw uploadError;

        const isFirstImage =
          currentImages.length === 0 && uploadedCount === 0;

        const { error: insertError } = await supabase
          .from("item_images")
          .insert({
            item_id: itemId,
            storage_path: storagePath,
            is_primary: isFirstImage,
            sort_order: currentImages.length + uploadedCount,
          });

        if (insertError) {
          await supabase.storage
            .from(STORAGE_BUCKET)
            .remove([storagePath]);

          throw insertError;
        }

        uploadedCount += 1;
      }

      await loadInventory();

      setSuccessMessage(
        `${uploadedCount} foto berhasil diunggah.`
      );
    } catch (err) {
      console.error("Upload foto gagal:", err);

      setActionError(
        err.message || "Terjadi kesalahan saat mengunggah foto."
      );

      await loadInventory();
    } finally {
      setUploading(false);
    }
  };

  // Menjadikan foto pilihan sebagai foto utama.
  const handleSetPrimary = async (image) => {
    if (!selectedItem || !isSuperAdmin) return;

    setActionError("");
    setSuccessMessage("");
    setPrimaryImageId(image.id);

    try {
      const { error: clearError } = await supabase
        .from("item_images")
        .update({ is_primary: false })
        .eq("item_id", selectedItem.id)
        .eq("is_primary", true);

      if (clearError) throw clearError;

      const { error: updateError } = await supabase
        .from("item_images")
        .update({ is_primary: true })
        .eq("id", image.id);

      if (updateError) throw updateError;

      await loadInventory();

      setSuccessMessage(
        "Foto utama berhasil diperbarui."
      );
    } catch (err) {
      console.error("Gagal mengubah foto utama:", err);

      setActionError(
        err.message || "Gagal mengubah foto utama."
      );

      await loadInventory();
    } finally {
      setPrimaryImageId(null);
    }
  };

  // Hapus foto dan file Storage.
  const handleDeleteImage = async (image) => {
    if (!selectedItem || !isSuperAdmin) return;

    const confirmed = window.confirm(
      "Hapus foto ini secara permanen? Tindakan ini tidak dapat dibatalkan."
    );

    if (!confirmed) return;

    setActionError("");
    setSuccessMessage("");
    setDeletingImageId(image.id);

    try {
      const remainingImages = selectedItem.images.filter(
        (entry) => entry.id !== image.id
      );

      const { error: deleteError } = await supabase
        .from("item_images")
        .delete()
        .eq("id", image.id);

      if (deleteError) throw deleteError;

      // Jika foto utama dihapus, promosikan foto berikutnya.
      if (image.is_primary && remainingImages.length > 0) {
        const nextImage = remainingImages[0];

        const { error: primaryError } = await supabase
          .from("item_images")
          .update({ is_primary: true })
          .eq("id", nextImage.id);

        if (primaryError) throw primaryError;
      }

      const { error: storageError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove([image.storage_path]);

      if (storageError) {
        console.error(
          "File Storage belum terhapus:",
          storageError
        );
      }

      await loadInventory();

      setSuccessMessage("Foto berhasil dihapus.");
    } catch (err) {
      console.error("Gagal menghapus foto:", err);

      setActionError(
        err.message || "Gagal menghapus foto."
      );

      await loadInventory();
    } finally {
      setDeletingImageId(null);
    }
  };

  const selectedViewerImage = imageViewer
    ? imageViewer.item.images[imageViewer.index]
    : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Stock Inventory
          </h1>

          <p className="mt-1 text-sm text-gray-500">
            Monitoring ketersediaan Supporting Carton Box.
          </p>
        </div>

        <button
          onClick={loadInventory}
          disabled={loading || authLoading || !session?.user}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw
            size={16}
            className={loading ? "animate-spin" : ""}
          />
          Refresh Data
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle
            size={19}
            className="mt-0.5 shrink-0"
          />

          <div>
            <p className="font-semibold">
              Gagal memuat persediaan
            </p>

            <p className="mt-1">{error}</p>

            <button
              onClick={loadInventory}
              className="mt-2 font-semibold underline"
            >
              Coba lagi
            </button>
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
                  <Icon
                    size={19}
                    className="text-[#5FA91C]"
                  />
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
          <Weight
            size={20}
            className="text-[#5FA91C]"
          />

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
            <p className="text-sm text-gray-500">
              Weight Bottom
            </p>

            <p className="mt-2 text-2xl font-bold text-gray-900 tabular-nums">
              {loading
                ? "..."
                : formatWeight(summary.totalBottomWeight)}
            </p>

            <p className="text-xs text-gray-400">
              Metric Ton (MT)
            </p>
          </div>

          <div className="rounded-lg bg-gray-50 p-4">
            <p className="text-sm text-gray-500">
              Weight Top
            </p>

            <p className="mt-2 text-2xl font-bold text-gray-900 tabular-nums">
              {loading
                ? "..."
                : formatWeight(summary.totalTopWeight)}
            </p>

            <p className="text-xs text-gray-400">
              Metric Ton (MT)
            </p>
          </div>

          <div className="rounded-lg bg-[#80D927]/10 p-4">
            <p className="text-sm text-gray-600">
              Total Weight Inventory
            </p>

            <p className="mt-2 text-2xl font-bold text-[#477F13] tabular-nums">
              {loading ? "..." : formatWeight(totalWeight)}
            </p>

            <p className="text-xs text-gray-500">
              Metric Ton (MT)
            </p>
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

      {/* Inventory Dashboard */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="space-y-4 border-b border-gray-200 p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold text-gray-900">
                Ketersediaan Supporting Carton Box
              </h2>

              <p className="mt-1 text-xs text-gray-500">
                Pilih barang untuk melihat informasi lengkap dan saldo per lokasi.
              </p>
            </div>

            <div className="inline-flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <MapPin size={15} />
              {locations.length} lokasi resmi
            </div>
          </div>

          {/* Search */}
          <div className="relative">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />

            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari Brand, Size, GSM, Ream/Box, No. Material..."
              className="w-full rounded-lg border border-gray-300 py-3 pl-10 pr-4 text-sm outline-none focus:border-[#80D927] focus:ring-2 focus:ring-[#80D927]/20"
            />
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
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

            <select
              value={gsmFilter}
              onChange={(event) => setGsmFilter(event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#80D927]"
            >
              <option value="">Semua GSM</option>

              {gsms.map((gsm) => (
                <option key={gsm} value={gsm}>
                  {gsm} GSM
                </option>
              ))}
            </select>

            <select
              value={stockFilter}
              onChange={(event) => setStockFilter(event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#80D927]"
            >
              <option value="all">Semua Ketersediaan</option>
              <option value="bottom">Bottom tersedia</option>
              <option value="top">Top tersedia</option>
              <option value="both">Bottom dan Top tersedia</option>
              <option value="complete">Complete Sets tersedia</option>
              <option value="empty">Stok kosong</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
              <span className="inline-flex items-center gap-1">
                <Filter size={14} />
                {filteredItems.length} hasil dari {items.length} item
              </span>

              <span>
                Weight hasil filter:{" "}
                <strong className="text-gray-700">
                  {formatWeight(filteredWeight)} MT
                </strong>
              </span>
            </div>

            {hasFilters && (
              <button
                onClick={clearFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
              >
                <X size={14} />
                Hapus semua filter
              </button>
            )}
          </div>
        </div>

        {/* Main Table */}
        {authLoading || loading ? (
          <div className="py-16 text-center text-sm text-gray-500">
            <RefreshCw
              size={22}
              className="mx-auto mb-3 animate-spin"
            />
            Memuat data persediaan...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-16 text-center">
            <Filter
              size={38}
              className="mx-auto text-gray-300"
            />

            <p className="mt-4 text-sm font-medium text-gray-600">
              Data tidak ditemukan
            </p>

            <p className="mt-2 text-xs text-gray-400">
              Periksa kata pencarian atau filter yang digunakan.
            </p>

            {hasFilters && (
              <button
                onClick={clearFilters}
                className="mt-4 rounded-lg bg-gray-100 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-200"
              >
                Reset pencarian dan filter
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="w-20 px-4 py-3 text-center">
                      Foto
                    </th>
                    <th className="w-14 px-3 py-3 text-center">
                      No.
                    </th>
                    <th className="px-4 py-3 text-left">
                      Brand
                    </th>
                    <th className="px-4 py-3 text-left">
                      Size / Varian
                    </th>
                    <th className="px-4 py-3 text-right">
                      Bottom
                    </th>
                    <th className="px-4 py-3 text-right">
                      Top
                    </th>
                    <th className="px-4 py-3 text-center">
                      Status
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {filteredItems.map((item, index) => {
                    const primaryImage =
                      item.images.find(
                        (image) => image.is_primary
                      ) || item.images[0];

                    const hasBottom = item.bottom > 0;
                    const hasTop = item.top > 0;

                    return (
                      <tr
                        key={item.id}
                        onClick={() => {
                          setActionError("");
                          setSuccessMessage("");
                          setSelectedItem(item);
                        }}
                        className="cursor-pointer transition hover:bg-[#80D927]/5"
                      >
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            title="Lihat foto desain"
                            onClick={(event) => {
                              event.stopPropagation();
                              openImageViewer(item);
                            }}
                            className="mx-auto block rounded-lg outline-none ring-offset-2 focus:ring-2 focus:ring-[#80D927]"
                          >
                            {primaryImage ? (
                              <img
                                src={primaryImage.url}
                                alt={`${item.brand} ${item.size}`}
                                className="h-14 w-14 rounded-lg border border-gray-200 object-cover"
                              />
                            ) : (
                              <EmptyImage small />
                            )}
                          </button>

                          {item.images.length > 1 && (
                            <p className="mt-1 text-[10px] text-gray-400">
                              {item.images.length} foto
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-3 text-center text-gray-400 tabular-nums">
                          {index + 1}
                        </td>

                        <td className="px-4 py-3">
                          <p className="font-semibold text-gray-800">
                            {item.brand}
                          </p>

                          {item.no_material && (
                            <p className="mt-0.5 text-xs text-gray-400">
                              Material: {item.no_material}
                            </p>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <p className="font-medium text-gray-700">
                            {item.size}
                          </p>

                          <p className="mt-0.5 text-xs text-gray-400">
                            {formatNumber(item.gsm)} GSM
                            {" • "}
                            {formatNumber(item.ream_per_box)} Ream/Box
                          </p>
                        </td>

                        <td className="px-4 py-3 text-right font-semibold text-gray-800 tabular-nums">
                          {formatNumber(item.bottom)}
                        </td>

                        <td className="px-4 py-3 text-right font-semibold text-gray-800 tabular-nums">
                          {formatNumber(item.top)}
                        </td>

                        <td className="px-4 py-3 text-center">
                          {hasBottom && hasTop ? (
                            <span className="inline-flex rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700">
                              Lengkap
                            </span>
                          ) : hasBottom || hasTop ? (
                            <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
                              Sebagian
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-500">
                              Kosong
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="border-t border-gray-200 px-5 py-3 text-xs text-gray-500">
              Menampilkan {filteredItems.length} dari {items.length} item aktif.
              Klik baris untuk melihat detail persediaan. Klik foto untuk
              melihat galeri desain.
            </div>
          </>
        )}
      </div>

      {/* Detail Item Dialog */}
      {selectedItem && (
        <Modal
          wide
          onClose={() => {
            if (
              !uploading &&
              !deletingImageId &&
              !primaryImageId
            ) {
              setSelectedItem(null);
              setActionError("");
              setSuccessMessage("");
            }
          }}
        >
          <div className="sticky top-0 z-10 flex items-start justify-between border-b border-gray-200 bg-white px-5 py-4">
            <div className="pr-4">
              <h2 className="text-lg font-bold text-gray-900">
                Detail Persediaan
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                {getItemDescription(selectedItem)}
              </p>
            </div>

            <button
              onClick={() => setSelectedItem(null)}
              disabled={
                uploading ||
                Boolean(deletingImageId) ||
                Boolean(primaryImageId)
              }
              className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40"
            >
              <X size={20} />
            </button>
          </div>

          <div className="space-y-6 p-5">
            {/* Photo Gallery */}
            <section>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-gray-900">
                    Foto Desain
                  </h3>

                  <p className="text-xs text-gray-500">
                    {selectedItem.images.length} foto tersimpan
                  </p>
                </div>

                {isSuperAdmin && (
                  <button
                    onClick={() =>
                      fileInputRef.current?.click()
                    }
                    disabled={uploading}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#5FA91C] px-3 py-2 text-xs font-semibold text-white hover:bg-[#4D8D12] disabled:opacity-50"
                  >
                    {uploading ? (
                      <RefreshCw
                        size={15}
                        className="animate-spin"
                      />
                    ) : (
                      <ImagePlus size={15} />
                    )}

                    {uploading ? "Mengunggah..." : "Tambah Foto"}
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={handleUploadImages}
                />
              </div>

              {selectedItem.images.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-300 p-5">
                  <EmptyImage />

                  <p className="mt-3 text-center text-sm text-gray-500">
                    Belum ada foto desain untuk varian ini.
                  </p>

                  {isSuperAdmin && (
                    <p className="mt-1 text-center text-xs text-gray-400">
                      Gunakan tombol Tambah Foto untuk mengunggah gambar.
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {selectedItem.images.map((image) => (
                    <div
                      key={image.id}
                      className="overflow-hidden rounded-xl border border-gray-200 bg-white"
                    >
                      <button
                        onClick={() =>
                          openImageViewer(
                            selectedItem,
                            selectedItem.images.findIndex(
                              (entry) => entry.id === image.id
                            )
                          )
                        }
                        className="relative block aspect-square w-full bg-gray-100"
                      >
                        <img
                          src={image.url}
                          alt={`Foto ${selectedItem.brand}`}
                          className="h-full w-full object-cover"
                        />

                        {image.is_primary && (
                          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#5FA91C] px-2 py-1 text-[10px] font-semibold text-white shadow">
                            <Star
                              size={11}
                              fill="currentColor"
                            />
                            Utama
                          </span>
                        )}
                      </button>

                      {isSuperAdmin && (
                        <div className="space-y-2 p-2">
                          {!image.is_primary && (
                            <button
                              onClick={() =>
                                handleSetPrimary(image)
                              }
                              disabled={
                                Boolean(primaryImageId) ||
                                uploading
                              }
                              className="flex w-full items-center justify-center gap-1 rounded-md border border-gray-200 px-2 py-1.5 text-[11px] font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                            >
                              {primaryImageId === image.id ? (
                                <RefreshCw
                                  size={12}
                                  className="animate-spin"
                                />
                              ) : (
                                <Star size={12} />
                              )}

                              Jadikan Utama
                            </button>
                          )}

                          <button
                            onClick={() =>
                              handleDeleteImage(image)
                            }
                            disabled={
                              deletingImageId === image.id ||
                              uploading
                            }
                            className="flex w-full items-center justify-center gap-1 rounded-md border border-red-100 px-2 py-1.5 text-[11px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            {deletingImageId === image.id ? (
                              <RefreshCw
                                size={12}
                                className="animate-spin"
                              />
                            ) : (
                              <Trash2 size={12} />
                            )}

                            Hapus
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {isSuperAdmin && (
                <p className="mt-3 text-xs text-gray-400">
                  Format JPG, PNG, atau WebP. Maksimal 5 MB per foto.
                  Foto utama digunakan sebagai thumbnail di dashboard.
                </p>
              )}
            </section>

            {actionError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle
                  size={17}
                  className="mt-0.5 shrink-0"
                />
                <p>{actionError}</p>
              </div>
            )}

            {successMessage && (
              <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
                <CheckCircle2
                  size={17}
                  className="mt-0.5 shrink-0"
                />
                <p>{successMessage}</p>
              </div>
            )}

            {/* Item Information */}
            <section>
              <h3 className="mb-3 font-semibold text-gray-900">
                Informasi Barang
              </h3>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  ["Brand", selectedItem.brand],
                  ["Size / Varian", selectedItem.size],
                  ["GSM", formatNumber(selectedItem.gsm)],
                  [
                    "Ream / Box",
                    formatNumber(selectedItem.ream_per_box),
                  ],
                  [
                    "Sheets / Ream",
                    formatNumber(selectedItem.sheets_per_ream),
                  ],
                  [
                    "No. Material",
                    selectedItem.no_material || "-",
                  ],
                  ["No. SC", selectedItem.no_sc || "-"],
                  ["Size Code", selectedItem.size_code || "-"],
                  [
                    "Luas Ukuran",
                    selectedItem.area
                      ? `${formatNumber(selectedItem.area)} mm²`
                      : "N/A",
                  ],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-lg bg-gray-50 p-3"
                  >
                    <p className="text-xs text-gray-500">
                      {label}
                    </p>

                    <p className="mt-1 break-words text-sm font-semibold text-gray-800">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Stock Summary */}
            <section>
              <h3 className="mb-3 font-semibold text-gray-900">
                Ringkasan Ketersediaan
              </h3>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">
                    Total Bottom
                  </p>

                  <p className="mt-1 text-xl font-bold text-gray-900 tabular-nums">
                    {formatNumber(selectedItem.bottom)}
                  </p>
                </div>

                <div className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">
                    Total Top
                  </p>

                  <p className="mt-1 text-xl font-bold text-gray-900 tabular-nums">
                    {formatNumber(selectedItem.top)}
                  </p>
                </div>

                <div className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">
                    Complete Sets
                  </p>

                  <p className="mt-1 text-xl font-bold text-[#4D8D12] tabular-nums">
                    {formatNumber(selectedItem.completeSets)}
                  </p>
                </div>

                <div className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">
                    Total Weight
                  </p>

                  <p className="mt-1 text-xl font-bold text-gray-900 tabular-nums">
                    {selectedItem.totalWeight === null
                      ? "N/A"
                      : formatWeight(selectedItem.totalWeight)}
                  </p>

                  <p className="text-[10px] text-gray-400">
                    MT
                  </p>
                </div>
              </div>
            </section>

            {/* Location Breakdown */}
            <section>
              <div className="mb-3 flex items-center gap-2">
                <MapPin
                  size={18}
                  className="text-[#5FA91C]"
                />

                <div>
                  <h3 className="font-semibold text-gray-900">
                    Rincian Stok per Lokasi
                  </h3>

                  <p className="text-xs text-gray-500">
                    Saldo lokasi dengan Opening Stock Take terverifikasi.
                  </p>
                </div>
              </div>

              {selectedItem.locations.length === 0 ? (
                <div className="rounded-lg bg-gray-50 p-4 text-sm text-gray-500">
                  Belum ada lokasi dengan Opening Stock Take terverifikasi.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-gray-200">
                  <table className="w-full min-w-[650px] text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500">
                      <tr>
                        <th className="px-3 py-3 text-left">
                          Lokasi
                        </th>
                        <th className="px-3 py-3 text-right">
                          Bottom
                        </th>
                        <th className="px-3 py-3 text-right">
                          Top
                        </th>
                        <th className="px-3 py-3 text-right">
                          Complete Sets
                        </th>
                        <th className="px-3 py-3 text-right">
                          Weight (MT)
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-gray-100">
                      {selectedItem.locations.map((location) => (
                        <tr key={location.id}>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-gray-800">
                              {location.code}
                            </p>

                            <p className="text-xs text-gray-500">
                              {location.description || "-"}
                            </p>
                          </td>

                          <td className="px-3 py-3 text-right tabular-nums">
                            {formatNumber(location.bottom)}
                          </td>

                          <td className="px-3 py-3 text-right tabular-nums">
                            {formatNumber(location.top)}
                          </td>

                          <td className="px-3 py-3 text-right font-semibold text-[#4D8D12] tabular-nums">
                            {formatNumber(location.completeSets)}
                          </td>

                          <td className="px-3 py-3 text-right tabular-nums">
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
            </section>

            <div className="flex items-start gap-2 rounded-lg bg-blue-50 p-3 text-xs text-blue-700">
              <Info
                size={16}
                className="mt-0.5 shrink-0"
              />

              <p>
                Informasi stok merupakan saldo gabungan dari lokasi
                yang telah memiliki Opening Stock Take terverifikasi.
              </p>
            </div>
          </div>
        </Modal>
      )}

      {/* Image Viewer */}
      {imageViewer && selectedViewerImage && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-black/95"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setImageViewer(null);
              setZoom(1);
            }
          }}
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {imageViewer.item.brand} — {imageViewer.item.size}
              </p>

              <p className="text-xs text-gray-400">
                Foto {imageViewer.index + 1} dari{" "}
                {imageViewer.item.images.length}
                {selectedViewerImage.is_primary
                  ? " • Foto Utama"
                  : ""}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                onClick={() =>
                  setZoom((value) => Math.max(0.5, value - 0.25))
                }
                className="rounded-lg p-2 hover:bg-white/10"
                title="Perkecil"
              >
                <ZoomOut size={19} />
              </button>

              <button
                onClick={() =>
                  setZoom((value) => Math.min(3, value + 0.25))
                }
                className="rounded-lg p-2 hover:bg-white/10"
                title="Perbesar"
              >
                <ZoomIn size={19} />
              </button>

              <button
                onClick={() => {
                  setImageViewer(null);
                  setZoom(1);
                }}
                className="ml-2 rounded-lg p-2 hover:bg-white/10"
                title="Tutup"
              >
                <X size={21} />
              </button>
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-14 py-4">
            {imageViewer.item.images.length > 1 && (
              <button
                onClick={() => moveImage(-1)}
                className="absolute left-2 z-10 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
                title="Foto sebelumnya"
              >
                <ChevronLeft size={25} />
              </button>
            )}

            <img
              src={selectedViewerImage.url}
              alt={`${imageViewer.item.brand} ${imageViewer.item.size}`}
              draggable={false}
              onClick={(event) => event.stopPropagation()}
              className="max-h-full max-w-full select-none object-contain transition-transform duration-150"
              style={{ transform: `scale(${zoom})` }}
            />

            {imageViewer.item.images.length > 1 && (
              <button
                onClick={() => moveImage(1)}
                className="absolute right-2 z-10 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
                title="Foto berikutnya"
              >
                <ChevronRight size={25} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-center gap-2 px-4 py-4 text-xs text-gray-400">
            <span>{Math.round(zoom * 100)}%</span>
            <span>•</span>
            <span>Gunakan tombol zoom untuk memperbesar foto</span>
          </div>
        </div>
      )}
    </div>
  );
}

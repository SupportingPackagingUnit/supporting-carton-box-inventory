
import { Boxes, PackageCheck, Layers3, Scale } from "lucide-react";

const summaryCards = [
  {
    title: "Total Item",
    value: "0",
    unit: "Jenis barang",
    icon: Boxes,
  },
  {
    title: "Bottom",
    value: "0",
    unit: "Box",
    icon: Layers3,
  },
  {
    title: "Top",
    value: "0",
    unit: "Box",
    icon: PackageCheck,
  },
  {
    title: "Complete Sets",
    value: "0",
    unit: "Set",
    icon: Scale,
  },
];

export default function Inventory() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          Stock Inventory
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          Monitoring persediaan Carton Box Supporting.
        </p>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;

          return (
            <div
              key={card.title}
              className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5"
            >
              <div className="flex justify-between items-center gap-2">
                <p className="text-xs sm:text-sm text-gray-500">
                  {card.title}
                </p>
                <div className="w-9 h-9 rounded-lg bg-[#80D927]/15 flex items-center justify-center">
                  <Icon size={19} className="text-[#5FA91C]" />
                </div>
              </div>

              <p className="text-2xl sm:text-3xl font-bold text-gray-900 mt-4">
                {card.value}
              </p>
              <p className="text-xs text-gray-400 mt-1">{card.unit}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="font-semibold text-gray-900">
          Daftar Persediaan
        </h2>

        <div className="py-14 text-center">
          <Boxes size={38} className="mx-auto text-gray-300" />
          <p className="text-sm font-medium text-gray-600 mt-4">
            Belum ada data persediaan
          </p>
          <p className="text-xs text-gray-400 mt-2">
            Data akan tampil setelah proses Stock Take selesai diverifikasi.
          </p>
        </div>
      </div>
    </div>
  );
}

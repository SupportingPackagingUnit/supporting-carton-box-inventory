import { useMemo } from "react";
import { CheckSquare, Square } from "lucide-react";

const GROUPS = [
  { key: "J", label: "Line J" },
  { key: "E", label: "Line E" },
  { key: "L", label: "Line L" },
  { key: "LL", label: "Line LL" },
  { key: "OTHER", label: "Area lain" },
];

function groupOf(location) {
  if (location.location_type !== "storage") return "OTHER";
  const match = String(location.code || "").toUpperCase().match(/^([A-Z]+)-?\d+$/);
  return GROUPS.some((group) => group.key === match?.[1]) ? match[1] : "OTHER";
}

export default function ExportAreaPicker({ stock }) {
  const { locations, rowsByLocation, selected, setSelected, mode, setMode } = stock;

  const grouped = useMemo(() => GROUPS.map((group) => ({
    ...group,
    locations: locations.filter((location) => groupOf(location) === group.key),
  })).filter((group) => group.locations.length), [locations]);

  const toggle = (id) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setGroup = (group, on) => {
    setSelected((current) => {
      const next = new Set(current);
      group.locations.forEach((location) => (on ? next.add(Number(location.id)) : next.delete(Number(location.id))));
      return next;
    });
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="font-semibold text-gray-900">1. Pilih area</h2>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {[
          { key: "all", title: "Semua line", hint: "Seluruh line rak J, E, L, LL" },
          { key: "pick", title: "Line tertentu", hint: "Pilih satu atau beberapa line" },
        ].map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => setMode(option.key)}
            className={`rounded-xl border-2 p-3 text-left transition ${mode === option.key ? "border-[#80D927] bg-[#F3FBEA]" : "border-gray-200 bg-white hover:border-gray-300"}`}
          >
            <p className="font-semibold text-gray-900">{option.title}</p>
            <p className="mt-0.5 text-xs text-gray-500">{option.hint}</p>
          </button>
        ))}
      </div>

      {mode === "pick" && (
        <div className="mt-4 space-y-4">
          {grouped.map((group) => {
            const allOn = group.locations.every((location) => selected.has(Number(location.id)));
            return (
              <div key={group.key}>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-500">{group.label}</p>
                  <button type="button" onClick={() => setGroup(group, !allOn)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#426f21]">
                    {allOn ? <CheckSquare size={14} /> : <Square size={14} />} {allOn ? "Hapus semua" : "Pilih semua"}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {group.locations.map((location) => {
                    const id = Number(location.id);
                    const on = selected.has(id);
                    const count = rowsByLocation.get(id)?.length || 0;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => toggle(id)}
                        className={`min-w-[3.75rem] rounded-lg border px-3 py-2 text-sm font-semibold transition ${on ? "border-[#426f21] bg-[#426f21] text-white" : "border-gray-300 bg-white text-gray-700"} ${count ? "" : "opacity-60"}`}
                      >
                        {location.code}
                        <span className={`ml-1 text-[10px] font-normal ${on ? "text-white/80" : "text-gray-400"}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <p className="text-xs text-gray-400">Angka kecil = jumlah baris data di line itu.</p>
        </div>
      )}
    </section>
  );
}

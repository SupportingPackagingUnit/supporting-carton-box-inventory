import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, MapPin, Search, X } from "lucide-react";
import { matchesSearch } from "../lib/search";

const GROUPS = ["J", "E", "L", "LL"];

function groupOf(code) {
  const prefix = String(code || "").toUpperCase().match(/^([A-Z]+)/)?.[1] || "";
  return GROUPS.includes(prefix) ? prefix : "Lainnya";
}

/**
 * Pemilih lokasi untuk HP: tombol besar yang membuka daftar lokasi
 * (cari + kelompok J / E / L / LL / Lainnya). Isi daftar = `options` apa adanya,
 * jadi lokasi yang tersedia sama persis dengan pilihan sebelumnya.
 *
 * options: [{ value, code, description, meta, disabled }]
 */
export default function LocationPicker({
  value,
  onChange,
  options,
  placeholder = "Pilih lokasi",
  title = "Pilih lokasi",
  disabled = false,
  className = "",
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("Semua");
  const selected = options.find((option) => String(option.value) === String(value));

  const groups = useMemo(() => {
    const present = new Set(options.map((option) => groupOf(option.code)));
    return ["Semua", ...GROUPS.filter((name) => present.has(name)), ...(present.has("Lainnya") ? ["Lainnya"] : [])];
  }, [options]);

  const visible = options.filter((option) => (
    (group === "Semua" || groupOf(option.code) === group)
    && matchesSearch([option.code, option.description], query)
  ));

  function close() {
    setOpen(false);
    setQuery("");
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`ui-btn flex w-full items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-left text-sm outline-none focus:border-[#80D927] disabled:bg-gray-100 disabled:text-gray-400 ${className}`}
      >
        <MapPin size={16} className="shrink-0 text-gray-400" />
        <span className="min-w-0 flex-1">
          {selected ? (
            <>
              <span className="font-semibold text-gray-800">{selected.code}</span>
              {selected.description ? <span className="text-gray-500"> – {selected.description}</span> : null}
              {selected.meta ? <span className="block text-xs text-gray-500">{selected.meta}</span> : null}
            </>
          ) : (
            <span className="text-gray-400">{placeholder}</span>
          )}
        </span>
        <ChevronDown size={16} className="shrink-0 text-gray-400" />
      </button>

      {open && createPortal(
        <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/50 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <div className="sheet-up flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <h2 className="text-base font-bold text-gray-800">{title}</h2>
              <button type="button" onClick={close} className="ui-btn rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Tutup"><X size={20} /></button>
            </div>
            <div className="space-y-2 border-b border-gray-100 p-3">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari kode lokasi, mis. J12 / LL3" className="w-full rounded-lg border border-gray-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#80D927]" />
              </div>
              {groups.length > 2 && (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {groups.map((name) => (
                    <button key={name} type="button" onClick={() => setGroup(name)} className={`ui-btn shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${group === name ? "border-[#171B19] bg-[#171B19] text-white" : "border-gray-300 bg-white text-gray-700"}`}>
                      {name === "Semua" || name === "Lainnya" ? name : `Area ${name}`}
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-gray-500">{visible.length} dari {options.length} lokasi</p>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain">
              {visible.length === 0 ? (
                <p className="p-6 text-center text-sm text-gray-500">Lokasi tidak ditemukan.</p>
              ) : visible.map((option) => {
                const active = String(option.value) === String(value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    disabled={option.disabled}
                    onClick={() => { onChange(String(option.value)); close(); }}
                    className={`ui-btn flex w-full items-center gap-3 border-b border-gray-100 px-4 py-3 text-left last:border-0 disabled:opacity-40 ${active ? "bg-[#80D927]/15" : "hover:bg-gray-50"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-gray-800">{option.code}{option.description ? <span className="font-normal text-gray-500"> – {option.description}</span> : null}</span>
                      {option.meta ? <span className="mt-0.5 block text-xs text-gray-500">{option.meta}</span> : null}
                    </span>
                    {active && <Check size={18} className="shrink-0 text-[#426f21]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

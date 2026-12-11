import { useEffect, useRef, useState } from "react";
import { Printer, Bluetooth, Unplug, Type } from "lucide-react";
import { PRINT_SPEEDS, buildStickerTitle, canvasToEscPos, drawSticker } from "../lib/sticker";
import {
  choosePrinter,
  disconnectPrinter,
  isPrinterConnected,
  isWebSerialSupported,
  reconnectPrinter,
  sendToPrinter,
} from "../lib/printer";

const inputClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";

export default function PrintTest() {
  const canvasRef = useRef(null);
  const [form, setForm] = useState({
    brand: "CONTOH",
    size: "65x100",
    gsm: "70",
    reamPerBox: "5",
    bottom: "40",
    top: "2",
    itemId: "1",
  });
  const [speed, setSpeed] = useState("normal");
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const supported = isWebSerialSupported();

  const qrText = `${window.location.origin}/scan?item=${encodeURIComponent(form.itemId || "0")}`;

  useEffect(() => {
    if (!canvasRef.current) return;
    drawSticker(canvasRef.current, {
      title: buildStickerTitle(form),
      bottom: form.bottom,
      top: form.top,
      qrText,
      footer: `ITEM #${form.itemId || "-"}`,
    });
  }, [form, qrText]);

  useEffect(() => {
    if (!supported) return;
    reconnectPrinter()
      .then(() => setConnected(isPrinterConnected()))
      .catch(() => setConnected(false));
  }, [supported]);

  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function run(action, successMessage) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setConnected(isPrinterConnected());
      if (successMessage) setNotice({ type: "success", message: successMessage });
    } catch (error) {
      setConnected(isPrinterConnected());
      if (error?.name === "NotFoundError") {
        setNotice({ type: "error", message: "Tidak ada printer dipilih." });
      } else {
        setNotice({ type: "error", message: error?.message || String(error) });
      }
    } finally {
      setBusy(false);
    }
  }

  const handleConnect = () => run(() => choosePrinter(), "Printer tersambung.");
  const handleDisconnect = () => run(() => disconnectPrinter(), "Printer diputus.");

  const handlePrintText = () =>
    run(async () => {
      const text = "TES PRINTER CCBOX\nKoneksi Bluetooth OK\n\n\n\n";
      await sendToPrinter([new Uint8Array([0x1b, 0x40]), new TextEncoder().encode(text)]);
    }, "Teks tes terkirim. Cek kertas yang keluar.");

  const handlePrintSticker = () =>
    run(async () => {
      const preset = PRINT_SPEEDS[speed];
      await sendToPrinter(canvasToEscPos(canvasRef.current, preset), { delayMs: preset.delayMs });
    }, "Stiker terkirim. Cek hasil cetak dan coba scan QR-nya.");

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4">
      <div>
        <h1 className="text-xl font-bold">Tes Cetak Stiker</h1>
        <p className="text-sm text-gray-600">
          Halaman uji printer Bluetooth 58mm (RPP02N). Pairing printer dulu di pengaturan Bluetooth Android.
        </p>
      </div>

      {!supported && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          Browser ini belum mendukung Web Serial. Buka halaman ini di Chrome Android versi terbaru
          (bukan di dalam aplikasi APK).
        </div>
      )}

      {notice && (
        <div
          className={`rounded-lg border p-3 text-sm ${
            notice.type === "success"
              ? "border-green-300 bg-green-50 text-green-800"
              : "border-red-300 bg-red-50 text-red-800"
          }`}
        >
          {notice.message}
        </div>
      )}

      <section className="space-y-3 rounded-xl border bg-white p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">
            Printer: {connected ? <span className="text-green-700">tersambung</span> : <span className="text-gray-500">belum</span>}
          </span>
          {connected ? (
            <button type="button" onClick={handleDisconnect} disabled={busy} className="flex items-center gap-1 rounded-lg border px-3 py-2 text-sm">
              <Unplug size={16} /> Putus
            </button>
          ) : (
            <button type="button" onClick={handleConnect} disabled={busy || !supported} className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50">
              <Bluetooth size={16} /> Pilih printer
            </button>
          )}
        </div>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Kecepatan cetak</span>
          <select className={inputClass} value={speed} onChange={(event) => setSpeed(event.target.value)}>
            {Object.entries(PRINT_SPEEDS).map(([key, preset]) => (
              <option key={key} value={key}>{preset.label}</option>
            ))}
          </select>
          <span className="block text-xs text-gray-500">
            Jika printer mati di tengah cetak, pilih yang lebih pelan.
          </span>
        </label>
        <button type="button" onClick={handlePrintText} disabled={busy || !connected} className="flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50">
          <Type size={16} /> 1. Cetak teks tes
        </button>
        <button type="button" onClick={handlePrintSticker} disabled={busy || !connected} className="flex w-full items-center justify-center gap-2 rounded-lg bg-gray-900 px-3 py-3 text-sm font-semibold text-white disabled:opacity-50">
          <Printer size={18} /> 2. Cetak stiker contoh
        </button>
      </section>

      <section className="grid grid-cols-2 gap-3 rounded-xl border bg-white p-4">
        {[
          ["brand", "Brand"],
          ["size", "Size"],
          ["gsm", "GSM"],
          ["reamPerBox", "R/B"],
          ["bottom", "Bottom"],
          ["top", "Top"],
          ["itemId", "Item ID (isi QR)"],
        ].map(([key, label]) => (
          <label key={key} className="space-y-1 text-sm">
            <span className="font-medium">{label}</span>
            <input className={inputClass} value={form[key]} onChange={update(key)} />
          </label>
        ))}
      </section>

      <section className="rounded-xl border bg-white p-4">
        <p className="mb-2 text-sm font-semibold">Pratinjau (ukuran asli 384 titik)</p>
        <canvas ref={canvasRef} className="mx-auto block w-full max-w-[384px] border" />
        <p className="mt-2 break-all text-xs text-gray-500">Isi QR: {qrText}</p>
      </section>
    </div>
  );
}

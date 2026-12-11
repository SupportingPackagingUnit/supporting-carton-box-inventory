// Koneksi printer thermal Bluetooth (SPP/RFCOMM) lewat Web Serial API.
// Didukung Chrome Android 138+ dan Chrome desktop. Printer harus sudah
// di-pairing di pengaturan Bluetooth Android.

export const SPP_UUID = "00001101-0000-1000-8000-00805f9b34fb";

let activePort = null;

export function isWebSerialSupported() {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

export function isPrinterConnected() {
  return Boolean(activePort?.writable);
}

async function openPort(port) {
  if (!port.writable) {
    await port.open({ baudRate: 9600 });
  }
  activePort = port;
  return port;
}

// Coba sambung ulang ke printer yang pernah diizinkan, tanpa dialog.
export async function reconnectPrinter() {
  if (!isWebSerialSupported()) return null;
  if (isPrinterConnected()) return activePort;
  const ports = await navigator.serial.getPorts();
  if (!ports.length) return null;
  return openPort(ports[0]);
}

// Tampilkan dialog pilih printer (harus dipanggil dari klik tombol).
export async function choosePrinter() {
  if (!isWebSerialSupported()) {
    throw new Error("Browser ini belum mendukung Web Serial. Pakai Chrome Android versi terbaru.");
  }
  const port = await navigator.serial.requestPort({
    allowedBluetoothServiceClassIds: [SPP_UUID],
    filters: [{ bluetoothServiceClassId: SPP_UUID }],
  });
  return openPort(port);
}

export async function disconnectPrinter() {
  if (!activePort) return;
  try {
    await activePort.close();
  } finally {
    activePort = null;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendToPrinter(chunks, { delayMs = 30 } = {}) {
  const port = activePort ?? (await reconnectPrinter());
  if (!port?.writable) throw new Error("Printer belum tersambung.");
  const writer = port.writable.getWriter();
  try {
    for (const chunk of chunks) {
      await writer.write(chunk);
      if (delayMs) await sleep(delayMs);
    }
  } finally {
    writer.releaseLock();
  }
}

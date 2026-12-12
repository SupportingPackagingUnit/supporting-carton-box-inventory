// Ambil item_id dari isi QR: URL ".../scan?item=12" atau angka saja.
export function parseItemIdFromQr(text) {
  const raw = String(text || "").trim();
  if (/^\d+$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    const id = url.searchParams.get("item");
    if (id && /^\d+$/.test(id)) return id;
  } catch {
    // bukan URL
  }
  return null;
}

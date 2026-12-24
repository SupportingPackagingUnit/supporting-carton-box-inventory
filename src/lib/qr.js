// Isi QR berupa URL ".../scan?item=12". Label A4 menambah line, jumlah, posisi rak,
// dan kode label (k). Stiker lama hanya berisi item, dan tetap bisa di-scan.

const digits = (value) => (/^\d+$/.test(value || "") ? value : "");

export function labelFromParams(params) {
  const itemId = digits(params.get("item"));
  if (!itemId) return null;
  return {
    itemId,
    locationId: digits(params.get("loc")),
    positionId: digits(params.get("pos")),
    bottom: Number(digits(params.get("b")) || 0),
    top: Number(digits(params.get("t")) || 0),
    code: (params.get("k") || "").trim().slice(0, 80),
  };
}

export function labelParams({ itemId, locationId, positionId, bottom, top, code }) {
  const params = new URLSearchParams({ item: String(itemId) });
  if (!code) return params;
  if (locationId) params.set("loc", String(locationId));
  if (positionId) params.set("pos", String(positionId));
  params.set("b", String(Number(bottom) || 0));
  params.set("t", String(Number(top) || 0));
  params.set("k", code);
  return params;
}

export const labelQrText = (label) => `${window.location.origin}/scan?${labelParams(label)}`;

// { itemId, code, ... } atau null bila bukan QR CCBOX. code kosong = stiker lama.
export function parseLabelQr(text) {
  const raw = String(text || "").trim();
  if (/^\d+$/.test(raw)) return labelFromParams(new URLSearchParams({ item: raw }));
  try {
    return labelFromParams(new URL(raw).searchParams);
  } catch {
    return null;
  }
}

// Penanda waktu pendek supaya setiap cetakan label stok lama punya kode sendiri.
export const labelStamp = () => Math.floor(Date.now() / 1000).toString(36).toUpperCase();
export const stockLabelCode = (locationId, itemId) => `LN-${locationId}-${itemId}-${labelStamp()}`;

import qrcode from "qrcode-generator";

// Lebar cetak printer thermal 58mm (RPP02N) = 384 titik.
export const PRINT_WIDTH = 384;

const qtyFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

export function formatQty(value) {
  const number = Number(value);
  return Number.isFinite(number) ? qtyFormatter.format(number) : String(value ?? 0);
}

export function stickerQrText(itemId) {
  return `${window.location.origin}/scan?item=${encodeURIComponent(itemId)}`;
}

export function buildStickerTitle({ brand, size, gsm, reamPerBox }) {
  return [brand, size, gsm, reamPerBox ? `${reamPerBox} R/B` : ""]
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(" - ");
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(" ");
  const lines = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Gambar stiker ke canvas selebar 384 titik (hitam-putih).
 * Isi: judul item, Bottom, Top, QR, dan teks kecil di bawah QR.
 */
export function drawSticker(canvas, { title, bottom, top, qrText, footer }) {
  const ctx = canvas.getContext("2d");
  const margin = 8;
  const contentWidth = PRINT_WIDTH - margin * 2;

  // Hitung tinggi dulu.
  ctx.font = "bold 30px sans-serif";
  const titleLines = wrapText(ctx, title || "-", contentWidth);

  const qr = qrcode(0, "M");
  qr.addData(qrText || "-");
  qr.make();
  const modules = qr.getModuleCount();
  // QR ~26 mm: ukuran yang terbukti cepat dicetak dan terbaca kamera.
  const QR_TARGET = 220;
  const quiet = 4;
  const scale = Math.max(1, Math.floor(QR_TARGET / (modules + quiet * 2)));
  const qrSize = (modules + quiet * 2) * scale;

  const titleHeight = titleLines.length * 36;
  const qtyHeight = 2 * 44;
  const footerHeight = footer ? 30 : 0;
  const height = margin + titleHeight + 8 + qtyHeight + 8 + qrSize + footerHeight + 40;

  canvas.width = PRINT_WIDTH;
  canvas.height = height;

  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";

  let y = margin;
  ctx.font = "bold 30px sans-serif";
  ctx.textAlign = "center";
  for (const line of titleLines) {
    ctx.fillText(line, PRINT_WIDTH / 2, y);
    y += 36;
  }

  y += 4;
  ctx.fillRect(margin, y, contentWidth, 3);
  y += 8;

  ctx.textAlign = "left";
  ctx.font = "bold 36px sans-serif";
  ctx.fillText(`Bottom : ${formatQty(bottom ?? 0)}`, margin + 4, y);
  y += 44;
  ctx.fillText(`Top    : ${formatQty(top ?? 0)}`, margin + 4, y);
  y += 44 + 8;

  const qrX = Math.floor((PRINT_WIDTH - qrSize) / 2);
  for (let r = 0; r < modules; r += 1) {
    for (let c = 0; c < modules; c += 1) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(qrX + (c + quiet) * scale, y + (r + quiet) * scale, scale, scale);
      }
    }
  }
  y += qrSize;

  if (footer) {
    ctx.font = "20px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(footer, PRINT_WIDTH / 2, y);
  }

  return canvas;
}

/**
 * Ubah canvas menjadi perintah ESC/POS raster (GS v 0), dipecah per blok baris
 * supaya buffer printer murah tidak penuh.
 */
export const PRINT_SPEEDS = {
  normal: { label: "Normal", rowsPerChunk: 24, delayMs: 30 },
  pelan: { label: "Pelan", rowsPerChunk: 8, delayMs: 70 },
  sangatPelan: {
    label: "Sangat pelan (hemat daya)",
    rowsPerChunk: 4,
    delayMs: 110,
    // ESC 7 n1 n2 n3: batasi titik yang dipanaskan bersamaan supaya arus puncak kecil.
    heating: [1, 80, 6],
  },
};

export function canvasToEscPos(canvas, { rowsPerChunk = 24, feedLines = 4, heating = null } = {}) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const bytesPerRow = Math.ceil(width / 8);
  const pixels = ctx.getImageData(0, 0, width, height).data;

  const chunks = [];
  chunks.push(new Uint8Array([0x1b, 0x40])); // ESC @ (reset)
  if (heating) chunks.push(new Uint8Array([0x1b, 0x37, ...heating])); // ESC 7 (pengaturan pemanasan)

  for (let startRow = 0; startRow < height; startRow += rowsPerChunk) {
    const rows = Math.min(rowsPerChunk, height - startRow);
    const header = [0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8];
    const body = new Uint8Array(header.length + bytesPerRow * rows);
    body.set(header, 0);
    for (let r = 0; r < rows; r += 1) {
      const y = startRow + r;
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        if (pixels[i + 3] > 0 && lum < 128) {
          body[header.length + r * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    chunks.push(body);
  }

  chunks.push(new Uint8Array([0x1b, 0x64, feedLines])); // ESC d n (feed)
  return chunks;
}

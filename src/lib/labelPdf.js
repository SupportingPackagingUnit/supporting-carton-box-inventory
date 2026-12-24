import qrcode from "qrcode-generator";
import { labelQrText } from "./qr";

// Label A4 landscape: 1 label = 1 halaman, sebagai PDF atau SVG (pratinjau & cetak).
// Memakai font bawaan PDF (Helvetica-Bold), jadi tanpa file font dan tanpa library.

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const MARGIN = 28.35; // 10 mm
const USABLE_W = PAGE_W - 2 * MARGIN;
const CAP = 0.72; // tinggi huruf besar terhadap ukuran font
const LINE_GAP = 0.28; // jarak antar baris brand
const MAX_BRAND_LINES = 3;
const LINE_CODE_SIZE = 24;
const BRAND_H = 235;
const SPEC_H = 80;
const QTY_H = 56;
const QR_SIZE = 127.56; // 45 mm
const QR_GAP = 24;
const META_SIZE = 13;

// Lebar huruf Helvetica-Bold (per 1000) untuk kode 32-126 dan 160-255.
const WIDTHS_ASCII = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const WIDTHS_LATIN = [278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611, 722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556];

// Font bawaan PDF hanya mengenal huruf Latin; tanda baca "pintar" diganti yang biasa.
const toLatin = (value) => String(value ?? "")
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2010-\u2015]/g, "-")
  .replace(/\s+/g, " ")
  .trim()
  .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");

function textWidth(text) {
  let total = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    total += code >= 160 ? WIDTHS_LATIN[code - 160] : WIDTHS_ASCII[code - 32];
  }
  return total / 1000;
}

const fitSize = (text, height) => Math.min(USABLE_W / textWidth(text), height / CAP);

function splitInto(words, count) {
  if (count === 1) return [[words.join(" ")]];
  const result = [];
  for (let index = 1; index <= words.length - count + 1; index += 1) {
    for (const rest of splitInto(words.slice(index), count - 1)) {
      result.push([words.slice(0, index).join(" "), ...rest]);
    }
  }
  return result;
}

// Pilih pembagian baris yang membuat brand paling besar. Baris tambahan hanya
// dipakai bila hurufnya jadi minimal 20% lebih besar. "( BOTTOM )" tidak dipecah.
export function layoutBrand(brand) {
  const words = toLatin(brand).match(/\([^)]*\)\S*|\S+/g) || ["-"];
  let best = null;
  for (let count = 1; count <= Math.min(MAX_BRAND_LINES, words.length); count += 1) {
    const heightLimit = BRAND_H / (count * CAP + (count - 1) * LINE_GAP);
    for (const lines of splitInto(words, count)) {
      const size = Math.min(USABLE_W / Math.max(...lines.map(textWidth)), heightLimit);
      const needed = !best ? 0 : best.size * (count > best.lines.length ? 1.2 : 1.001);
      if (size > needed) best = { size, lines };
    }
  }
  return best;
}

const qtyText = (value) => (Number(value) > 0 ? Number(value).toLocaleString("id-ID") : "-");

function reamText(value) {
  const text = toLatin(value);
  return /^\d+([.,]\d+)?$/.test(text) ? `${text}R` : text;
}

// label: { line, brand, size, gsm, ream, bottom, top, note?, code, itemId, locationId, positionId }
// Label dengan kode mendapat QR di pojok kanan bawah, jumlahnya ditulis di kiri QR.
// Koordinat mengikuti PDF: titik nol di kiri bawah.
function layoutLabel(label) {
  const texts = [];
  const addText = (text, size, x, y) => texts.push({ text, size, x, y });
  const lineCode = toLatin(label.line);
  const lineY = PAGE_H - MARGIN - LINE_CODE_SIZE * CAP;
  addText(lineCode, LINE_CODE_SIZE, PAGE_W - MARGIN - textWidth(lineCode) * LINE_CODE_SIZE, lineY);

  let qr = null;
  let floor = MARGIN;
  if (label.code) {
    addText(toLatin([label.code, label.note].filter(Boolean).join("  |  ")), META_SIZE, MARGIN, lineY + 4);
    const code = qrcode(0, "M");
    code.addData(labelQrText(label));
    code.make();
    qr = { code, size: QR_SIZE, x: PAGE_W - MARGIN - QR_SIZE, y: MARGIN };
    const rows = [`Bottom : ${qtyText(label.bottom)}`, `Top : ${qtyText(label.top)}`];
    const size = Math.min((USABLE_W - QR_SIZE - QR_GAP) / Math.max(...rows.map(textWidth)), 50 / CAP);
    addText(rows[0], size, MARGIN, MARGIN + QR_SIZE - size * CAP - 4);
    addText(rows[1], size, MARGIN, MARGIN + 6);
    floor = MARGIN + QR_SIZE;
  }

  const brand = layoutBrand(label.brand);
  const spec = [toLatin(label.size), toLatin(label.gsm), reamText(label.ream)].filter(Boolean).join(" - ") || "-";
  const blocks = [
    { ...brand, gap: brand.size * LINE_GAP },
    { lines: [spec], size: fitSize(spec, SPEC_H), gap: 0 },
  ];
  if (!label.code) {
    const qty = `Bottom : ${qtyText(label.bottom)}   Top : ${qtyText(label.top)}`;
    blocks.push({ lines: [qty], size: fitSize(qty, QTY_H), gap: 0 });
  }

  // Sisa ruang dibagi rata di antara blok supaya halaman terisi seimbang.
  const top = lineY - 18;
  const used = blocks.reduce((sum, block) => sum + block.lines.length * block.size * CAP + (block.lines.length - 1) * block.gap, 0);
  const space = (top - floor - used) / blocks.length;
  let y = top - space / 2;
  blocks.forEach((block, blockIndex) => {
    if (blockIndex) y -= space;
    block.lines.forEach((text, lineIndex) => {
      if (lineIndex) y -= block.gap;
      y -= block.size * CAP;
      addText(text, block.size, (PAGE_W - textWidth(text) * block.size) / 2, y);
    });
  });
  return { texts, qr };
}

// Kotak hitam QR, digabung per baris: [kolom, baris dari atas, panjang].
function qrRuns(code) {
  const count = code.getModuleCount();
  const runs = [];
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      const start = col;
      while (col < count && code.isDark(row, col)) col += 1;
      if (col > start) runs.push([start, row, col - start]);
    }
  }
  return runs;
}

function pageContent(label) {
  const { texts, qr } = layoutLabel(label);
  const commands = texts.map(({ text, size, x, y }) => (
    `BT /F1 ${size.toFixed(2)} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${text.replace(/([\\()])/g, "\\$1")}) Tj ET`
  ));
  if (qr) {
    const cell = qr.size / qr.code.getModuleCount();
    const rects = qrRuns(qr.code).map(([col, row, length]) => (
      `${(qr.x + col * cell).toFixed(3)} ${(qr.y + qr.size - (row + 1) * cell).toFixed(3)} ${(length * cell).toFixed(3)} ${cell.toFixed(3)} re`
    ));
    commands.push(...rects, "f");
  }
  return commands.join("\n");
}

const escapeXml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function labelSvg(label) {
  const { texts, qr } = layoutLabel(label);
  const parts = texts.map(({ text, size, x, y }) => (
    `<text x="${x.toFixed(2)}" y="${(PAGE_H - y).toFixed(2)}" font-size="${size.toFixed(2)}" textLength="${(textWidth(text) * size).toFixed(2)}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${escapeXml(text)}</text>`
  ));
  if (qr) {
    const cell = qr.size / qr.code.getModuleCount();
    const path = qrRuns(qr.code).map(([col, row, length]) => `M${col} ${row}h${length}v1h-${length}z`).join("");
    parts.push(`<path shape-rendering="crispEdges" transform="translate(${qr.x.toFixed(2)} ${(PAGE_H - qr.y - qr.size).toFixed(2)}) scale(${cell.toFixed(4)})" d="${path}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Helvetica, Arial, sans-serif" font-weight="700" fill="#000">${parts.join("")}</svg>`;
}

const PRINT_ID = "label-print";

export function clearLabelPrint() {
  document.getElementById(PRINT_ID)?.remove();
}

// Buka dialog cetak HP/komputer: saat dicetak hanya label yang tampil, 1 label = 1 lembar.
export function printLabels(labels) {
  clearLabelPrint();
  const root = document.createElement("div");
  root.id = PRINT_ID;
  root.innerHTML = `<style>
    #${PRINT_ID} { display: none; }
    @page { size: A4 landscape; margin: 0; }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
      body > *:not(#${PRINT_ID}) { display: none !important; }
      #${PRINT_ID} { display: block; }
      #${PRINT_ID} svg { display: block; width: 297mm; height: 209.5mm; break-after: page; }
      #${PRINT_ID} svg:last-child { break-after: auto; }
    }
  </style>${labels.map(labelSvg).join("")}`;
  document.body.append(root);
  window.print();
}

export function buildLabelPdf(labels) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${labels.length} /Kids [${labels.map((_, index) => `${4 + index * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  labels.forEach((label, index) => {
    const content = pageContent(label);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  });

  // Semua karakter <= 0xFF, jadi panjang string = jumlah byte.
  const parts = ["%PDF-1.4\n"];
  let offset = parts[0].length;
  const offsets = objects.map((body, index) => {
    const start = offset;
    const text = `${index + 1} 0 obj\n${body}\nendobj\n`;
    parts.push(text);
    offset += text.length;
    return start;
  });
  parts.push(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    offsets.map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join(""),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
  );
  const bytes = Uint8Array.from(parts.join(""), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: "application/pdf" });
}

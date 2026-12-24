// Menu berbagi bawaan HP (WhatsApp, Gmail, dll). Tidak semua browser mendukung kirim file.
export const canShareFiles = (() => {
  try {
    return Boolean(navigator.canShare?.({ files: [new File([""], "label.pdf", { type: "application/pdf" })] }));
  } catch {
    return false;
  }
})();

export async function sharePdf(blob, filename) {
  try {
    // Tanpa title/text: sebagian aplikasi mengirim teksnya saja dan membuang filenya.
    await navigator.share({ files: [new File([blob], filename, { type: "application/pdf" })] });
  } catch (error) {
    // AbortError = pengguna menutup menu berbagi, bukan kegagalan.
    if (error.name === "AbortError") return;
    throw new Error("PDF tidak bisa dibagikan dari browser ini. Download dulu, lalu kirim filenya dari WhatsApp atau email.", { cause: error });
  }
}

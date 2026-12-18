import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Id unik setiap build. Ditulis juga ke /version.json agar aplikasi yang
// sudah terbuka bisa tahu bila ada versi baru di server.
const BUILD_VERSION = String(Date.now());

const versionFilePlugin = {
  name: "version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "version.json",
      source: JSON.stringify({ version: BUILD_VERSION }),
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), versionFilePlugin],
  define: {
    __BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
    // Penanda versi agar mudah dicek apakah HP sudah memuat versi terbaru.
    __BUILD_ID__: JSON.stringify(
      new Date().toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    ),
  },
  preview: {
    allowedHosts: true,
  },
});

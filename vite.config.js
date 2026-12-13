import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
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

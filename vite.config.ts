import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Sous-chemin de publication (ex. /Diagrams/ pour GitHub Pages)
  base: process.env.VITE_BASE || "/",
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
});

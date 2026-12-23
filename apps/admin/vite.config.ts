import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/admin/",
  plugins: [react(), tailwind()],
  server: { port: 5174, strictPort: true, host: true, proxy: { "/api": process.env.API_PROXY ?? "http://localhost:5000" } },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
});

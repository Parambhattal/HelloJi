import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const target = process.env.API_PROXY ?? "http://localhost:5000";
const proxy = { "/api": target, "/socket.io": { target, ws: true } };
export default defineConfig({
  plugins: [react(), tailwind()],
  server: { port: 5173, strictPort: true, host: true, proxy },
  preview: { port: 4173, proxy },
  worker: { format: "es" },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});

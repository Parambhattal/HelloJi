import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express, { type Express, type NextFunction, type Request, type Response } from "express";

// From src/ or dist/ inside apps/server, ../../ reaches apps/ either way.
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const WEB = at("../../web/dist/");
const ADMIN = at("../../admin/dist/");

const PERMISSIONS = "camera=(self), microphone=(self), fullscreen=(self), picture-in-picture=(self), geolocation=(), display-capture=(), payment=(), usb=()";

// Same policy nginx sends for the frontends (infrastructure/nginx/snippets/security-headers.conf).
// wasm-unsafe-eval lets background blur's WebAssembly run; it doesn't allow JavaScript eval.
function spaHeaders(req: Request, res: Response) {
  const host = String(req.headers.host ?? "").replace(/[^\w.:-]/g, "");
  res.setHeader("Content-Security-Policy", `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' ws://${host} wss://${host}; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`);
  res.setHeader("Permissions-Policy", PERMISSIONS);
  res.setHeader("X-Frame-Options", "DENY");
  if (req.path.startsWith("/assets/") || req.path.startsWith("/admin/assets/")) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
}

const wantsHtml = (req: Request) => req.method === "GET" && req.accepts("html");
const isApi = (req: Request) => req.path.startsWith("/api") || req.path.startsWith("/socket.io");

// Serves the built web and admin apps when their dist folders exist, so a single
// Node process can host everything (Render, a VPS, anywhere). In dev, Vite on
// :5173/:5174 is used instead and this simply finds no dist folders.
export function mountSpa(app: Express) {
  const web = existsSync(WEB), admin = existsSync(ADMIN);
  if (!web && !admin) return;

  app.use((req, res, next) => { if (!isApi(req)) spaHeaders(req, res); next(); });

  if (admin) {
    app.use("/admin", express.static(ADMIN));
    app.use("/admin", (req: Request, res: Response, next: NextFunction) => {
      if (req.path === "/" && wantsHtml(req)) { res.setHeader("X-Robots-Tag", "noindex"); res.setHeader("Cache-Control", "no-cache"); }
      wantsHtml(req) ? res.sendFile("index.html", { root: ADMIN }) : next();
    });
  }
  if (web) {
    app.use(express.static(WEB));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (!wantsHtml(req) || isApi(req)) return next();
      res.sendFile("index.html", { root: WEB });
    });
  }
}

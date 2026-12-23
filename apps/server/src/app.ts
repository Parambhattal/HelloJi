import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { errorHandler, ok, timing } from "./middleware";
import { admin } from "./routes/admin";
import { auth } from "./routes/auth";
import { publicApi } from "./routes/public";
import { mountSpa } from "./spa";
import { db } from "./services/db";
import { redis, redisReady } from "./services/redis.service";
import { AppError } from "./utils/errors";

let draining = false;
export const startDraining = () => { draining = true; };

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  // Request logs leave out IP addresses, cookies and query strings.
  app.use(pinoHttp({ logger, autoLogging: { ignore: (r) => r.url === "/healthz" || r.url === "/readyz" }, customLogLevel: (_q, r, e) => (e || r.statusCode >= 500 ? "error" : "debug"), serializers: { req: (r) => ({ method: r.method, path: String(r.url).split("?")[0] }), res: (r) => ({ status: r.statusCode }) } }));
  app.use(cookieParser(), express.json({ limit: "50kb" }), timing);

  app.get("/healthz", (_req, res) => ok(res, "Alive"));
  app.get("/readyz", async (_req, res, next) => {
    try {
      if (draining || !redisReady()) throw new Error("not ready");
      await Promise.all([db.$queryRaw`select 1`, redis.ping()]);
      ok(res, "Ready");
    } catch { next(new AppError("NOT_READY", "Not ready", 503)); }
  });
  app.use("/api/v1", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  app.use("/api/v1/auth", auth);
  app.use("/api/v1/admin", admin);
  app.use("/api/v1", publicApi);
  mountSpa(app);
  app.use((_req, _res, next) => next(new AppError("NOT_FOUND", "Nothing here.", 404)));
  app.use(errorHandler);
  return app;
}

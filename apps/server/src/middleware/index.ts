import { CSRF_HEADER } from "@helloji/shared-config";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { z, ZodType } from "zod";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { httpDuration } from "../services/metrics";
import { rateLimit, redisReady } from "../services/redis.service";
import { assertMayChat, loadActor, type Actor } from "../services/session.service";
import { ACCESS_COOKIE, verifyAccess } from "../services/token.service";
import { networkHash } from "../utils/crypto";
import { AppError, unavailable } from "../utils/errors";

declare global {
  namespace Express {
    interface Request { actor?: Actor }
  }
}

export function ok(res: Response, message: string, data: unknown = null, status = 200) {
  res.status(status).json({ success: true, message, data, error: null });
}
export const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res, next) => { fn(req, res).catch(next); };

export function body<S extends ZodType>(req: Request, schema: S): z.output<S> {
  const r = schema.safeParse(req.body ?? {});
  if (!r.success) throw new AppError("VALIDATION_FAILED", r.error.issues[0]?.message ?? "Check what you entered.", 400, r.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })));
  return r.data;
}
export const network = (req: Request) => networkHash(req.ip ?? "0.0.0.0");

export const limit = (action: string, max: number, windowMs: number): RequestHandler => (req, _res, next) => {
  rateLimit(`n_${network(req)}`, `http:${action}`, max, windowMs).then(() => next(), next);
};

/** A cross-site form can't set a custom header, and a cross-site fetch that does fails the CORS preflight. */
export const csrf: RequestHandler = (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  const originOk = !origin || env.CORS_ORIGIN.includes(origin) || origin === new URL(env.APP_URL).origin;
  next(req.headers[CSRF_HEADER] && originOk ? undefined : new AppError("CSRF", "That request was refused.", 403));
};

async function attach(req: Request): Promise<Actor | null> {
  const id = verifyAccess(req.cookies?.[ACCESS_COOKIE]);
  const actor = id ? await loadActor(id) : null;
  if (actor) req.actor = actor;
  return actor;
}
export const optionalSession: RequestHandler = (req, _res, next) => { attach(req).then(() => next(), next); };
export const requireSession: RequestHandler = (req, _res, next) => {
  attach(req).then((a) => next(a ? undefined : new AppError("UNAUTHENTICATED", "Start a session first.", 401)), next);
};
/** Signed in or guest, past the age check, and not banned. */
export const requireChatter: RequestHandler = (req, _res, next) => {
  attach(req).then(async (a) => {
    if (!a) throw new AppError("UNAUTHENTICATED", "Start a session first.", 401);
    await assertMayChat(a);
    next();
  }).catch(next);
};
export const requireUser: RequestHandler = (req, _res, next) => {
  attach(req).then((a) => next(a?.kind === "user" ? undefined : new AppError("ACCOUNT_REQUIRED", "Sign in to do that.", 401)), next);
};

export const timing: RequestHandler = (req, res, next) => {
  const end = httpDuration.startTimer({ method: req.method });
  res.on("finish", () => end({ route: req.route ? `${req.baseUrl}${req.route.path}` : "unmatched", status: res.statusCode }));
  next();
};

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (typeof err === "object" && err && "type" in err && String(err.type).startsWith("entity.")) e = new AppError("BAD_REQUEST", "That request couldn't be read.", 400);
  else {
    logger.error({ err, path: req.path }, "request failed");
    e = redisReady() ? new AppError("INTERNAL", "Something went wrong on our side. Try again.", 500) : unavailable();
  }
  if (e.retryAfterMs) res.setHeader("Retry-After", Math.ceil(e.retryAfterMs / 1000));
  res.status(e.status).json({ success: false, message: e.message, data: null, error: { code: e.code, details: e.details } });
}

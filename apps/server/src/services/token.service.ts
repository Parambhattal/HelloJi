import { randomUUID } from "node:crypto";
import type { CookieOptions, Response } from "express";
import jwt from "jsonwebtoken";
import { env, isProd } from "../config/env";
import { hmac, randomToken } from "../utils/crypto";
import { AppError } from "../utils/errors";
import { db } from "./db";

export const ACCESS_COOKIE = "hj_at";
export const REFRESH_COOKIE = "hj_rt";
const REUSE_GRACE_MS = 10_000;

export const cookieBase = (): CookieOptions => ({ httpOnly: true, secure: isProd, sameSite: "lax", domain: env.COOKIE_DOMAIN });
const hashRefresh = (t: string) => hmac(env.JWT_REFRESH_SECRET, t);

export const signAccess = (actorId: string) =>
  jwt.sign({}, env.JWT_ACCESS_SECRET, { subject: actorId, audience: "helloji", algorithm: "HS256", expiresIn: env.ACCESS_TOKEN_TTL_SECONDS });

export function verifyAccess(token: string | undefined): string | null {
  if (!token) return null;
  try {
    const p = jwt.verify(token, env.JWT_ACCESS_SECRET, { audience: "helloji", algorithms: ["HS256"] });
    return typeof p === "object" && p.sub ? p.sub : null;
  } catch {
    return null;
  }
}

const setAccess = (res: Response, actorId: string) =>
  res.cookie(ACCESS_COOKIE, signAccess(actorId), { ...cookieBase(), path: "/", maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000 });

export async function issueTokens(res: Response, actorId: string, familyId: string = randomUUID()) {
  const token = randomToken();
  const id = actorId.slice(2);
  const maxAge = env.REFRESH_TOKEN_TTL_DAYS * 86400_000;
  await db.refreshToken.create({
    data: { tokenHash: hashRefresh(token), familyId, expiresAt: new Date(Date.now() + maxAge), ...(actorId.startsWith("u_") ? { userId: id } : { guestId: id }) },
  });
  setAccess(res, actorId);
  res.cookie(REFRESH_COOKIE, token, { ...cookieBase(), path: "/api/v1/auth", maxAge });
}

export async function rotateTokens(res: Response, token: string | undefined): Promise<string> {
  const denied = new AppError("UNAUTHENTICATED", "Your session has ended. Start again.", 401);
  if (!token) throw denied;
  const row = await db.refreshToken.findUnique({ where: { tokenHash: hashRefresh(token) } });
  if (!row || row.revokedAt || row.expiresAt < new Date()) throw denied;
  const actorId = row.userId ? `u_${row.userId}` : `g_${row.guestId}`;
  const claimed = await db.refreshToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count === 0) {
    const used = (await db.refreshToken.findUnique({ where: { id: row.id } }))?.usedAt;
    // Two tabs refreshing together is normal; an old token turning up later means it was copied.
    if (used && Date.now() - used.getTime() < REUSE_GRACE_MS) {
      setAccess(res, actorId);
      return actorId;
    }
    await db.refreshToken.updateMany({ where: { familyId: row.familyId }, data: { revokedAt: new Date() } });
    throw denied;
  }
  await issueTokens(res, actorId, row.familyId);
  return actorId;
}

export async function revokeByToken(token: string | undefined) {
  if (!token) return;
  const row = await db.refreshToken.findUnique({ where: { tokenHash: hashRefresh(token) } });
  if (row) await db.refreshToken.updateMany({ where: { familyId: row.familyId }, data: { revokedAt: new Date() } });
}
export function clearCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...cookieBase(), path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...cookieBase(), path: "/api/v1/auth" });
}

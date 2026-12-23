import { randomBytes } from "node:crypto";
import { ROLE_PERMISSIONS } from "@helloji/shared-config";
import type { AdminPermission, AdminRole } from "@helloji/shared-types";
import type { CookieOptions, NextFunction, Request, RequestHandler, Response } from "express";
import { env } from "../config/env";
import type { Prisma } from "../generated/prisma/client";
import { base32, base32Decode, decrypt, encrypt, randomToken, sha256, verifyTotp } from "../utils/crypto";
import { AppError } from "../utils/errors";
import { checkPassword } from "./account.service";
import { db } from "./db";
import { httpDuration, registry } from "./metrics";
import { onlineCount } from "./presence.service";
import { keys, rateLimit, redis } from "./redis.service";
import { cookieBase } from "./token.service";

export const ADMIN_COOKIE = "hj_admin";
const SESSION_SECONDS = 8 * 3600, IDLE_SECONDS = 1800;
export interface AdminIdentity { id: string; email: string; role: AdminRole }
declare global {
  namespace Express {
    interface Request { admin?: AdminIdentity }
  }
}
export const adminCookie = (): CookieOptions => ({ ...cookieBase(), sameSite: "strict", path: "/api/v1/admin", maxAge: SESSION_SECONDS * 1000 });
const sessionKey = (token: string) => `admin-session:${sha256(token)}`;

export const audit = (adminId: string | null, action: string, target = "", metadata: Prisma.InputJsonObject = {}) => db.auditLog.create({ data: { adminId, action, target, metadata } });

/** Password first, then a code from an authenticator app. Without MFA set up, the only thing a login gets is the setup key. */
export async function adminLogin(p: { email: string; password: string; code?: string }) {
  await rateLimit(p.email, "admin-login", 10, 15 * 60_000);
  const a = await db.adminUser.findUnique({ where: { email: p.email } });
  if (!(await checkPassword(a?.passwordHash, p.password)) || !a?.active) {
    if (a) await audit(a.id, "admin.login_failed");
    throw new AppError("INVALID_CREDENTIALS", "That email and password don't match.", 401);
  }
  if (!a.mfaEnabledAt && !p.code) {
    const secret = a.mfaSecret ? decrypt(a.mfaSecret) : base32(randomBytes(20));
    if (!a.mfaSecret) await db.adminUser.update({ where: { id: a.id }, data: { mfaSecret: encrypt(secret) } });
    return { step: "enroll" as const, secret, uri: `otpauth://totp/HelloJi:${encodeURIComponent(a.email)}?secret=${secret}&issuer=HelloJi` };
  }
  if (!p.code || !a.mfaSecret) return { step: "code" as const };
  const step = verifyTotp(base32Decode(decrypt(a.mfaSecret)), p.code);
  // A code works once, even inside its 30 seconds.
  if (step === null || (await redis.set(`admin-totp:${a.id}:${step}`, 1, "EX", 120, "NX")) !== "OK") {
    await audit(a.id, "admin.mfa_failed");
    throw new AppError("INVALID_CODE", "That code isn't right. Use the newest one from your app.", 401);
  }
  const token = randomToken();
  await redis.set(sessionKey(token), JSON.stringify({ id: a.id, startedAt: Date.now() }), "EX", IDLE_SECONDS);
  await db.adminUser.update({ where: { id: a.id }, data: { lastLoginAt: new Date(), mfaEnabledAt: a.mfaEnabledAt ?? new Date() } });
  await audit(a.id, a.mfaEnabledAt ? "admin.login" : "admin.mfa_enrolled");
  return { step: "done" as const, token };
}
export const adminLogout = (token?: string) => (token ? redis.del(sessionKey(token)) : Promise.resolve(0));

async function identify(req: Request): Promise<AdminIdentity> {
  const denied = new AppError("UNAUTHENTICATED", "Sign in to continue.", 401);
  const token = req.cookies?.[ADMIN_COOKIE];
  const raw = token ? await redis.get(sessionKey(token)) : null;
  if (!raw) throw denied;
  const s = JSON.parse(raw) as { id: string; startedAt: number };
  if (Date.now() - s.startedAt > SESSION_SECONDS * 1000) throw denied;
  // Role and status are read every time, so a demotion or deactivation applies to the very next click.
  const a = await db.adminUser.findUnique({ where: { id: s.id } });
  if (!a?.active || !a.mfaEnabledAt) throw denied;
  await redis.expire(sessionKey(token), IDLE_SECONDS);
  return { id: a.id, email: a.email, role: a.role };
}
export const requireAdmin: RequestHandler = (req: Request, _res: Response, next: NextFunction) => { identify(req).then((a) => { req.admin = a; next(); }, next); };
export const can = (role: AdminRole, p: AdminPermission) => ROLE_PERMISSIONS[role].includes(p);
export const permit = (p: AdminPermission): RequestHandler => (req, _res, next) => next(req.admin && can(req.admin.role, p) ? undefined : new AppError("FORBIDDEN", "Your role doesn't allow that.", 403));

const num = (h: Record<string, string>, k: string) => Number(h[k] ?? 0);
function summarise(day: string, h: Record<string, string>) {
  const matches = num(h, "matches"), connected = num(h, "connected"), failed = num(h, "connectFailed");
  return {
    day, matches, connected, video: num(h, "matches:video"), voice: num(h, "matches:voice"), text: num(h, "matches:text"), reports: num(h, "reports"), messagesBlocked: num(h, "messagesBlocked"),
    averageWaitMs: num(h, "waiters") ? Math.round(num(h, "waitMs") / num(h, "waiters")) : null,
    connectionSuccess: connected + failed ? connected / (connected + failed) : null,
    dropRate: connected ? num(h, "dropped") / connected : null,
    reportRate: connected ? num(h, "reports") / connected : null,
  };
}
export async function overview() {
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 86400_000).toISOString().slice(0, 10));
  const [online, active, v, a, t, pendingReports, pendingAppeals, series, ...stats] = await Promise.all([
    onlineCount(), redis.zcard(keys.matches), ...keys.queues.map((q) => redis.zcard(q)),
    db.report.count({ where: { status: "pending" } }), db.appeal.count({ where: { status: "pending" } }), redis.lrange("metrics:series", -2880, -1),
    ...days.map((d) => redis.hgetall(keys.stats(d))),
  ]) as [number, number, number, number, number, number, number, string[], ...Record<string, string>[]];
  const step = Math.max(1, Math.ceil(series.length / 240));
  return {
    online, active, waiting: { video: v, voice: a, text: t }, pendingReports, pendingAppeals,
    series: series.filter((_, i) => i % step === 0 || i === series.length - 1).map((s) => JSON.parse(s)), days: days.map((d, i) => summarise(d, stats[i] ?? {})),
  };
}

/** p95 across all routes, estimated from the histogram of the process that answers. */
async function latencyP95() {
  const values = (await httpDuration.get()).values.filter((x) => x.metricName?.endsWith("_bucket"));
  const byLe = new Map<number, number>();
  for (const x of values) { const raw = (x.labels as { le?: string | number }).le, le = raw === "+Inf" ? Infinity : Number(raw); byLe.set(le, (byLe.get(le) ?? 0) + x.value); }
  const total = byLe.get(Infinity) ?? 0;
  return total ? ([...byLe].sort(([x], [y]) => x - y).find(([, c]) => c >= total * 0.95)?.[0] ?? null) : null;
}
async function turnStatus() {
  if (!env.TURN_METRICS_URL) return { configured: false as const };
  try {
    const text = await (await fetch(env.TURN_METRICS_URL, { signal: AbortSignal.timeout(2000) })).text();
    const sum = (n: string) => [...text.matchAll(new RegExp(`^${n}(?:\\{[^}]*\\})? ([\\d.e+]+)`, "gm"))].reduce((s, m) => s + Number(m[1]), 0);
    return { configured: true as const, up: true, sentBytes: sum("turn_total_traffic_sentb"), receivedBytes: sum("turn_total_traffic_rcvb"), allocations: sum("turn_total_allocations") };
  } catch {
    return { configured: true as const, up: false };
  }
}
export async function health() {
  const timed = async (fn: () => Promise<unknown>) => { const s = performance.now(); try { await fn(); return { up: true, ms: Math.round(performance.now() - s) }; } catch { return { up: false, ms: null }; } };
  const [postgres, redisState, turn, p95] = await Promise.all([timed(() => db.$queryRaw`select 1`), timed(() => redis.ping()), turnStatus(), latencyP95()]);
  const mem = process.memoryUsage(), cpu = await registry.getSingleMetric("process_cpu_seconds_total")?.get();
  return { postgres, redis: redisState, turn, apiP95Seconds: p95 === Infinity ? null : p95, server: { uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576), cpuSeconds: Math.round(cpu?.values[0]?.value ?? 0) } };
}

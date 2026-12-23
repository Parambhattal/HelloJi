import type { Mode } from "@helloji/shared-types";
import { Redis } from "ioredis";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { AppError } from "../utils/errors";
import { scripts } from "./lua";

type Scripted = { [K in keyof typeof scripts]: (...args: (string | number)[]) => Promise<string | number> };

/** Fails fast when Redis is down, so matchmaking pauses instead of piling up requests. */
export const redis = new Redis(env.REDIS_URL, {
  enableOfflineQueue: false, maxRetriesPerRequest: 1, connectTimeout: 5000, lazyConnect: true,
  retryStrategy: (n) => Math.min(n * 200, 3000), scripts,
}) as Redis & Scripted;
redis.on("error", (err) => logger.warn({ err: err.message }, "redis error"));

/** Separate connections for pub/sub and BullMQ, which need to wait through outages. */
export const redisConnection = () => {
  const c = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  c.on("error", () => {});
  return c;
};
export const redisReady = () => redis.status === "ready";

export const keys = {
  presence: "presence:online",
  deadlines: "matches:deadlines",
  matches: "matches:active",
  disconnects: "disconnects",
  session: (id: string) => `session:${id}`,
  queue: (m: Mode) => `queue:${m}`,
  queues: ["queue:video", "queue:voice", "queue:text"] as const,
  match: (id: string) => `match:${id}`,
  active: (id: string) => `user:active-match:${id}`,
  recent: (id: string) => `recent-matches:${id}`,
  blocks: (id: string) => `blocks:${id}`,
  log: (id: string) => `match-log:${id}`,
  typing: (m: string, id: string) => `typing:${m}:${id}`,
  room: (code: string) => `room:${code}`,
  stats: (day = new Date().toISOString().slice(0, 10)) => `stats:day:${day}`,
};

export async function rateLimit(id: string, action: string, max: number, windowMs: number) {
  const wait = Number(await redis.hjRateLimit(`rate-limit:${id}:${action}`, Math.ceil(max * env.RATE_LIMIT_SCALE), windowMs));
  if (wait > 0) throw new AppError("RATE_LIMITED", "You're doing that too quickly. Wait a moment and try again.", 429, undefined, wait);
}

/** Runs fn on exactly one process at a time. */
export async function withLock(name: string, ttlMs: number, fn: () => Promise<void>) {
  const token = Math.random().toString(36);
  if ((await redis.set(`lock:${name}`, token, "PX", ttlMs, "NX")) !== "OK") return;
  try {
    await fn();
  } finally {
    await redis.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end", 1, `lock:${name}`, token).catch(() => {});
  }
}

export const bumpStat = (field: string, by = 1) => {
  const key = keys.stats();
  redis.pipeline().hincrby(key, field, Math.round(by)).expire(key, 40 * 86400).exec().catch(() => {});
};

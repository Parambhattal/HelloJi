import type { MatchPreferences, Mode } from "@helloji/shared-types";
import { env } from "../config/env";
import { AppError } from "../utils/errors";
import { db } from "./db";
import { reserve, type ReserveSide } from "./match.service";
import { emitTo } from "./realtime";
import { keys, redis } from "./redis.service";
import { scorePair } from "./scoring";
import { getMatchmakingSettings } from "./settings.service";

const BATCH = 200;
const MODES: Mode[] = ["video", "voice", "text"];
export const modeEnabled = (m: Mode) => ({ video: env.ENABLE_VIDEO_CHAT, voice: env.ENABLE_VOICE_CHAT, text: env.ENABLE_TEXT_CHAT })[m];

/** Mirrors saved blocks into Redis, where the reserve script checks them. */
export async function syncBlocks(actorId: string) {
  const rows = await db.block.findMany({ where: { blockerId: actorId }, select: { blockedId: true } });
  const p = redis.pipeline().del(keys.blocks(actorId));
  if (rows.length) p.sadd(keys.blocks(actorId), ...rows.map((r) => r.blockedId)).expire(keys.blocks(actorId), 86400);
  await p.exec();
}

export async function joinQueue(actorId: string, mode: Mode, prefs: MatchPreferences): Promise<number> {
  if (!modeEnabled(mode)) throw new AppError("MODE_DISABLED", "That mode is turned off right now.", 403);
  const r = await redis.hjEnqueue(keys.session(actorId), keys.active(actorId), ...keys.queues, actorId, mode, JSON.stringify(prefs), Date.now());
  if (r === "NO_SESSION") throw new AppError("SESSION_NOT_READY", "Reconnecting. Try again in a second.", 409);
  if (r === "IN_MATCH") throw new AppError("ALREADY_IN_MATCH", "You're already in a conversation.", 409);
  const joinedAt = Number(await redis.zscore(keys.queue(mode), actorId));
  emitTo(actorId, "queue:joined", { mode, joinedAt });
  await findMatchFor(actorId, mode);
  return joinedAt;
}

/** Back into the queue after a conversation, with the same settings. Safe to call twice. */
export async function requeue(actorId: string) {
  const [mode, prefs] = await redis.hmget(keys.session(actorId), "mode", "prefs");
  if (!mode || !prefs) return;
  try {
    await joinQueue(actorId, mode as Mode, JSON.parse(prefs) as MatchPreferences);
  } catch (e) {
    if (!(e instanceof AppError && (e.code === "ALREADY_IN_MATCH" || e.code === "SESSION_NOT_READY"))) throw e;
  }
}
export const leaveQueue = (actorId: string) => redis.hjDequeue(keys.session(actorId), ...keys.queues, actorId);

interface Waiting extends ReserveSide {
  notice: string | null;
}
async function loadWaiting(ids: string[]): Promise<Waiting[]> {
  if (!ids.length) return [];
  const p = redis.pipeline();
  for (const id of ids) p.hmget(keys.session(id), "prefs", "joinedAt", "rev", "state", "notice");
  const rows = (await p.exec()) ?? [];
  return rows.flatMap(([, v], i) => {
    const [prefs, joinedAt, rev, state, notice] = v as (string | null)[];
    return prefs && rev && state === "QUEUED" ? [{ id: ids[i]!, prefs: JSON.parse(prefs) as MatchPreferences, joinedAt: Number(joinedAt), rev, notice: notice ?? null }] : [];
  });
}
const recentOf = async (id: string) => new Set(await redis.zrange(keys.recent(id), 0, -1));

/** Tries candidates best-first. Losing a race for one simply moves on to the next. */
async function matchOne(me: Waiting, pool: Waiting[], mode: Mode): Promise<string | null> {
  const [settings, recent] = [await getMatchmakingSettings(), await recentOf(me.id)];
  const now = Date.now();
  const ranked = pool
    .map((c) => ({ c, ...scorePair(me, c, settings, now, recent.has(c.id)) }))
    .filter((r) => r.acceptable)
    .sort((x, y) => y.score - x.score || x.c.joinedAt - y.c.joinedAt);
  for (const { c } of ranked) {
    const r = await reserve(me, c, mode);
    if (r === "OK") return c.id;
    if (r.startsWith("A_") || r === "NOT_RECORDED") return null;
  }
  return null;
}

async function findMatchFor(actorId: string, mode: Mode) {
  const ids = await redis.zrange(keys.queue(mode), 0, BATCH - 1);
  const [me] = await loadWaiting([actorId]);
  if (me) await matchOne(me, await loadWaiting(ids.filter((i) => i !== actorId)), mode);
}

/** Periodic pass: preferences loosen with time, so pairs that weren't good enough before may be now. */
export async function sweepQueues() {
  const settings = await getMatchmakingSettings();
  for (const mode of MODES) {
    let pool = await loadWaiting(await redis.zrange(keys.queue(mode), 0, BATCH - 1));
    for (const me of [...pool]) {
      if (!pool.includes(me)) continue;
      const got = await matchOne(me, pool.filter((c) => c !== me), mode);
      if (got) pool = pool.filter((c) => c !== me && c.id !== got);
    }
    const now = Date.now();
    for (const w of pool) {
      const waited = now - w.joinedAt;
      const phase = waited > settings.matchTimeoutMs ? "timeout" : waited > settings.relaxAfterMs ? "widened" : null;
      if (!phase || w.notice === phase) continue;
      await redis.hset(keys.session(w.id), "notice", phase);
      emitTo(w.id, "queue:status", { phase, waitedMs: waited });
    }
  }
}

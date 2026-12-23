import { env } from "../config/env";
import { db } from "./db";
import { activeMatch, announceReady, endMatch, getMatch, matchView, partnerOf, requireMatch } from "./match.service";
import { leaveQueue, requeue, syncBlocks } from "./matchmaking.service";
import { emitTo } from "./realtime";
import { keys, redis } from "./redis.service";
import type { Actor } from "./session.service";

const SESSION_TTL = 3600;

/** Makes this socket the actor's only one. Returns the socket it replaced, if any. */
export async function attachSocket(actor: Actor, socketId: string): Promise<string | null> {
  const key = keys.session(actor.id);
  const previous = await redis.hget(key, "socketId");
  await redis.pipeline()
    .hset(key, "socketId", socketId, "alias", actor.displayName)
    .hsetnx(key, "state", "IDLE").expire(key, SESSION_TTL)
    .zadd(keys.presence, Date.now(), actor.id).zrem(keys.disconnects, actor.id).exec();
  await syncBlocks(actor.id);
  return previous && previous !== socketId ? previous : null;
}
export const isCurrentSocket = async (actorId: string, socketId: string) => (await redis.hget(keys.session(actorId), "socketId")) === socketId;

export const heartbeat = (actorId: string) =>
  redis.pipeline().zadd(keys.presence, Date.now(), actorId).expire(keys.session(actorId), SESSION_TTL).exec();

/** The person went away. Their conversation gets a short grace period to recover. */
export async function detach(actorId: string) {
  await redis.pipeline().zrem(keys.presence, actorId).hdel(keys.session(actorId), "socketId").exec();
  await leaveQueue(actorId);
  const m = await activeMatch(actorId);
  if (!m) return;
  await redis.zadd(keys.disconnects, Date.now() + env.RECONNECT_GRACE_MS, actorId);
  emitTo(partnerOf(m, actorId), "partner:reconnecting", { matchId: m.id, graceMs: env.RECONNECT_GRACE_MS });
}

/**
 * Called when a client says hello. If its peer connection survived (a brief network drop) the call carries on;
 * if not (a refresh) the epoch goes up and both sides reconnect from scratch.
 */
export async function resume(actorId: string, resumeMatchId?: string, hasPeer = false) {
  let m = await activeMatch(actorId);
  if (!m) return null;
  emitTo(partnerOf(m, actorId), "partner:reconnected", { matchId: m.id });
  const negotiated = m.state === "CONNECTING" || m.state === "CONNECTED";
  if (m.mode !== "text" && negotiated && !(hasPeer && resumeMatchId === m.id)) {
    await redis.hjBumpEpoch(keys.match(m.id));
    m = (await getMatch(m.id))!;
    await announceReady(m);
  }
  return matchView(m, actorId);
}

export async function onlineCount() {
  return redis.zcount(keys.presence, Date.now() - env.HEARTBEAT_INTERVAL_MS * 3, "+inf");
}

/** Cleans up after closed tabs, crashed servers and clients that stopped answering. */
export async function sweepPresence() {
  const now = Date.now();
  for (const id of await redis.zrangebyscore(keys.presence, 0, now - env.HEARTBEAT_INTERVAL_MS * 3)) await detach(id);

  for (const id of await redis.zrangebyscore(keys.disconnects, 0, now)) {
    await redis.zrem(keys.disconnects, id);
    const m = await activeMatch(id);
    if (m) await endMatch(m.id, "disconnected", id);
  }
  for (const id of await redis.zrangebyscore(keys.deadlines, 0, now)) {
    const m = await getMatch(id);
    if (!m) { await redis.zrem(keys.deadlines, id); continue; }
    if (m.state === "RESERVED") {
      const back = m.room ? [] : m.accepted;
      if (await endMatch(id, "not_accepted", null, back)) for (const s of back) await requeue(s);
    } else await endMatch(id, "connect_failed", null);
  }
  // Matches whose hash expired without a clean end.
  for (const id of await redis.zrangebyscore(keys.matches, 0, now - 3 * 3600_000)) {
    if (!(await endMatch(id, "disconnected", null))) await redis.zrem(keys.matches, id);
  }
}

export async function blockPartner(actorId: string, matchId: string) {

  const m = await requireMatch(actorId, matchId, false);
  const label = (await redis.hget(keys.session(m.partner), "alias")) ?? "Stranger";
  await db.block.upsert({ where: { blockerId_blockedId: { blockerId: actorId, blockedId: m.partner } }, create: { blockerId: actorId, blockedId: m.partner, label }, update: {} });
  await redis.pipeline().sadd(keys.blocks(actorId), m.partner).expire(keys.blocks(actorId), 86400).exec();
  await endMatch(m.id, "blocked", actorId);
}

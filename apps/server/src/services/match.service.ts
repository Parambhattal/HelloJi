import { randomUUID } from "node:crypto";
import { ICEBREAKERS } from "@helloji/shared-config";
import type { EndReason, MatchPreferences, MatchState, MatchView, Mode } from "@helloji/shared-types";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { pick } from "../utils/crypto";
import { AppError } from "../utils/errors";
import { db } from "./db";
import { matchesTotal, matchWait } from "./metrics";
import { emitTo } from "./realtime";
import { bumpStat, keys, redis } from "./redis.service";
import { sharedInterests } from "./scoring";

export interface MatchRecord {
  id: string;
  a: string;
  b: string;
  mode: Mode;
  state: MatchState;
  epoch: number;
  createdAt: number;
  connectedAt: number | null;
  room: string | null;
  icebreaker: string | null;
  accepted: string[];
}

export async function getMatch(id: string): Promise<MatchRecord | null> {
  const h = await redis.hgetall(keys.match(id));
  if (!h.a || !h.b) return null;
  return {
    id, a: h.a, b: h.b, mode: h.mode as Mode, state: h.state as MatchState, epoch: Number(h.epoch), createdAt: Number(h.createdAt),
    connectedAt: h.connectedAt ? Number(h.connectedAt) : null, room: h.room || null, icebreaker: h.icebreaker || null,
    accepted: Object.keys(h).filter((k) => k.startsWith("accept:")).map((k) => k.slice(7)),
  };
}
export const partnerOf = (m: MatchRecord, actorId: string) => (m.a === actorId ? m.b : m.a);

/** Authorises an event: the actor must belong to this match. Pass `live` when the match must still be running. */
export async function requireMatch(actorId: string, matchId: string, live = true): Promise<MatchRecord & { partner: string }> {
  const m = await getMatch(matchId);
  if (!m || (m.a !== actorId && m.b !== actorId)) throw new AppError("NOT_IN_MATCH", "You're not in that conversation.", 403);
  if (live && m.state === "ENDED") throw new AppError("MATCH_ENDED", "That conversation has ended.", 409);
  return { ...m, partner: partnerOf(m, actorId) };
}
export async function activeMatch(actorId: string) {
  const id = await redis.get(keys.active(actorId));
  return id ? getMatch(id) : null;
}

export interface ReserveSide {
  id: string;
  rev: string;
  prefs: MatchPreferences;
  joinedAt: number;
}

export async function reserve(a: ReserveSide, b: ReserveSide, mode: Mode, opts: { room?: string } = {}): Promise<string> {
  const id = randomUUID(), now = Date.now();
  const shared = sharedInterests(a.prefs, b.prefs);
  const icebreaker = pick(ICEBREAKERS[shared.length ? pick(shared) : "_any"] ?? ICEBREAKERS._any!);
  const result = await redis.hjReserve(
    keys.session(a.id), keys.session(b.id), keys.active(a.id), keys.active(b.id), keys.blocks(a.id), keys.blocks(b.id), keys.presence,
    keys.match(id), keys.deadlines, keys.matches, keys.recent(a.id), keys.recent(b.id), keys.queue(mode),
    a.id, b.id, id, mode, now, now + env.MATCH_RESERVATION_TIMEOUT_MS, now - env.HEARTBEAT_INTERVAL_MS * 3, opts.room ? "room" : "queue",
    a.rev, b.rev, opts.room ?? "", icebreaker,
  );
  if (result !== "OK") return String(result);

  try {
    await db.match.create({ data: { id, mode, viaRoom: !!opts.room, participants: { create: [{ actorId: a.id }, { actorId: b.id }] } } });
  } catch (err) {
    // Reports need the record, so without it the pair must not meet.
    logger.error({ err }, "could not record match");
    await endMatch(id, "not_accepted", null);
    return "NOT_RECORDED";
  }
  if (!opts.room) for (const s of [a, b]) {
    const waited = Math.max(0, now - s.joinedAt);
    matchWait.observe({ mode }, waited / 1000);
    bumpStat("waitMs", waited);
    bumpStat("waiters");
  }
  bumpStat("matches");
  bumpStat(`matches:${mode}`);
  const m = (await getMatch(id))!;
  for (const s of [a.id, b.id]) emitTo(s, "match:found", await matchView(m, s));
  return "OK";
}

export async function matchView(m: MatchRecord, viewer: string): Promise<MatchView> {
  const partner = partnerOf(m, viewer);
  const [alias, prefsRaw] = await redis.hmget(keys.session(partner), "alias", "prefs");
  const mine = await redis.hget(keys.session(viewer), "prefs");
  const p = prefsRaw ? (JSON.parse(prefsRaw) as MatchPreferences) : null;
  const v = mine ? (JSON.parse(mine) as MatchPreferences) : null;
  return {
    matchId: m.id, mode: m.mode, epoch: m.epoch, polite: m.a === viewer, icebreaker: m.icebreaker, roomCode: m.room, connectedAt: m.connectedAt,
    partner: {
      alias: alias || "Stranger", country: p?.showCountry ? p.country : null, language: p?.language ?? null,
      sharedInterests: p && v ? sharedInterests(v, p) : [], canBefriend: viewer.startsWith("u_") && partner.startsWith("u_"),
    },
  };
}

const pairKeys = (m: MatchRecord) => [keys.session(m.a), keys.session(m.b)] as const;

export async function announceReady(m: MatchRecord) {
  for (const s of [m.a, m.b]) emitTo(s, "match:ready", await matchView(m, s));
}

export async function acceptMatch(actorId: string, matchId: string) {
  const m = await requireMatch(actorId, matchId);
  const now = Date.now();
  const r = await redis.hjAccept(keys.match(m.id), keys.deadlines, ...pairKeys(m), actorId, m.id, now + env.MATCH_CONNECT_TIMEOUT_MS, now);
  if (r !== "READY") return;
  if (m.mode === "text") await markConnected(m, now);
  await announceReady((await getMatch(m.id))!);
}

async function markConnected(m: MatchRecord, at: number) {
  matchesTotal.inc({ mode: m.mode, outcome: "connected" });
  bumpStat("connected");
  await db.match.update({ where: { id: m.id }, data: { connectedAt: new Date(at) } }).catch((err) => logger.warn({ err }, "match update failed"));
}

export async function mediaConnected(actorId: string, matchId: string) {
  const m = await requireMatch(actorId, matchId), now = Date.now();
  if ((await redis.hjConnected(keys.match(m.id), keys.deadlines, ...pairKeys(m), actorId, m.id, now)) !== "CONNECTED") return;
  await markConnected(m, now);
  for (const s of [m.a, m.b]) emitTo(s, "match:connected", { matchId, connectedAt: now });
}

/**
 * Ends a match once, however many people ask. Returns true for the call that actually ended it.
 * `by` is the person whose action or absence ended it; null means the system did.
 */
export async function endMatch(matchId: string, reason: EndReason, by: string | null, requeued: string[] = []): Promise<boolean> {
  const m = await getMatch(matchId);
  if (!m) return false;
  const r = await redis.hjEnd(
    keys.match(m.id), keys.deadlines, keys.matches, keys.disconnects, ...pairKeys(m), keys.active(m.a), keys.active(m.b), keys.log(m.id), m.id, reason,
  );
  if (r !== "OK") return false;
  for (const s of [m.a, m.b]) {
    if (reason === "disconnected" && s !== by) emitTo(s, "partner:disconnected", { matchId });
    // A person who was reported or blocked only learns that the other side left.
    const shown: EndReason = s !== by && (reason === "reported" || reason === "blocked") ? "partner_left" : reason;
    emitTo(s, "match:ended", { matchId, reason: shown, byPartner: by !== null && s !== by, requeued: requeued.includes(s) });
  }
  if (m.room) await redis.del(`${keys.room(m.room)}:here`);
  if (!m.connectedAt) {
    matchesTotal.inc({ mode: m.mode, outcome: reason === "connect_failed" ? "connect_failed" : "abandoned" });
    bumpStat(reason === "connect_failed" ? "connectFailed" : "abandoned");
  } else if (reason === "disconnected") bumpStat("dropped");
  await db.match.update({ where: { id: m.id }, data: { endedAt: new Date(), endReason: reason } }).catch((err) => logger.warn({ err }, "match update failed"));
  return true;
}

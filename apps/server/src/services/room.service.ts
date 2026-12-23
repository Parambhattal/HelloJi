import type { Mode, RoomStateView } from "@helloji/shared-types";
import { DEFAULT_PREFERENCES } from "@helloji/validation";
import { hash, verify } from "@node-rs/argon2";
import { env } from "../config/env";
import type { PrivateRoom } from "../generated/prisma/client";
import { randomCode } from "../utils/crypto";
import { AppError, notFound } from "../utils/errors";
import { db } from "./db";
import { activeMatch, endMatch, reserve } from "./match.service";
import { leaveQueue, modeEnabled } from "./matchmaking.service";
import { emitTo } from "./realtime";
import { keys, redis } from "./redis.service";
import type { Actor } from "./session.service";

const here = (code: string) => `${keys.room(code)}:here`;
const LIMITS = { guest: { rooms: 1, minutes: 60 }, user: { rooms: 5, minutes: 1440 } };

async function openRoom(code: string): Promise<PrivateRoom> {
  if (!env.ENABLE_PRIVATE_ROOMS) throw new AppError("FEATURE_DISABLED", "Private rooms are turned off right now.", 403);
  const r = await db.privateRoom.findUnique({ where: { code } });
  if (!r || r.closedAt || r.expiresAt < new Date()) throw new AppError("ROOM_NOT_FOUND", "This room has closed or never existed.", 404);
  return r;
}

export async function createRoom(actor: Actor, p: { mode: Mode; password?: string; expiresInMinutes: number; requireApproval: boolean }) {
  if (!env.ENABLE_PRIVATE_ROOMS || !modeEnabled(p.mode)) throw new AppError("FEATURE_DISABLED", "That's turned off right now.", 403);
  const limit = LIMITS[actor.kind];
  const open = await db.privateRoom.count({ where: { hostId: actor.id, closedAt: null, expiresAt: { gt: new Date() } } });
  if (open >= limit.rooms) throw new AppError("ROOM_LIMIT", actor.kind === "guest" ? "Guests can have one room at a time. Close it first." : "Close one of your rooms first.", 409);
  const row = await db.privateRoom.create({
    data: {
      code: randomCode(), hostId: actor.id, mode: p.mode, requireApproval: p.requireApproval, passwordHash: p.password ? await hash(p.password) : null,
      expiresAt: new Date(Date.now() + Math.min(p.expiresInMinutes, limit.minutes) * 60_000),
    },
  });
  return { code: row.code, url: `${env.APP_URL}/room/${row.code}`, expiresAt: row.expiresAt.toISOString() };
}
export const myRooms = async (actorId: string) =>
  (await db.privateRoom.findMany({ where: { hostId: actorId, closedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } }))
    .map((r) => ({ code: r.code, mode: r.mode, hasPassword: !!r.passwordHash, expiresAt: r.expiresAt.toISOString() }));

/** REST step: checks the password and claims the guest seat. The socket then "enters" the room. */
export async function joinRoom(actor: Actor, code: string, password?: string) {
  const r = await openRoom(code);
  if (r.hostId === actor.id) return { mode: r.mode, isHost: true };
  if (r.passwordHash && !(password && (await verify(r.passwordHash, password)))) throw new AppError(password ? "WRONG_PASSWORD" : "PASSWORD_REQUIRED", password ? "That password isn't right." : "This room needs a password.", 403);
  const blocked = await db.block.findFirst({ where: { OR: [{ blockerId: actor.id, blockedId: r.hostId }, { blockerId: r.hostId, blockedId: actor.id }] } });
  if (blocked) throw new AppError("ROOM_NOT_FOUND", "This room has closed or never existed.", 404);
  if (Number(await redis.hjClaimSeat(keys.room(code), actor.id)) !== 1) throw new AppError("ROOM_FULL", "Someone else is already in this room.", 409);
  await redis.pexpireat(keys.room(code), r.expiresAt.getTime());
  return { mode: r.mode, isHost: false };
}

async function pushState(r: PrivateRoom, override?: RoomStateView["phase"]) {
  const [guest, approved] = await redis.hmget(keys.room(r.code), "guest", "approved");
  const present = new Set(await redis.smembers(here(r.code)));
  const guestHere = !!guest && present.has(guest);
  const guestName = guestHere ? await redis.hget(keys.session(guest), "alias") : null;
  const phase = override ?? (guestHere && r.requireApproval && !approved ? "pending_approval" : "waiting");
  const view = { code: r.code, mode: r.mode, phase, expiresAt: r.expiresAt.toISOString() };
  if (present.has(r.hostId)) emitTo(r.hostId, "room:state", { ...view, isHost: true, guestName });
  if (guestHere) emitTo(guest, "room:state", { ...view, isHost: false, guestName: null });
  return { guest: guestHere ? guest : null, ready: guestHere && present.has(r.hostId) && (!r.requireApproval || !!approved) };
}

async function advance(r: PrivateRoom) {
  const { guest, ready } = await pushState(r);
  if (!ready || !guest) return;
  const side = async (id: string) => {
    const raw = await redis.hget(keys.session(id), "prefs");
    if (!raw) await redis.hset(keys.session(id), "prefs", JSON.stringify(DEFAULT_PREFERENCES));
    return { id, rev: "0", prefs: raw ? JSON.parse(raw) : DEFAULT_PREFERENCES, joinedAt: Date.now() };
  };
  const result = await reserve(await side(r.hostId), await side(guest), r.mode, { room: r.code });
  if (result === "OK") await pushState(r, "in_call");
}

export async function enterRoom(actorId: string, code: string) {
  const r = await openRoom(code);
  if (r.hostId !== actorId && (await redis.hget(keys.room(code), "guest")) !== actorId) throw new AppError("ROOM_NOT_JOINED", "Join the room first.", 403);
  const m = await activeMatch(actorId);
  if (m) {
    if (m.room === code) return;
    throw new AppError("ALREADY_IN_MATCH", "End your current conversation first.", 409);
  }
  await leaveQueue(actorId);
  await redis.pipeline().sadd(here(code), actorId).pexpireat(here(code), r.expiresAt.getTime()).hset(keys.session(actorId), "room", code).exec();
  await advance(r);
}
export async function decideRoom(actorId: string, code: string, approve: boolean) {
  const r = await openRoom(code);
  if (r.hostId !== actorId) throw new AppError("FORBIDDEN", "Only the host can do that.", 403);
  if (approve) {
    await redis.hset(keys.room(code), "approved", 1);
    await advance(r);
    return;
  }
  const guest = await redis.hget(keys.room(code), "guest");
  if (guest) {
    emitTo(guest, "room:state", { code, mode: r.mode, isHost: false, phase: "declined", guestName: null, expiresAt: r.expiresAt.toISOString() });
    await vacate(code, guest);
  }
  await pushState(r);
}
async function vacate(code: string, guest: string) {
  await redis.pipeline().hdel(keys.room(code), "guest", "approved").srem(here(code), guest).hdel(keys.session(guest), "room").exec();
}
export async function leaveRoom(actorId: string, code: string) {
  const m = await activeMatch(actorId);
  if (m?.room === code) await endMatch(m.id, "stop", actorId);
  if ((await redis.hget(keys.room(code), "guest")) === actorId) await vacate(code, actorId);
  await redis.pipeline().srem(here(code), actorId).hdel(keys.session(actorId), "room").exec();
  const r = await db.privateRoom.findUnique({ where: { code } });
  if (r && !r.closedAt) await pushState(r);
}
/** A closed tab leaves the waiting area; a live call is covered by the reconnect grace period instead. */
export async function roomOnDisconnect(actorId: string) {
  const code = await redis.hget(keys.session(actorId), "room");
  if (!code || (await activeMatch(actorId))) return;
  await redis.srem(here(code), actorId);
  const r = await db.privateRoom.findUnique({ where: { code } });
  if (r && !r.closedAt) await pushState(r);
}
export async function closeRoom(actorId: string, code: string) {
  const r = await db.privateRoom.findUnique({ where: { code } });
  if (!r || r.hostId !== actorId) throw notFound("That room");
  if (r.closedAt) return;
  await db.privateRoom.update({ where: { id: r.id }, data: { closedAt: new Date() } });
  await pushState(r, "closed");
  const m = await activeMatch(actorId);
  if (m?.room === code) await endMatch(m.id, "room_closed", actorId);
  await redis.del(keys.room(code), here(code));
}

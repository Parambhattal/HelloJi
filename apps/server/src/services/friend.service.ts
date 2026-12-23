import type { Mode } from "@helloji/shared-types";
import { AppError, notFound } from "../utils/errors";
import { db } from "./db";
import { requireMatch } from "./match.service";
import { emitTo } from "./realtime";
import { keys, redis } from "./redis.service";
import type { Actor } from "./session.service";

const pair = (x: string, y: string) => (x < y ? { userAId: x, userBId: y } : { userAId: y, userBId: x });

export function requireAccount(actor: Actor) {
  if (actor.kind !== "user") throw new AppError("ACCOUNT_REQUIRED", "Create an account to add friends.", 403);
  if (!actor.emailVerified) throw new AppError("EMAIL_NOT_VERIFIED", "Confirm your email first, then add friends.", 403);
}

export async function requestFriend(actor: Actor, matchId: string): Promise<"sent" | "accepted"> {
  requireAccount(actor);
  const m = await requireMatch(actor.id, matchId, false);
  if (!m.partner.startsWith("u_")) throw new AppError("PARTNER_IS_GUEST", "They're here as a guest, so they can't be added.", 409);
  const me = actor.rawId, them = m.partner.slice(2);
  if (await blockedEither(actor.id, m.partner)) throw notFound("That person");
  if (await db.friendship.findUnique({ where: { userAId_userBId: pair(me, them) } })) return "accepted";
  if (await db.friendRequest.findUnique({ where: { fromId_toId: { fromId: them, toId: me } } })) {
    await befriend(me, them);
    emitTo(m.partner, "friend:accepted", { matchId });
    return "accepted";
  }
  await db.friendRequest.upsert({ where: { fromId_toId: { fromId: me, toId: them } }, create: { fromId: me, toId: them }, update: {} });
  emitTo(m.partner, "friend:request", { matchId });
  return "sent";
}
const blockedEither = async (a: string, b: string) => !!(await db.block.findFirst({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] } }));

async function befriend(a: string, b: string) {
  await db.$transaction([
    db.friendRequest.deleteMany({ where: { OR: [{ fromId: a, toId: b }, { fromId: b, toId: a }] } }),
    db.friendship.upsert({ where: { userAId_userBId: pair(a, b) }, create: pair(a, b), update: {} }),
  ]);
}

export async function listFriends(userId: string) {
  const select = { select: { id: true, username: true, bio: true } };
  const [rows, incoming, outgoing] = await Promise.all([
    db.friendship.findMany({ where: { OR: [{ userAId: userId }, { userBId: userId }] }, include: { userA: select, userB: select } }),
    db.friendRequest.findMany({ where: { toId: userId }, include: { from: select } }),
    db.friendRequest.findMany({ where: { fromId: userId }, include: { to: select } }),
  ]);
  const friends = await Promise.all(rows.map(async (r) => {
    const f = r.userAId === userId ? r.userB : r.userA;
    return { username: f.username, bio: f.bio, online: (await redis.zscore(keys.presence, `u_${f.id}`)) !== null };
  }));
  return { friends, incoming: incoming.map((r) => ({ id: r.id, username: r.from.username })), outgoing: outgoing.map((r) => ({ id: r.id, username: r.to.username })) };
}
export async function answerRequest(userId: string, requestId: string, accept: boolean) {
  const r = await db.friendRequest.findFirst({ where: { id: requestId, OR: [{ toId: userId }, ...(accept ? [] : [{ fromId: userId }])] } });
  if (!r) throw notFound("That request");
  if (accept) await befriend(r.fromId, r.toId);
  else await db.friendRequest.delete({ where: { id: r.id } });
}
export async function friendByName(userId: string, username: string) {
  const f = await db.user.findUnique({ where: { username } });
  const link = f && (await db.friendship.findUnique({ where: { userAId_userBId: pair(userId, f.id) } }));
  if (!f || !link) throw notFound("That friend");
  return { friend: f, key: pair(userId, f.id) };
}
export async function removeFriend(userId: string, username: string) {
  const { key } = await friendByName(userId, username);
  await db.friendship.delete({ where: { userAId_userBId: key } });
}
export const inviteFriend = (friendId: string, from: string, code: string, mode: Mode) => emitTo(`u_${friendId}`, "friend:invite", { from, code, mode });

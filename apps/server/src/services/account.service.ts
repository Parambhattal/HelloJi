import { ALIAS_ADJECTIVES, ALIAS_NOUNS } from "@helloji/shared-config";
import type { MatchPreferences } from "@helloji/shared-types";
import { DEFAULT_PREFERENCES } from "@helloji/validation";
import { hash, verify } from "@node-rs/argon2";
import { decrypt, pick } from "../utils/crypto";
import { AppError } from "../utils/errors";
import { db } from "./db";
import type { Actor } from "./session.service";

export const hashPassword = (p: string) => hash(p, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });
let decoy: Promise<string> | null = null;

/** Takes the same time whether or not the account exists, so logins can't be used to discover who has one. */
export async function checkPassword(stored: string | null | undefined, given: string): Promise<boolean> {
  const good = await verify(stored ?? (await (decoy ??= hashPassword("decoy-password"))), given);
  return good && !!stored;
}

export async function createGuest(networkHash: string, displayName?: string) {
  const g = await db.guestSession.create({ data: { networkHash, displayName: displayName || `${pick(ALIAS_ADJECTIVES)} ${pick(ALIAS_NOUNS)}` } });
  return `g_${g.id}`;
}

export async function createUser(p: { email: string; username: string; passwordHash?: string; googleId?: string; verified?: boolean }, from?: Actor) {
  const clash = await db.user.findFirst({ where: { OR: [{ email: p.email }, { username: { equals: p.username, mode: "insensitive" } }] } });
  if (clash) throw clash.email === p.email ? new AppError("EMAIL_TAKEN", "That email already has an account. Sign in instead.", 409) : new AppError("USERNAME_TAKEN", "That username is taken.", 409);
  // Someone who already passed the age check as a guest doesn't have to do it again.
  const guest = from?.kind === "guest" ? await db.guestSession.findUnique({ where: { id: from.rawId } }) : null;
  return db.user.create({
    data: {
      email: p.email, username: p.username, passwordHash: p.passwordHash, googleId: p.googleId, emailVerifiedAt: p.verified ? new Date() : null,
      ageVerifiedAt: guest?.ageVerifiedAt, guidelinesVersion: guest?.guidelinesVersion, preferences: { create: {} },
    },
  });
}

export async function getPreferences(actor: Actor): Promise<MatchPreferences> {
  if (actor.kind === "guest") return DEFAULT_PREFERENCES;
  const u = await db.user.findUnique({ where: { id: actor.rawId }, include: { preferences: true, interests: { include: { interest: true } } } });
  if (!u?.preferences) return DEFAULT_PREFERENCES;
  const { userId: _u, updatedAt: _t, ...prefs } = u.preferences;
  return { ...prefs, interests: u.interests.filter((i) => i.interest.active).map((i) => i.interest.slug) };
}
export async function savePreferences(userId: string, { interests, ...prefs }: MatchPreferences) {
  const rows = await db.interest.findMany({ where: { slug: { in: interests }, active: true } });
  await db.$transaction([
    db.userPreferences.upsert({ where: { userId }, create: { userId, ...prefs }, update: prefs }),
    db.userInterest.deleteMany({ where: { userId } }),
    db.userInterest.createMany({ data: rows.map((i) => ({ userId, interestId: i.id })) }),
  ]);
}

/** Everything held about someone, except what would reveal another person (such as who reported them). */
export async function exportData(actor: Actor) {
  const where = { actorId: actor.id };
  const [profile, consents, matches, reports, blocks, bans, rooms] = await Promise.all([
    actor.kind === "user"
      ? db.user.findUnique({ where: { id: actor.rawId }, omit: { passwordHash: true }, include: { preferences: true, interests: { include: { interest: { select: { label: true } } } } } })
      : db.guestSession.findUnique({ where: { id: actor.rawId }, omit: { networkHash: true } }),
    db.consentRecord.findMany({ where }),
    db.match.findMany({ where: { participants: { some: where } }, select: { mode: true, createdAt: true, connectedAt: true, endedAt: true } }),
    db.report.findMany({ where: { reporterId: actor.id }, select: { reason: true, details: true, status: true, createdAt: true, evidence: true } }),
    db.block.findMany({ where: { blockerId: actor.id }, select: { label: true, createdAt: true } }),
    db.ban.findMany({ where, select: { reason: true, createdAt: true, expiresAt: true, liftedAt: true, appeals: { select: { statement: true, status: true, decisionNote: true } } } }),
    db.privateRoom.findMany({ where: { hostId: actor.id }, select: { code: true, mode: true, createdAt: true, expiresAt: true } }),
  ]);
  return {
    exportedAt: new Date().toISOString(), profile, consents, matches, blocks, bans, rooms,
    reports: reports.map(({ evidence, ...r }) => ({ ...r, myMessages: evidence ? (JSON.parse(decrypt(evidence)) as { from: string; text: string }[]).filter((m) => m.from === "reporter").map((m) => m.text) : [] })),
  };
}
export async function deleteAccount(actor: Actor) {
  await db.$transaction([
    db.block.deleteMany({ where: { OR: [{ blockerId: actor.id }, { blockedId: actor.id }] } }),
    db.privateRoom.deleteMany({ where: { hostId: actor.id } }),
    db.consentRecord.deleteMany({ where: { actorId: actor.id } }),
    db.matchParticipant.deleteMany({ where: { actorId: actor.id } }),
    db.report.updateMany({ where: { reporterId: actor.id }, data: { reporterId: null } }),
    actor.kind === "user" ? db.user.delete({ where: { id: actor.rawId } }) : db.guestSession.delete({ where: { id: actor.rawId } }),
  ]);
}

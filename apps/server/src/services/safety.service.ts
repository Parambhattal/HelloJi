import type { ReportReason } from "@helloji/shared-types";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { encrypt } from "../utils/crypto";
import { db } from "./db";
import { activeMatch, endMatch, requireMatch } from "./match.service";
import { leaveQueue } from "./matchmaking.service";
import { reportsTotal } from "./metrics";
import { blockPartner } from "./presence.service";
import { emitTo, kick } from "./realtime";
import { bumpStat, keys, redis } from "./redis.service";
import { banView } from "./session.service";

const PRIORITY: Record<string, number> = { suspected_minor: 3, threats: 2, sexual_content: 2, hate_speech: 1, harassment: 1, spam: 0, other: 0 };
export const EVIDENCE_DAYS = 30;

export async function logMessage(matchId: string, actorId: string, text: string, at: number) {
  await redis.pipeline().rpush(keys.log(matchId), JSON.stringify({ from: actorId, text, at })).ltrim(keys.log(matchId), -20, -1).expire(keys.log(matchId), 10800).exec();
}

/** Copies the last few messages, naming people only as reporter and reported. */
async function captureEvidence(matchId: string, reportedId: string) {
  const lines = (await redis.lrange(keys.log(matchId), 0, -1)).map((l) => JSON.parse(l) as { from: string; text: string; at: number });
  if (!lines.length) return {};
  const messages = lines.map((l) => ({ from: l.from === reportedId ? "reported" : "reporter", text: l.text, at: l.at }));
  return { evidence: encrypt(JSON.stringify(messages)), evidenceExpiresAt: new Date(Date.now() + EVIDENCE_DAYS * 86400_000) };
}

export async function createReport(reporterId: string, p: { matchId: string; reason: ReportReason; details?: string; block?: boolean }) {
  const m = await requireMatch(reporterId, p.matchId, false);
  await db.report.upsert({
    where: { matchId_reporterId_source: { matchId: m.id, reporterId, source: "user" } },
    create: {
      matchId: m.id, reporterId, reportedId: m.partner, reason: p.reason, details: p.details ?? "", priority: PRIORITY[p.reason] ?? 0,
      ...(await captureEvidence(m.id, m.partner)),
    },
    update: { reason: p.reason, details: p.details ?? "", priority: PRIORITY[p.reason] ?? 0 },
  });
  reportsTotal.inc({ source: "user", reason: p.reason });
  bumpStat("reports");
  // End first, so both people see the right reason. Neither is put back in the queue, so the block is in place before they could meet again.
  await endMatch(m.id, "reported", reporterId);
  if (p.block ?? true) await blockPartner(reporterId, m.id);
  await maybeRestrict(m.partner);
}

/** Reports the system raises for a human to look at. */
export async function createSystemReport(matchId: string, reportedId: string, reason: string, details: string, priority: number) {
  const existing = await db.report.findFirst({ where: { matchId, reportedId, source: "system" } });
  if (existing) return;
  await db.report.create({ data: { matchId, reportedId, source: "system", reason, details, priority, ...(await captureEvidence(matchId, reportedId)) } });
  reportsTotal.inc({ source: "system", reason });
}

/** Several different people reporting someone in a day pauses them until a human has looked. It's never permanent. */
async function maybeRestrict(actorId: string) {
  const since = new Date(Date.now() - 86400_000);
  const reporters = await db.report.findMany({ where: { reportedId: actorId, source: "user", status: "pending", createdAt: { gt: since } }, distinct: ["reporterId"], select: { reporterId: true } });
  if (reporters.length < env.AUTO_RESTRICT_REPORTERS) return;
  if (await db.ban.findFirst({ where: { actorId, createdAt: { gt: since } } })) return;
  await restrict({ actorId, reason: "Several people reported your conversations. A moderator will review this.", hours: 24, automatic: true });
}

export async function restrict(p: { actorId: string; reason: string; hours: number | null; automatic?: boolean }) {
  const data = { reason: p.reason, automatic: p.automatic ?? false };
  const expiresAt = p.hours === null ? null : new Date(Date.now() + p.hours * 3600_000);
  const ban = await db.ban.create({ data: { actorId: p.actorId, ...data, expiresAt } });
  if (p.actorId.startsWith("g_")) {
    // A guest can get a new identity in seconds, so also cover their network briefly. Networks are shared, so never for long.
    const g = await db.guestSession.findUnique({ where: { id: p.actorId.slice(2) } });
    const until = new Date(Date.now() + Math.min(p.hours ?? 72, 72) * 3600_000);
    if (g) await db.ban.create({ data: { actorId: `n_${g.networkHash}`, ...data, expiresAt: until } });
  }
  // Moderators' own actions are recorded by the admin route, with their name on them.
  if (p.automatic) await db.moderationAction.create({ data: { actorId: p.actorId, action: "restrict", note: p.reason } });
  await enforce(p.actorId, ban).catch((err) => logger.error({ err }, "ban saved but live session not closed"));
  return ban;
}
async function enforce(actorId: string, ban: { id: string; reason: string; expiresAt: Date | null }) {
  if (actorId.startsWith("n_")) return;
  emitTo(actorId, "session:banned", banView(ban));
  await leaveQueue(actorId);
  const m = await activeMatch(actorId);
  if (m) await endMatch(m.id, "moderation", actorId);
  setTimeout(() => kick(actorId), 250);
}

/** Blocked messages add up. Enough of them in an hour ends the conversation and pauses the account for an hour. */
export async function addStrike(actorId: string, matchId: string, weight: number, category: string) {
  const key = `strikes:${actorId}`;
  const total = await redis.incrby(key, weight);
  if (total === weight) await redis.expire(key, 3600);
  if (weight >= 3) await createSystemReport(matchId, actorId, category === "minor_safety" ? "suspected_minor" : category, "Raised automatically from a blocked message.", category === "minor_safety" ? 3 : 2);
  if (total < 5) return;
  await redis.del(key);
  await createSystemReport(matchId, actorId, category, "Repeated blocked messages.", 1);
  await restrict({ actorId, reason: "Repeated messages that break the community guidelines.", hours: 1, automatic: true });
}

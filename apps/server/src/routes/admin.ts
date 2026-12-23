import { ROLE_PERMISSIONS } from "@helloji/shared-config";
import { api } from "@helloji/validation";
import { Router, type Request } from "express";
import type { Prisma } from "../generated/prisma/client";
import { body, csrf, h, limit, ok } from "../middleware";
import { hashPassword } from "../services/account.service";
import { ADMIN_COOKIE, adminCookie, adminLogin, adminLogout, audit, can, health, overview, permit, requireAdmin } from "../services/admin.service";
import { db } from "../services/db";
import { emitTo } from "../services/realtime";
import { restrict } from "../services/safety.service";
import { getMatchmakingSettings, setMatchmakingSettings } from "../services/settings.service";
import { decrypt } from "../utils/crypto";
import { AppError, notFound } from "../utils/errors";

export const admin = Router();
admin.use(csrf);
const id = (req: Request) => { const v = String(req.params.id); if (!/^[0-9a-f-]{36}$/i.test(v)) throw notFound(); return v; };
const page = (req: Request) => ({ take: 50, skip: Math.min(200, Math.max(0, Number(req.query.page) || 0)) * 50 });
const F = api.admin;

admin.post("/auth/login", limit("admin-login", 20, 15 * 60_000), h(async (req, res) => {
  const r = await adminLogin(body(req, F.login));
  if (r.step !== "done") return ok(res, r.step === "enroll" ? "Set up two-step sign-in" : "Enter your code", r);
  res.cookie(ADMIN_COOKIE, r.token, adminCookie());
  ok(res, "Signed in", { step: "done" });
}));
admin.post("/auth/logout", h(async (req, res) => { await adminLogout(req.cookies[ADMIN_COOKIE]); res.clearCookie(ADMIN_COOKIE, adminCookie()); ok(res, "Signed out"); }));

admin.use(requireAdmin);
admin.get("/me", (req, res) => ok(res, "You", { ...req.admin, permissions: ROLE_PERMISSIONS[req.admin!.role] }));
admin.get("/overview", permit("analytics:read"), h(async (_req, res) => ok(res, "Overview", await overview())));
admin.get("/health", permit("analytics:read"), h(async (_req, res) => ok(res, "Health", await health())));

/* Reports. Moderators see who was reported and what was said, never who reported it. */
admin.get("/reports", permit("reports:read"), h(async (req, res) => {
  const status = (["pending", "resolved", "dismissed"] as const).find((s) => s === req.query.status) ?? "pending";
  const [rows, total] = await Promise.all([
    db.report.findMany({ where: { status }, orderBy: status === "pending" ? [{ priority: "desc" }, { createdAt: "asc" }] : { createdAt: "desc" }, ...page(req), omit: { evidence: true, reporterId: true }, include: { match: { select: { mode: true } } } }),
    db.report.count({ where: { status } }),
  ]);
  ok(res, "Reports", { rows, total });
}));
admin.get("/reports/:id", permit("reports:read"), h(async (req, res) => {
  const r = await db.report.findUnique({ where: { id: id(req) }, include: { match: true, actions: { include: { admin: { select: { email: true } } }, orderBy: { createdAt: "asc" } } } });
  if (!r) throw notFound("That report");
  const [priorReports, distinct, bans] = await Promise.all([
    db.report.count({ where: { reportedId: r.reportedId, NOT: { id: r.id } } }),
    db.report.findMany({ where: { reportedId: r.reportedId, reporterId: { not: null } }, distinct: ["reporterId"], select: { id: true } }),
    db.ban.findMany({ where: { actorId: r.reportedId }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  const { evidence, reporterId: _r, ...rest } = r;
  ok(res, "Report", { ...rest, hasEvidence: !!evidence, priorReports, distinctReporters: distinct.length, bans });
}));
admin.post("/reports/:id/evidence", permit("reports:evidence"), h(async (req, res) => {
  const r = await db.report.findUnique({ where: { id: id(req) }, select: { id: true, number: true, evidence: true } });
  if (!r?.evidence) throw notFound("Evidence");
  await audit(req.admin!.id, "report.evidence_viewed", `report:${r.number}`);
  ok(res, "Evidence", JSON.parse(decrypt(r.evidence)));
}));
admin.post("/reports/:id/resolve", permit("reports:act"), h(async (req, res) => {
  const p = body(req, F.resolveReport), a = req.admin!;
  if (p.action === "ban" && !can(a.role, "bans:permanent")) throw new AppError("FORBIDDEN", "Only an admin can ban permanently. Use a restriction and pass the case on.", 403);
  if (p.action === "restrict" && !p.durationHours) throw new AppError("VALIDATION_FAILED", "Choose how long the restriction lasts.");
  const r = await db.report.findUnique({ where: { id: id(req) } });
  if (!r) throw notFound("That report");
  const claimed = await db.report.updateMany({ where: { id: r.id, status: "pending" }, data: { status: p.action === "dismiss" ? "dismissed" : "resolved", resolvedAt: new Date() } });
  if (!claimed.count) throw new AppError("ALREADY_RESOLVED", "Someone else already closed this report.", 409);
  await db.moderationAction.create({ data: { reportId: r.id, actorId: r.reportedId, adminId: a.id, action: p.action, note: p.note } });
  if (p.action === "warn") emitTo(r.reportedId, "moderation:warning", { message: "A moderator reviewed a report about you. Please follow the community guidelines." });
  if (p.action === "restrict" || p.action === "ban") await restrict({ actorId: r.reportedId, reason: `Broke the community guidelines (${r.reason.replaceAll("_", " ")}).`, hours: p.action === "ban" ? null : p.durationHours! });
  await audit(a.id, `report.${p.action}`, `report:${r.number}`, { note: p.note, actorId: r.reportedId, durationHours: p.durationHours ?? null });
  ok(res, "Report closed");
}));

/* Restrictions and appeals */
admin.get("/bans", permit("reports:read"), h(async (req, res) => {
  const where: Prisma.BanWhereInput = req.query.all ? {} : { liftedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] };
  ok(res, "Restrictions", { rows: await db.ban.findMany({ where, orderBy: { createdAt: "desc" }, ...page(req) }), total: await db.ban.count({ where }) });
}));
admin.post("/bans", permit("reports:act"), h(async (req, res) => {
  const p = body(req, F.createBan), a = req.admin!;
  if (p.durationHours === null && !can(a.role, "bans:permanent")) throw new AppError("FORBIDDEN", "Only an admin can ban permanently.", 403);
  if (p.durationHours === null && p.actorId.startsWith("n_")) throw new AppError("VALIDATION_FAILED", "Networks are shared, so they can't be banned permanently.");
  const ban = await restrict({ actorId: p.actorId, reason: p.reason, hours: p.durationHours });
  await db.moderationAction.create({ data: { actorId: p.actorId, adminId: a.id, action: p.durationHours === null ? "ban" : "restrict", note: p.reason } });
  await audit(a.id, "ban.created", p.actorId, { reason: p.reason, durationHours: p.durationHours });
  ok(res, "Restriction added", { id: ban.id }, 201);
}));
async function lift(banId: string, appellant?: string) {
  const ban = await db.ban.findUnique({ where: { id: banId } });
  if (!ban) throw notFound("That restriction");
  // A guest's restriction comes with one on their network, and they can appeal either. Both have to go, or they'd still be locked out.
  const actorIds = [...new Set([ban.actorId, ...(appellant ? [appellant] : [])])];
  for (const a of actorIds.filter((x) => x.startsWith("g_"))) {
    const g = await db.guestSession.findUnique({ where: { id: a.slice(2) } });
    if (g) actorIds.push(`n_${g.networkHash}`);
  }
  await db.ban.updateMany({ where: { actorId: { in: actorIds }, liftedAt: null }, data: { liftedAt: new Date() } });
  return ban;
}
admin.post("/bans/:id/lift", permit("appeals:decide"), h(async (req, res) => {
  const p = body(req, F.liftBan), ban = await lift(id(req));
  await audit(req.admin!.id, "ban.lifted", ban.actorId, { note: p.note });
  ok(res, "Restriction lifted");
}));
admin.get("/appeals", permit("reports:read"), h(async (req, res) => {
  const status = (["pending", "accepted", "rejected"] as const).find((s) => s === req.query.status) ?? "pending";
  ok(res, "Appeals", { rows: await db.appeal.findMany({ where: { status }, include: { ban: true }, orderBy: { createdAt: "asc" }, ...page(req) }), total: await db.appeal.count({ where: { status } }) });
}));
admin.post("/appeals/:id/decide", permit("appeals:decide"), h(async (req, res) => {
  const p = body(req, F.decideAppeal);
  const claimed = await db.appeal.updateMany({ where: { id: id(req), status: "pending" }, data: { status: p.accept ? "accepted" : "rejected", decisionNote: p.note, decidedAt: new Date() } });
  if (!claimed.count) throw new AppError("ALREADY_RESOLVED", "That appeal has already been decided.", 409);
  const appeal = await db.appeal.findUniqueOrThrow({ where: { id: id(req) } });
  if (p.accept) await lift(appeal.banId, appeal.actorId);
  await audit(req.admin!.id, p.accept ? "appeal.accepted" : "appeal.rejected", appeal.actorId, { note: p.note });
  ok(res, "Appeal decided");
}));

/* Settings */
admin.get("/interests", permit("analytics:read"), h(async (_req, res) => ok(res, "Interests", (await db.interest.findMany({ orderBy: { label: "asc" }, include: { _count: { select: { users: true } } } })).map(({ _count, ...i }) => ({ ...i, users: _count.users })))));
admin.post("/interests", permit("settings:write"), h(async (req, res) => {
  const p = body(req, F.interest);
  if (await db.interest.findUnique({ where: { slug: p.slug } })) throw new AppError("ALREADY_EXISTS", "That interest already exists.", 409);
  const row = await db.interest.create({ data: p });
  await audit(req.admin!.id, "interest.created", p.slug);
  ok(res, "Interest added", row, 201);
}));
admin.patch("/interests/:id", permit("settings:write"), h(async (req, res) => {
  const p = body(req, F.updateInterest);
  if (!(await db.interest.updateMany({ where: { id: id(req) }, data: p })).count) throw notFound("That interest");
  await audit(req.admin!.id, "interest.updated", id(req), p);
  ok(res, "Interest saved");
}));
admin.get("/settings/matchmaking", permit("analytics:read"), h(async (_req, res) => ok(res, "Matching settings", await getMatchmakingSettings())));
admin.put("/settings/matchmaking", permit("settings:write"), h(async (req, res) => {
  const p = body(req, F.matchmaking), before = await getMatchmakingSettings();
  await setMatchmakingSettings(p);
  await audit(req.admin!.id, "settings.matchmaking", "", { before: { ...before }, after: { ...p } });
  ok(res, "Matching settings saved");
}));

/* Team and audit */
admin.get("/admins", permit("admins:manage"), h(async (_req, res) => ok(res, "Team", await db.adminUser.findMany({ orderBy: { createdAt: "asc" }, omit: { passwordHash: true, mfaSecret: true } }))));
admin.post("/admins", permit("admins:manage"), h(async (req, res) => {
  const p = body(req, F.createAdmin);
  if (await db.adminUser.findUnique({ where: { email: p.email } })) throw new AppError("ALREADY_EXISTS", "That person is already on the team.", 409);
  await db.adminUser.create({ data: { email: p.email, role: p.role, passwordHash: await hashPassword(p.password) } });
  await audit(req.admin!.id, "admin.created", p.email, { role: p.role });
  ok(res, "Team member added", null, 201);
}));
admin.patch("/admins/:id", permit("admins:manage"), h(async (req, res) => {
  const p = body(req, F.updateAdmin);
  if (id(req) === req.admin!.id) throw new AppError("FORBIDDEN", "You can't change your own access.", 403);
  const n = await db.adminUser.updateMany({ where: { id: id(req) }, data: { role: p.role, active: p.active, ...(p.resetMfa ? { mfaSecret: null, mfaEnabledAt: null } : {}) } });
  if (!n.count) throw notFound("That person");
  await audit(req.admin!.id, "admin.updated", id(req), p);
  ok(res, "Team member saved");
}));
admin.get("/audit", permit("audit:read"), h(async (req, res) => ok(res, "Audit log", { rows: await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, include: { admin: { select: { email: true } } }, ...page(req) }), total: await db.auditLog.count() })));

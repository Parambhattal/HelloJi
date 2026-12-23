import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { account, boot, connect, duo, guest, Http, next, pair, send, shutdown } from "./helpers";

let db: typeof import("../../apps/server/src/services/db").db;
let crypto: typeof import("../../apps/server/src/utils/crypto");
const admins = {} as Record<"SUPER_ADMIN" | "MODERATOR" | "ANALYST", Http>;

beforeAll(async () => {
  await boot(5);
  ({ db } = await import("../../apps/server/src/services/db"));
  crypto = await import("../../apps/server/src/utils/crypto");
  const { hashPassword } = await import("../../apps/server/src/services/account.service");
  for (const role of ["SUPER_ADMIN", "MODERATOR", "ANALYST"] as const) {
    const creds = { email: `${role.toLowerCase()}@example.test`, password: "admin password 123" };
    await db.adminUser.create({ data: { email: creds.email, role, passwordHash: await hashPassword(creds.password) } });
    const http = new Http(), first = await http.post("/admin/auth/login", creds);
    expect(first.json.data.step).toBe("enroll");
    expect(http.jar.has("hj_admin")).toBe(false);
    const code = crypto.totp(crypto.base32Decode(first.json.data.secret));
    expect((await http.post("/admin/auth/login", { ...creds, code: code === "000000" ? "111111" : "000000" })).json.error.code).toBe("INVALID_CODE");
    expect((await http.post("/admin/auth/login", { ...creds, code })).json.data.step).toBe("done");
    expect((await new Http().post("/admin/auth/login", { ...creds, code })).json.error.code).toBe("INVALID_CODE"); // one use only
    expect((await new Http().post("/admin/auth/login", creds)).json.data).toEqual({ step: "code" });
    admins[role] = http;
  }
});
afterAll(shutdown);
const report = async (reason = "harassment") => {
  const x = await account(), y = await account();
  const [a, b] = await Promise.all([connect(x.http), connect(y.http)]);
  const { matchId } = await pair(a, b);
  await send(b, "chat:send", { matchId, clientId: randomUUID(), text: "something unkind" });
  const ended = next(b, "match:ended");
  await send(a, "report:create", { matchId, reason: reason as "harassment", details: "They were rude" });
  expect((await ended).reason).toBe("partner_left");
  const row = await db.report.findFirstOrThrow({ where: { matchId, source: "user" } });
  return { x, y, a, b, matchId, row };
};

describe("reports", () => {
  it("ends the chat, blocks, keeps encrypted evidence and hides the reporter", async () => {
    const { x, row } = await report();
    expect(Buffer.from(row.evidence!).toString("latin1")).not.toContain("unkind");
    const m = admins.MODERATOR;
    const detail = await m.get(`/admin/reports/${row.id}`);
    expect(detail.json.data).toMatchObject({ hasEvidence: true, details: "They were rude" });
    expect(JSON.stringify(detail.json)).not.toContain(x.user.id);
    const ev = await m.post(`/admin/reports/${row.id}/evidence`);
    expect(ev.json.data).toEqual([{ from: "reported", text: "something unkind", at: expect.any(Number) }]);
    expect(await db.auditLog.findFirst({ where: { action: "report.evidence_viewed", target: `report:${row.number}` } })).toBeTruthy();
    expect((await x.http.get("/users/blocked")).json.data).toHaveLength(1);
    expect((await x.http.get("/reports/me")).json.data[0]).toMatchObject({ number: row.number, status: "pending" });
  });
  it("can still be sent just after the other person leaves", async () => {
    const { a, b, ha, matchId } = await duo();
    const ended = next(a, "match:ended");
    await send(b, "match:end", { matchId });
    await ended;
    expect((await ha.post("/reports", { matchId, reason: "spam" })).status).toBe(201);
  });
  it("pauses someone after three different people report them, never on one", async () => {
    const target = await account();
    for (let i = 1; i <= 3; i++) {
      const s = await connect(target.http), other = await connect(await guest());
      const { matchId } = await pair(other, s);
      await send(other, "report:create", { matchId, reason: "harassment" });
      s.disconnect();
      const ban = await db.ban.findFirst({ where: { actorId: `u_${target.user.id}` } });
      if (i < 3) expect(ban).toBeNull();
      else expect(ban).toMatchObject({ automatic: true, expiresAt: expect.any(Date) });
    }
  });
});

describe("moderation and appeals", () => {
  it("bans, cuts the session off, takes an appeal and lifts it", async () => {
    const { y, b, row } = await report();
    const act = { action: "ban", note: "Clear case" };
    expect((await admins.MODERATOR.post(`/admin/reports/${row.id}/resolve`, act)).status).toBe(403);
    const banned = next(b, "session:banned");
    const both = await Promise.all([admins.SUPER_ADMIN.post(`/admin/reports/${row.id}/resolve`, act), admins.SUPER_ADMIN.post(`/admin/reports/${row.id}/resolve`, act)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await banned).expiresAt).toBeNull();
    expect((await y.http.get("/rtc/credentials")).json.error.code).toBe("BANNED");
    const statement = "I think there was a misunderstanding here.";
    expect((await y.http.post("/safety/appeal", { statement })).status).toBe(201);
    expect((await y.http.post("/safety/appeal", { statement })).json.error.code).toBe("ALREADY_APPEALED");
    const appeal = (await admins.SUPER_ADMIN.get("/admin/appeals")).json.data.rows.find((r: { statement: string }) => r.statement === statement);
    expect((await admins.MODERATOR.post(`/admin/appeals/${appeal.id}/decide`, { accept: true, note: "Fair point" })).status).toBe(403);
    expect((await admins.SUPER_ADMIN.post(`/admin/appeals/${appeal.id}/decide`, { accept: true, note: "Fair point" })).status).toBe(200);
    expect((await y.http.get("/rtc/credentials")).status).toBe(200);
  });
  it("covers a banned guest's network for a while, so a new session doesn't help", async () => {
    const http = await guest(), g = (await db.guestSession.findFirstOrThrow({ orderBy: { createdAt: "desc" } }));
    const r = await admins.SUPER_ADMIN.post("/admin/bans", { actorId: `g_${g.id}`, reason: "Repeated abuse", durationHours: null });
    expect((await http.get("/safety/status")).json.data.ban).toBeTruthy();
    const fresh = await guest(false);
    const ban = (await fresh.get("/safety/status")).json.data.ban;
    expect(new Date(ban.expiresAt).getTime()).toBeLessThan(Date.now() + 73 * 3600_000);
    await admins.SUPER_ADMIN.post(`/admin/bans/${r.json.data.id}/lift`, { note: "test over" });
    expect((await fresh.get("/safety/status")).json.data.ban).toBeNull();
  });
});

describe("admin access", () => {
  it("is closed to everyone else, and limited by role", async () => {
    expect((await new Http().get("/admin/overview")).status).toBe(401);
    expect((await (await account()).http.get("/admin/overview")).status).toBe(401);
    expect((await admins.ANALYST.get("/admin/overview")).json.data).toMatchObject({ online: expect.any(Number), days: expect.any(Array) });
    expect((await admins.ANALYST.get("/admin/reports")).status).toBe(403);
    expect((await admins.MODERATOR.get("/admin/audit")).status).toBe(403);
  });
  it("applies a demotion straight away", async () => {
    const http = admins.ANALYST, me = (await http.get("/admin/me")).json.data;
    await admins.SUPER_ADMIN.patch(`/admin/admins/${me.id}`, { active: false });
    expect((await http.get("/admin/me")).status).toBe(401);
  });
  it("saves matching settings and interests, with an audit trail", async () => {
    const s = admins.SUPER_ADMIN, current = (await s.get("/admin/settings/matchmaking")).json.data;
    expect((await s.call("PUT", "/admin/settings/matchmaking", { ...current, relaxAfterMs: 9000 })).status).toBe(200);
    expect((await s.get("/admin/settings/matchmaking")).json.data.relaxAfterMs).toBe(9000);
    const slug = `chess-${Date.now() % 1e6}`;
    const made = (await s.post("/admin/interests", { slug, label: "Chess" })).json.data;
    await s.patch(`/admin/interests/${made.id}`, { active: false });
    expect((await s.get("/interests")).json.data.some((i: { slug: string }) => i.slug === slug)).toBe(false);
    const log = (await s.get("/admin/audit")).json.data.rows.map((r: { action: string }) => r.action);
    expect(log).toEqual(expect.arrayContaining(["interest.updated", "interest.created", "settings.matchmaking"]));
    expect((await s.get("/admin/health")).json.data).toMatchObject({ postgres: { up: true }, redis: { up: true } });
  });
});

describe("retention", () => {
  it("removes old guests, matches and evidence, but keeps open cases", async () => {
    const { purgeExpired } = await import("../../apps/server/src/jobs");
    const { row } = await report();
    const old = new Date(Date.now() - 3 * 86400_000);
    const mk = () => db.guestSession.create({ data: { displayName: "Old", networkHash: "x", lastSeenAt: old } });
    const [idle, reported] = [await mk(), await mk()];
    await db.report.create({ data: { reportedId: `g_${reported.id}`, reason: "spam" } });
    await db.report.update({ where: { id: row.id }, data: { evidenceExpiresAt: old } });
    await purgeExpired();
    expect(await db.guestSession.findUnique({ where: { id: idle.id } })).toBeNull();
    expect(await db.guestSession.findUnique({ where: { id: reported.id } })).not.toBeNull();
    expect((await db.report.findUniqueOrThrow({ where: { id: row.id } })).evidence).toBeNull();
  });
});

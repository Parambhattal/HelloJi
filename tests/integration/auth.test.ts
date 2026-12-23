import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { account, ADULT, boot, connect, guest, Http, shutdown, solve } from "./helpers";

beforeAll(() => boot(1));
afterAll(shutdown);

describe("guest sessions", () => {
  it("needs a solved challenge, once", async () => {
    const http = new Http(), proof = await solve(http);
    expect((await http.post("/auth/guest", { ...proof, solution: proof.solution + 1 })).json.error.code).toBe("CHALLENGE_FAILED");
    expect((await http.post("/auth/guest", proof)).status).toBe(201);
    expect((await new Http().post("/auth/guest", proof)).json.error.code).toBe("CHALLENGE_FAILED");
  });
  it("refuses requests without the custom header or from other sites", async () => {
    const http = new Http();
    expect((await http.call("POST", "/auth/guest", {}, { "X-HelloJi-Client": "" })).json.error.code).toBe("CSRF");
    expect((await http.call("POST", "/auth/guest", {}, { Origin: "https://evil.example" })).json.error.code).toBe("CSRF");
  });
  it("locks out someone who gives an under-18 date and then changes it", async () => {
    const http = await guest(false);
    expect((await http.get("/rtc/credentials")).json.error.code).toBe("AGE_CHECK_REQUIRED");
    const year = new Date().getFullYear() - 16;
    expect((await http.post("/safety/verify-age", { ...ADULT, birthDate: `${year}-01-01` })).json.error.code).toBe("UNDERAGE");
    expect((await http.post("/safety/verify-age", ADULT)).json.error.code).toBe("UNDERAGE");
    const { redis } = await import("../../apps/server/src/services/redis.service");
    for (const k of await redis.keys("age-lock:*")) await redis.del(k);
  });
  it("gives relay credentials only after the age check", async () => {
    const r = await (await guest()).get("/rtc/credentials");
    expect(r.json.data.iceServers.at(-1).urls[0]).toMatch(/^turn:/);
  });
});

describe("accounts", () => {
  it("registers, signs in and hides whether an email exists", async () => {
    const { creds } = await account(), http = new Http();
    expect((await http.post("/auth/login", { email: creds.email, password: "wrong password" })).json).toEqual((await http.post("/auth/login", { email: "nobody@example.test", password: "wrong password" })).json);
    const r = await http.post("/auth/login", { email: creds.email.toUpperCase(), password: creds.password });
    expect(r.json.data).toMatchObject({ kind: "user", displayName: creds.username, ageVerified: true });
    expect((await new Http().post("/auth/register", { ...creds, ...(await solve(http)) })).json.error.code).toBe("EMAIL_TAKEN");
  });
  it("stores only hashes", async () => {
    const { creds, http } = await account();
    const { db } = await import("../../apps/server/src/services/db");
    const u = await db.user.findUniqueOrThrow({ where: { email: creds.email }, include: { refreshTokens: true } });
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
    expect(u.refreshTokens[0]!.tokenHash).not.toBe(http.jar.get("hj_rt"));
  });
  it("rotates refresh tokens and revokes everything when an old one is replayed", async () => {
    const http = await guest(), old = http.jar.get("hj_rt")!;
    expect((await http.post("/auth/refresh")).status).toBe(200);
    expect(http.jar.get("hj_rt")).not.toBe(old);
    const { db } = await import("../../apps/server/src/services/db");
    await db.refreshToken.updateMany({ where: { usedAt: { not: null } }, data: { usedAt: new Date(Date.now() - 60_000) } });
    const thief = new Http();
    thief.jar.set("hj_rt", old);
    expect((await thief.post("/auth/refresh")).status).toBe(401);
    expect((await http.post("/auth/refresh")).status).toBe(401);
  });
  it("lets two tabs refresh at the same moment", async () => {
    const http = await guest(), tab = new Http();
    tab.jar = new Map(http.jar);
    const r = await Promise.all([http.post("/auth/refresh"), tab.post("/auth/refresh")]);
    expect(r.map((x) => x.status)).toEqual([200, 200]);
  });
  it("resets a password once and signs out other devices", async () => {
    const mail = await import("../../apps/server/src/services/mail.service");
    const sent: string[] = [];
    mail.setMailQueue(async (m) => { sent.push(m.text); });
    const { creds, http } = await account(), other = new Http();
    await other.post("/auth/forgot-password", { email: creds.email });
    await vi.waitFor(() => expect(sent.some((t) => t.includes("reset-password"))).toBe(true));
    const token = sent.find((t) => t.includes("reset-password"))!.match(/token=(\S+)/)![1];
    expect((await other.post("/auth/reset-password", { token, password: "a brand new password" })).status).toBe(200);
    expect((await other.post("/auth/reset-password", { token, password: "another new password" })).json.error.code).toBe("TOKEN_INVALID");
    expect((await http.post("/auth/refresh")).status).toBe(401);
    expect((await other.post("/auth/login", { email: creds.email, password: "a brand new password" })).status).toBe(200);
  });
  it("saves preferences, exports data and deletes the account", async () => {
    const { http, user } = await account();
    const p = { country: "IN", showCountry: true, preferredCountry: "any", countryStrict: false, language: "hi", preferredLanguage: "any", languageStrict: false, interests: ["music", "nonexistent"] };
    expect((await http.patch("/users/preferences", p)).status).toBe(200);
    expect((await http.get("/users/preferences")).json.data).toEqual({ ...p, interests: ["music"] });
    const data = (await http.get("/users/me/export")).json;
    expect(data.profile.email).toBe(user.email);
    expect(JSON.stringify(data)).not.toContain("argon2");
    expect((await http.del("/users/me", { password: "nope" })).status).toBe(401);
    expect((await http.del("/users/me", { password: "correct horse battery" })).status).toBe(200);
    const { db } = await import("../../apps/server/src/services/db");
    expect(await db.user.findUnique({ where: { id: user.id } })).toBeNull();
  });
});

describe("sockets", () => {
  it("refuses connections without a session", async () => {
    await expect(connect(new Http())).rejects.toThrow("UNAUTHENTICATED");
  });
});

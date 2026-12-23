import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, duo, next, quiet, send, shutdown } from "./helpers";

beforeAll(() => boot(3));
afterAll(shutdown);

describe("text", () => {
  it("delivers messages as plain text, with receipts and typing", async () => {
    const { a, b, matchId } = await duo(), clientId = randomUUID(), text = "<img src=x onerror=alert(1)> नमस्ते 👋";
    const got = next(b, "chat:message");
    const { sentAt } = await send(a, "chat:send", { matchId, clientId, text });
    expect(await got).toEqual({ matchId, clientId, text, sentAt, flagged: false });
    const [delivered, read, typing] = [next(a, "chat:delivered"), next(a, "chat:read"), next(b, "chat:typing")];
    b.emit("chat:received", { matchId, clientId });
    b.emit("chat:read", { matchId, clientId });
    a.emit("chat:typing", { matchId, typing: true });
    expect((await delivered).clientId).toBe(clientId);
    expect((await read).clientId).toBe(clientId);
    expect(await typing).toEqual({ matchId, typing: true });
  });
  it("delivers a retried message once", async () => {
    const { a, b, matchId } = await duo(), p = { matchId, clientId: randomUUID(), text: "hello" };
    let n = 0;
    b.on("chat:message", () => n++);
    await Promise.all([send(a, "chat:send", p), send(a, "chat:send", p)]);
    await quiet(b, "chat:typing", 200);
    expect(n).toBe(1);
  });
  it("rejects bad payloads, long messages, links and abuse", async () => {
    const { a, b, matchId } = await duo(), silent = quiet(b, "chat:message", 800);
    const say = (text: string) => send(a, "chat:send", { matchId, clientId: randomUUID(), text });
    await expect(send(a, "chat:send", { matchId, clientId: "x", text: "hi" })).rejects.toMatchObject({ code: "INVALID_PAYLOAD" });
    await expect(say("x y ".repeat(300))).rejects.toMatchObject({ code: "MESSAGE_TOO_LONG" });
    await expect(say("visit https://evil.example")).rejects.toMatchObject({ code: "MESSAGE_BLOCKED" });
    expect(await silent).toBe(true);
  });
  it("pauses someone after repeated violations and files a case", async () => {
    const { a, b, ha, matchId } = await duo();
    const [banned, ended] = [next(a, "session:banned"), next(b, "match:ended")];
    for (const text of ["i will kill you", "kill yourself"]) await send(a, "chat:send", { matchId, clientId: randomUUID(), text }).catch(() => {});
    expect((await banned).expiresAt).not.toBeNull();
    expect((await ended).reason).toBe("moderation");
    expect((await ha.get("/safety/status")).json.data.ban).toBeTruthy();
    const { db } = await import("../../apps/server/src/services/db");
    expect(await db.report.findFirst({ where: { matchId, source: "system" } })).toMatchObject({ status: "pending", reason: "threat" });
    await db.ban.deleteMany(); // the shared test network was paused too
  });
});

describe("signalling", () => {
  it("relays offers, answers and relay candidates, and hides addresses", async () => {
    const { a, b, matchId, viewA: { epoch } } = await duo("video");
    const offer = next(b, "webrtc:offer"), answer = next(a, "webrtc:answer");
    await send(a, "webrtc:offer", { matchId, epoch, sdp: "v=0\r\nc=IN IP4 203.0.113.9\r\n" });
    await send(b, "webrtc:answer", { matchId, epoch, sdp: "v=0\r\n" });
    expect((await offer).sdp).not.toContain("203.0.113.9");
    await answer;
    const got = next(b, "webrtc:ice-candidate");
    const ice = (candidate: string) => send(a, "webrtc:ice-candidate", { matchId, epoch, candidate: { candidate, sdpMid: "0", sdpMLineIndex: 0 } });
    await ice("candidate:1 1 udp 1 192.168.1.5 5000 typ host");
    await ice("candidate:3 1 udp 1 198.51.100.1 50000 typ relay raddr 203.0.113.9 rport 5000");
    const c = (await got).candidate.candidate;
    expect(c).toContain("typ relay");
    expect(c).not.toContain("203.0.113.9");
  });
  it("counts as connected only when both sides say so", async () => {
    const { a, b, matchId } = await duo("voice"), early = quiet(a, "match:connected", 400);
    await send(a, "match:connected", { matchId });
    expect(await early).toBe(true);
    const both = [next(a, "match:connected"), next(b, "match:connected")];
    await send(b, "match:connected", { matchId });
    await Promise.all(both);
  });
});

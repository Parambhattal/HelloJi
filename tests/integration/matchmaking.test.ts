import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { account, boot, connect, duo, guest, next, pair, prefs, quiet, send, shutdown, sleep, type Client } from "./helpers";

let R: typeof import("../../apps/server/src/services/redis.service");
let P: typeof import("../../apps/server/src/services/presence.service");
beforeAll(async () => {
  await boot(2);
  R = await import("../../apps/server/src/services/redis.service");
  P = await import("../../apps/server/src/services/presence.service");
});
beforeEach(async () => { await R.redis.del(...R.keys.queues); });
afterAll(shutdown);
const people = (n: number) => Promise.all(Array.from({ length: n }, async () => connect(await guest())));
const state = async (http: Awaited<ReturnType<typeof guest>>) => (await http.get("/matchmaking/status")).json.data.state;

describe("matching", () => {
  it("connects two people and shares nothing private", async () => {
    const { ha, hb, viewA, viewB } = await duo();
    expect(viewA.matchId).toBe(viewB.matchId);
    expect(viewA.polite).not.toBe(viewB.polite);
    expect(viewA.partner).toEqual({ alias: expect.any(String), country: null, language: "en", sharedInterests: [], canBefriend: false });
    expect(JSON.stringify(viewA)).not.toMatch(/[ug]_[0-9a-f]{8}/);
    expect([await state(ha), await state(hb)]).toEqual(["CONNECTED", "CONNECTED"]);
  });
  it("keeps modes apart", async () => {
    const [a, b] = await people(2) as [Client, Client];
    const lonely = quiet(a, "match:found", 1500);
    await send(a, "queue:join", { mode: "video", preferences: prefs() });
    await send(b, "queue:join", { mode: "text", preferences: prefs() });
    expect(await lonely).toBe(true);
  });
  it("never breaks a strict preference", async () => {
    const [a, b, c] = await people(3) as [Client, Client, Client];
    const early = quiet(a, "match:found", 1500);
    await send(a, "queue:join", { mode: "text", preferences: prefs({ preferredCountry: "JP", countryStrict: true }) });
    await send(b, "queue:join", { mode: "text", preferences: prefs({ country: "IN" }) });
    expect(await early).toBe(true);
    const found = next(a, "match:found");
    // b is still waiting, and c suits both, so only c may be matched with a or b.
    await send(b, "queue:leave", {});
    await send(c, "queue:join", { mode: "text", preferences: prefs({ country: "JP", showCountry: true }) });
    expect((await found).partner.country).toBe("JP");
  });
  it("picks the person with shared interests first", async () => {
    const [a, b, c] = await people(3) as [Client, Client, Client];
    await R.redis.set("lock:tick:queues", "test", "PX", 4000); // hold the sweep while the queue fills
    await send(a, "queue:join", { mode: "text", preferences: prefs({ interests: ["coding"], preferredLanguage: "fr" }) });
    await send(b, "queue:join", { mode: "text", preferences: prefs({ interests: ["music"], preferredLanguage: "de" }) });
    const [fc, fb] = [next(c, "match:found"), next(b, "match:found")];
    await send(c, "queue:join", { mode: "text", preferences: prefs({ interests: ["music"], language: "de" }) });
    expect((await fc).partner.sharedInterests).toEqual(["music"]);
    await fb;
  });
  it("pairs 120 simultaneous joiners exactly once each", async () => {
    const all = await people(120);
    const found = all.map((s) => next(s, "match:found", 12_000));
    let extra = 0;
    all.forEach((s) => { let n = 0; s.on("match:found", () => { if (++n > 1) extra++; }); });
    await Promise.all(all.map((s) => send(s, "queue:join", { mode: "voice", preferences: prefs() })));
    const matches = await Promise.all(found);
    const counts = new Map<string, number>();
    for (const m of matches) counts.set(m.matchId, (counts.get(m.matchId) ?? 0) + 1);
    expect(counts.size).toBe(60);
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
    expect(extra).toBe(0);
    expect(await R.redis.zcard(R.keys.queue("voice"))).toBe(0);
    await Promise.all(all.map((s, i) => send(s, "match:end", { matchId: matches[i]!.matchId })));
  }, 30_000);
  it("won't queue someone who hasn't passed the age check, or who is already talking", async () => {
    const s = await connect(await guest(false));
    await expect(send(s, "queue:join", { mode: "text", preferences: prefs() })).rejects.toMatchObject({ code: "AGE_CHECK_REQUIRED" });
    const { a } = await duo();
    await expect(send(a, "queue:join", { mode: "text", preferences: prefs() })).rejects.toMatchObject({ code: "ALREADY_IN_MATCH" });
  });
});

describe("ending", () => {
  it("ends once when both press Next, and searches again for both", async () => {
    const { a, b, matchId } = await duo();
    let ended = 0;
    a.on("match:ended", () => ended++);
    b.on("match:ended", () => ended++);
    const joined = [next(a, "queue:joined"), next(b, "queue:joined")];
    await Promise.all([send(a, "match:next", { matchId }), send(b, "match:next", { matchId })]);
    await Promise.all(joined);
    await sleep(300);
    expect(ended).toBe(2);
  });
  it("tells the other person when someone moves on, without requeueing them", async () => {
    const { a, b, hb, matchId } = await duo();
    const ended = next(b, "match:ended");
    await send(a, "match:next", { matchId });
    expect(await ended).toEqual({ matchId, reason: "next", byPartner: true, requeued: false });
    expect(await state(hb)).toBe("IDLE");
  });
  it("survives a storm of duplicate Next presses", async () => {
    const { a, ha, matchId } = await duo();
    await Promise.all(Array.from({ length: 20 }, () => send(a, "match:next", { matchId })));
    expect(await state(ha)).toBe("QUEUED");
    expect(await R.redis.zcard(R.keys.queue("text"))).toBe(1);
  });
  it("cancels a match nobody accepted and requeues whoever did", async () => {
    const [a, b] = await people(2) as [Client, Client];
    const f = next(a, "match:found");
    await send(a, "queue:join", { mode: "text", preferences: prefs() });
    await send(b, "queue:join", { mode: "text", preferences: prefs() });
    const { matchId } = await f, [ea, eb, back] = [next(a, "match:ended"), next(b, "match:ended"), next(a, "queue:joined")];
    await send(a, "match:accept", { matchId });
    expect(await ea).toMatchObject({ reason: "not_accepted", requeued: true });
    expect(await eb).toMatchObject({ requeued: false });
    await back;
  });
  it("refuses outsiders", async () => {
    const { matchId, viewA } = await duo(), stranger = await connect(await guest());
    for (const [event, extra] of [["match:end", {}], ["chat:send", { clientId: matchId, text: "hi" }], ["webrtc:offer", { epoch: viewA.epoch, sdp: "v=0" }], ["report:create", { reason: "spam" }]] as const)
      await expect(send(stranger, event, { matchId, ...extra } as never)).rejects.toMatchObject({ code: "NOT_IN_MATCH" });
  });
});

describe("reconnection", () => {
  it("holds the conversation for someone who refreshes, and rebuilds the call", async () => {
    const { a, b, ha, matchId, viewB } = await duo("video");
    const [gone, back, again] = [next(b, "partner:reconnecting"), next(b, "partner:reconnected"), next(b, "match:ready")];
    a.disconnect();
    await gone;
    const a2 = await connect(ha);
    await back;
    expect(await again).toMatchObject({ matchId, epoch: viewB.epoch + 1 });
    expect((await ha.get("/sessions/current")).json.data.matchId).toBe(matchId);
    // Signalling from the old peer connection is ignored.
    const silent = quiet(b, "webrtc:offer");
    await send(a2, "webrtc:offer", { matchId, epoch: viewB.epoch, sdp: "v=0" });
    expect(await silent).toBe(true);
  });
  it("leaves a live call alone when only the socket dropped", async () => {
    const { a, b, ha, matchId } = await duo("video");
    a.disconnect();
    await sleep(100);
    const untouched = quiet(b, "match:ready");
    await connect(ha, { resumeMatchId: matchId, hasPeer: true });
    expect(await untouched).toBe(true);
  });
  it("ends the conversation when someone doesn't come back", async () => {
    const { a, b, matchId } = await duo(), ended = next(b, "match:ended");
    a.disconnect();
    expect(await ended).toEqual({ matchId, reason: "disconnected", byPartner: true, requeued: false });
  });
  it("cleans up after a server that died without saying goodbye", async () => {
    const { b, viewB, matchId } = await duo();
    const m = await R.redis.hgetall(R.keys.match(matchId));
    const gone = viewB.polite ? m.b! : m.a!; // the polite side is `a`
    await R.redis.zadd(R.keys.presence, 1, gone);
    const ended = next(b, "match:ended");
    await P.sweepPresence();
    expect((await ended).reason).toBe("disconnected");
  });
  it("keeps one tab per person", async () => {
    const http = await guest(), first = await connect(http), replaced = next(first, "session:replaced");
    const second = await connect(http);
    await replaced;
    await send(second, "queue:join", { mode: "text", preferences: prefs() });
    expect(await state(http)).toBe("QUEUED");
  });
  it("drops a closed tab from the queue", async () => {
    const s = await connect(await guest());
    await send(s, "queue:join", { mode: "text", preferences: prefs() });
    s.disconnect();
    await sleep(200);
    expect(await R.redis.zcard(R.keys.queue("text"))).toBe(0);
  });
});

describe("blocking", () => {
  it("never matches a blocked pair again, for accounts and guests", async () => {
    const { http: ha } = await account(), hb = await guest();
    const [a, b] = [await connect(ha), await connect(hb)];
    const { matchId } = await pair(a, b);
    const ended = next(b, "match:ended");
    await send(a, "user:block", { matchId });
    expect((await ended).reason).toBe("partner_left"); // they aren't told
    const m = await R.redis.hgetall(R.keys.match(matchId));
    await R.redis.del(R.keys.recent(m.a!), R.keys.recent(m.b!));
    const apart = quiet(a, "match:found", 2500);
    await send(a, "queue:join", { mode: "text", preferences: prefs() });
    await send(b, "queue:join", { mode: "text", preferences: prefs() });
    expect(await apart).toBe(true);
    const [row] = (await ha.get("/users/blocked")).json.data;
    const found = next(a, "match:found");
    expect((await ha.del(`/users/block/${row.id}`)).status).toBe(200);
    await found;
  });
});

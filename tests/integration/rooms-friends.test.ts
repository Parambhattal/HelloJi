import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { account, boot, connect, guest, next, pair, send, shutdown } from "./helpers";

beforeAll(() => boot(4));
afterAll(shutdown);

describe("private rooms", () => {
  it("runs the whole flow: password, one seat, approval, call, close", async () => {
    const [host, visitor, third] = await Promise.all([guest(), guest(), guest()]);
    const { code } = (await host.post("/rooms/create", { mode: "text", password: "sesame" })).json.data;
    expect((await host.post("/rooms/create", { mode: "text" })).json.error.code).toBe("ROOM_LIMIT");
    const [h, v] = await Promise.all([connect(host), connect(visitor)]);
    await send(h, "room:enter", { code });
    await expect(send(v, "room:enter", { code })).rejects.toMatchObject({ code: "ROOM_NOT_JOINED" });
    expect((await visitor.post(`/rooms/${code}/join`)).json.error.code).toBe("PASSWORD_REQUIRED");
    expect((await visitor.post(`/rooms/${code}/join`, { password: "nope" })).json.error.code).toBe("WRONG_PASSWORD");
    expect((await visitor.post(`/rooms/${code}/join`, { password: "sesame" })).status).toBe(200);
    expect((await third.post(`/rooms/${code}/join`, { password: "sesame" })).json.error.code).toBe("ROOM_FULL");

    const pending = next(h, "room:state");
    await send(v, "room:enter", { code });
    expect(await pending).toMatchObject({ phase: "pending_approval", guestName: expect.any(String) });
    await expect(send(v, "room:decide", { code, approve: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const found = [next(h, "match:found"), next(v, "match:found")];
    await send(h, "room:decide", { code, approve: true });
    const [m] = await Promise.all(found);
    expect(m!.roomCode).toBe(code);
    await Promise.all([send(h, "match:accept", { matchId: m!.matchId }), send(v, "match:accept", { matchId: m!.matchId })]);
    await expect(send(h, "match:next", { matchId: m!.matchId })).rejects.toMatchObject({ code: "ROOM_MATCH" });

    const [closed, ended] = [next(v, "room:state"), next(v, "match:ended")];
    expect((await visitor.del(`/rooms/${code}`)).status).toBe(404);
    expect((await host.del(`/rooms/${code}`)).status).toBe(200);
    expect((await ended).reason).toBe("room_closed");
    void closed.catch(() => {});
    expect((await third.post(`/rooms/${code}/join`, { password: "sesame" })).json.error.code).toBe("ROOM_NOT_FOUND");
  });
  it("frees the seat when the host says no", async () => {
    const [host, v1, v2] = await Promise.all([guest(), guest(), guest()]);
    const { code } = (await host.post("/rooms/create", { mode: "voice" })).json.data;
    const [h, v] = await Promise.all([connect(host), connect(v1)]);
    await send(h, "room:enter", { code });
    await v1.post(`/rooms/${code}/join`);
    await send(v, "room:enter", { code });
    const no = next(v, "room:state");
    await send(h, "room:decide", { code, approve: false });
    expect((await no).phase).toBe("declined");
    expect((await v2.post(`/rooms/${code}/join`)).status).toBe(200);
  });
});

describe("friends", () => {
  it("needs both people to agree, then allows invites", async () => {
    const [x, y] = [await account(), await account()];
    const [a, b] = await Promise.all([connect(x.http), connect(y.http)]);
    const { matchId, viewA } = await pair(a, b);
    expect(viewA.partner.canBefriend).toBe(true);
    const asked = next(b, "friend:request");
    expect(await send(a, "friend:request", { matchId })).toEqual({ status: "sent" });
    await asked;
    expect((await x.http.get("/friends")).json.data.friends).toHaveLength(0);
    const accepted = next(a, "friend:accepted");
    expect(await send(b, "friend:request", { matchId })).toEqual({ status: "accepted" });
    await accepted;
    expect((await x.http.get("/friends")).json.data.friends).toEqual([{ username: y.creds.username, bio: "", online: true }]);
    const invite = next(b, "friend:invite");
    const r = await x.http.post(`/friends/${y.creds.username}/invite`, { mode: "text" });
    expect(await invite).toEqual({ from: x.creds.username, code: r.json.data.code, mode: "text" });
    await y.http.del(`/friends/${x.creds.username}`);
    expect((await x.http.post(`/friends/${y.creds.username}/invite`, { mode: "text" })).status).toBe(404);
  });
  it("isn't available to guests", async () => {
    const [ha, hb] = await Promise.all([guest(), guest()]);
    const [a, b] = await Promise.all([connect(ha), connect(hb)]);
    const { matchId } = await pair(a, b);
    await expect(send(a, "friend:request", { matchId })).rejects.toMatchObject({ code: "ACCOUNT_REQUIRED" });
    expect((await ha.get("/friends")).status).toBe(401);
  });
});

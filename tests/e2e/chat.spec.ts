import { expect, test } from "@playwright/test";
import { ageCheck, closeAll, connected, pair, playing, send, start, visitor } from "./helpers";

test("text: two strangers match, talk, and see delivery and typing", async ({ browser }) => {
  const [a, b] = await pair(browser, "/text");
  await a.getByRole("textbox", { name: "Write a message" }).pressSequentially("Hel");
  await expect(b.getByText(/is typing/)).toBeVisible();
  await send(a, "Hello <b>there</b>");
  await expect(b.getByText("Hello <b>there</b>")).toBeVisible();
  await expect(a.getByLabel("Delivered")).toBeVisible();
  await b.getByRole("button", { name: "Emoji" }).click();
  await b.getByRole("button", { name: "👋" }).click();
  await b.getByRole("button", { name: "Send" }).click();
  await expect(a.getByRole("log").getByText("👋")).toBeVisible();
  await send(a, "go kill yourself");
  await expect(a.getByText(/Your message wasn't sent/)).toBeVisible();
  await expect(b.getByText("go kill yourself")).toHaveCount(0);
  await a.getByRole("button", { name: "Stop" }).click();
  await expect(b.getByText("They ended the conversation")).toBeVisible();
  await closeAll(a, b);
});

test("video: both see and hear each other through the relay only", async ({ browser }) => {
  const cands: string[] = [];
  const [a, b] = await Promise.all([visitor(browser, "/video"), visitor(browser, "/video")]);
  await a.evaluate(() => {
    const w = window as any; w.pcs = [];
    const P = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends P { constructor(c?: RTCConfiguration) { super(c); w.pcs.push(this); } } as typeof P;
  });
  await Promise.all([start(a), start(b)]);
  await Promise.all([connected(a), connected(b)]);
  await expect(a.getByText("Their video is blurred until you're ready.", { exact: false })).toBeVisible();
  await a.getByRole("button", { name: "Show video" }).click();
  await Promise.all([playing(a), playing(b)]);

  const stats = await a.evaluate(async () => {
    const pc = (window as any).pcs.at(-1) as RTCPeerConnection, all = [...((await pc.getStats()) as unknown as Map<string, any>).values()];
    const t = all.find((s) => s.type === "transport"), p = all.find((s) => s.id === t.selectedCandidatePairId);
    return { local: all.find((s) => s.id === p.localCandidateId).candidateType, remote: all.find((s) => s.id === p.remoteCandidateId).candidateType, dtls: t.dtlsState, types: all.filter((s) => s.type === "remote-candidate").map((s) => s.candidateType), audio: all.find((s) => s.type === "inbound-rtp" && s.kind === "audio")?.bytesReceived ?? 0, sdp: pc.remoteDescription!.sdp };
  });
  expect(stats).toMatchObject({ local: "relay", dtls: "connected" });
  expect(new Set(stats.types).size === 1 && stats.types[0]).not.toBe("host");
  expect(stats.audio).toBeGreaterThan(0);
  cands.push(...stats.sdp.split("\n").filter((l) => l.startsWith("a=candidate")));
  expect(cands.every((c) => c.includes("typ relay"))).toBe(true);

  await b.getByRole("button", { name: "Mute" }).click();
  await b.getByRole("button", { name: "Turn camera off" }).click();
  await expect(a.getByText(/turned their camera off/)).toBeVisible();
  await b.getByRole("button", { name: "Turn camera on" }).click();
  await expect(a.getByText(/turned their camera off/)).toHaveCount(0);
  await send(b, "hi by text too");
  await expect(a.getByText("hi by text too")).toBeVisible();
  await closeAll(a, b);
});

test("video: the image check runs without freezing the page", async ({ browser }) => {
  const [a, b] = await Promise.all([visitor(browser, "/video"), visitor(browser, "/video")]), problems: string[] = [];
  a.on("console", (m) => { if (/image check/.test(m.text())) problems.push(m.text()); });
  await a.evaluate(() => {
    const w = window as any; w.scores = 0; w.worst = 0;
    const add = Worker.prototype.addEventListener;
    Worker.prototype.addEventListener = function (this: Worker, t: string, f: any) { return add.call(this, t, t === "message" ? (e: MessageEvent) => { if (typeof e.data.score === "number") w.scores++; f(e); } : f); } as typeof add;
    let last = performance.now();
    setInterval(() => { const n = performance.now(); w.worst = Math.max(w.worst, n - last); last = n; }, 50);
  });
  await Promise.all([start(a), start(b)]);
  await connected(a);
  await expect.poll(() => a.evaluate(() => (window as any).scores), { timeout: 45_000 }).toBeGreaterThan(0);
  expect(problems).toEqual([]);
  expect(await a.evaluate(() => (window as any).worst)).toBeLessThan(2500);
  await closeAll(a, b);
});

test("video: refresh picks the same conversation back up", async ({ browser }) => {
  const [a, b] = await pair(browser, "/video");
  await playing(a);
  await a.reload();
  await expect(a.getByText("Picking up where you left off")).toBeVisible();
  await Promise.all([connected(a), connected(b)]);
  await Promise.all([playing(a), playing(b)]);
  await closeAll(a, b);
});

test("voice: sound flows both ways", async ({ browser }) => {
  const [a, b] = await pair(browser, "/voice");
  for (const p of [a, b]) await expect.poll(() => p.getByTestId("remote-audio").evaluate((e: HTMLAudioElement) => e.currentTime > 0 && !e.paused)).toBe(true);
  await closeAll(a, b);
});

test("next: finds a different person and never the one just left", async ({ browser }) => {
  const [a, b] = await pair(browser, "/video");
  const c = await visitor(browser, "/video");
  await start(c);
  await a.getByRole("button", { name: "Next" }).click();
  await expect(b.getByText("They moved on")).toBeVisible();
  await Promise.all([connected(a), connected(c)]);
  await Promise.all([playing(a), playing(c)]);
  await send(c, "new person here");
  await expect(a.getByText("new person here")).toBeVisible();
  await expect(b.getByText("new person here")).toHaveCount(0);
  await closeAll(a, b, c);
});

test("report ends the conversation and blocks", async ({ browser }) => {
  const [a, b] = await pair(browser, "/text");
  await send(b, "something nasty");
  await expect(a.getByText("something nasty")).toBeVisible();
  await a.getByRole("button", { name: "Report" }).click();
  await a.getByRole("radio", { name: /Harass/i }).check();
  await a.getByRole("button", { name: "Send report" }).click();
  await expect(a.getByRole("heading", { name: "Report sent" })).toBeVisible();
  await expect(b.getByRole("heading", { name: "They left" })).toBeVisible();
  await a.goto("/profile#safety");
  await expect(a.getByText("Waiting for a moderator.", { exact: false })).toBeVisible();
  await expect(a.getByRole("button", { name: "Unblock" })).toBeVisible();
  await closeAll(a, b);
});

test("private room: password, approval, then a call", async ({ browser }) => {
  const host = await visitor(browser, "/rooms");
  await host.getByLabel("Password (optional)").fill("open sesame");
  await host.getByRole("button", { name: "Create room" }).click();
  await host.waitForURL(/\/room\//);
  await host.getByRole("button", { name: "Open the room" }).click();
  const guest = await visitor(browser, new URL(host.url()).pathname);
  await guest.getByLabel("Password").fill("wrong one");
  await guest.getByRole("button", { name: "Join room" }).click();
  await expect(guest.getByText(/password/i).nth(1)).toBeVisible();
  await guest.getByLabel("Password").fill("open sesame");
  await guest.getByRole("button", { name: "Join room" }).click();
  await guest.getByRole("button", { name: "Ask to join" }).click();
  await expect(host.getByText(/wants to join/)).toBeVisible();
  await host.getByRole("button", { name: "Let them in" }).click();
  await Promise.all([connected(host), connected(guest)]);
  await playing(guest);
  await closeAll(host, guest);
});

test("under 18s can't get in", async ({ browser }) => {
  // The refusal also covers their network for a while, so this visitor needs an address of their own.
  test.skip(!!process.env.E2E_BASE_URL, "would lock out every other test on a shared stack");
  const page = await (await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-For": "203.0.113.77" } })).newPage();
  await page.goto("/video");
  await ageCheck(page, String(new Date().getFullYear() - 12));
  await expect(page.getByRole("heading", { name: "HelloJi is only for adults" })).toBeVisible();
  await page.reload();
  await ageCheck(page);
  await expect(page.getByRole("heading", { name: "HelloJi is only for adults" })).toBeVisible();
  await page.context().close();
});

test("a second tab takes over and the first one says so", async ({ browser }) => {
  const a = await visitor(browser, "/text"), second = await a.context().newPage();
  await start(a);
  await second.goto("/text");
  await expect(a.getByText("Looking for someone to talk to")).toBeVisible();
  await start(second);
  await expect(a.getByText("HelloJi is open in another tab")).toBeVisible();
  await a.context().close();
});

test("camera refused: says how to fix it and offers text", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: [], ignoreHTTPSErrors: true }), p = await ctx.newPage();
  await p.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError")); });
  await p.goto("/video");
  await ageCheck(p);
  await expect(p.getByRole("alert").getByRole("link", { name: "Use text chat" })).toBeVisible();
  await ctx.close();
});

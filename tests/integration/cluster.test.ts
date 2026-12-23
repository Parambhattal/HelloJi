import { spawn } from "node:child_process";
import { afterAll, beforeAll, expect, it } from "vitest";
import { boot, connect, guest, next, pair, quiet, send, setBase, shutdown, base } from "./helpers";
import { randomUUID } from "node:crypto";

const PORT = 5970;
let second: ReturnType<typeof spawn>;
beforeAll(async () => {
  await boot(6);
  second = spawn("npx", ["tsx", "apps/server/src/index.ts"], { env: { ...process.env, PORT: String(PORT), METRICS_PORT: "0" }, stdio: "ignore", detached: true });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://localhost:${PORT}/readyz`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("second server didn't start");
});
afterAll(async () => {
  try { process.kill(-second.pid!, "SIGKILL"); } catch { /* already stopped */ }
  await shutdown();
});

it("matches people on different servers, and stopping one server leaves the other's people connected", async () => {
  const [ha, hb, hc] = await Promise.all([guest(), guest(), guest()]);
  const first = base;
  const a = await connect(ha), c = await connect(hc);
  setBase(`http://localhost:${PORT}`);
  const b = await connect(hb);
  setBase(first);
  const { matchId } = await pair(a, b);
  const got = next(b, "chat:message");
  await send(a, "chat:send", { matchId, clientId: randomUUID(), text: "hello across servers" });
  expect((await got).text).toBe("hello across servers");

  const [reconnecting, ended] = [next(a, "partner:reconnecting"), next(a, "match:ended", 8000)];
  let dropped = false;
  c.on("disconnect", () => { dropped = true; });
  process.kill(-second.pid!, "SIGTERM");
  await reconnecting;
  expect((await ended).reason).toBe("disconnected");
  await quiet(a, "match:found", 300);
  expect(dropped).toBe(false);
  expect(a.connected).toBe(true);
});

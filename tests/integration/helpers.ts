import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { ClientToServerEvents, MatchPreferences, Mode, ServerToClientEvents } from "@helloji/shared-types";
import { io, type Socket } from "socket.io-client";

export type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
const ORIGIN = "http://localhost:5173";
export let base = "";
export const setBase = (url: string) => { base = url; };
let stopServer: (() => Promise<void>) | null = null;
const open: Client[] = [];

/** Import server code only after choosing a Redis database, because the config is read once. */
export async function boot(redisDb: number) {
  process.env.REDIS_URL = `${process.env.TEST_REDIS_URL}/${redisDb}`;
  const { start } = await import("../../apps/server/src/server");
  const { redis } = await import("../../apps/server/src/services/redis.service");
  const s = await start(0, null);
  await redis.flushdb();
  base = `http://localhost:${(s.http.address() as AddressInfo).port}`;
  stopServer = s.stop;
}
export async function shutdown() {
  open.forEach((s) => s.disconnect());
  await stopServer?.();
}

export class Http {
  jar = new Map<string, string>();
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const r = await fetch(`${base}/api/v1${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual",
      headers: { "Content-Type": "application/json", "X-HelloJi-Client": "web", Origin: ORIGIN, Cookie: this.cookie, ...headers },
    });
    for (const c of r.headers.getSetCookie()) {
      const [pair = ""] = c.split(";"), i = pair.indexOf("=");
      if (/Expires=Thu, 01 Jan 1970/.test(c)) this.jar.delete(pair.slice(0, i));
      else this.jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return { status: r.status, json: (await r.json().catch(() => null)) as any };
  }
  get = (p: string) => this.call("GET", p);
  post = (p: string, b: unknown = {}) => this.call("POST", p, b);
  patch = (p: string, b: unknown) => this.call("PATCH", p, b);
  del = (p: string, b?: unknown) => this.call("DELETE", p, b);
}

export async function solve(http: Http) {
  const { challenge, max } = (await http.get("/auth/challenge")).json.data;
  const [salt, target] = challenge.split("|");
  for (let i = 0; i <= max; i++) if (createHash("sha256").update(`${salt}:${i}`).digest("hex") === target) return { challenge, solution: i };
  throw new Error("unsolvable");
}
export const ADULT = { method: "declared", birthDate: "1990-05-05", acceptGuidelines: true };
export async function guest(verified = true) {
  const http = new Http();
  const r = await http.post("/auth/guest", await solve(http));
  if (r.status !== 201) throw new Error(JSON.stringify(r.json));
  if (verified) await http.post("/safety/verify-age", ADULT);
  return http;
}
let n = 0;
export async function account() {
  const http = new Http();
  const id = `${process.pid}_${Date.now() % 1e6}_${n++}`.slice(-18);
  const creds = { email: `t${id}@example.test`, password: "correct horse battery", username: `t${id}` };
  const r = await http.post("/auth/register", { ...creds, ...(await solve(http)) });
  if (r.status !== 201) throw new Error(JSON.stringify(r.json));
  await http.post("/safety/verify-age", ADULT);
  const { db } = await import("../../apps/server/src/services/db");
  const user = await db.user.update({ where: { email: creds.email }, data: { emailVerifiedAt: new Date() } });
  return { http, creds, user };
}

export async function connect(http: Http, init: Parameters<ClientToServerEvents["session:init"]>[0] = {}): Promise<Client> {
  const s: Client = io(base, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: { cookie: http.cookie, origin: ORIGIN } });
  open.push(s);
  await new Promise<void>((res, rej) => { s.on("connect", () => res()); s.on("connect_error", rej); });
  await send(s, "session:init", init);
  return s;
}
export async function send<E extends keyof ClientToServerEvents>(s: Client, event: E, payload: Parameters<ClientToServerEvents[E]>[0]): Promise<any> {
  const r = await (s as any).timeout(8000).emitWithAck(event, payload);
  if (!r.ok) throw Object.assign(new Error(r.error.code), r.error);
  return r.data;
}
export const next = <E extends keyof ServerToClientEvents>(s: Client, event: E, ms = 6000) =>
  new Promise<Parameters<ServerToClientEvents[E]>[0]>((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timed out waiting for ${event}`)), ms);
    (s as any).once(event, (p: any) => { clearTimeout(t); res(p); });
  });
export const quiet = async (s: Client, event: keyof ServerToClientEvents, ms = 700) => {
  let seen = false;
  const f = () => { seen = true; };
  (s as any).on(event, f);
  await sleep(ms);
  (s as any).off(event, f);
  return !seen;
};
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const prefs = (p: Partial<MatchPreferences> = {}): MatchPreferences => ({
  country: null, showCountry: false, preferredCountry: "any", countryStrict: false, language: "en", preferredLanguage: "any", languageStrict: false, interests: [], ...p,
});
/** Two people, matched and past the handshake. */
export async function pair(a: Client, b: Client, mode: Mode = "text", pa = prefs(), pb = prefs()) {
  const found = [next(a, "match:found"), next(b, "match:found")] as const;
  const ready = [next(a, "match:ready"), next(b, "match:ready")] as const;
  await send(a, "queue:join", { mode, preferences: pa });
  await send(b, "queue:join", { mode, preferences: pb });
  const [fa] = await Promise.all(found);
  await Promise.all([send(a, "match:accept", { matchId: fa.matchId }), send(b, "match:accept", { matchId: fa.matchId })]);
  const [ra, rb] = await Promise.all(ready);
  return { matchId: fa.matchId, viewA: ra, viewB: rb };
}
export async function duo(mode: Mode = "text") {
  const [ha, hb] = await Promise.all([guest(), guest()]);
  const [a, b] = await Promise.all([connect(ha), connect(hb)]);
  return { ha, hb, a, b, ...(await pair(a, b, mode)) };
}

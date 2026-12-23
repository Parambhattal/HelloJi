import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { isIPv6 } from "node:net";
import { env } from "../config/env";

const derive = (label: string) => Buffer.from(hkdfSync("sha256", env.DATA_ENCRYPTION_KEY, "helloji", label, 32));
const dataKey = derive("data-encryption");
const networkKey = derive("network-hash");

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const hmac = (key: string | Buffer, s: string) => createHmac("sha256", key).update(s).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const pick = <T>(items: readonly T[]): T => items[randomInt(items.length)]!;

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** No 0/O/1/l/I, so codes survive being read aloud. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz";
export const randomCode = (length = 10) => Array.from({ length }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

export function encrypt(plain: string): Uint8Array<ArrayBuffer> {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", dataKey, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return new Uint8Array(Buffer.concat([iv, c.getAuthTag(), body]));
}
export function decrypt(data: Uint8Array): string {
  const b = Buffer.from(data);
  const d = createDecipheriv("aes-256-gcm", dataKey, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

/** Keyed hash of a network. IPv6 is grouped by /64 because one household gets a whole /64. */
export function networkHash(ip: string): string {
  let n = ip.replace(/^::ffff:(?=\d+\.)/, "");
  if (isIPv6(n)) {
    const [head = "", tail] = n.split("::");
    const h = head.split(":").filter(Boolean), t = (tail ?? "").split(":").filter(Boolean);
    const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
    n = full.slice(0, 4).map((x) => x.padStart(4, "0")).join(":");
  }
  return hmac(networkKey, n).slice(0, 32);
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf: Buffer): string {
  let bits = "";
  for (const b of buf) bits += b.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? []).map((g) => B32[parseInt(g.padEnd(5, "0"), 2)]).join("");
}
export function base32Decode(s: string): Buffer {
  const bits = [...s].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((g) => parseInt(g, 2)));
}
/** RFC 6238, SHA-1, 30 s steps, 6 digits: what authenticator apps expect. */
export function totp(secret: Buffer, time = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30_000)));
  const h = createHmac("sha1", secret).update(counter).digest();
  const o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** Returns the matched time step (so callers can refuse reuse), or null. */
export function verifyTotp(secret: Buffer, code: string, now = Date.now()): number | null {
  for (const drift of [0, -1, 1]) if (safeEqual(totp(secret, now + drift * 30_000), code)) return Math.floor(now / 30_000) + drift;
  return null;
}

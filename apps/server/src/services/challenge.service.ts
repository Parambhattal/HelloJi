import { randomInt } from "node:crypto";
import { env } from "../config/env";
import { hmac, randomToken, safeEqual, sha256 } from "../utils/crypto";
import { AppError } from "../utils/errors";
import { redis } from "./redis.service";

const TTL_MS = 10 * 60_000;

/** A small puzzle that costs a browser under a second and a bot farm real money. No third party involved. */
export function createChallenge() {
  const salt = `${Date.now() + TTL_MS}.${randomToken(12)}`;
  const target = sha256(`${salt}:${randomInt(env.CHALLENGE_DIFFICULTY)}`);
  return { challenge: `${salt}|${target}|${hmac(env.JWT_ACCESS_SECRET, `pow:${salt}:${target}`)}`, max: env.CHALLENGE_DIFFICULTY };
}
export async function verifyChallenge(challenge: string, solution: number) {
  const [salt = "", target = "", sig = ""] = challenge.split("|");
  const bad = new AppError("CHALLENGE_FAILED", "The quick browser check didn't pass. Try again.", 400);
  if (!safeEqual(sig, hmac(env.JWT_ACCESS_SECRET, `pow:${salt}:${target}`))) throw bad;
  if (Number(salt.split(".")[0]) < Date.now() || sha256(`${salt}:${solution}`) !== target) throw bad;
  if ((await redis.set(`challenge:${sha256(salt)}`, 1, "PX", TTL_MS, "NX")) !== "OK") throw bad;
}

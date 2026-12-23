import { MINIMUM_AGE, POLICY_VERSION } from "@helloji/shared-config";
import type { api } from "@helloji/validation";
import jwt from "jsonwebtoken";
import type { z } from "zod";
import { env } from "../config/env";
import { randomToken } from "../utils/crypto";
import { AppError } from "../utils/errors";
import { db } from "./db";
import { redis } from "./redis.service";
import type { Actor } from "./session.service";

export function ageOn(birthDate: string, today = new Date()): number {
  const [y, m, d] = birthDate.split("-").map(Number) as [number, number, number];
  const beforeBirthday = today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d);
  return today.getUTCFullYear() - y - (beforeBirthday ? 1 : 0);
}

const lockKeys = (a: Actor) => [`age-lock:${a.id}`, ...(a.networkHash ? [`age-lock:n_${a.networkHash}`] : [])];

export async function startAttestation(actor: Actor): Promise<string> {
  if (env.AGE_ASSURANCE_MODE !== "attestation") throw new AppError("NOT_AVAILABLE", "Age checks don't use an outside provider here.", 404);
  const nonce = randomToken(18);
  await redis.set(`age-nonce:${actor.id}`, nonce, "EX", 1800);
  const url = new URL(env.AGE_ATTESTATION_START_URL!);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("audience", env.AGE_ATTESTATION_AUDIENCE);
  url.searchParams.set("return_url", `${env.APP_URL}/age-check`);
  return url.toString();
}

export async function verifyAge(actor: Actor, input: z.output<typeof api.verifyAge>) {
  if (await redis.exists(...lockKeys(actor))) throw new AppError("UNDERAGE", `HelloJi is only for people aged ${MINIMUM_AGE} and over.`, 403);
  if (input.method !== env.AGE_ASSURANCE_MODE) throw new AppError("METHOD_NOT_ALLOWED", "That age check isn't available.", 400);

  let adult: boolean;
  if (input.method === "declared") {
    const age = ageOn(input.birthDate);
    if (age > 120 || age < 0) throw new AppError("INVALID_DATE", "Check the date of birth you entered.", 400);
    adult = age >= MINIMUM_AGE;
  } else {
    const nonce = await redis.getdel(`age-nonce:${actor.id}`);
    try {
      const p = jwt.verify(input.token, env.AGE_ATTESTATION_PUBLIC_KEY!, { algorithms: ["RS256", "ES256"], audience: env.AGE_ATTESTATION_AUDIENCE, issuer: env.AGE_ATTESTATION_ISSUER, maxAge: "30m" });
      if (typeof p !== "object" || !nonce || p.nonce !== nonce) throw new Error("nonce");
      adult = p.age_over_18 === true;
    } catch {
      throw new AppError("ATTESTATION_INVALID", "We couldn't confirm that age check. Start it again.", 400);
    }
  }
  if (!adult) {
    // Stops someone simply going back and typing a different year. Only the refusal is remembered, never the date.
    // The network lock is short because households share a connection.
    const [own, network] = lockKeys(actor);
    await redis.set(own!, 1, "EX", 7 * 86400);
    if (network) await redis.set(network, 1, "EX", 1800);
    throw new AppError("UNDERAGE", `HelloJi is only for people aged ${MINIMUM_AGE} and over.`, 403);
  }
  const data = { ageVerifiedAt: new Date(), guidelinesVersion: POLICY_VERSION };
  await db.$transaction([
    actor.kind === "user" ? db.user.update({ where: { id: actor.rawId }, data }) : db.guestSession.update({ where: { id: actor.rawId }, data }),
    db.consentRecord.createMany({ data: [
      { actorId: actor.id, kind: "age", policyVersion: POLICY_VERSION, method: input.method },
      { actorId: actor.id, kind: "guidelines", policyVersion: POLICY_VERSION },
    ] }),
  ]);
}

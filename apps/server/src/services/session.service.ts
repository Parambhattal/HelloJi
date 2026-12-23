import { MINIMUM_AGE, POLICY_VERSION } from "@helloji/shared-config";
import type { SessionView } from "@helloji/shared-types";
import { AppError } from "../utils/errors";
import { db } from "./db";

export interface Actor {
  id: string;
  rawId: string;
  kind: "guest" | "user";
  displayName: string;
  ageVerified: boolean;
  guidelinesAccepted: boolean;
  emailVerified: boolean;
  networkHash: string | null;
  readReceipts: boolean;
}

export async function loadActor(actorId: string): Promise<Actor | null> {
  const rawId = actorId.slice(2);
  if (actorId.startsWith("u_")) {
    const u = await db.user.findUnique({ where: { id: rawId } });
    return u && {
      id: actorId, rawId, kind: "user", displayName: u.username, ageVerified: !!u.ageVerifiedAt, guidelinesAccepted: u.guidelinesVersion === POLICY_VERSION,
      emailVerified: !!u.emailVerifiedAt, networkHash: null, readReceipts: u.readReceipts,
    };
  }
  const g = await db.guestSession.findUnique({ where: { id: rawId } });
  return g && {
    id: actorId, rawId, kind: "guest", displayName: g.displayName, ageVerified: !!g.ageVerifiedAt, guidelinesAccepted: g.guidelinesVersion === POLICY_VERSION,
    emailVerified: false, networkHash: g.networkHash, readReceipts: false,
  };
}

export const activeBan = (actor: Pick<Actor, "id" | "networkHash">) =>
  db.ban.findFirst({
    where: {
      actorId: { in: actor.networkHash ? [actor.id, `n_${actor.networkHash}`] : [actor.id] },
      liftedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    orderBy: { expiresAt: { sort: "desc", nulls: "first" } },
  });

export const banView = (b: { id: string; reason: string; expiresAt: Date | null }) => ({ banId: b.id, reason: b.reason, expiresAt: b.expiresAt?.toISOString() ?? null });

export async function sessionView(actor: Actor): Promise<SessionView> {
  const ban = await activeBan(actor);
  return {
    kind: actor.kind, displayName: actor.displayName, ageVerified: actor.ageVerified, guidelinesAccepted: actor.guidelinesAccepted,
    emailVerified: actor.emailVerified, ban: ban ? banView(ban) : null,
  };
}

export async function assertMayChat(actor: Actor) {
  if (!actor.ageVerified || !actor.guidelinesAccepted) throw new AppError("AGE_CHECK_REQUIRED", `Confirm you're ${MINIMUM_AGE} or older and accept the guidelines first.`, 403);
  const ban = await activeBan(actor);
  if (ban) throw new AppError("BANNED", "Your access to HelloJi is restricted.", 403, banView(ban));
}

import { acceptMatch, endMatch, mediaConnected, requireMatch } from "../services/match.service";
import { joinQueue, leaveQueue, requeue } from "../services/matchmaking.service";
import { assertMayChat, loadActor } from "../services/session.service";
import { AppError } from "../utils/errors";
import type { Registrar } from "./handler";

export async function mayChat(id: string) {
  const actor = await loadActor(id);
  if (!actor) throw new AppError("UNAUTHENTICATED", "Your session has ended. Start again.", 401);
  await assertMayChat(actor);
  return actor;
}

export function matchmaking(on: Registrar) {
  on("queue:join", [30, 60_000], async (p, id) => {
    await mayChat(id);
    await joinQueue(id, p.mode, p.preferences);
  });
  on("queue:leave", [60, 60_000], (_p, id) => leaveQueue(id));
  on("match:accept", [60, 60_000], (p, id) => acceptMatch(id, p.matchId));
  on("match:connected", [60, 60_000], (p, id) => mediaConnected(id, p.matchId));
  on("match:next", [40, 60_000], async (p, id) => {
    const m = await requireMatch(id, p.matchId, false);
    if (m.room) throw new AppError("ROOM_MATCH", "Private rooms don't have a next person.", 409);
    // If both press Next, one call ends the match and both go back in the queue.
    await endMatch(m.id, "next", id, [id]);
    await mayChat(id);
    await requeue(id);
  });
  on("match:end", [60, 60_000], async (p, id) => {
    const m = await requireMatch(id, p.matchId, false);
    await endMatch(m.id, p.reason ?? "stop", id);
  });
}

import { requireMatch } from "../services/match.service";
import { blockPartner } from "../services/presence.service";
import { emitTo } from "../services/realtime";
import { redis } from "../services/redis.service";
import { createReport, createSystemReport } from "../services/safety.service";
import { requestFriend } from "../services/friend.service";
import type { Registrar } from "./handler";
import { mayChat } from "./matchmaking";

export function safety(on: Registrar) {
  on("report:create", [10, 60_000], (p, id) => createReport(id, p));
  on("user:block", [20, 60_000], (p, id) => blockPartner(id, p.matchId));
  on("friend:request", [10, 60_000], async (p, id) => ({ status: await requestFriend(await mayChat(id), p.matchId) }));
  /**
   * The image check runs in browsers, so its result is a hint, never proof. A viewer seeing repeated explicit frames,
   * or a camera owner's own app saying so, queues the case for a person. It never restricts anyone by itself.
   */
  on("moderation:signal", [30, 60_000], async (p, id) => {
    const m = await requireMatch(id, p.matchId);
    if (p.score < 0.8) return;
    const subject = p.source === "local" ? id : m.partner;
    const key = `signal:${m.id}:${subject}`;
    const n = await redis.incr(key);
    await redis.expire(key, 3600);
    if (p.source === "local" && n === 1) emitTo(id, "moderation:warning", { message: "Your camera may be showing something that breaks our guidelines." });
    if (n === 3) await createSystemReport(m.id, subject, "sexual_content", `Browser image check (${p.source}) flagged repeated frames. Unverified.`, 2);
  });
}

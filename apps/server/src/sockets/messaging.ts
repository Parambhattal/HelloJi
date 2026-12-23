import { env } from "../config/env";
import { requireMatch } from "../services/match.service";
import { messagesTotal } from "../services/metrics";
import { BLOCK_MESSAGES, messageFingerprint, moderateText } from "../services/moderation.service";
import { emitTo } from "../services/realtime";
import { bumpStat, keys, redis } from "../services/redis.service";
import { addStrike, logMessage } from "../services/safety.service";
import { AppError } from "../utils/errors";
import type { Registrar } from "./handler";

const STRIKES: Partial<Record<string, number>> = { minor_safety: 5, threat: 3, hate: 3, sexual: 2, scam: 2 };

export function messaging(on: Registrar) {
  on("chat:send", [20, 10_000], async (p, id) => {
    const m = await requireMatch(id, p.matchId);
    if (m.state === "RESERVED") throw new AppError("NOT_CONNECTED", "Still connecting. Try again in a second.", 409);
    if (p.text.length > env.MAX_MESSAGE_LENGTH) throw new AppError("MESSAGE_TOO_LONG", `Keep messages under ${env.MAX_MESSAGE_LENGTH} characters.`);
    const sentAt = Date.now();
    // A retry of a message that already arrived is acknowledged again, not delivered twice.
    if ((await redis.set(`msg:${m.id}:${id}:${p.clientId}`, sentAt, "EX", 600, "NX")) !== "OK") return { sentAt };

    const print = `spam:${id}:${messageFingerprint(p.text)}`;
    const repeats = await redis.incr(print);
    if (repeats === 1) await redis.expire(print, 300);
    const verdict = p.text.length > 12 && repeats > 4 ? { action: "block" as const, category: "spam" as const, score: 1 } : moderateText(p.text);
    messagesTotal.inc({ result: verdict.action });

    if (verdict.action === "block") {
      bumpStat("messagesBlocked");
      await logMessage(m.id, id, p.text, sentAt);
      await addStrike(id, m.id, STRIKES[verdict.category!] ?? 1, verdict.category!);
      throw new AppError("MESSAGE_BLOCKED", BLOCK_MESSAGES[verdict.category!], 422);
    }
    if (verdict.action === "flag") emitTo(id, "moderation:warning", { message: BLOCK_MESSAGES[verdict.category!] });
    await logMessage(m.id, id, p.text, sentAt);
    emitTo(m.partner, "chat:message", { matchId: m.id, clientId: p.clientId, text: p.text, sentAt, flagged: verdict.action === "flag" });
    return { sentAt };
  });
  on("chat:typing", [60, 10_000], async (p, id) => {
    const m = await requireMatch(id, p.matchId);
    const key = keys.typing(m.id, id);
    // Only changes are passed on. The key expires by itself if the "stopped" event is lost.
    const changed = p.typing ? (await redis.set(key, 1, "EX", 5, "NX")) === "OK" : (await redis.del(key)) === 1;
    if (changed) emitTo(m.partner, "chat:typing", { matchId: m.id, typing: p.typing });
  });
  on("chat:received", [60, 10_000], async (p, id) => emitTo((await requireMatch(id, p.matchId)).partner, "chat:delivered", p));
  on("chat:read", [60, 10_000], async (p, id) => emitTo((await requireMatch(id, p.matchId)).partner, "chat:read", p));
}

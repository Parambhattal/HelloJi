import { redis, keys } from "../services/redis.service";
import { attachSocket, detach, heartbeat, isCurrentSocket, onlineCount, resume } from "../services/presence.service";
import { roomOnDisconnect } from "../services/room.service";
import { banView, activeBan, loadActor, sessionView } from "../services/session.service";
import { AppError } from "../utils/errors";
import { logger } from "../config/logger";
import type { AppSocket, Registrar } from "./handler";

export function presence(socket: AppSocket, on: Registrar) {
  const init = async (actorId: string, matchId?: string, hasPeer?: boolean) => {
    const actor = await loadActor(actorId);
    if (!actor) throw new AppError("UNAUTHENTICATED", "Your session has ended. Start again.", 401);
    const ban = await activeBan(actor);
    if (ban) {
      socket.emit("session:banned", banView(ban));
      setTimeout(() => socket.disconnect(true), 250);
      return;
    }
    const replaced = await attachSocket(actor, socket.id);
    if (replaced) {
      socket.nsp.to(replaced).emit("session:replaced");
      socket.nsp.in(replaced).disconnectSockets(true);
    }
    const activeMatch = await resume(actorId, matchId, hasPeer);
    socket.emit("session:ready", { session: await sessionView(actor), activeMatch });
    socket.emit("presence:count", { online: await onlineCount() });
  };

  on("session:init", [30, 60_000], (p, id) => init(id, p.resumeMatchId, p.hasPeer));
  on("presence:heartbeat", [30, 60_000], async (_p, id) => {
    const current = await redis.hget(keys.session(id), "socketId");
    if (current === socket.id) await heartbeat(id);
    // The sweep gave up on us (a phone waking from sleep). We're back, so pick up where we left off.
    else if (!current) await init(id, (await redis.get(keys.active(id))) ?? undefined, true);
  });

  socket.on("disconnect", async () => {
    try {
      const id = socket.data.actorId;
      if (!(await isCurrentSocket(id, socket.id))) return;
      await detach(id);
      await roomOnDisconnect(id);
    } catch (err) {
      logger.warn({ err }, "disconnect cleanup failed; the sweep will finish it");
    }
  });
}

import { sweepQueues } from "../services/matchmaking.service";
import { onlineCount, sweepPresence } from "../services/presence.service";
import { broadcastCount } from "../services/realtime";
import { keys, redis, withLock } from "../services/redis.service";

export const matchmakingTick = () => withLock("tick:queues", 10_000, sweepQueues);

let lastCount = -1;
export const presenceTick = () =>
  withLock("tick:presence", 10_000, async () => {
    await sweepPresence();
    const online = await onlineCount();
    if (online !== lastCount) broadcastCount((lastCount = online));
  });

/** One point every 30 s for the admin charts, kept for 24 h. */
export const sampleTick = () =>
  withLock("tick:sample", 25_000, async () => {
    const [online, active, v, a, t] = await Promise.all([onlineCount(), redis.zcard(keys.matches), ...keys.queues.map((q) => redis.zcard(q))]);
    await redis.pipeline().rpush("metrics:series", JSON.stringify({ at: Date.now(), online, active, waiting: v! + a! + t! })).ltrim("metrics:series", -2880, -1).exec();
  });

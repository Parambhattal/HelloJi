import { Queue, Worker } from "bullmq";
import { logger } from "../config/logger";
import { db } from "../services/db";
import { deliver, setMailQueue, type Mail } from "../services/mail.service";
import { matchmakingTick, presenceTick, sampleTick } from "./ticks";
import { redisConnection, redisReady } from "../services/redis.service";

/** Enforces the retention periods promised in the privacy policy. */
export async function purgeExpired(now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * 86400_000);
  const guestCut = ago(1), idle = { lastSeenAt: { lt: guestCut } };
  const [stale, banned, reported] = await Promise.all([
    db.guestSession.findMany({ where: idle, select: { id: true }, take: 5000 }),
    db.ban.findMany({ where: { actorId: { startsWith: "g_" }, liftedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { actorId: true } }),
    db.report.findMany({ where: { reportedId: { startsWith: "g_" }, status: "pending" }, select: { reportedId: true } }),
  ]);
  const keep = new Set([...banned.map((b) => b.actorId), ...reported.map((r) => r.reportedId)]);
  const gone = stale.map((g) => g.id).filter((id) => !keep.has(`g_${id}`));
  const actors = gone.map((id) => `g_${id}`);
  await db.block.deleteMany({ where: { OR: [{ blockerId: { in: actors } }, { blockedId: { in: actors } }] } });
  const result = {
    guests: (await db.guestSession.deleteMany({ where: { id: { in: gone } } })).count,
    evidence: (await db.report.updateMany({ where: { evidenceExpiresAt: { lt: now } }, data: { evidence: null, evidenceExpiresAt: null } })).count,
    matches: (await db.match.deleteMany({ where: { createdAt: { lt: ago(30) } } })).count,
    tokens: (await db.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } })).count + (await db.emailToken.deleteMany({ where: { expiresAt: { lt: now } } })).count,
    rooms: (await db.privateRoom.deleteMany({ where: { expiresAt: { lt: guestCut } } })).count,
  };
  logger.info(result, "retention purge finished");
  return result;
}

export async function startJobs() {
  const connection = redisConnection(), workerConnection = redisConnection();
  const mail = new Queue<Mail>("mail", { connection }), maintenance = new Queue("maintenance", { connection });
  setMailQueue((m) => mail.add("send", m, { attempts: 5, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: true, removeOnFail: 100 }));
  await maintenance.upsertJobScheduler("purge", { every: 3600_000 }, { opts: { removeOnComplete: 10, removeOnFail: 50 } });
  const workers = [
    new Worker<Mail>("mail", (j) => deliver(j.data), { connection: workerConnection }),
    new Worker("maintenance", () => purgeExpired(), { connection: workerConnection }),
  ];
  for (const w of workers) {
    w.on("failed", (job, err) => logger.error({ job: job?.name, err: err.message }, "job failed"));
    w.on("error", () => {});
  }

  const every = (ms: number, fn: () => Promise<void>) => {
    let running = false;
    return setInterval(async () => {
      if (running || !redisReady()) return;
      running = true;
      try { await fn(); } catch (err) { logger.warn({ err }, "tick failed"); } finally { running = false; }
    }, ms);
  };
  const timers = [every(1000, matchmakingTick), every(1000, presenceTick), every(30_000, sampleTick)];

  return async () => {
    timers.forEach(clearInterval);
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all([mail.close(), maintenance.close()]);
    connection.disconnect();
    workerConnection.disconnect();
  };
}

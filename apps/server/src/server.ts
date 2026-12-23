import { createServer } from "node:http";
import { createApp, startDraining } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { startJobs } from "./jobs";
import { db } from "./services/db";
import { registry } from "./services/metrics";
import { redis, redisConnection } from "./services/redis.service";
import { createSockets } from "./sockets";

export async function start(port = env.PORT, metricsPort: number | null = env.METRICS_PORT) {
  await redis.connect().catch((err) => logger.warn({ err: err.message }, "redis isn't up yet; matching stays paused until it is"));
  const pub = redisConnection(), sub = redisConnection();
  const http = createServer(createApp());
  const io = createSockets(http, pub, sub);
  const stopJobs = await startJobs();
  await new Promise<void>((r) => http.listen(port, r));

  // Metrics live on their own port, which the reverse proxy never exposes.
  const metrics = metricsPort === null ? null : createServer(async (_q, res) => { res.setHeader("Content-Type", registry.contentType); res.end(await registry.metrics()); }).listen(metricsPort);
  logger.info({ port }, "HelloJi server ready");

  const stop = async (drainMs = 0) => {
    startDraining();
    // Fail readiness first so the load balancer stops sending people here, then let sockets reconnect elsewhere.
    if (drainMs) await new Promise((r) => setTimeout(r, drainMs));
    // `local` matters: without it the Redis adapter would disconnect everyone on every server.
    io.local.disconnectSockets(true);
    await new Promise((r) => setTimeout(r, 200));
    await io.close();
    metrics?.close();
    await stopJobs();
    for (const c of [pub, sub, redis]) c.disconnect();
    await db.$disconnect();
  };
  return { http, io, stop };
}

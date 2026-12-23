import { isProd } from "./config/env";
import { logger } from "./config/logger";
import { start } from "./server";

const server = await start();
let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, "shutting down");
    setTimeout(() => process.exit(1), 25_000).unref();
    await server.stop(isProd ? 5000 : 0);
    process.exit(0);
  });
}
process.on("unhandledRejection", (err) => logger.error({ err }, "unhandled rejection"));

import { networkInterfaces } from "node:os";
import { defineConfig, devices } from "@playwright/test";

// With E2E_BASE_URL set, the same tests run against a stack that's already up, such as Docker Compose.
const external = process.env.E2E_BASE_URL;
const ip = Object.values(networkInterfaces()).flat().find((i) => i && !i.internal && i.family === "IPv4")?.address ?? "127.0.0.1";
// Each stack has its own ports and Redis database, so several can run at once: E2E_STACK=0 and E2E_STACK=1 in two terminals.
const stack = Number(process.env.E2E_STACK ?? 0), TURN_PORT = 3479 + stack * 10, SERVER = 5080 + stack * 10, WEB = 4180 + stack * 10, ADMIN = WEB + 1;
const env = {
  NODE_ENV: "development", PORT: String(SERVER), METRICS_PORT: String(9180 + stack), LOG_LEVEL: "warn", RATE_LIMIT_SCALE: "50", CHALLENGE_DIFFICULTY: "2000", RECONNECT_GRACE_MS: "10000", TRUST_PROXY_HOPS: "1",
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgresql://helloji:helloji@localhost:5432/helloji",
  REDIS_URL: `${process.env.E2E_REDIS_URL ?? "redis://localhost:6379"}/${9 + stack}`,
  APP_URL: `http://localhost:${WEB}`, CORS_ORIGIN: `http://localhost:${WEB},http://localhost:${ADMIN}`,
  TURN_URLS: `turn:${ip}:${TURN_PORT}?transport=udp,turn:${ip}:${TURN_PORT}?transport=tcp`, TURN_SHARED_SECRET: "e2e-turn-secret", ICE_TRANSPORT_POLICY: "relay",
};
const proxy = { API_PROXY: `http://localhost:${SERVER}` };
export default defineConfig({
  testDir: "tests/e2e", timeout: 60_000, expect: { timeout: 15_000 }, fullyParallel: false, outputDir: `test-results/${stack}`, workers: 1, retries: 0, reporter: [["list"]],
  metadata: { admin: external ? `${external}/admin/` : `http://localhost:${ADMIN}/admin/` },
  use: {
    baseURL: external ?? `http://localhost:${WEB}`, trace: "off", ignoreHTTPSErrors: true,
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], permissions: ["camera", "microphone"] } }],
  webServer: external ? undefined : [
    { command: "infrastructure/coturn/entrypoint.sh", env: { TURN_SHARED_SECRET: env.TURN_SHARED_SECRET, TURN_PORT: String(TURN_PORT), TURN_MIN_PORT: String(50000 + stack * 200), TURN_MAX_PORT: String(50199 + stack * 200), TURN_CONFIG: "infrastructure/coturn/turnserver.conf", TURN_RELAY_IP: ip }, port: TURN_PORT },
    { command: "node ../../node_modules/tsx/dist/cli.mjs src/scripts/seed.ts && node ../../node_modules/tsx/dist/cli.mjs src/index.ts", cwd: "apps/server", env, url: `http://localhost:${SERVER}/readyz` },
    { command: `${process.env.E2E_SKIP_BUILD ? "" : "npm run build && "}npx vite preview --port ${WEB} --strictPort --bypass-lock`, cwd: "apps/web", env: proxy, url: `http://localhost:${WEB}` , timeout: 120_000 },
    { command: `npx vite --port ${ADMIN} --strictPort --bypass-lock`, cwd: "apps/admin", env: proxy, url: `http://localhost:${ADMIN}/admin/` },
  ],
});

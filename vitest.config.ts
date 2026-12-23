import { defineConfig } from "vitest/config";

const env = { NODE_ENV: "test", LOG_LEVEL: "silent" };
export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["tests/unit/**/*.test.ts"], env } },
      {
        test: {
          name: "integration", include: ["tests/integration/**/*.test.ts"], testTimeout: 15_000, hookTimeout: 20_000,
          // Each file gets its own Redis database (see helpers), so files can run side by side.
          globalSetup: "tests/integration/global-setup.ts",
          env: {
            ...env,
            DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://helloji:helloji@localhost:5432/helloji_test",
            TEST_REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://localhost:6379",
            CHALLENGE_DIFFICULTY: "50", RATE_LIMIT_SCALE: "50", RECONNECT_GRACE_MS: "1200", MATCH_RESERVATION_TIMEOUT_MS: "1500", DATABASE_POOL_SIZE: "5",
          },
        },
      },
    ],
  },
});

import { z } from "zod";

const bool = (d: boolean) => z.enum(["true", "false"]).default(d ? "true" : "false").transform((v) => v === "true");
const int = (d: number, min = 0) => z.coerce.number().int().min(min).default(d);
const optional = z.string().optional().transform((v) => v || undefined);
const DEV_PREFIX = "dev-only-";
const secret = (name: string) => z.string().optional().transform((v) => v || `${DEV_PREFIX}${name}-not-for-production-use`);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: int(5000), METRICS_PORT: int(9100),
  APP_URL: z.url().default("http://localhost:5173"),
  DATABASE_URL: z.string().default("postgresql://helloji:helloji@localhost:5432/helloji"),
  DATABASE_POOL_SIZE: int(10, 1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_ACCESS_SECRET: secret("access"), JWT_REFRESH_SECRET: secret("refresh"), DATA_ENCRYPTION_KEY: secret("data"),
  ACCESS_TOKEN_TTL_SECONDS: int(900, 60), REFRESH_TOKEN_TTL_DAYS: int(7, 1),
  COOKIE_DOMAIN: optional, TRUST_PROXY_HOPS: int(0),
  CORS_ORIGIN: z.string().default("http://localhost:5173,http://localhost:5174").transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
  STUN_URLS: z.string().default("").transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
  TURN_URLS: z.string().default("turn:localhost:3478?transport=udp,turn:localhost:3478?transport=tcp").transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
  TURN_SHARED_SECRET: secret("turn"), TURN_CREDENTIAL_TTL_SECONDS: int(3600, 60),
  ICE_TRANSPORT_POLICY: z.enum(["relay", "all"]).default("relay"),
  TURN_METRICS_URL: optional,
  SMTP_HOST: optional, SMTP_PORT: int(587), SMTP_USER: optional, SMTP_PASSWORD: optional,
  MAIL_FROM: z.string().default("HelloJi <no-reply@localhost>"),
  GOOGLE_CLIENT_ID: optional, GOOGLE_CLIENT_SECRET: optional,
  SUPPORT_EMAIL: optional, SOCIAL_LINKS: z.string().default("").transform((s) => s.split(",").map((o) => o.trim()).filter((u) => u.startsWith("https://"))),
  MATCH_RESERVATION_TIMEOUT_MS: int(10_000, 500), MATCH_CONNECT_TIMEOUT_MS: int(45_000, 1000),
  RECONNECT_GRACE_MS: int(15_000), HEARTBEAT_INTERVAL_MS: int(15_000, 1000),
  MAX_MESSAGE_LENGTH: int(1000, 1),
  CHALLENGE_DIFFICULTY: int(40_000, 1),
  AUTO_RESTRICT_REPORTERS: int(3, 2),
  RATE_LIMIT_SCALE: z.coerce.number().positive().default(1),
  AGE_ASSURANCE_MODE: z.enum(["declared", "attestation"]).default("declared"),
  ALLOW_DECLARED_AGE_IN_PRODUCTION: bool(false),
  AGE_ATTESTATION_START_URL: optional, AGE_ATTESTATION_PUBLIC_KEY: optional.transform((v) => v?.replace(/\\n/g, "\n")),
  AGE_ATTESTATION_ISSUER: optional, AGE_ATTESTATION_AUDIENCE: z.string().default("helloji"),
  ENABLE_VIDEO_CHAT: bool(true), ENABLE_TEXT_CHAT: bool(true), ENABLE_VOICE_CHAT: bool(true),
  ENABLE_PRIVATE_ROOMS: bool(true), ENABLE_AI_MODERATION: bool(true), ENABLE_BACKGROUND_BLUR: bool(true),
  MODERATION_TERMS_FILE: optional,
  LOG_LEVEL: z.enum(["silent", "debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.output<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const env = schema.parse(source);
  const problems: string[] = [];
  if (env.NODE_ENV === "production") {
    const secrets = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "DATA_ENCRYPTION_KEY", "TURN_SHARED_SECRET"] as const;
    for (const key of secrets) {
      const v = env[key];
      if (v.startsWith(DEV_PREFIX)) problems.push(`${key} is not set`);
      else if (v.length < 32 || /change[-_ ]?me|example|secret123/i.test(v)) problems.push(`${key} is too weak (use 32+ random characters)`);
    }
    if (new Set(secrets.map((k) => env[k])).size !== secrets.length) problems.push("each secret must be different");
    if (!env.APP_URL.startsWith("https://") && new URL(env.APP_URL).hostname !== "localhost") problems.push("APP_URL must use https");
    if (env.AGE_ASSURANCE_MODE === "declared" && !env.ALLOW_DECLARED_AGE_IN_PRODUCTION)
      problems.push("AGE_ASSURANCE_MODE=declared is self-declaration, not verification. Configure attestation, or set ALLOW_DECLARED_AGE_IN_PRODUCTION=true to accept that risk");
  }
  if (env.AGE_ASSURANCE_MODE === "attestation" && !(env.AGE_ATTESTATION_START_URL && env.AGE_ATTESTATION_PUBLIC_KEY && env.AGE_ATTESTATION_ISSUER))
    problems.push("attestation mode needs AGE_ATTESTATION_START_URL, AGE_ATTESTATION_PUBLIC_KEY and AGE_ATTESTATION_ISSUER");
  if (problems.length) throw new Error(`Refusing to start:\n - ${problems.join("\n - ")}`);
  return env;
}

export const env = loadEnv();
export const isProd = env.NODE_ENV === "production";

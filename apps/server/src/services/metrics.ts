import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";
import { keys, redis } from "./redis.service";

export const registry = new Registry();
collectDefaultMetrics({ register: registry });
const registers = [registry];

export const httpDuration = new Histogram({ name: "helloji_http_request_seconds", help: "API latency", labelNames: ["method", "route", "status"], buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2.5], registers });
export const matchWait = new Histogram({ name: "helloji_match_wait_seconds", help: "Time from joining the queue to a match", labelNames: ["mode"], buckets: [0.5, 1, 2, 5, 10, 20, 30, 60, 120], registers });
export const matchesTotal = new Counter({ name: "helloji_matches_total", help: "Matches by outcome", labelNames: ["mode", "outcome"], registers });
export const messagesTotal = new Counter({ name: "helloji_messages_total", help: "Text messages by moderation result", labelNames: ["result"], registers });
export const reportsTotal = new Counter({ name: "helloji_reports_total", help: "Reports", labelNames: ["source", "reason"], registers });

const live = (name: string, help: string, read: () => Promise<number>) =>
  new Gauge({ name, help, registers, async collect() { try { this.set(await read()); } catch { this.set(NaN); } } });
live("helloji_online_sessions", "Connected sessions", () => redis.zcard(keys.presence));
live("helloji_active_matches", "Active conversations", () => redis.zcard(keys.matches));
for (const m of ["video", "voice", "text"] as const) live(`helloji_queue_${m}`, `People waiting for ${m}`, () => redis.zcard(keys.queue(m)));

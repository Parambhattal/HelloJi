import { DEFAULT_MATCHMAKING } from "@helloji/shared-config";
import type { MatchmakingSettings } from "@helloji/shared-types";
import { db } from "./db";

let cached: { at: number; value: MatchmakingSettings } | null = null;

export async function getMatchmakingSettings(): Promise<MatchmakingSettings> {
  if (cached && Date.now() - cached.at < 10_000) return cached.value;
  try {
    const row = await db.platformSetting.findUnique({ where: { key: "matchmaking" } });
    cached = { at: Date.now(), value: { ...DEFAULT_MATCHMAKING, ...(row?.value as object | undefined) } };
  } catch {
    // Keep matching on the last known settings if the database blips.
    cached = { at: Date.now(), value: cached?.value ?? DEFAULT_MATCHMAKING };
  }
  return cached.value;
}
export async function setMatchmakingSettings(value: MatchmakingSettings) {
  await db.platformSetting.upsert({ where: { key: "matchmaking" }, create: { key: "matchmaking", value: { ...value } }, update: { value: { ...value } } });
  cached = { at: Date.now(), value };
}

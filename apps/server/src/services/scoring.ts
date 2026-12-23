import type { MatchmakingSettings, MatchPreferences } from "@helloji/shared-types";

export interface Candidate {
  id: string;
  prefs: MatchPreferences;
  joinedAt: number;
}

const INITIAL_THRESHOLD = 0.35;
const RECENT_PENALTY = 0.6;

export const sharedInterests = (a: MatchPreferences, b: MatchPreferences) => a.interests.filter((i) => b.interests.includes(i));

/** Strict preferences are never relaxed. Both sides must be satisfied. */
export function strictlyCompatible(a: MatchPreferences, b: MatchPreferences): boolean {
  const ok = (me: MatchPreferences, them: MatchPreferences) =>
    !(me.countryStrict && me.preferredCountry !== "any" && them.country !== me.preferredCountry) &&
    !(me.languageStrict && me.preferredLanguage !== "any" && them.language !== me.preferredLanguage);
  return ok(a, b) && ok(b, a);
}

function interestScore(a: MatchPreferences, b: MatchPreferences) {
  if (!a.interests.length && !b.interests.length) return 0.5;
  if (!a.interests.length || !b.interests.length) return 0.3;
  return Math.min(1, sharedInterests(a, b).length / 2);
}
const languageSide = (me: MatchPreferences, them: MatchPreferences) =>
  me.preferredLanguage === "any" ? (me.language === them.language ? 1 : 0.4) : me.preferredLanguage === them.language ? 1 : 0;
const countrySide = (me: MatchPreferences, them: MatchPreferences) =>
  me.preferredCountry === "any" ? 0.5 : me.preferredCountry === them.country ? 1 : 0;

export interface PairScore {
  score: number;
  acceptable: boolean;
}

export function scorePair(a: Candidate, b: Candidate, s: MatchmakingSettings, now: number, recentlyMatched = false): PairScore {
  if (a.id === b.id || !strictlyCompatible(a.prefs, b.prefs)) return { score: -Infinity, acceptable: false };
  const waited = Math.max(now - a.joinedAt, now - b.joinedAt, 0);
  const patience = s.relaxAfterMs > 0 ? Math.min(1, waited / s.relaxAfterMs) : 1;
  const total = s.weightInterests + s.weightLanguage + s.weightCountry + s.weightWait || 1;
  let score =
    (s.weightInterests * interestScore(a.prefs, b.prefs) +
      (s.weightLanguage * (languageSide(a.prefs, b.prefs) + languageSide(b.prefs, a.prefs))) / 2 +
      (s.weightCountry * (countrySide(a.prefs, b.prefs) + countrySide(b.prefs, a.prefs))) / 2 +
      s.weightWait * patience) / total;
  if (recentlyMatched) score -= RECENT_PENALTY;
  // The bar falls as people wait, until any strictly compatible pair is good enough.
  const threshold = INITIAL_THRESHOLD - patience * (INITIAL_THRESHOLD + RECENT_PENALTY);
  return { score, acceptable: score >= threshold };
}

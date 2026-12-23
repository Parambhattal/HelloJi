import { DEFAULT_MATCHMAKING as S } from "@helloji/shared-config";
import type { MatchPreferences } from "@helloji/shared-types";
import { describe, expect, it } from "vitest";
import { scorePair, strictlyCompatible } from "../../apps/server/src/services/scoring";

const prefs = (p: Partial<MatchPreferences> = {}): MatchPreferences => ({ country: null, showCountry: false, preferredCountry: "any", countryStrict: false, language: "en", preferredLanguage: "any", languageStrict: false, interests: [], ...p });
const c = (id: string, p: Partial<MatchPreferences> = {}, joinedAt = 1000) => ({ id, prefs: prefs(p), joinedAt });
const later = 1000 + S.relaxAfterMs;

describe("scorePair", () => {
  it("never matches someone with themselves", () => expect(scorePair(c("a"), c("a"), S, 1000).acceptable).toBe(false));
  it("matches two people without preferences straight away", () => expect(scorePair(c("a"), c("b"), S, 1000).acceptable).toBe(true));
  it("prefers shared interests, then language", () => {
    const me = c("a", { interests: ["music", "coding"] });
    const both = scorePair(me, c("b", { interests: ["music", "coding"] }), S, 1000).score;
    const one = scorePair(me, c("b", { interests: ["music"] }), S, 1000).score;
    const none = scorePair(me, c("b", { interests: ["art"] }), S, 1000).score;
    const foreign = scorePair(me, c("b", { interests: ["art"], language: "hi" }), S, 1000).score;
    expect(both).toBeGreaterThan(one);
    expect(one).toBeGreaterThan(none);
    expect(none).toBeGreaterThan(foreign);
  });
  it("holds out for a better match at first, then relaxes", () => {
    const [a, b] = [c("a", { interests: ["music"], preferredLanguage: "fr" }), c("b", { interests: ["art"] })];
    expect(scorePair(a, b, S, 1000).acceptable).toBe(false);
    expect(scorePair(a, b, S, later).acceptable).toBe(true);
  });
  it("is symmetric", () => {
    const a = c("a", { interests: ["music"], preferredCountry: "IN" }), b = c("b", { country: "IN", language: "hi" }, 500);
    expect(scorePair(a, b, S, 3000)).toEqual(scorePair(b, a, S, 3000));
  });
  it("avoids recent partners while others may be available", () => {
    expect(scorePair(c("a"), c("b"), S, 1000, true).acceptable).toBe(false);
    expect(scorePair(c("a"), c("b"), S, later, true).acceptable).toBe(true);
  });
  it("never relaxes strict preferences, however long the wait", () => {
    const a = c("a", { preferredCountry: "JP", countryStrict: true });
    expect(scorePair(a, c("b", { country: "IN" }), S, later * 100).acceptable).toBe(false);
    expect(scorePair(a, c("b"), S, later * 100).acceptable).toBe(false);
    expect(scorePair(a, c("b", { country: "JP" }), S, 1000).acceptable).toBe(true);
  });
  it("requires strict preferences to hold both ways", () => {
    const hi = prefs({ language: "hi", preferredLanguage: "en", languageStrict: true }), en = prefs({ language: "en", preferredLanguage: "fr", languageStrict: true });
    expect(strictlyCompatible(hi, en)).toBe(false);
    expect(strictlyCompatible(hi, { ...en, languageStrict: false })).toBe(true);
  });
});

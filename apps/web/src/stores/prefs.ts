import type { MatchPreferences } from "@helloji/shared-types";
import { DEFAULT_PREFERENCES, preferences } from "@helloji/validation";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Quality } from "../services/peer";

interface Prefs {
  match: MatchPreferences;
  /** Start every stranger's video blurred until you choose to see it. */
  blurStrangers: boolean;
  blurBackground: boolean;
  quality: Quality;
  cameraId: string;
  micId: string;
  set: (p: Partial<Omit<Prefs, "set" | "setMatch">>) => void;
  setMatch: (p: Partial<MatchPreferences>) => void;
}
export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      match: DEFAULT_PREFERENCES, blurStrangers: true, blurBackground: false, quality: "auto", cameraId: "", micId: "",
      set: (p) => set(p),
      setMatch: (p) => set((s) => ({ match: { ...s.match, ...p } })),
    }),
    {
      name: "hj-prefs",
      merge: (saved, now) => {
        const s = (saved ?? {}) as Partial<Prefs>, ok = preferences.safeParse(s.match);
        return { ...now, ...s, match: ok.success ? ok.data : now.match };
      },
    },
  ),
);

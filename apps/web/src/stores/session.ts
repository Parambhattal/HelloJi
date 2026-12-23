import type { Mode, SessionView } from "@helloji/shared-types";
import { create } from "zustand";
import { api, ApiError, solveChallenge } from "../services/api";
import { startHeartbeat } from "../services/socket";
import { usePrefs } from "./prefs";

export interface AppConfig {
  modes: Record<Mode, boolean>;
  features: { privateRooms: boolean; imageModeration: boolean; backgroundBlur: boolean; googleLogin: boolean };
  ageAssurance: "declared" | "attestation";
  minimumAge: number;
  maxMessageLength: number;
  heartbeatMs: number;
  supportEmail: string | null;
  socialLinks: string[];
}
export interface Profile { email: string; username: string; bio: string; readReceipts: boolean; hasPassword: boolean; createdAt: string }
export type Me = SessionView & { profile: Profile | null };

interface SessionStore {
  me: Me | null;
  /** false until we know whether this browser already has a session */
  loaded: boolean;
  config: AppConfig | null;
  configError: boolean;
  interests: { slug: string; label: string }[];
  load: () => Promise<void>;
  reload: () => Promise<void>;
  ensure: () => Promise<Me>;
}
export const useSession = create<SessionStore>((set, get) => ({
  me: null, loaded: false, config: null, configError: false, interests: [],
  load: async () => {
    set({ configError: false });
    const [config, interests] = await Promise.all([api.get<AppConfig>("/config").catch(() => null), api.get<{ slug: string; label: string }[]>("/interests").catch(() => [])]);
    if (config) startHeartbeat(config.heartbeatMs);
    set({ config, interests, configError: !config });
    await get().reload();
  },
  reload: async () => {
    try {
      const me = await api.get<Me>("/users/me");
      set({ me, loaded: true });
      if (me.kind === "user") usePrefs.getState().setMatch(await api.get("/users/preferences"));
    } catch (e) {
      set({ loaded: true, ...(e instanceof ApiError && e.status === 401 ? { me: null } : {}) });
    }
  },
  ensure: async () => {
    if (get().me) return get().me!;
    await api.post("/auth/guest", await solveChallenge());
    await get().reload();
    if (!get().me) throw new ApiError("COOKIES", "HelloJi needs cookies to keep your session. Allow them for this site and try again.", 0);
    return get().me!;
  },
}));

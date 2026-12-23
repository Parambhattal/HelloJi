import { applyTheme, type Theme } from "@helloji/ui";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Lang } from "../utils/i18n";

export const useUI = create<{ theme: Theme; lang: Lang; setTheme: (t: Theme) => void; setLang: (l: Lang) => void }>()(
  persist((set) => ({ theme: "dark", lang: "en", setTheme: (theme) => { applyTheme(theme); set({ theme }); }, setLang: (lang) => { document.documentElement.lang = lang; set({ lang }); } }), { name: "hj-ui" }),
);
applyTheme(useUI.getState().theme);
document.documentElement.lang = useUI.getState().lang;
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(useUI.getState().theme));

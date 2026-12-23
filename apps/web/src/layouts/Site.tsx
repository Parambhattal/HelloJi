import { Button, IconButton, Logo, Menu, type Theme } from "@helloji/ui";
import { Languages, Menu as Burger, Monitor, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { useSession } from "../stores/session";
import { useUI } from "../stores/ui";
import { UI_LANGS, useT, type Lang } from "../utils/i18n";

const NAV = [["/", "Home"], ["/how-it-works", "How it works"], ["/guidelines", "Community guidelines"], ["/safety", "Safety"], ["/about", "About us"]] as const;
const THEMES: { value: Theme; label: string; icon: React.ReactNode }[] = [{ value: "dark", label: "Dark", icon: <Moon /> }, { value: "light", label: "Light", icon: <Sun /> }, { value: "system", label: "Match my device", icon: <Monitor /> }];
const APP = /^\/(video|voice|text|room\/)/;

export function Site() {
  const t = useT(), { theme, lang, setTheme, setLang } = useUI(), { pathname } = useLocation(), me = useSession((s) => s.me), config = useSession((s) => s.config), [open, setOpen] = useState(false);
  const inApp = APP.test(pathname), user = me?.kind === "user";
  useEffect(() => { setOpen(false); scrollTo(0, 0); }, [pathname]);
  const account = user ? <Button asChild size="sm" variant="secondary"><Link to="/profile">{me.displayName}</Link></Button> : <><Button asChild size="sm" variant="ghost"><Link to="/login">{t("Sign in")}</Link></Button><Button asChild size="sm" variant="secondary"><Link to="/register">{t("Create account")}</Link></Button></>;
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only z-70 rounded-md bg-brand px-4 py-2 text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3">Skip to content</a>
      <header className="sticky top-0 z-40 h-16 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center gap-2 px-4 sm:px-6">
          <Link to="/" aria-label="HelloJi home" className="mr-4 flex"><Logo /></Link>
          {!inApp && <nav aria-label="Main" className="hidden grow items-center gap-1 lg:flex">{NAV.map(([to, label]) => <NavLink key={to} to={to} end className="rounded-sm px-3 py-2 text-[0.95rem] font-medium text-soft hover:text-ink aria-[current=page]:text-ink">{t(label)}</NavLink>)}</nav>}
          <div className="ml-auto flex items-center gap-1">
            <Menu trigger={<IconButton label="Language" variant="ghost"><Languages /></IconButton>} items={(Object.entries(UI_LANGS) as [Lang, string][]).map(([k, label]) => ({ label, checked: k === lang, onSelect: () => setLang(k) }))} />
            <Menu trigger={<IconButton label="Theme" variant="ghost">{theme === "light" ? <Sun /> : theme === "system" ? <Monitor /> : <Moon />}</IconButton>} items={THEMES.map((x) => ({ label: x.label, icon: x.icon, checked: x.value === theme, onSelect: () => setTheme(x.value) }))} />
            <div className="hidden items-center gap-2 pl-2 sm:flex">{account}</div>
            <IconButton label={t("Menu")} variant="ghost" className="lg:hidden" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? <X /> : <Burger />}</IconButton>
          </div>
        </div>
        {open && <nav aria-label="Main" className="pop border-b border-line bg-bg px-4 pb-5 pt-2 lg:hidden">{NAV.map(([to, label]) => <NavLink key={to} to={to} end className="block rounded-sm px-3 py-3 text-lg font-medium text-soft aria-[current=page]:text-ink">{t(label)}</NavLink>)}<div className="mt-3 flex gap-2 px-3 sm:hidden">{account}</div></nav>}
      </header>
      <main id="main" className="flex grow flex-col"><Outlet /></main>
      {!inApp && (
        <footer className="border-t border-line">
          <div className="mx-auto grid max-w-7xl gap-10 px-5 py-12 sm:px-6 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
            <div><Logo /><p className="mt-3 text-soft">One Hello. Endless Possibilities.</p></div>
            {([["Chat", [["/video", t("Video chat")], ["/voice", t("Voice chat")], ["/text", t("Text chat")], ["/rooms", t("Private room")]]], ["HelloJi", [["/how-it-works", t("How it works")], ["/about", t("About us")], ["/contact", "Contact and support"]]], ["Rules", [["/guidelines", t("Community guidelines")], ["/safety", t("Safety")], ["/terms", "Terms"], ["/privacy", "Privacy policy"]]]] as [string, [string, string][]][]).map(([title, links]) => (
              <nav key={title} aria-label={title}><h2 className="mb-3 text-base">{title}</h2><ul className="grid gap-2">{links.map(([to, label]) => <li key={to}><Link to={to} className="text-soft hover:text-ink">{label}</Link></li>)}</ul></nav>
            ))}
          </div>
          {!!config?.socialLinks.length && <div className="mx-auto flex max-w-7xl flex-wrap gap-5 px-5 pb-10 sm:px-6">{config.socialLinks.map((u) => <a key={u} href={u} rel="noopener noreferrer" target="_blank" className="text-soft hover:text-ink">{new URL(u).hostname.replace(/^www\./, "")}</a>)}</div>}
        </footer>
      )}
    </div>
  );
}

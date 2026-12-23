import { applyTheme, Button, cn, Field, IconButton, Input, Logo, Toaster, TooltipProvider } from "@helloji/ui";
import { LogOut, Moon, Sun } from "lucide-react";
import QR from "qrcode";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, NavLink, Route, Routes } from "react-router";
import { call, signedOut, text, type Me } from "./api";
import "./index.css";
import { Appeals, Bans, ReportPage, Reports } from "./Moderation";
import { Health, Overview } from "./Overview";
import { Audit, Interests, Matching, roleName, Team } from "./Settings";

type Step = { step: "enroll"; secret: string; uri: string } | { step: "code" } | { step: "done" };
function Login({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ email: "", password: "", code: "" }), [step, setStep] = useState<Step | null>(null), [qr, setQr] = useState(""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await call<Step>("POST", "/auth/login", { email: f.email, password: f.password, ...(step ? { code: f.code.replace(/\s/g, "") } : {}) });
      if (r.step === "done") return onDone();
      if (r.step === "enroll") setQr(await QR.toDataURL(r.uri, { margin: 2, width: 220 }));
      setStep(r);
    } catch (e) { setError(text(e)); } finally { setBusy(false); }
  };
  return (
    <main className="mx-auto w-full max-w-sm px-5 py-20">
      <Logo /><h1 className="mt-10 text-3xl">{!step ? "Sign in to admin" : step.step === "enroll" ? "Set up two-step sign-in" : "Enter your code"}</h1>
      <form className="mt-7 grid gap-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {!step ? <><Field label="Email">{(p) => <Input {...p} type="email" required autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field><Field label="Password">{(p) => <Input {...p} type="password" required autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field></> : (
          <>
            {step.step === "enroll" && <><p className="text-soft">Scan this with an authenticator app, then type the code it shows.</p><img src={qr} alt="QR code for your authenticator app" className="size-52 rounded-md bg-white" /><p className="text-sm text-soft">Can't scan it? Type this key: <code data-testid="secret" className="break-all text-ink">{step.secret}</code></p></>}
            <Field label="6-digit code">{(p) => <Input {...p} autoFocus inputMode="numeric" autoComplete="one-time-code" required maxLength={7} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />}</Field>
          </>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}
        <Button type="submit" size="lg" busy={busy}>{step ? "Sign in" : "Continue"}</Button>
      </form>
    </main>
  );
}
function App() {
  const [me, setMe] = useState<Me | null | undefined>(), [dark, setDark] = useState(document.documentElement.classList.contains("dark"));
  const load = useCallback(() => { call<Me>("GET", "/me").then(setMe, () => setMe(null)); }, []);
  useEffect(() => { load(); const out = () => setMe(null); signedOut.addEventListener("out", out); return () => signedOut.removeEventListener("out", out); }, [load]);
  if (me === undefined) return <div className="mx-auto max-w-sm px-5 py-20"><div className="skeleton h-40" /></div>;
  if (!me) return <Login onDone={load} />;
  const can = (p: Me["permissions"][number]) => me.permissions.includes(p);
  const nav = [["/", "Overview", true], ["/reports", "Reports", can("reports:read")], ["/appeals", "Appeals", can("reports:read")], ["/restrictions", "Restrictions", can("reports:read")], ["/interests", "Interests", true], ["/matching", "Matching", true], ["/health", "System health", true], ["/team", "Team", can("admins:manage")], ["/audit", "Audit log", can("audit:read")]] as const;
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="border-b border-line bg-card p-4 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between"><Logo /><span className="flex"><IconButton label={dark ? "Use light theme" : "Use dark theme"} variant="ghost" onClick={() => { const t = dark ? "light" : "dark"; applyTheme(t); setDark(!dark); localStorage.setItem("hj-ui", JSON.stringify({ ...JSON.parse(localStorage.getItem("hj-ui") ?? "{}"), state: { ...JSON.parse(localStorage.getItem("hj-ui") ?? "{}").state, theme: t } })); }}>{dark ? <Sun /> : <Moon />}</IconButton></span></div>
        <nav aria-label="Admin" className="mt-4 flex gap-1 overflow-x-auto lg:grow lg:flex-col">{nav.filter((n) => n[2]).map(([to, label]) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => cn("shrink-0 rounded-sm px-3 py-2 font-medium text-soft hover:text-ink", isActive && "bg-raised text-ink")}>{label}</NavLink>)}</nav>
        <div className="mt-4 flex items-center justify-between gap-2"><p className="min-w-0 truncate text-sm">{me.email}<br /><span className="text-soft">{roleName(me.role)}</span></p><IconButton label="Sign out" variant="ghost" onClick={() => { call("POST", "/auth/logout", {}).finally(() => setMe(null)); }}><LogOut /></IconButton></div>
      </aside>
      <main className="min-w-0 px-5 py-8 lg:px-10">
        <Routes>
          <Route index element={<Overview />} /><Route path="health" element={<Health />} /><Route path="interests" element={<Interests me={me} />} /><Route path="matching" element={<Matching me={me} />} />
          {can("reports:read") && <><Route path="reports" element={<Reports />} /><Route path="reports/:id" element={<ReportPage me={me} />} /><Route path="appeals" element={<Appeals me={me} />} /><Route path="restrictions" element={<Bans me={me} />} /></>}
          {can("admins:manage") && <Route path="team" element={<Team me={me} />} />}{can("audit:read") && <Route path="audit" element={<Audit />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode><TooltipProvider><BrowserRouter basename="/admin"><App /></BrowserRouter><Toaster /></TooltipProvider></StrictMode>);

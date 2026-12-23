import { Button, Checkbox, Field, Select, Textarea, toast } from "@helloji/ui";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api, ApiError, messageOf } from "../../services/api";
import { useSession } from "../../stores/session";

const Panel = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mx-auto w-full max-w-xl px-5 py-12 sm:py-20"><h1 className="mb-3 text-3xl">{title}</h1>{children}</section>
);

/** Nothing that meets strangers renders until there's a session, an age check and no restriction. */
export function Gate({ children }: { children: ReactNode }) {
  const { me, loaded, config, configError, load } = useSession();
  if (configError) return <Panel title="HelloJi isn't reachable"><p className="mb-6 text-soft">Check your connection. If it's fine, we may be restarting and should be back in a minute.</p><Button onClick={() => void load()}>Try again</Button></Panel>;
  if (!loaded || !config) return <div className="mx-auto grid w-full max-w-xl gap-4 px-5 py-20" role="status" aria-label="Loading"><div className="skeleton h-10 w-2/3" /><div className="skeleton h-5" /><div className="skeleton h-40" /></div>;
  if (me?.ban) return <Restricted />;
  if (!me?.ageVerified || !me.guidelinesAccepted) return <AgeCheck />;
  return children;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1).padStart(2, "0"), label: new Date(2000, i, 1).toLocaleString("en", { month: "long" }) }));
const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1).padStart(2, "0"), label: String(i + 1) }));
const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 101 }, (_, i) => ({ value: String(THIS_YEAR - i), label: String(THIS_YEAR - i) }));
export const GUIDELINES = ["Be kind. No harassment, threats or hate.", "Keep it clean. No nudity or sexual content.", "Adults only. Leave and report if someone seems under 18.", "No scams, spam, adverts or links.", "Don't record or share anyone without asking."];

function AgeCheck() {
  const { config, ensure, reload } = useSession();
  const [d, setD] = useState({ day: "", month: "", year: "" });
  const [agreed, setAgreed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [refused, setRefused] = useState(false);
  const attest = config?.ageAssurance === "attestation";
  const submit = async () => {
    setError(null);
    if (!attest && (!d.day || !d.month || !d.year)) return setError("Enter your full date of birth.");
    if (!agreed) return setError("Agree to the community guidelines to continue.");
    setBusy(true);
    try {
      await ensure();
      if (attest) { location.assign((await api.post<{ url: string }>("/safety/age-attestation")).url); return; }
      await api.post("/safety/verify-age", { method: "declared", birthDate: `${d.year}-${d.month}-${d.day}`, acceptGuidelines: true });
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "UNDERAGE") setRefused(true);
      else setError(e instanceof ApiError && e.code === "VALIDATION_FAILED" ? "That date doesn't exist. Check it and try again." : messageOf(e));
    } finally { setBusy(false); }
  };
  if (refused) return <Panel title="HelloJi is only for adults"><p className="mb-6 text-soft">You need to be {config?.minimumAge ?? 18} or older to use HelloJi, so you can't continue. We haven't kept your date of birth.</p><Button asChild variant="secondary"><Link to="/">Back to home</Link></Button></Panel>;
  return (
    <Panel title="Before you say hello">
      <form className="grid gap-7" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {attest ? <p className="text-soft">HelloJi is for adults. We'll send you to an age-check service, which only tells us whether you're over {config.minimumAge}. We never see your documents.</p> : (
          <fieldset>
            <legend className="mb-2 font-semibold">When were you born?</legend>
            <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-3">
              <Select aria-label="Day" placeholder="Day" value={d.day} onChange={(day) => setD({ ...d, day })} options={DAYS} />
              <Select aria-label="Month" placeholder="Month" value={d.month} onChange={(month) => setD({ ...d, month })} options={MONTHS} />
              <Select aria-label="Year" placeholder="Year" value={d.year} onChange={(year) => setD({ ...d, year })} options={YEARS} />
            </div>
            <p className="mt-2 text-sm text-soft">We check it once and don't store it. Strangers never see it.</p>
          </fieldset>
        )}
        <div>
          <h2 className="mb-3 text-lg">How we treat each other</h2>
          <ul className="grid list-disc gap-1.5 pl-5 text-soft marker:text-accent">{GUIDELINES.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
        <Checkbox checked={agreed} onChange={setAgreed}>I agree to the <Link className="text-brand-text underline" to="/guidelines">community guidelines</Link>, <Link className="text-brand-text underline" to="/terms">terms</Link> and <Link className="text-brand-text underline" to="/privacy">privacy policy</Link>.</Checkbox>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <Button type="submit" size="lg" busy={busy}>{attest ? "Go to the age check" : "Continue"}</Button>
      </form>
    </Panel>
  );
}

export function AgeReturn() {
  const [error, setError] = useState<string | null>(null), reload = useSession((s) => s.reload);
  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1) || location.search).get("token");
    history.replaceState(null, "", "/age-check");
    if (!token) return setError("The age check didn't send a result.");
    api.post("/safety/verify-age", { method: "attestation", token, acceptGuidelines: true }).then(reload, (e) => setError(messageOf(e)));
  }, [reload]);
  const done = useSession((s) => s.me?.ageVerified);
  return <Panel title={done ? "You're all set" : error ? "That didn't work" : "Checking the result"}>{error && <p className="mb-6 text-soft">{error}</p>}{(done || error) && <Button asChild><Link to="/video">{done ? "Start chatting" : "Try again"}</Link></Button>}</Panel>;
}

function Restricted() {
  const { me, reload } = useSession(), ban = me!.ban!;
  const [status, setStatus] = useState<{ status: string; decisionNote: string | null } | null | undefined>();
  const [text, setText] = useState(""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { api.get<{ appeal: typeof status }>("/safety/status").then((s) => setStatus(s.appeal ?? null), () => setStatus(null)); }, []);
  const appeal = async () => {
    setBusy(true); setError(null);
    try { await api.post("/safety/appeal", { statement: text }); setStatus({ status: "pending", decisionNote: null }); toast("Appeal sent"); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  };
  return (
    <Panel title="Your access is restricted">
      <p>{ban.reason}</p>
      <p className="mt-2 text-soft">{ban.expiresAt ? `This ends on ${new Date(ban.expiresAt).toLocaleString()}.` : "This has no end date."}</p>
      <div className="mt-8 border-t border-line pt-8">
        {status === undefined ? <div className="skeleton h-24" /> : status ? (
          <><h2 className="text-xl">{status.status === "pending" ? "Your appeal is waiting for a moderator" : status.status === "accepted" ? "Your appeal was accepted" : "Your appeal was turned down"}</h2>{status.decisionNote && <p className="mt-2 text-soft">{status.decisionNote}</p>}<Button className="mt-5" variant="secondary" onClick={() => void reload()}>Check again</Button></>
        ) : (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void appeal(); }}>
            <h2 className="text-xl">Think this is a mistake?</h2>
            <Field label="Tell us what happened" hint="A person reads every appeal." error={error}>{(p) => <Textarea {...p} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />}</Field>
            <Button type="submit" busy={busy} className="justify-self-start">Send appeal</Button>
          </form>
        )}
      </div>
    </Panel>
  );
}

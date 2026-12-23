import { Button, Field, Input, toast } from "@helloji/ui";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, API_ORIGIN, messageOf, solveChallenge } from "../services/api";
import { useSession } from "../stores/session";

function Form({ title, intro, submit, label, children, footer }: { title: string; intro?: string; label: string; submit: () => Promise<void>; children: React.ReactNode; footer?: React.ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return (
    <section className="mx-auto w-full max-w-md px-5 py-14 sm:py-20">
      <h1 className="text-3xl">{title}</h1>{intro && <p className="mt-2 text-soft">{intro}</p>}
      <form className="mt-8 grid gap-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await submit(); } catch (x) { setError(messageOf(x)); } finally { setBusy(false); } }}>
        {children}{error && <p role="alert" className="text-bad">{error}</p>}<Button type="submit" size="lg" busy={busy}>{label}</Button>
      </form>
      {footer && <div className="mt-6 grid gap-3 text-soft">{footer}</div>}
    </section>
  );
}
const link = "text-brand-text underline underline-offset-4";
const Google = () => (useSession((s) => s.config?.features.googleLogin) ? <Button asChild variant="secondary" size="lg"><a href={`${API_ORIGIN}/api/v1/auth/google/start`}>Continue with Google</a></Button> : null);

export function Login() {
  const go = useNavigate(), reload = useSession((s) => s.reload), [q] = useSearchParams(), [f, setF] = useState({ email: "", password: "" });
  useEffect(() => { if (q.get("error") === "google") toast("Google sign-in didn't finish. Try again.", "bad"); }, [q]);
  return (
    <Form title="Sign in" label="Sign in" submit={async () => { await api.post("/auth/login", f); await reload(); go("/profile"); }} footer={<><Google /><p><Link className={link} to="/forgot-password">Forgot your password?</Link></p><p>New here? <Link className={link} to="/register">Create an account</Link>, or just <Link className={link} to="/text">start chatting</Link> without one.</p></>}>
      <Field label="Email">{(p) => <Input {...p} type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
      <Field label="Password">{(p) => <Input {...p} type="password" required autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
    </Form>
  );
}
export function Register() {
  const go = useNavigate(), reload = useSession((s) => s.reload), [f, setF] = useState({ email: "", username: "", password: "" });
  return (
    <Form title="Create an account" intro="You don't need one to chat. It lets you add friends, keep your preferences and block people for good." label="Create account" submit={async () => { await api.post("/auth/register", { ...f, ...(await solveChallenge()) }); await reload(); toast("Check your email to confirm your address"); go("/profile"); }} footer={<><Google /><p>Already have one? <Link className={link} to="/login">Sign in</Link></p></>}>
      <Field label="Email" hint="Never shown to anyone.">{(p) => <Input {...p} type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
      <Field label="Username" hint="People you meet see this. Don't use your real name.">{(p) => <Input {...p} required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" autoComplete="username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />}</Field>
      <Field label="Password" hint="At least 10 characters.">{(p) => <Input {...p} type="password" required minLength={10} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
    </Form>
  );
}
export function ForgotPassword() {
  const [email, setEmail] = useState(""), [sent, setSent] = useState(false);
  if (sent) return <section className="mx-auto max-w-md px-5 py-20"><h1 className="text-3xl">Check your email</h1><p className="mt-3 text-soft">If {email} has an account, a reset link is on its way. It works for one hour.</p></section>;
  return <Form title="Reset your password" label="Send reset link" submit={async () => { await api.post("/auth/forgot-password", { email }); setSent(true); }}><Field label="Email">{(p) => <Input {...p} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field></Form>;
}
export function ResetPassword() {
  const [q] = useSearchParams(), go = useNavigate(), [password, setPassword] = useState("");
  return <Form title="Choose a new password" intro="You'll be signed out on your other devices." label="Change password" submit={async () => { await api.post("/auth/reset-password", { token: q.get("token") ?? "", password }); toast("Password changed"); go("/login"); }}><Field label="New password" hint="At least 10 characters.">{(p) => <Input {...p} type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field></Form>;
}
export function VerifyEmail() {
  const [q] = useSearchParams(), reload = useSession((s) => s.reload);
  // Waits for a click, because mail scanners open links and would use the token up.
  const [state, setState] = useState<"ask" | "done" | string>("ask"), [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await api.post("/auth/verify-email", { token: q.get("token") ?? "" }); await reload(); setState("done"); } catch (e) { setState(messageOf(e)); } finally { setBusy(false); } };
  return (
    <section className="mx-auto max-w-md px-5 py-20">
      <h1 className="text-3xl">{state === "ask" ? "Confirm your email" : state === "done" ? "Email confirmed" : "That link didn't work"}</h1>
      {state !== "ask" && <p className="mt-3 text-soft">{state === "done" ? "You can add friends now." : state}</p>}
      <div className="mt-6">{state === "ask" ? <Button size="lg" busy={busy} onClick={() => void run()}>Confirm email</Button> : <Button asChild><Link to="/profile">Go to your profile</Link></Button>}</div>
    </section>
  );
}

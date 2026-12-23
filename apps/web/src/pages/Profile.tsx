import { REPORT_REASONS } from "@helloji/shared-config";
import { Button, Dialog, Field, Input, Tabs, Textarea, toast, Toggle } from "@helloji/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { PreferencePanel } from "../components/matchmaking/PreferencePanel";
import { api, API_ORIGIN, messageOf } from "../services/api";
import { connectSocket } from "../services/socket";
import { leave } from "../stores/chat";
import { usePrefs } from "../stores/prefs";
import { useSession } from "../stores/session";

const bad = (e: unknown) => toast(messageOf(e), "bad");
function useList<T>(path: string) {
  const [data, setData] = useState<T | null>(null), [failed, setFailed] = useState(false);
  const load = useCallback(() => api.get<T>(path).then((d) => { setData(d); setFailed(false); }, () => setFailed(true)), [path]);
  useEffect(() => { void load(); }, [load]);
  return { data, failed, load };
}
const Row = ({ title, note, children }: { title: string; note?: string; children?: ReactNode }) => <li className="flex flex-wrap items-center gap-3 py-3.5"><div className="min-w-0 grow"><p className="font-semibold">{title}</p>{note && <p className="text-sm text-soft">{note}</p>}</div>{children}</li>;
const List = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-line border-y border-line">{children}</ul>;
const Loading = ({ failed, load }: { failed: boolean; load: () => void }) => (failed ? <p className="text-soft">This didn't load. <Button variant="link" onClick={load}>Try again</Button></p> : <div className="skeleton h-24" />);

function Details() {
  const { me, reload } = useSession(), p = me!.profile!, [f, setF] = useState({ username: p.username, bio: p.bio }), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const save = async () => { setBusy(true); setError(null); try { await api.patch("/users/me", f); await reload(); toast("Profile saved"); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
  return (
    <form className="grid max-w-md gap-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {!me!.emailVerified && <div className="rounded-lg border border-warn p-4"><p>Confirm {p.email} to add friends.</p><Button variant="link" className="mt-1" onClick={() => { api.post("/auth/resend-verification").then(() => toast("Email sent"), bad); }}>Send the email again</Button></div>}
      <Field label="Username" error={error}>{(x) => <Input {...x} value={f.username} maxLength={20} onChange={(e) => setF({ ...f, username: e.target.value })} />}</Field>
      <Field label="About you" hint="Only friends see this.">{(x) => <Textarea {...x} value={f.bio} maxLength={200} onChange={(e) => setF({ ...f, bio: e.target.value })} />}</Field>
      <Button type="submit" busy={busy} className="justify-self-start">Save profile</Button>
      <div className="mt-3 border-t border-line pt-6"><Toggle label="Send read receipts" hint="Lets people see when you've read their message." checked={p.readReceipts} onChange={(readReceipts) => { api.patch("/users/me", { readReceipts }).then(reload, bad); }} /></div>
    </form>
  );
}
function Preferences() {
  const [busy, setBusy] = useState(false), match = usePrefs((s) => s.match);
  return <div className="grid max-w-2xl gap-7"><PreferencePanel /><Button className="justify-self-start" busy={busy} onClick={() => { setBusy(true); api.patch("/users/preferences", match).then(() => toast("Preferences saved"), bad).finally(() => setBusy(false)); }}>Save preferences</Button></div>;
}
interface FriendsData { friends: { username: string; bio: string; online: boolean }[]; incoming: { id: string; username: string }[]; outgoing: { id: string; username: string }[] }
function Friends() {
  const { data, failed, load } = useList<FriendsData>("/friends"), go = useNavigate();
  // Being connected here is what lets friends see you online and send you an invite.
  useEffect(() => { connectSocket(); const t = setInterval(load, 15_000); return () => { clearInterval(t); leave(); }; }, [load]);
  if (!data) return <Loading failed={failed} load={load} />;
  const act = (p: Promise<unknown>, text: string) => { p.then(() => { toast(text); void load(); }, bad); };
  return (
    <div className="grid max-w-2xl gap-10">
      {!!data.incoming.length && <section><h2 className="mb-3 text-xl">Requests</h2><List>{data.incoming.map((r) => <Row key={r.id} title={r.username}><Button size="sm" onClick={() => act(api.post(`/friends/requests/${r.id}/accept`), "You're now friends")}>Accept</Button><Button size="sm" variant="secondary" onClick={() => act(api.del(`/friends/requests/${r.id}`), "Request declined")}>Decline</Button></Row>)}</List></section>}
      <section>
        {data.friends.length ? <List>{data.friends.map((f) => (
          <Row key={f.username} title={f.username} note={[f.online ? "Online now" : "Offline", f.bio].filter(Boolean).join(". ")}>
            {f.online && <Button size="sm" onClick={() => { api.post<{ code: string }>(`/friends/${f.username}/invite`, { mode: "video" }).then((r) => { toast(`Invite sent to ${f.username}`); go(`/room/${r.code}`); }, bad); }}>Invite to video</Button>}
            <Button size="sm" variant="secondary" onClick={() => act(api.del(`/friends/${f.username}`), "Friend removed")}>Remove</Button>
          </Row>))}</List> : <div><h2 className="text-xl">No friends yet</h2><p className="mt-2 text-soft">When you're talking to someone who also has an account, choose Add friend from the menu. If they accept, they'll show up here.</p><Button asChild className="mt-5"><Link to="/video">Start video chat</Link></Button></div>}
      </section>
      {!!data.outgoing.length && <section><h2 className="mb-3 text-xl">Waiting for an answer</h2><List>{data.outgoing.map((r) => <Row key={r.id} title={r.username}><Button size="sm" variant="secondary" onClick={() => act(api.del(`/friends/requests/${r.id}`), "Request cancelled")}>Cancel</Button></Row>)}</List></section>}
    </div>
  );
}
function SafetyTab() {
  const blocked = useList<{ id: string; label: string; createdAt: string }[]>("/users/blocked"), reports = useList<{ number: number; reason: keyof typeof REPORT_REASONS; status: string; createdAt: string }[]>("/reports/me");
  const day = (d: string) => new Date(d).toLocaleDateString();
  return (
    <div className="grid max-w-2xl gap-10">
      <section><h2 className="mb-3 text-xl">People you've blocked</h2>{!blocked.data ? <Loading {...blocked} /> : blocked.data.length ? <List>{blocked.data.map((b) => <Row key={b.id} title={b.label} note={`Blocked ${day(b.createdAt)}`}><Button size="sm" variant="secondary" onClick={() => { api.del(`/users/block/${b.id}`).then(() => { toast("Unblocked"); void blocked.load(); }, bad); }}>Unblock</Button></Row>)}</List> : <p className="text-soft">You haven't blocked anyone.</p>}</section>
      <section><h2 className="mb-3 text-xl">Your reports</h2>{!reports.data ? <Loading {...reports} /> : reports.data.length ? <List>{reports.data.map((r) => <Row key={r.number} title={REPORT_REASONS[r.reason] ?? r.reason} note={`Report ${r.number}, ${day(r.createdAt)}. ${r.status === "pending" ? "Waiting for a moderator." : "A moderator has reviewed this."}`} />)}</List> : <p className="text-soft">You haven't reported anyone.</p>}</section>
    </div>
  );
}
function DataTab() {
  const { me, reload } = useSession(), go = useNavigate(), [open, setOpen] = useState(false), [password, setPassword] = useState(""), [error, setError] = useState<string | null>(null), needs = !!me?.profile?.hasPassword;
  const remove = async () => { try { await api.del("/users/me", needs ? { password } : {}); await reload(); toast("Your data was deleted"); go("/"); } catch (e) { setError(messageOf(e)); } };
  return (
    <div className="grid max-w-md gap-8">
      <section><h2 className="text-xl">Download your data</h2><p className="mb-4 mt-1.5 text-soft">A file with everything we hold about you.</p><Button asChild variant="secondary"><a href={`${API_ORIGIN}/api/v1/users/me/export`} download>Download</a></Button></section>
      <section><h2 className="text-xl">Delete {me?.kind === "guest" ? "this guest session" : "your account"}</h2><p className="mb-4 mt-1.5 text-soft">Removes your {me?.kind === "guest" ? "session" : "profile, friends, blocks"} and preferences straight away. Safety records about reports against you may be kept.</p><Button variant="danger" onClick={() => setOpen(true)}>Delete</Button></section>
      <Dialog open={open} onOpenChange={setOpen} title="Delete everything?" description="This can't be undone.">
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void remove(); }}>{needs && <Field label="Your password" error={error}>{(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>}{!needs && error && <p className="text-bad">{error}</p>}<Button type="submit" variant="danger">Delete everything</Button></form>
      </Dialog>
    </div>
  );
}
export function Profile() {
  const { me, loaded, reload } = useSession(), go = useNavigate(), [tab, setTab] = useState(location.hash.slice(1) || "");
  if (!loaded) return <div className="mx-auto max-w-5xl px-5 py-16"><div className="skeleton h-40" /></div>;
  if (!me) return <section className="mx-auto max-w-xl px-5 py-24"><h1 className="text-3xl">You're not signed in</h1><p className="mb-6 mt-3 text-soft">Sign in to see your profile, friends and preferences.</p><Button asChild><Link to="/login">Sign in</Link></Button></section>;
  const user = me.kind === "user", tabs = [...(user ? [{ value: "details", label: "Profile" }, { value: "friends", label: "Friends" }, { value: "preferences", label: "Preferences" }] : []), { value: "safety", label: "Safety" }, { value: "data", label: "Your data" }];
  const current = tabs.some((t) => t.value === tab) ? tab : tabs[0]!.value;
  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-4xl">{me.displayName}</h1><p className="mt-1.5 text-soft">{user ? me.profile!.email : "Guest. This name and your blocks last until your session ends."}</p></div>
        {user ? <Button variant="secondary" onClick={() => { api.post("/auth/logout").then(async () => { await reload(); go("/"); }, bad); }}>Sign out</Button> : <Button asChild><Link to="/register">Create account</Link></Button>}
      </div>
      <Tabs label="Profile sections" value={current} onChange={(v) => { setTab(v); history.replaceState(null, "", `#${v}`); }} tabs={tabs}>{current === "details" ? <Details /> : current === "friends" ? <Friends /> : current === "preferences" ? <Preferences /> : current === "safety" ? <SafetyTab /> : <DataTab />}</Tabs>
    </div>
  );
}

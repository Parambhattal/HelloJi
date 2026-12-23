import type { AdminRole, MatchmakingSettings } from "@helloji/shared-types";
import { Button, Dialog, Field, Input, Select, toast, Toggle } from "@helloji/ui";
import { useEffect, useState } from "react";
import { call, text, useData, type Me, type Page } from "./api";
import { Empty, Pager, State, Table, Title, when } from "./parts";

const bad = (e: unknown) => toast(text(e), "bad");
export function Interests({ me }: { me: Me }) {
  const { data, error, load } = useData<{ id: string; slug: string; label: string; active: boolean; users: number }[]>("/interests"), [label, setLabel] = useState(""), edit = me.permissions.includes("settings:write");
  const add = () => { call("POST", "/interests", { label, slug: label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") }).then(() => { toast("Interest added"); setLabel(""); void load(); }, bad); };
  return (
    <>
      <Title>Interests</Title>
      {edit && <form className="mb-6 flex max-w-md items-end gap-3" onSubmit={(e) => { e.preventDefault(); add(); }}><div className="grow"><Field label="New interest">{(p) => <Input {...p} required minLength={2} maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} />}</Field></div><Button type="submit">Add interest</Button></form>}
      {!data ? <State error={error} load={load} /> : <Table head={["Name", "Accounts using it", "Shown to people", ""]} rows={data.map((i) => [i.label, i.users, i.active ? "Yes" : "Hidden", edit ? <Button size="sm" variant="secondary" onClick={() => { call("PATCH", `/interests/${i.id}`, { active: !i.active }).then(load, bad); }}>{i.active ? "Hide" : "Show"}</Button> : ""])} />}
    </>
  );
}
const WEIGHTS = [["weightInterests", "Shared interests"], ["weightLanguage", "Common language"], ["weightCountry", "Country preference"], ["weightWait", "Time spent waiting"]] as const;
export function Matching({ me }: { me: Me }) {
  const { data, error, load } = useData<MatchmakingSettings>("/settings/matchmaking"), [f, setF] = useState<Record<keyof MatchmakingSettings, string> | null>(null), [busy, setBusy] = useState(false), edit = me.permissions.includes("settings:write");
  useEffect(() => { if (data) setF(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(k.endsWith("Ms") ? v / 1000 : v)])) as any); }, [data]);
  if (!f) return <><Title>Matching</Title><State error={error} load={load} /></>;
  const input = (k: keyof MatchmakingSettings, label: string, hint?: string) => <Field key={k} label={label} hint={hint}>{(p) => <Input {...p} type="number" step={k.endsWith("Ms") ? 1 : 0.05} min={0} required disabled={!edit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}</Field>;
  return (
    <>
      <Title>Matching</Title>
      <form className="grid max-w-2xl gap-8" onSubmit={(e) => { e.preventDefault(); setBusy(true); call("PUT", "/settings/matchmaking", Object.fromEntries(Object.entries(f).map(([k, v]) => [k, k.endsWith("Ms") ? Math.round(+v * 1000) : +v]))).then(() => toast("Matching settings saved"), bad).finally(() => setBusy(false)); }}>
        <section><h2 className="text-xl">What matters most</h2><p className="mb-4 mt-1 text-soft">Bigger numbers count for more. Only their size compared with each other matters.</p><div className="grid gap-4 sm:grid-cols-2">{WEIGHTS.map(([k, l]) => input(k, l))}</div></section>
        <section className="grid gap-4 sm:grid-cols-2">{input("relaxAfterMs", "Widen the search after (seconds)", "Strict filters are never widened.")}{input("matchTimeoutMs", "Say nobody fits after (seconds)")}</section>
        {edit ? <Button type="submit" busy={busy} className="justify-self-start">Save matching settings</Button> : <p className="text-soft">Your role can view these but not change them.</p>}
      </form>
    </>
  );
}
const ROLES: { value: AdminRole; label: string }[] = [{ value: "SUPER_ADMIN", label: "Owner" }, { value: "ADMIN", label: "Admin" }, { value: "MODERATOR", label: "Moderator" }, { value: "ANALYST", label: "Analyst" }];
export const roleName = (r: AdminRole) => ROLES.find((x) => x.value === r)!.label;
interface Member { id: string; email: string; role: AdminRole; active: boolean; mfaEnabledAt: string | null; lastLoginAt: string | null }
export function Team({ me }: { me: Me }) {
  const { data, error, load } = useData<Member[]>("/admins"), [open, setOpen] = useState(false), [editing, setEditing] = useState<Member | null>(null), [f, setF] = useState({ email: "", password: "", role: "MODERATOR" }), [err, setErr] = useState<string | null>(null);
  const save = (id: string, p: object) => { call("PATCH", `/admins/${id}`, p).then(() => { toast("Saved"); void load(); }, bad); };
  return (
    <>
      <Title aside={<Button size="sm" onClick={() => setOpen(true)}>Add person</Button>}>Team</Title>
      {!data ? <State error={error} load={load} /> : <Table head={["Email", "Role", "Two-step sign-in", "Last signed in", ""]} rows={data.map((a) => [<>{a.email}{!a.active && <span className="text-bad"> (off)</span>}</>, roleName(a.role), a.mfaEnabledAt ? "On" : "Not set up", when(a.lastLoginAt), a.id === me.id ? "You" : <Button size="sm" variant="secondary" onClick={() => setEditing(a)}>Edit</Button>])} />}
      <ul className="mt-6 grid gap-1 text-soft"><li>Owners can do everything, including managing this team.</li><li>Admins handle reports, permanent bans, appeals and settings.</li><li>Moderators review reports and add temporary restrictions.</li><li>Analysts see numbers only.</li></ul>
      <Dialog open={open} onOpenChange={setOpen} title="Add someone to the team" description="They set up two-step sign-in the first time they sign in.">
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); setErr(null); call("POST", "/admins", f).then(() => { toast("Team member added"); setOpen(false); setF({ email: "", password: "", role: "MODERATOR" }); void load(); }, (x) => setErr(text(x))); }}>
          <Field label="Email">{(p) => <Input {...p} type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
          <Field label="First password" hint="At least 12 characters. Share it privately." error={err}>{(p) => <Input {...p} type="password" autoComplete="new-password" required minLength={12} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
          <Field label="Role">{(p) => <Select {...p} value={f.role} onChange={(role) => setF({ ...f, role })} options={ROLES} />}</Field><Button type="submit">Add person</Button>
        </form>
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing?.email ?? ""}>
        {editing && <div className="grid gap-6"><Field label="Role">{(p) => <Select {...p} value={editing.role} onChange={(role) => { save(editing.id, { role }); setEditing({ ...editing, role: role as AdminRole }); }} options={ROLES} />}</Field><Toggle label="Can sign in" checked={editing.active} onChange={(active) => { save(editing.id, { active }); setEditing({ ...editing, active }); }} /><Button variant="secondary" onClick={() => { save(editing.id, { resetMfa: true }); setEditing(null); }}>Reset two-step sign-in</Button></div>}
      </Dialog>
    </>
  );
}
export function Audit() {
  const [page, setPage] = useState(0), { data, error, load } = useData<Page<{ id: string; action: string; target: string; metadata: object; createdAt: string; admin: { email: string } | null }>>(`/audit?page=${page}`);
  return <><Title>Audit log</Title>{!data ? <State error={error} load={load} /> : data.rows.length ? <><Table head={["When", "Who", "Did", "To", "Details"]} rows={data.rows.map((r) => [when(r.createdAt), r.admin?.email ?? "System", r.action.replace(/[._]/g, " "), <span className="break-all text-sm">{r.target}</span>, <span className="break-all text-sm text-soft">{Object.keys(r.metadata).length ? JSON.stringify(r.metadata) : ""}</span>])} /><Pager page={page} total={data.total} onPage={setPage} /></> : <Empty>Nothing logged yet.</Empty>}</>;
}

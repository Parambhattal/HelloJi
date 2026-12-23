import { REPORT_REASONS } from "@helloji/shared-config";
import { Button, Dialog, Field, Input, Select, Tabs, Textarea, toast } from "@helloji/ui";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { call, text, useData, type Appeal, type Ban, type Me, type Page, type Report, type ReportDetail } from "./api";
import { Empty, Pager, State, Table, Title, when } from "./parts";

const reason = (r: string) => REPORT_REASONS[r as keyof typeof REPORT_REASONS] ?? (r.charAt(0).toUpperCase() + r.slice(1)).replaceAll("_", " ");
const DURATIONS = [{ value: "24", label: "1 day" }, { value: "72", label: "3 days" }, { value: "168", label: "7 days" }, { value: "720", label: "30 days" }];
export const short = (id: string) => <code title={id} className="text-sm">{id.slice(0, 10)}</code>;
const PRIORITY = (p: number) => (p >= 3 ? "Urgent" : p >= 2 ? "High" : "Normal");

export function Reports() {
  const [status, setStatus] = useState("pending"), [page, setPage] = useState(0), { data, error, load } = useData<Page<Report>>(`/reports?status=${status}&page=${page}`, 30_000);
  return (
    <>
      <Title>Reports</Title>
      <Tabs label="Report status" value={status} onChange={(s) => { setStatus(s); setPage(0); }} tabs={[{ value: "pending", label: "To review" }, { value: "resolved", label: "Acted on" }, { value: "dismissed", label: "Dismissed" }]}>
        {!data ? <State error={error} load={load} /> : !data.rows.length ? <Empty>{status === "pending" ? "Nothing to review." : "None yet."}</Empty> : (
          <><Table head={["Report", "What happened", "Priority", "From", "Chat", "Reported"]} rows={data.rows.map((r) => [<Link className="font-semibold text-brand-text underline underline-offset-4" to={`/reports/${r.id}`}>{r.number}</Link>, reason(r.reason), PRIORITY(r.priority), r.source === "user" ? "A person" : "Automatic check", r.match?.mode ?? "–", when(r.createdAt)])} /><Pager page={page} total={data.total} onPage={setPage} /></>
        )}
      </Tabs>
    </>
  );
}
export function ReportPage({ me }: { me: Me }) {
  const { id = "" } = useParams(), { data: r, error, load } = useData<ReportDetail>(`/reports/${id}`);
  const [evidence, setEvidence] = useState<{ from: string; text: string; at: number }[] | null>(null), [action, setAction] = useState("dismiss"), [hours, setHours] = useState("24"), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null);
  if (!r) return <><Title>Report</Title><State error={error} load={load} /></>;
  const can = me.permissions, resolve = async () => { setBusy(true); setBad(null); try { await call("POST", `/reports/${id}/resolve`, { action, note, ...(action === "restrict" ? { durationHours: +hours } : {}) }); toast("Report closed"); await load(); } catch (e) { setBad(text(e)); } finally { setBusy(false); } };
  return (
    <>
      <Title aside={<Button asChild variant="secondary" size="sm"><Link to="/reports">All reports</Link></Button>}>Report {r.number}: {reason(r.reason)}</Title>
      <div className="grid items-start gap-10 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid gap-8">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 [&_dt]:text-soft">
            <dt>About</dt><dd><code className="select-all break-all text-sm">{r.reportedId}</code></dd><dt>Reported</dt><dd>{when(r.createdAt)}, {r.source === "user" ? "by the other person" : "by an automatic check"}</dd>
            <dt>Conversation</dt><dd>{r.match ? `${r.match.mode}, started ${when(r.match.createdAt ?? null)}${r.match.endReason ? `, ended: ${r.match.endReason.replaceAll("_", " ")}` : ""}` : "Record expired"}</dd>
            <dt>History</dt><dd>{r.priorReports} other {r.priorReports === 1 ? "report" : "reports"}, from {r.distinctReporters} {r.distinctReporters === 1 ? "person" : "different people"} in total</dd>
          </dl>
          <section><h2 className="mb-2 text-xl">Details</h2><p className="whitespace-pre-wrap break-words">{r.details || <span className="text-soft">No details given.</span>}</p></section>
          <section>
            <h2 className="mb-2 text-xl">Last messages</h2>
            {evidence ? <ul className="grid gap-2 rounded-lg border border-line bg-card p-4">{evidence.map((m, i) => <li key={i} className="break-words"><b>{m.from === "reported" ? "Reported person" : "Other person"}</b> <span className="text-sm text-soft">{when(m.at)}</span><br />{m.text}</li>)}</ul>
              : !r.hasEvidence ? <p className="text-soft">No messages were kept for this report.</p> : can.includes("reports:evidence") ? <><p className="mb-3 text-soft">Encrypted until {when(r.evidenceExpiresAt)}, then deleted. Opening them is logged under your name.</p><Button variant="secondary" onClick={() => { call<typeof evidence>("POST", `/reports/${id}/evidence`, {}).then(setEvidence, (e) => toast(text(e), "bad")); }}>Open messages</Button></> : <p className="text-soft">Your role can't open messages.</p>}
          </section>
          {!!r.bans.length && <section><h2 className="mb-3 text-xl">Past restrictions</h2><Table head={["Reason", "From", "Until"]} rows={r.bans.map((b) => [b.reason, when(b.createdAt), b.liftedAt ? `Lifted ${when(b.liftedAt)}` : b.expiresAt ? when(b.expiresAt) : "No end date"])} /></section>}
        </div>
        <section className="rounded-lg border border-line bg-card p-5">
          {r.status !== "pending" ? <><h2 className="mb-3 text-xl">Closed</h2>{r.actions.map((a) => <p key={a.id} className="mb-2"><b>{a.action}</b> by {a.admin?.email ?? "automatic check"}, {when(a.createdAt)}<br /><span className="text-soft">{a.note}</span></p>)}</> : !can.includes("reports:act") ? <p className="text-soft">Your role can view this report but not act on it.</p> : (
            <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void resolve(); }}>
              <h2 className="text-xl">Decide</h2>
              <Field label="Action">{(p) => <Select {...p} value={action} onChange={setAction} options={[{ value: "dismiss", label: "Dismiss, no rule broken" }, { value: "warn", label: "Send a warning" }, { value: "restrict", label: "Restrict for a while" }, ...(can.includes("bans:permanent") ? [{ value: "ban", label: "Ban permanently" }] : [])]} />}</Field>
              {action === "restrict" && <Field label="For how long">{(p) => <Select {...p} value={hours} onChange={setHours} options={DURATIONS} />}</Field>}
              <Field label="Why" hint="For the team. The reported person doesn't see this." error={bad}>{(p) => <Textarea {...p} value={note} required minLength={3} maxLength={1000} onChange={(e) => setNote(e.target.value)} />}</Field>
              <Button type="submit" busy={busy} variant={action === "ban" ? "danger" : "primary"}>Close report</Button>
              {r.reason === "suspected_minor" && <p className="text-sm text-warn">If you believe a child is involved, follow your legal reporting process as well. Closing this report doesn't do that.</p>}
            </form>
          )}
        </section>
      </div>
    </>
  );
}
export function Bans({ me }: { me: Me }) {
  const [all, setAll] = useState("active"), [page, setPage] = useState(0), { data, error, load } = useData<Page<Ban>>(`/bans?page=${page}${all === "all" ? "&all=1" : ""}`);
  const [adding, setAdding] = useState(false), [lifting, setLifting] = useState<Ban | null>(null), [f, setF] = useState({ actorId: "", reason: "", hours: "24" }), [note, setNote] = useState(""), [bad, setBad] = useState<string | null>(null);
  const run = async (p: Promise<unknown>, msg: string) => { setBad(null); try { await p; toast(msg); setAdding(false); setLifting(null); setNote(""); await load(); } catch (e) { setBad(text(e)); } };
  return (
    <>
      <Title aside={me.permissions.includes("reports:act") && <Button size="sm" onClick={() => { setBad(null); setAdding(true); }}>Add restriction</Button>}>Restrictions</Title>
      <Tabs label="Show" value={all} onChange={(v) => { setAll(v); setPage(0); }} tabs={[{ value: "active", label: "Active" }, { value: "all", label: "All" }]}>
        {!data ? <State error={error} load={load} /> : !data.rows.length ? <Empty>Nobody is restricted.</Empty> : <><Table head={["Who", "Reason", "Started", "Ends", ""]} rows={data.rows.map((b) => [short(b.actorId), <>{b.reason}{b.automatic && <span className="text-soft"> (automatic)</span>}</>, when(b.createdAt), b.liftedAt ? "Lifted" : b.expiresAt ? when(b.expiresAt) : "No end date", !b.liftedAt && (!b.expiresAt || new Date(b.expiresAt) > new Date()) && me.permissions.includes("appeals:decide") ? <Button size="sm" variant="secondary" onClick={() => { setBad(null); setLifting(b); }}>Lift</Button> : ""])} /><Pager page={page} total={data.total} onPage={setPage} /></>}
      </Tabs>
      <Dialog open={adding} onOpenChange={setAdding} title="Add a restriction">
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void run(call("POST", "/bans", { actorId: f.actorId.trim(), reason: f.reason, durationHours: f.hours === "forever" ? null : +f.hours }), "Restriction added"); }}>
          <Field label="ID" hint="Starts with u_ (account), g_ (guest) or n_ (network). Copy it from a report.">{(p) => <Input {...p} required value={f.actorId} onChange={(e) => setF({ ...f, actorId: e.target.value })} />}</Field>
          <Field label="For how long">{(p) => <Select {...p} value={f.hours} onChange={(hours) => setF({ ...f, hours })} options={[...DURATIONS, ...(me.permissions.includes("bans:permanent") ? [{ value: "forever", label: "Permanently" }] : [])]} />}</Field>
          <Field label="Reason" hint="The person sees this." error={bad}>{(p) => <Textarea {...p} required minLength={3} maxLength={300} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />}</Field>
          <Button type="submit">Add restriction</Button>
        </form>
      </Dialog>
      <Dialog open={!!lifting} onOpenChange={(o) => !o && setLifting(null)} title="Lift this restriction?" description={lifting?.reason}><form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void run(call("POST", `/bans/${lifting!.id}/lift`, { note }), "Restriction lifted"); }}><Field label="Why" error={bad}>{(p) => <Textarea {...p} required minLength={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}</Field><Button type="submit">Lift restriction</Button></form></Dialog>
    </>
  );
}
function AppealCard({ a, me, done }: { a: Appeal; me: Me; done: () => void }) {
  const [note, setNote] = useState(""), [bad, setBad] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const decide = async (accept: boolean) => { if (note.trim().length < 3) return setBad("Write a short reply first."); setBusy(true); try { await call("POST", `/appeals/${a.id}/decide`, { accept, note }); toast(accept ? "Appeal accepted, restriction lifted" : "Appeal turned down"); done(); } catch (e) { setBad(text(e)); setBusy(false); } };
  return (
    <li className="grid gap-4 py-6">
      <p className="text-soft">{short(a.actorId)} was restricted on {when(a.ban.createdAt)}: {a.ban.reason} {a.ban.expiresAt ? `Ends ${when(a.ban.expiresAt)}.` : "No end date."}</p>
      <p className="max-w-[75ch] whitespace-pre-wrap break-words text-lg">{a.statement}</p>
      {a.status !== "pending" ? <p>Reply: {a.decisionNote}</p> : me.permissions.includes("appeals:decide") ? <div className="grid max-w-xl gap-4"><Field label="Your reply" hint="They see this." error={bad}>{(p) => <Textarea {...p} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field><div className="flex gap-3"><Button busy={busy} onClick={() => void decide(true)}>Accept and lift</Button><Button busy={busy} variant="secondary" onClick={() => void decide(false)}>Turn down</Button></div></div> : <p className="text-soft">Only an admin can decide appeals.</p>}
    </li>
  );
}
export function Appeals({ me }: { me: Me }) {
  const [status, setStatus] = useState("pending"), { data, error, load } = useData<Page<Appeal>>(`/appeals?status=${status}`);
  return <><Title>Appeals</Title><Tabs label="Appeal status" value={status} onChange={setStatus} tabs={[{ value: "pending", label: "To decide" }, { value: "accepted", label: "Accepted" }, { value: "rejected", label: "Turned down" }]}>{!data ? <State error={error} load={load} /> : data.rows.length ? <ul className="divide-y divide-line">{data.rows.map((a) => <AppealCard key={a.id} a={a} me={me} done={load} />)}</ul> : <Empty>{status === "pending" ? "No appeals are waiting." : "None yet."}</Empty>}</Tabs></>;
}

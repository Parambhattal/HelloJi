import { cn } from "@helloji/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useData, type Overview as O } from "./api";
import { Empty, State, Table, Title } from "./parts";

const SERIES = [["video", "Video"], ["voice", "Voice"], ["text", "Text"]] as const;
const pct = (n: number | null) => (n === null ? "–" : `${(n * 100).toFixed(1)}%`), day = (d: string) => new Date(`${d}T00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" });
const axis = { stroke: "var(--soft)", fontSize: 12, tickLine: false, axisLine: false } as const;
const Stat = ({ label, value, to }: { label: string; value: ReactNode; to?: string }) => {
  const inner = <><dt className="text-sm text-soft">{label}</dt><dd className="mt-1 text-3xl font-bold tracking-tight">{value}</dd></>;
  return to ? <Link to={to} className="block px-5 py-4 hover:bg-raised">{inner}</Link> : <div className="px-5 py-4">{inner}</div>;
};
function Tip({ active, payload, label, title }: { active?: boolean; payload?: { dataKey?: unknown; name?: unknown; value?: unknown; color?: string }[]; label?: string | number; title: (l: any) => string }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-sm border border-line bg-card px-3 py-2 text-sm shadow-xl shadow-black/20"><p className="mb-1 text-soft">{title(label)}</p>{payload.map((p) => <p key={String(p.dataKey)} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-full" style={{ background: `var(--s-${p.dataKey === "online" ? "video" : String(p.dataKey)})` }} /><span className="grow pr-4">{String(p.name)}</span><b className="tabular-nums">{String(p.value)}</b></p>)}</div>;
}
export function Overview() {
  const { data: d, error, load } = useData<O>("/overview", 15_000);
  if (!d) return <><Title>Overview</Title><State error={error} load={load} /></>;
  const any = d.days.some((x) => x.matches);
  return (
    <>
      <Title>Overview</Title>
      {error && <p role="alert" className="mb-4 text-warn">Showing older numbers. {error}</p>}
      <dl className="mb-10 grid grid-cols-2 divide-line overflow-hidden rounded-lg border border-line bg-card md:grid-cols-4 md:divide-x">
        <Stat label="People online" value={d.online} /><Stat label="Conversations now" value={d.active} /><Stat label="Reports to review" value={d.pendingReports} to="/reports" /><Stat label="Appeals to decide" value={d.pendingAppeals} to="/appeals" />
      </dl>
      <p className="-mt-6 mb-10 text-soft">Waiting for a match: {d.waiting.video} video, {d.waiting.voice} voice, {d.waiting.text} text.</p>
      <section className="mb-12">
        <h2 className="mb-4 text-xl">People online, last 24 hours</h2>
        {d.series.length < 2 ? <Empty>Readings are taken every 30 seconds. The chart appears once there are a few.</Empty> : (
          <div className="h-64"><ResponsiveContainer><AreaChart data={d.series} margin={{ left: -20, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="at" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} minTickGap={60} {...axis} /><YAxis allowDecimals={false} {...axis} />
            <Tooltip content={<Tip title={(t) => new Date(t).toLocaleString()} />} cursor={{ stroke: "var(--soft)" }} /><Area dataKey="online" name="Online" stroke="var(--s-video)" strokeWidth={2} fill="var(--s-video)" fillOpacity={0.12} isAnimationActive={false} activeDot={{ r: 5, stroke: "var(--bg)", strokeWidth: 2 }} />
          </AreaChart></ResponsiveContainer></div>
        )}
      </section>
      <section>
        <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2"><h2 className="grow text-xl">Conversations per day (UTC)</h2>{SERIES.map(([k, label]) => <span key={k} className="flex items-center gap-2 text-sm"><span aria-hidden className="size-3 rounded-[4px]" style={{ background: `var(--s-${k})` }} />{label}</span>)}</div>
        {!any ? <Empty>No conversations in the last 14 days.</Empty> : (
          <>
            <div className="h-64"><ResponsiveContainer><BarChart data={d.days} margin={{ left: -20, right: 8, top: 8 }} maxBarSize={28}>
              <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="day" tickFormatter={day} minTickGap={16} {...axis} /><YAxis allowDecimals={false} {...axis} /><Tooltip content={<Tip title={day} />} cursor={{ fill: "var(--raised)" }} />
              {SERIES.map(([k, label], i) => <Bar key={k} dataKey={k} name={label} stackId="m" fill={`var(--s-${k})`} stroke="var(--bg)" strokeWidth={2} radius={i === 2 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
            </BarChart></ResponsiveContainer></div>
            <div className={cn("mt-6")}><Table numeric head={["Day", "Matched", "Video", "Voice", "Text", "Average wait", "Connected", "Dropped", "Reports", "Messages blocked"]} rows={[...d.days].reverse().filter((x) => x.matches || x.reports || x.messagesBlocked).map((x) => [day(x.day), x.matches, x.video, x.voice, x.text, x.averageWaitMs === null ? "–" : `${(x.averageWaitMs / 1000).toFixed(1)} s`, pct(x.connectionSuccess), pct(x.dropRate), `${x.reports} (${pct(x.reportRate)})`, x.messagesBlocked])} /></div>
          </>
        )}
      </section>
    </>
  );
}
interface H { postgres: { up: boolean; ms: number | null }; redis: { up: boolean; ms: number | null }; turn: { configured: boolean; up?: boolean; sentBytes?: number; receivedBytes?: number; allocations?: number }; apiP95Seconds: number | null; server: { uptimeSeconds: number; memoryMb: number; heapMb: number; cpuSeconds: number } }
export function Health() {
  const { data: h, error, load } = useData<H>("/health", 10_000);
  if (!h) return <><Title>System health</Title><State error={error} load={load} /></>;
  const s = (up?: boolean) => <span className={up ? "text-good" : "text-bad"}>{up ? "Working" : "Not responding"}</span>, u = h.server.uptimeSeconds;
  return (
    <>
      <Title>System health</Title>
      <Table head={["Part", "State", "Details"]} rows={[
        ["Database", s(h.postgres.up), h.postgres.ms === null ? "" : `Answered in ${h.postgres.ms} ms`],
        ["Redis", s(h.redis.up), h.redis.ms === null ? "" : `Answered in ${h.redis.ms} ms`],
        ["Call relay", h.turn.configured ? s(h.turn.up) : <span className="text-soft">Not monitored</span>, h.turn.configured ? (h.turn.up ? `${((h.turn.sentBytes ?? 0) / 1e6).toFixed(1)} MB sent, ${h.turn.allocations ?? 0} open relays` : "") : "Set TURN_METRICS_URL to see it here"],
        ["This server", s(true), `Up ${u > 86400 ? `${Math.floor(u / 86400)} days` : u > 3600 ? `${Math.floor(u / 3600)} hours` : `${Math.floor(u / 60)} minutes`}, ${h.server.memoryMb} MB memory, ${h.server.cpuSeconds} s of CPU used`],
        ["Requests", "", h.apiP95Seconds === null ? "Not enough requests yet" : `95% finish within ${Math.round(h.apiP95Seconds * 1000)} ms`],
      ]} />
      <p className="mt-4 text-soft">These figures come from whichever server answered. Grafana shows all of them together.</p>
    </>
  );
}

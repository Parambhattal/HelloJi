import type { Mode } from "@helloji/shared-types";
import { Button, Field, IconButton, Input, Select, toast, Toggle } from "@helloji/ui";
import { Copy, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Conversation } from "../components/Conversation";
import { Gate } from "../components/safety/Gate";
import { useMedia } from "../hooks/useMedia";
import { api, ApiError, messageOf } from "../services/api";
import { decideRoom, enterRoom, leaveRoomPage, useChat } from "../stores/chat";
import { useSession } from "../stores/session";
import { MediaCheck, Notice } from "./Chat";

const MODES = [{ value: "video", label: "Video" }, { value: "voice", label: "Voice" }, { value: "text", label: "Text" }];
interface Row { code: string; mode: Mode; hasPassword: boolean; expiresAt: string }
export const copyLink = async (code: string) => { const url = `${location.origin}/room/${code}`; try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(url); } };

function Rooms() {
  const go = useNavigate(), guest = useSession((s) => s.me?.kind === "guest");
  const [rows, setRows] = useState<Row[] | null>(null), [f, setF] = useState({ mode: "video", minutes: "60", password: "", approval: true }), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.get<Row[]>("/rooms").then(setRows, () => setRows([])), []);
  useEffect(() => { void load(); }, [load]);
  const create = async () => {
    setBusy(true); setError(null);
    try { const r = await api.post<{ code: string }>("/rooms/create", { mode: f.mode, expiresInMinutes: +f.minutes, requireApproval: f.approval, ...(f.password ? { password: f.password } : {}) }); go(`/room/${r.code}`); } catch (e) { setError(messageOf(e)); setBusy(false); }
  };
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-12 px-5 py-12 lg:grid-cols-2">
      <form className="grid content-start gap-5" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <div><h1 className="text-4xl">Private room</h1><p className="mt-3 text-soft">Make a link for one person you already know. Only someone with the link can join.</p></div>
        <Field label="Talk by">{(p) => <Select {...p} value={f.mode} onChange={(mode) => setF({ ...f, mode })} options={MODES} />}</Field>
        <Field label="Room stays open for">{(p) => <Select {...p} value={f.minutes} onChange={(minutes) => setF({ ...f, minutes })} options={[{ value: "30", label: "30 minutes" }, { value: "60", label: "1 hour" }, ...(guest ? [] : [{ value: "360", label: "6 hours" }, { value: "1440", label: "1 day" }])]} />}</Field>
        <Field label="Password (optional)" hint="At least 4 characters. Send it separately from the link." error={error}>{(p) => <Input {...p} value={f.password} minLength={4} maxLength={64} autoComplete="off" onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
        <Toggle label="Ask me before someone joins" checked={f.approval} onChange={(approval) => setF({ ...f, approval })} />
        <Button type="submit" size="lg" busy={busy}>Create room</Button>
      </form>
      <section>
        <h2 className="mb-4 text-2xl">Your open rooms</h2>
        {!rows ? <div className="skeleton h-20" /> : !rows.length ? <p className="text-soft">None yet. Rooms you create appear here until they close.</p> : (
          <ul className="divide-y divide-line border-y border-line">{rows.map((r) => (
            <li key={r.code} className="flex items-center gap-3 py-3"><div className="min-w-0 grow"><Link to={`/room/${r.code}`} className="font-semibold underline-offset-4 hover:underline">{r.code}</Link><p className="text-sm text-soft">{MODES.find((m) => m.value === r.mode)!.label}, closes {new Date(r.expiresAt).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}</p></div>
              <IconButton label="Copy link" onClick={() => void copyLink(r.code)}><Copy /></IconButton><IconButton label="Close room" onClick={() => { api.del(`/rooms/${r.code}`).then(load, (e) => toast(messageOf(e), "bad")); }}><Trash2 /></IconButton></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}

function Room({ code }: { code: string }) {
  const [info, setInfo] = useState<{ mode: Mode; isHost: boolean } | null>(null), [problem, setProblem] = useState<ApiError | null>(null), [password, setPassword] = useState("");
  const join = useCallback((pw?: string) => api.post<{ mode: Mode; isHost: boolean }>(`/rooms/${code}/join`, pw ? { password: pw } : {}).then((i) => { setInfo(i); setProblem(null); }, setProblem), [code]);
  useEffect(() => { void join(); }, [join]);
  if (info) return <RoomCall code={code} {...info} onLost={() => { setInfo(null); void join(password); }} />;
  if (!problem) return <div className="mx-auto max-w-xl px-5 py-24"><div className="skeleton h-10" /></div>;
  if (problem.code === "PASSWORD_REQUIRED" || problem.code === "WRONG_PASSWORD") return (
    <form className="mx-auto grid max-w-md gap-5 px-5 py-20" onSubmit={(e) => { e.preventDefault(); void join(password); }}>
      <h1 className="text-3xl">This room has a password</h1>
      <Field label="Password" error={problem.code === "WRONG_PASSWORD" ? problem.message : null}>{(p) => <Input {...p} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
      <Button type="submit" size="lg" disabled={!password}>Join room</Button>
    </form>
  );
  return <Notice title={problem.code === "ROOM_FULL" ? "This room is full" : "You can't join this room"} text={problem.message} action={<div className="flex gap-3"><Button onClick={() => void join(password)}>Try again</Button><Button asChild variant="secondary"><Link to="/rooms">Create a room</Link></Button></div>} />;
}
function RoomCall({ code, mode, isHost, onLost }: { code: string; mode: Mode; isHost: boolean; onLost: () => void }) {
  const media = useMedia(mode), { phase, room } = useChat(), [entered, setEntered] = useState(false), go = useNavigate();
  useEffect(() => leaveRoomPage, []);
  const ready = mode === "text" || !!media.stream;
  if (phase === "replaced") return <Notice title="HelloJi is open in another tab" text="You can chat in one tab at a time." action={<Button onClick={() => enterRoom(code, mode)}>Use this tab</Button>} />;
  if (entered && room?.phase === "declined") return <Notice title="The host didn't let you in" text="Check with them, then ask again." action={<Button onClick={() => { setEntered(false); leaveRoomPage(); onLost(); }}>Ask again</Button>} />;
  if (entered && room?.phase === "closed") return <Notice title="This room is closed" text="Create a new one any time." action={<Button asChild><Link to="/rooms">Create a room</Link></Button>} />;
  if (phase !== "idle") return <Conversation room mode={mode} media={media} onAgain={() => enterRoom(code, mode)} onSettings={() => go("/rooms")} />;
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-10 px-5 py-12 lg:grid-cols-2">
      {mode === "text" ? <div><h1 className="text-4xl">Private text room</h1></div> : <MediaCheck mode={mode} media={media} />}
      <div className="grid content-start gap-5">
        {mode !== "text" && <h1 className="text-4xl">Private {mode} room</h1>}
        {isHost && <div className="flex items-center gap-2 rounded-lg border border-line bg-card p-2 pl-4"><span className="min-w-0 grow truncate">{location.host}/room/{code}</span><Button onClick={() => void copyLink(code)}><Copy />Copy link</Button></div>}
        {!entered ? <Button size="lg" disabled={!ready} onClick={() => { setEntered(true); enterRoom(code, mode); }}>{isHost ? "Open the room" : "Ask to join"}</Button>
          : isHost && room?.phase === "pending_approval" ? (
            <div role="alert" className="rounded-xl border border-brand bg-card p-5"><p className="text-lg font-semibold">{room.guestName ?? "Someone"} wants to join</p><div className="mt-4 flex gap-3"><Button onClick={() => void decideRoom(code, true)}>Let them in</Button><Button variant="secondary" onClick={() => void decideRoom(code, false)}>Not now</Button></div></div>
          ) : <p role="status" className="text-lg text-soft">{isHost ? "Waiting for your guest. Send them the link." : "Waiting for the host to let you in."}</p>}
        <p className="text-sm text-soft">The community guidelines apply here too, and you can report or block at any time.</p>
      </div>
    </div>
  );
}
export const PrivateRooms = () => <Gate><Rooms /></Gate>;
export function PrivateRoom() { const { code = "" } = useParams(); return <Gate><Room key={code} code={code} /></Gate>; }

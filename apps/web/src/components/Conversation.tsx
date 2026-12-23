import type { EndReason, Mode } from "@helloji/shared-types";
import { Button, cn, Dialog, Field, IconButton, Menu, Select, toast, Toggle } from "@helloji/ui";
import { Ban, EllipsisVertical, Flag, MessageSquare, Mic, MicOff, PhoneOff, Settings2, SkipForward, SwitchCamera, UserPlus, Video, VideoOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { Media } from "../hooks/useMedia";
import type { Quality } from "../services/peer";
import { befriend, block, nextStranger, setQuality, startSearching, stop, useChat } from "../stores/chat";
import { usePrefs } from "../stores/prefs";
import { useSession } from "../stores/session";
import { clock, countryName, useT } from "../utils/i18n";
import { ChatPanel } from "./chat/ChatPanel";
import { WidenButton } from "./matchmaking/PreferencePanel";
import { ReportDialog } from "./safety/ReportDialog";
import { VideoStage } from "./video/VideoStage";
import { VoiceStage } from "./voice/VoiceStage";

function Timer() {
  const at = useChat((s) => s.connectedAt), [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return at ? <time className="tabular-nums text-soft">{clock(now - at)}</time> : null;
}
const STRENGTH = { good: ["Good connection", "bg-good", 3], fair: ["Fair connection", "bg-warn", 2], poor: ["Weak connection", "bg-bad", 1], unknown: ["Checking connection", "bg-soft", 0] } as const;
function Bars() {
  const [label, color, n] = STRENGTH[useChat((s) => s.strength)];
  return <span role="img" aria-label={label} title={label} className="flex h-4 items-end gap-0.5">{[1, 2, 3].map((i) => <span key={i} className={cn("w-1 rounded-full", i <= n ? color : "bg-line")} style={{ height: `${i * 33}%` }} />)}</span>;
}
function Header({ onReport }: { onReport: () => void }) {
  const { match, phase, mode, friend, online } = useChat(), t = useT();
  if (!match) return null;
  const { partner: p } = match;
  const items = [
    ...(p.canBefriend && friend !== "sent" && friend !== "friends" ? [{ label: friend === "received" ? "Accept friend request" : "Add friend", icon: <UserPlus />, onSelect: () => void befriend() }] : []),
    { label: t("Report"), icon: <Flag />, onSelect: onReport },
    { label: t("Block"), icon: <Ban />, danger: true, onSelect: () => { block().then(() => toast("Blocked. You won't be matched again."), (e) => toast(e.message, "bad")); } },
  ];
  return (
    <header className="flex items-center gap-3 border-b border-line px-4 py-2.5">
      <div className="min-w-0 grow">
        <p className="truncate font-semibold">{p.alias}{p.country && <span className="font-normal text-soft"> from {countryName(p.country)}</span>}</p>
        <p className="flex items-center gap-2 text-sm" role="status"><span className={cn(phase === "connected" && online ? "text-good" : "text-warn")}>{!online ? "Reconnecting" : phase === "connected" ? t("Connected") : t("Connecting")}</span><Timer />{mode !== "text" && phase === "connected" && <Bars />}</p>
      </div>
      {friend === "received" && <Button size="sm" onClick={() => void befriend()}><UserPlus />Accept friend request</Button>}
      {friend === "sent" && <span className="text-sm text-soft">Friend request sent</span>}
      {friend === "friends" && <span className="text-sm text-good">You're friends</span>}
      <Button size="sm" variant="ghost" onClick={onReport}><Flag /><span className="max-sm:sr-only">{t("Report")}</span></Button>
      <Menu trigger={<IconButton label="More" variant="ghost"><EllipsisVertical /></IconButton>} items={items} />
    </header>
  );
}

export function MediaSettings({ media, open, onClose, video }: { media: Media; open: boolean; onClose: () => void; video: boolean }) {
  const prefs = usePrefs(), feature = useSession((s) => s.config?.features.backgroundBlur);
  const list = (d: MediaDeviceInfo[], what: string) => [{ value: "default", label: `Default ${what}` }, ...d.map((x, i) => ({ value: x.deviceId, label: x.label || `${what} ${i + 1}` }))];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={video ? "Camera and sound" : "Sound"}>
      <div className="grid gap-5">
        {video && <Field label="Camera">{(p) => <Select {...p} value={media.cameraId || "default"} onChange={(v) => void media.pick("videoinput", v === "default" ? "" : v)} options={list(media.cameras, "camera")} />}</Field>}
        <Field label="Microphone">{(p) => <Select {...p} value={media.micId || "default"} onChange={(v) => void media.pick("audioinput", v === "default" ? "" : v)} options={list(media.mics, "microphone")} />}</Field>
        {video && (
          <>
            <Field label="Video quality" hint="Quality drops by itself when your connection is weak.">{(p) => <Select {...p} value={prefs.quality} onChange={(v) => { prefs.set({ quality: v as Quality }); setQuality(v as Quality); }} options={[{ value: "auto", label: "Automatic (up to 720p)" }, { value: "low", label: "Low data" }, { value: "hd", label: "High (up to 1080p)" }]} />}</Field>
            {feature && <Toggle label="Blur my background" hint="Done on your device." checked={prefs.blurBackground} disabled={media.blurBusy} onChange={(blurBackground) => prefs.set({ blurBackground })} />}
            <Toggle label="Blur strangers until I choose to see them" checked={prefs.blurStrangers} onChange={(blurStrangers) => prefs.set({ blurStrangers })} />
          </>
        )}
      </div>
    </Dialog>
  );
}

function Searching({ mode }: { mode: Mode }) {
  const search = useChat((s) => s.search), online = useChat((s) => s.online), t = useT();
  return (
    <div className="flex size-full flex-col items-center justify-center gap-6 p-6 text-center">
      <div aria-hidden className="relative grid size-36 place-items-center">{[0, 0.8, 1.6].map((d) => <span key={d} className="ring absolute inset-0 rounded-full border-2 border-glow" style={{ animationDelay: `${d}s` }} />)}<span className="size-5 rounded-full bg-accent" /></div>
      <div role="status">
        <h2 className="text-2xl">{!online ? "Connecting to HelloJi" : t("Looking for someone to talk to")}</h2>
        <p className="mt-2 max-w-sm text-soft">{!online ? "One moment." : search === "timeout" ? "Nobody fits right now. Stay here and we'll keep looking, or come back later." : search === "widened" ? "We've widened the search beyond your preferences." : "This usually depends on how many people are around."}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">{search === "timeout" && <WidenButton onWiden={() => startSearching(mode)} />}<Button variant="secondary" onClick={stop}>{t("Cancel")}</Button></div>
    </div>
  );
}
const ENDED: Record<EndReason, [mine: string, theirs: string]> = {
  next: ["You moved on", "They moved on"], stop: ["You ended the conversation", "They ended the conversation"], partner_left: ["They left", "They left"], disconnected: ["The connection was lost", "They lost their connection"],
  not_accepted: ["They didn't answer", "They didn't answer"], connect_failed: ["The call couldn't connect", "The call couldn't connect"], blocked: ["You blocked them", "They left"], reported: ["Report sent", "They left"],
  moderation: ["The conversation was stopped", "The conversation was stopped by moderation"], room_closed: ["The room was closed", "The host closed the room"],
};
function Ended({ onReport, onAgain, againLabel, onSettings }: { onReport: () => void; onAgain: () => void; againLabel: string; onSettings: () => void }) {
  const { endReason: e, lastMatchId } = useChat(), t = useT();
  if (!e) return null;
  return (
    <div className="flex size-full flex-col items-center justify-center gap-6 p-6 text-center">
      <div role="status"><h2 className="text-2xl">{ENDED[e.reason][e.byPartner ? 1 : 0]}</h2>{e.reason === "connect_failed" && <p className="mt-2 max-w-sm text-soft">A firewall or a weak network may be blocking the call. Try someone new, or use text chat.</p>}</div>
      <Button size="lg" onClick={onAgain}>{againLabel}</Button>
      <div className="flex flex-wrap justify-center gap-x-6 gap-y-2"><Button variant="link" onClick={onSettings}>Change preferences</Button>{lastMatchId && e.reason !== "blocked" && e.reason !== "reported" && <Button variant="link" onClick={onReport}>{t("Report")}</Button>}</div>
    </div>
  );
}

/** The live screen for every mode, for both random matches and private rooms. */
export function Conversation({ mode, media, onAgain, onSettings, room }: { mode: Mode; media: Media; onAgain: () => void; onSettings: () => void; room?: boolean }) {
  const { phase, messages } = useChat(), t = useT();
  const [reporting, setReporting] = useState(false), [settings, setSettings] = useState(false), [panel, setPanel] = useState(false), [read, setRead] = useState(0);
  const theirs = messages.filter((m) => !m.mine).length, live = phase === "connecting" || phase === "connected";
  useEffect(() => { if (panel || theirs < read) setRead(theirs); }, [panel, theirs, read]);
  useEffect(() => { if (!live) setPanel(false); }, [live]);
  useEffect(() => {
    // Escape means Next for people who don't want to reach for the mouse, but never while they're typing or in a dialog.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || room || !live || document.querySelector("[role=dialog],[role=menu],[role=listbox]") || document.fullscreenElement || (e.target as HTMLElement).matches("input,textarea")) return;
      nextStranger();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [live, room]);

  const stage = phase === "searching" ? <Searching mode={mode} /> : phase === "ended" ? <Ended onReport={() => setReporting(true)} onAgain={onAgain} againLabel={room ? "Rejoin the room" : t("Find someone new")} onSettings={onSettings} />
    : mode === "video" ? <VideoStage media={media} /> : mode === "voice" ? <VoiceStage media={media} /> : null;
  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[28rem] flex-col">
      {live && <Header onReport={() => setReporting(true)} />}
      <div className="relative flex min-h-0 grow">
        {stage && <div className="relative min-w-0 grow">{stage}{phase === "connecting" && mode !== "text" && <p role="status" className="absolute inset-x-0 top-6 mx-auto w-fit rounded-md bg-black/70 px-5 py-2.5 font-medium text-white">{t("Connecting")}…</p>}</div>}
        {live && (mode === "text" ? <ChatPanel className="mx-auto w-full max-w-3xl" /> : (
          <aside aria-label="Text chat" className={cn("border-line bg-card lg:flex lg:w-88 lg:shrink-0 lg:border-l", panel ? "absolute inset-x-0 bottom-0 z-10 flex h-3/5 rounded-t-xl border-t lg:static lg:h-auto lg:rounded-none lg:border-t-0" : "hidden")}><ChatPanel className="w-full" /></aside>
        ))}
      </div>
      {(live || (phase === "searching" && mode !== "text")) && (
        <footer className="flex items-center justify-center gap-2 border-t border-line px-3 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:gap-3">
          {mode !== "text" && (
            <>
              <IconButton label={media.audioOn ? t("Mute") : t("Unmute")} pressed={!media.audioOn} variant={media.audioOn ? "secondary" : "danger"} onClick={media.toggleAudio}>{media.audioOn ? <Mic /> : <MicOff />}</IconButton>
              {mode === "video" && <IconButton label={media.videoOn ? t("Turn camera off") : t("Turn camera on")} pressed={!media.videoOn} variant={media.videoOn ? "secondary" : "danger"} onClick={media.toggleVideo}>{media.videoOn ? <Video /> : <VideoOff />}</IconButton>}
              {mode === "video" && media.cameras.length > 1 && <IconButton label="Switch camera" className="sm:hidden" onClick={() => void media.flip()}><SwitchCamera /></IconButton>}
              <IconButton label="Settings" onClick={() => setSettings(true)}><Settings2 /></IconButton>
              {live && <span className="relative lg:hidden"><IconButton label="Messages" pressed={panel} onClick={() => setPanel((v) => !v)}><MessageSquare /></IconButton>{!panel && theirs > read && <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-accent text-xs font-bold text-black">{theirs - read}</span>}</span>}
            </>
          )}
          {live && <Button variant="danger" onClick={stop} className="max-sm:px-3.5"><PhoneOff /><span className={cn(mode !== "text" && "max-sm:sr-only")}>{t("Stop")}</span></Button>}
          {!room && live && <Button onClick={nextStranger} className="max-sm:grow">{t("Next")}<SkipForward /></Button>}
        </footer>
      )}
      <ReportDialog open={reporting} onClose={() => setReporting(false)} />
      <MediaSettings media={media} open={settings} onClose={() => setSettings(false)} video={mode === "video"} />
    </div>
  );
}

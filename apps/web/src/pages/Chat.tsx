import type { MatchView, Mode } from "@helloji/shared-types";
import { Button, toast } from "@helloji/ui";
import { Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Conversation, MediaSettings } from "../components/Conversation";
import { PreferencePanel } from "../components/matchmaking/PreferencePanel";
import { Gate } from "../components/safety/Gate";
import { SelfView } from "../components/video/VideoStage";
import { useAudioLevel } from "../hooks/useAudioLevel";
import { useMedia, type Media } from "../hooks/useMedia";
import { api } from "../services/api";
import { leave, resumeConversation, startSearching, useChat, useHere } from "../stores/chat";
import { usePrefs } from "../stores/prefs";
import { useSession } from "../stores/session";
import { useT } from "../utils/i18n";

const TITLES = { video: "Video chat", voice: "Voice chat", text: "Text chat" } as const;

/** Camera and microphone preview, or a clear explanation of what's wrong with them. */
export function MediaCheck({ mode, media }: { mode: Mode; media: Media }) {
  const meter = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false);
  useAudioLevel(media.stream, meter);
  useEffect(() => { void media.start(); }, [media.start]);
  if (media.problem) return (
    <div role="alert" className="grid content-center gap-3 rounded-xl border border-line bg-card p-7">
      <h2 className="text-xl">{media.problem.title}</h2><p className="text-soft">{media.problem.help}</p>
      <div className="mt-2 flex flex-wrap gap-3">{media.problem.retry && <Button onClick={() => void media.start()}>Try again</Button>}{mode === "video" && <Button asChild variant="secondary"><Link to="/voice">Use voice chat</Link></Button>}<Button asChild variant="secondary"><Link to="/text">Use text chat</Link></Button></div>
    </div>
  );
  return (
    <div className="grid content-start gap-4">
      {mode === "video" && (media.stream ? <SelfView media={media} className="aspect-video w-full rounded-xl" /> : <div className="skeleton aspect-video w-full rounded-xl" role="status" aria-label="Starting your camera" />)}
      <div className="flex items-center gap-4">
        <div className="grow"><p id="mic" className="mb-2 text-sm text-soft">{media.stream ? "Say something to test your microphone" : "Allow access when your browser asks"}</p><div ref={meter} aria-hidden className="h-2 overflow-hidden rounded-full bg-raised"><div className="h-full origin-left rounded-full bg-accent [transform:scaleX(var(--level,0))]" /></div></div>
        <Button variant="secondary" onClick={() => setOpen(true)}><Settings2 />Settings</Button>
      </div>
      <MediaSettings media={media} open={open} onClose={() => setOpen(false)} video={mode === "video"} />
    </div>
  );
}

function Lobby({ mode, media, onStart }: { mode: Mode; media: Media; onStart: () => void }) {
  const t = useT(), online = useOnline(), ready = mode === "text" || !!media.stream;
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-8 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:py-14">
      <div className="grid content-start gap-6">
        <h1 className="text-4xl sm:text-5xl">{t(TITLES[mode])}</h1>
        {mode === "text" ? <p className="max-w-md text-lg text-soft">Type with someone new. No camera, no microphone. Messages disappear when the conversation ends.</p> : <MediaCheck mode={mode} media={media} />}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-20 max-lg:border-t max-lg:border-line max-lg:bg-bg max-lg:p-4">
          <Button size="lg" onClick={onStart} disabled={!ready} className="px-12 max-lg:w-full">{t("Start")}</Button>
          <p className="text-sm text-soft max-lg:hidden">{online}</p>
        </div>
      </div>
      <section aria-label="Preferences" className="max-lg:pb-24"><PreferencePanel /></section>
    </div>
  );
}
export function useOnline() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const load = () => { if (!document.hidden) api.get<{ online: number }>("/stats/online").then((d) => setN(d.online), () => setN(null)); };
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);
  return n === null ? "" : n === 0 ? "Nobody's chatting right now. Start, and you'll be first in line." : n === 1 ? "1 person is here right now." : `${n.toLocaleString()} people are here right now.`;
}

function ChatPage({ mode }: { mode: Mode }) {
  const media = useMedia(mode), phase = useChat((s) => s.phase), enabled = useSession((s) => s.config?.modes[mode]);
  const [resume, setResume] = useState(false);
  useEffect(() => {
    useHere(mode);
    // After a refresh, the server still holds the conversation for a few seconds.
    api.get<MatchView | null>("/sessions/current").then((m) => { if (m?.mode === mode && !m.roomCode) setResume(true); }, () => {});
    return leave;
  }, [mode]);
  useEffect(() => {
    if (!resume || phase !== "idle" || (mode !== "text" && !media.stream)) return;
    setResume(false);
    toast("Picking up where you left off");
    resumeConversation(mode);
  }, [resume, phase, mode, media.stream]);
  const start = () => {
    startSearching(mode);
    if (useSession.getState().me?.kind === "user") api.patch("/users/preferences", usePrefs.getState().match).catch(() => {});
  };
  if (!enabled) return <Notice title="This is turned off right now" text="Try another way to chat." />;
  if (phase === "replaced") return <Notice title="HelloJi is open in another tab" text="You can chat in one tab at a time." action={<Button onClick={() => useHere(mode)}>Use this tab</Button>} />;
  if (phase === "idle") return <Lobby mode={mode} media={media} onStart={start} />;
  return <Conversation mode={mode} media={media} onAgain={start} onSettings={() => useHere(mode)} />;
}
export const Notice = ({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) => (
  <section className="mx-auto max-w-xl px-5 py-24"><h1 className="text-3xl">{title}</h1><p className="mb-6 mt-3 text-soft">{text}</p>{action ?? <Button asChild variant="secondary"><Link to="/">Back to home</Link></Button>}</section>
);
export const VideoChat = () => <Gate><ChatPage key="video" mode="video" /></Gate>;
export const VoiceChat = () => <Gate><ChatPage key="voice" mode="voice" /></Gate>;
export const TextChat = () => <Gate><ChatPage key="text" mode="text" /></Gate>;

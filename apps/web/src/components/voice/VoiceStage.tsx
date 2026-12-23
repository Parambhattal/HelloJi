import { Slider } from "@helloji/ui";
import { MicOff, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAudioLevel } from "../../hooks/useAudioLevel";
import type { Media } from "../../hooks/useMedia";
import { useChat } from "../../stores/chat";

const BARS = [0.35, 0.6, 0.85, 1, 0.75, 1, 0.85, 0.6, 0.35];
function Speaker({ name, stream, muted, active }: { name: string; stream: MediaStream | null; muted: boolean; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useAudioLevel(stream, ref, active && !muted);
  return (
    <div ref={ref} className="grid justify-items-center gap-5">
      <div className="relative grid size-32 place-items-center sm:size-40">
        <span aria-hidden className="absolute inset-0 rounded-full bg-brand/25 [transform:scale(calc(1+var(--level,0)*.35))]" />
        <span className="relative grid size-24 place-items-center rounded-full bg-brand text-3xl font-bold text-white sm:size-28">{muted ? <MicOff className="size-9" aria-hidden /> : name.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span>
      </div>
      <div aria-hidden className="flex h-10 items-center gap-1.5">{BARS.map((b, i) => <span key={i} className="w-1.5 rounded-full bg-accent" style={{ height: `calc(6px + var(--level, 0) * ${b * 34}px)` }} />)}</div>
      <p className="font-semibold">{name}{muted && <span className="font-normal text-soft"> (muted)</span>}</p>
    </div>
  );
}
export function VoiceStage({ media }: { media: Media }) {
  const { remoteStream, match, partnerMedia, phase, interrupted, partnerAway } = useChat();
  const audio = useRef<HTMLAudioElement>(null), [volume, setVolume] = useState(100);
  useEffect(() => { const a = audio.current; if (a) { a.srcObject = remoteStream; if (remoteStream) a.play().catch(() => {}); } }, [remoteStream]);
  useEffect(() => { if (audio.current) audio.current.volume = volume / 100; }, [volume]);
  return (
    <div className="flex size-full flex-col items-center justify-center gap-10 p-6">
      <audio ref={audio} autoPlay data-testid="remote-audio" />
      <div className="flex flex-wrap items-start justify-center gap-x-20 gap-y-8">
        <Speaker name={match?.partner.alias ?? "Stranger"} stream={remoteStream} muted={!partnerMedia.audio} active={phase === "connected"} />
        <Speaker name="You" stream={media.stream} muted={!media.audioOn} active />
      </div>
      <div className="flex w-56 items-center gap-3 text-soft"><Volume2 className="size-5 shrink-0" aria-hidden /><Slider label="Volume" value={volume} onChange={setVolume} /></div>
      {(interrupted || partnerAway) && <p role="status" className="text-warn">{partnerAway ? `Waiting for ${match?.partner.alias} to come back…` : "Weak connection. Reconnecting…"}</p>}
    </div>
  );
}

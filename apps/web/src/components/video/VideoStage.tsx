import { Button, cn, IconButton, Slider, toast } from "@helloji/ui";
import { Eye, EyeOff, Maximize, MicOff, PictureInPicture2, VideoOff, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAudioLevel } from "../../hooks/useAudioLevel";
import type { Media } from "../../hooks/useMedia";
import { explicitScore } from "../../services/imageCheck";
import { socket } from "../../services/socket";
import { useChat } from "../../stores/chat";
import { usePrefs } from "../../stores/prefs";
import { useSession } from "../../stores/session";

function useStream(stream: MediaStream | null) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { const v = ref.current; if (v && v.srcObject !== stream) { v.srcObject = stream; if (stream) v.play().catch(() => {}); } }, [stream]);
  return ref;
}
export function SelfView({ media, className }: { media: Media; className?: string }) {
  const ref = useStream(media.stream);
  return (
    <div className={cn("relative overflow-hidden bg-raised", className)}>
      <video ref={ref} muted playsInline autoPlay aria-label="Your camera" className={cn("size-full object-cover", media.facing === "user" && "mirror", !media.videoOn && "invisible")} />
      {!media.videoOn && <span className="absolute inset-0 grid place-items-center text-soft"><VideoOff aria-label="Your camera is off" /></span>}
      {!media.audioOn && <span className="absolute bottom-2 left-2 rounded-full bg-black/60 p-1.5 text-white"><MicOff className="size-3.5" aria-label="You're muted" /></span>}
    </div>
  );
}

const CHECK_EVERY = 5000, EXPLICIT = 0.8;
export function VideoStage({ media }: { media: Media }) {
  const { remoteStream, match, partnerMedia, phase, interrupted, partnerAway } = useChat(), blurFirst = usePrefs((s) => s.blurStrangers), check = useSession((s) => s.config?.features.imageModeration);
  const remote = useStream(remoteStream), frame = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(blurFirst), [flagged, setFlagged] = useState(false), [volume, setVolume] = useState(100);
  useAudioLevel(remoteStream, frame, phase === "connected");
  useEffect(() => { setHidden(blurFirst); setFlagged(false); }, [match?.matchId, blurFirst]);
  useEffect(() => { if (remote.current) remote.current.volume = volume / 100; }, [volume, remote, remoteStream]);

  // Checks a frame every few seconds on this device. A likely hit hides the video first and asks questions later.
  const matchId = match?.matchId;
  useEffect(() => {
    if (!check || phase !== "connected" || !matchId || !partnerMedia.video) return;
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const own = document.createElement("video");
    own.muted = own.playsInline = true;
    own.srcObject = media.stream;
    own.play().catch(() => {});
    let turn = 0;
    const run = async () => {
      const began = performance.now();
      try {
        const local = ++turn % 3 === 0, v = local ? own : remote.current;
        const score = v && !document.hidden ? await explicitScore(v) : 0;
        if (stop) return;
        if (score >= EXPLICIT) {
          if (!local) { setHidden(true); setFlagged(true); }
          if (socket.connected) socket.emit("moderation:signal", { matchId, source: local ? "local" : "remote", score: Math.min(1, score) });
        }
      } catch (e) { console.warn("The image check isn't available on this device", e); return; } // Reporting still works.
      // Slow devices check less often, so this never uses more than about a fifth of one core's time.
      if (!stop) timer = setTimeout(run, Math.max(CHECK_EVERY, (performance.now() - began) * 4));
    };
    timer = setTimeout(run, 1500);
    return () => { stop = true; clearTimeout(timer); own.srcObject = null; };
  }, [check, phase, matchId, partnerMedia.video, media.stream, remote]);

  const covered = hidden && !!remoteStream && partnerMedia.video;
  const pip = async () => { try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await remote.current?.requestPictureInPicture(); } catch { toast("Picture-in-picture isn't available right now.", "warn"); } };
  const full = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else if (frame.current?.requestFullscreen) await frame.current.requestFullscreen(); else (remote.current as any)?.webkitEnterFullscreen?.(); } catch { toast("Fullscreen isn't available right now.", "warn"); } };
  return (
    <div ref={frame} className="group relative size-full overflow-hidden bg-[#101019] [box-shadow:inset_0_0_0_calc(var(--level,0)*5px)_var(--glow)]">
      <video ref={remote} playsInline autoPlay data-testid="remote-video" aria-label={`${match?.partner.alias ?? "Stranger"}'s video`} className={cn("size-full object-cover transition-[filter] duration-300 [.group:fullscreen_&]:object-contain", covered && "scale-110 blur-[36px]", !partnerMedia.video && "invisible")} />
      {!partnerMedia.video && remoteStream && <p className="absolute inset-0 grid place-items-center text-white/80">{match?.partner.alias} turned their camera off</p>}
      {covered && phase === "connected" && (
        <div className="absolute inset-0 grid place-content-center justify-items-center gap-4 bg-black/45 p-6 text-center text-white">
          <p className="max-w-xs text-lg font-medium">{flagged ? "We hid this video because it may show something explicit." : "You're connected. Their video is blurred until you're ready."}</p>
          <Button onClick={() => { setHidden(false); setFlagged(false); }}><Eye />Show video</Button>
        </div>
      )}
      {(interrupted || partnerAway) && phase === "connected" && <p role="status" className="absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-md bg-black/75 px-5 py-3 font-medium text-white">{partnerAway ? `Waiting for ${match?.partner.alias} to come back…` : "Weak connection. Reconnecting…"}</p>}
      <div className="absolute right-3 top-3 flex items-center gap-2 opacity-100 transition-opacity focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
        <div className="hidden w-36 items-center gap-2 rounded-md bg-black/60 px-3 text-white sm:flex"><Volume2 className="size-4 shrink-0" aria-hidden /><Slider label="Volume" value={volume} onChange={setVolume} className="h-11" /></div>
        {!hidden && remoteStream && <IconButton label="Blur their video" className="border-0 bg-black/60 text-white hover:bg-black/80" onClick={() => setHidden(true)}><EyeOff /></IconButton>}
        {document.pictureInPictureEnabled && <IconButton label="Picture-in-picture" className="hidden border-0 bg-black/60 text-white hover:bg-black/80 sm:inline-flex" onClick={() => void pip()}><PictureInPicture2 /></IconButton>}
        <IconButton label="Fullscreen" className="border-0 bg-black/60 text-white hover:bg-black/80" onClick={() => void full()}><Maximize /></IconButton>
      </div>
      <SelfView media={media} className="absolute bottom-3 right-3 aspect-[3/4] w-24 rounded-lg border-2 border-white/20 sm:aspect-video sm:w-52" />
    </div>
  );
}

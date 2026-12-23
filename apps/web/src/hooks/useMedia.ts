import { toast } from "@helloji/ui";
import type { Mode } from "@helloji/shared-types";
import { useCallback, useEffect, useRef, useState } from "react";
import { blurBackground } from "../services/blur";
import { replaceTrack, setLocalMedia } from "../stores/chat";
import { usePrefs } from "../stores/prefs";

export interface MediaProblem { title: string; help: string; retry: boolean }
function explain(e: unknown, mode: Mode): MediaProblem {
  const name = e instanceof DOMException ? e.name : "", what = mode === "video" ? "camera and microphone" : "microphone";
  if (!navigator.mediaDevices) return { title: `Your ${what} can't be used here`, help: "Browsers only allow this on a secure (https) address.", retry: false };
  if (name === "NotAllowedError") return { title: `HelloJi can't use your ${what}`, help: "Open the site settings next to the address bar, allow access, then try again. You can also switch to text chat.", retry: true };
  if (name === "NotFoundError" || name === "OverconstrainedError") return { title: `No ${what} found`, help: mode === "video" ? "Plug one in and try again, or use voice or text chat." : "Plug one in and try again, or use text chat.", retry: true };
  if (name === "NotReadableError") return { title: `Your ${what} is busy`, help: "Close any other app that's using it, then try again.", retry: true };
  return { title: `Your ${what} didn't start`, help: "Try again, or use text chat.", retry: true };
}
const VIDEO: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
const AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

export function useMedia(mode: Mode) {
  const wantsVideo = mode === "video";
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<MediaProblem | null>(null);
  const [starting, setStarting] = useState(false);
  const [audioOn, setAudio] = useState(true);
  const [videoOn, setVideo] = useState(true);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [blurBusy, setBlurBusy] = useState(false);
  const live = useRef<{ stream: MediaStream | null; camera: MediaStreamTrack | null; blur: { stop: () => void } | null; facing: "user" | "environment"; gone: boolean }>({ stream: null, camera: null, blur: null, facing: "user", gone: false });
  const { cameraId, micId, blurBackground: blur, set } = usePrefs();

  const refreshDevices = useCallback(async () => setDevices(await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? []), []);

  /** Swaps a track in the preview and in any live call, without renegotiating. */
  const swap = useCallback(async (track: MediaStreamTrack) => {
    const s = live.current.stream;
    if (!s) return track.stop();
    const old = s.getTracks().find((t) => t.kind === track.kind);
    track.enabled = old?.enabled ?? true;
    if (old) s.removeTrack(old);
    s.addTrack(track);
    await replaceTrack(track);
    if (old && old !== live.current.camera) old.stop();
    setStream(new MediaStream(s.getTracks()));
  }, []);

  const start = useCallback(async () => {
    if (mode === "text" || live.current.stream) return;
    setStarting(true);
    setProblem(null);
    const p = usePrefs.getState();
    const want = (exact: boolean): MediaStreamConstraints => ({
      audio: { ...AUDIO, ...(exact && p.micId ? { deviceId: { exact: p.micId } } : {}) },
      video: wantsVideo && { ...VIDEO, ...(exact && p.cameraId ? { deviceId: { exact: p.cameraId } } : { facingMode: "user" }) },
    });
    try {
      // The remembered device may have been unplugged, so fall back to whatever is there.
      const s = await navigator.mediaDevices.getUserMedia(want(true)).catch((e) => { if (e.name === "OverconstrainedError" || e.name === "NotFoundError") return navigator.mediaDevices.getUserMedia(want(false)); throw e; });
      if (live.current.gone) return s.getTracks().forEach((t) => t.stop());
      live.current.stream = s;
      live.current.camera = s.getVideoTracks()[0] ?? null;
      setLocalMedia(s, { audio: true, video: wantsVideo });
      setStream(new MediaStream(s.getTracks()));
      void refreshDevices();
    } catch (e) { setProblem(explain(e, mode)); } finally { setStarting(false); }
  }, [mode, wantsVideo, refreshDevices]);

  const stop = useCallback(() => {
    live.current.blur?.stop();
    live.current.stream?.getTracks().forEach((t) => t.stop());
    live.current.camera?.stop();
    Object.assign(live.current, { stream: null, camera: null, blur: null });
    setLocalMedia(null, { audio: true, video: true });
    setStream(null);
  }, []);
  useEffect(() => {
    live.current.gone = false;
    const changed = () => {
      void refreshDevices();
      // A headset was unplugged mid-call: carry on with whatever microphone is left.
      const mic = live.current.stream?.getAudioTracks()[0];
      if (mic?.readyState === "ended") void pick("audioinput", "");
    };
    navigator.mediaDevices?.addEventListener("devicechange", changed);
    return () => { live.current.gone = true; navigator.mediaDevices?.removeEventListener("devicechange", changed); stop(); };
  }, [stop, refreshDevices]);

  useEffect(() => {
    stream?.getAudioTracks().forEach((t) => { t.enabled = audioOn; });
    stream?.getVideoTracks().forEach((t) => { t.enabled = videoOn; });
    if (live.current.camera) live.current.camera.enabled = videoOn;
    if (live.current.stream) setLocalMedia(live.current.stream, { audio: audioOn, video: wantsVideo && videoOn });
  }, [stream, audioOn, videoOn, wantsVideo]);

  const applyBlur = useCallback(async (on: boolean) => {
    const cam = live.current.camera;
    if (!cam) return;
    live.current.blur?.stop();
    live.current.blur = null;
    if (!on) return swap(cam);
    setBlurBusy(true);
    try {
      const b = await blurBackground(cam);
      if (live.current.gone || live.current.camera !== cam) return b.stop();
      live.current.blur = b;
      await swap(b.track);
    } catch {
      usePrefs.getState().set({ blurBackground: false });
      toast("Background blur doesn't work on this device.", "warn");
    } finally { setBlurBusy(false); }
  }, [swap]);
  const ready = !!stream && wantsVideo;
  useEffect(() => { if (ready && (blur || live.current.blur)) void applyBlur(blur); }, [ready, blur, applyBlur]);

  async function newCamera(c: MediaTrackConstraints) {
    const old = live.current.camera;
    // Phones can't open two cameras at once, so the old one has to close first.
    old?.stop();
    const t = (await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO, ...c } })).getVideoTracks()[0]!;
    t.enabled = videoOn;
    live.current.camera = t;
    if (usePrefs.getState().blurBackground) await applyBlur(true);
    else await swap(t);
  }
  async function pick(kind: "videoinput" | "audioinput", deviceId: string) {
    try {
      if (kind === "videoinput") { set({ cameraId: deviceId }); await newCamera(deviceId ? { deviceId: { exact: deviceId } } : {}); }
      else { set({ micId: deviceId }); await swap((await navigator.mediaDevices.getUserMedia({ audio: { ...AUDIO, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } })).getAudioTracks()[0]!); }
    } catch (e) { toast(explain(e, mode).title, "bad"); }
  }
  async function flip() {
    live.current.facing = live.current.facing === "user" ? "environment" : "user";
    try { await newCamera({ facingMode: live.current.facing }); } catch { toast("Couldn't switch cameras.", "bad"); }
  }
  return {
    stream, problem, starting, audioOn, videoOn, blurBusy, start, stop, pick, flip, facing: live.current.facing, cameraId, micId,
    toggleAudio: () => setAudio((v) => !v), toggleVideo: () => setVideo((v) => !v),
    cameras: devices.filter((d) => d.kind === "videoinput" && d.deviceId), mics: devices.filter((d) => d.kind === "audioinput" && d.deviceId),
  };
}
export type Media = ReturnType<typeof useMedia>;

import { useEffect, useRef, type RefObject } from "react";

/** Writes the current loudness (0 to 1) to --level on an element every frame, without re-rendering React. */
export function useAudioLevel(stream: MediaStream | null, target: RefObject<HTMLElement | null>, enabled = true) {
  const context = useRef<AudioContext | null>(null);
  useEffect(() => {
    const el = target.current, track = stream?.getAudioTracks()[0];
    if (!el || !track || !enabled) { el?.style.setProperty("--level", "0"); return; }
    const ctx = (context.current ??= new AudioContext());
    void ctx.resume();
    const source = ctx.createMediaStreamSource(new MediaStream([track])), analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let level = 0, raf = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(data);
      const rms = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length), next = Math.min(1, Math.max(0, (rms - 0.006) * 7));
      level = next > level ? next : level * 0.88 + next * 0.12;
      el.style.setProperty("--level", level.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); source.disconnect(); el.style.setProperty("--level", "0"); };
  }, [stream, target, enabled]);
  useEffect(() => () => { void context.current?.close(); context.current = null; }, []);
}

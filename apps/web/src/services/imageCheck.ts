let worker: Worker | null = null, nextId = 0;

/** 0 to 1: how likely this frame is explicit. It makes mistakes, so callers blur and flag, never punish. No frame is ever uploaded. */
export async function explicitScore(video: HTMLVideoElement): Promise<number> {
  if (video.readyState < 2 || !video.videoWidth) return 0;
  const w = (worker ??= new Worker(new URL("./imageCheck.worker.ts", import.meta.url), { type: "module" })), id = nextId++;
  const frame = await createImageBitmap(video, { resizeWidth: 224, resizeHeight: 224 });
  return new Promise((resolve, reject) => {
    const done = () => { w.removeEventListener("message", onMessage); w.removeEventListener("error", onError); };
    const onMessage = ({ data }: MessageEvent<{ id: number; score?: number; error?: string }>) => {
      if (data.id !== id) return;
      done();
      if (data.error) reject(new Error(data.error)); else resolve(data.score!);
    };
    const onError = (e: ErrorEvent) => { done(); w.terminate(); worker = null; reject(new Error(e.message)); };
    w.addEventListener("message", onMessage);
    w.addEventListener("error", onError);
    w.postMessage({ id, frame }, [frame]);
  });
}

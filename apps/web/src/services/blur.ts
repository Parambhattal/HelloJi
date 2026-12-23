import type { ImageSegmenter } from "@mediapipe/tasks-vision";

let loading: Promise<ImageSegmenter> | null = null;
function loadSegmenter() {
  return (loading ??= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks("/mediapipe");
    const make = (delegate: "GPU" | "CPU") => ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: "/models/selfie_segmenter.tflite", delegate }, runningMode: "VIDEO", outputConfidenceMasks: true, outputCategoryMask: false });
    return make("GPU").catch(() => make("CPU"));
  })().catch((e) => { loading = null; throw e; }));
}

/** Blurs everything behind you, on this device. Frames never leave the browser unblurred. */
export async function blurBackground(source: MediaStreamTrack): Promise<{ track: MediaStreamTrack; stop: () => void }> {
  const segmenter = await loadSegmenter();
  const video = document.createElement("video");
  video.muted = video.playsInline = true;
  video.srcObject = new MediaStream([source]);
  await video.play();
  const w = video.videoWidth || 640, h = video.videoHeight || 480;
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), ctx = canvas.getContext("2d")!;
  const person = Object.assign(document.createElement("canvas"), { width: w, height: h }), pctx = person.getContext("2d")!;
  const small = Object.assign(document.createElement("canvas"), { width: Math.round(w / 28), height: Math.round(h / 28) }), sctx = small.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  const mask = document.createElement("canvas"), mctx = mask.getContext("2d")!;
  let live = true, lastTime = -1;

  const frame = () => {
    if (!live) return;
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      segmenter.segmentForVideo(video, performance.now(), ({ confidenceMasks }) => {
        const m = confidenceMasks?.[0];
        if (!m) return;
        if (mask.width !== m.width || mask.height !== m.height) { mask.width = m.width; mask.height = m.height; }
        const values = m.getAsFloat32Array(), img = mctx.createImageData(m.width, m.height);
        for (let i = 0; i < values.length; i++) img.data[i * 4 + 3] = values[i]! * 255;
        mctx.putImageData(img, 0, 0);
      });
      pctx.globalCompositeOperation = "copy";
      pctx.drawImage(mask, 0, 0, w, h);
      pctx.globalCompositeOperation = "source-in";
      pctx.drawImage(video, 0, 0, w, h);
      // Shrinking and stretching blurs in every browser. Safari ignores canvas filters without saying so, which would show the room.
      sctx.drawImage(video, 0, 0, small.width, small.height);
      ctx.drawImage(small, 0, 0, w, h);
      ctx.drawImage(person, 0, 0);
    }
  };
  // A timer rather than requestAnimationFrame, which stops entirely when the tab is in the background.
  const timer = setInterval(frame, 1000 / 24);
  frame();
  const track = canvas.captureStream(24).getVideoTracks()[0]!;
  return { track, stop: () => { live = false; clearInterval(timer); track.stop(); video.srcObject = null; } };
}

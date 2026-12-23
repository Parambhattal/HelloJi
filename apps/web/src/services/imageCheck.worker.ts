/// <reference lib="webworker" />
import type { NSFWJS } from "nsfwjs/core";

// The model ships with the app and runs here, off the main thread: its first run can take many seconds on a slow phone.
let model: Promise<NSFWJS> | null = null;
const load = () => (model ??= (async () => {
  const [tf, core, def] = await Promise.all([import("@tensorflow/tfjs"), import("nsfwjs/core"), import("nsfwjs/models/mobilenet_v2")]);
  await tf.ready();
  tf.enableProdMode();
  return core.load("MobileNetV2", { modelDefinitions: [def.MobileNetV2Model] });
})());

self.onmessage = async ({ data }: MessageEvent<{ id: number; frame: ImageBitmap }>) => {
  try {
    const m = await load(), c = new OffscreenCanvas(data.frame.width, data.frame.height), ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(data.frame, 0, 0);
    data.frame.close();
    const p = await m.classify(ctx.getImageData(0, 0, c.width, c.height));
    self.postMessage({ id: data.id, score: p.filter((x) => x.className === "Porn" || x.className === "Hentai").reduce((s, x) => s + x.probability, 0) });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e) });
  }
};

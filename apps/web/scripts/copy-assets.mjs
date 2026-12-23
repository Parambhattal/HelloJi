// Serves MediaPipe's WebAssembly from our own origin, so background blur never contacts a third party.
import { cpSync, mkdirSync } from "node:fs";
const from = new URL("../../../node_modules/@mediapipe/tasks-vision/wasm/", import.meta.url), to = new URL("../public/mediapipe/", import.meta.url);
mkdirSync(to, { recursive: true });
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) cpSync(new URL(f, from), new URL(f, to));

// Regenerates src/assets/world.ts from Natural Earth data: node apps/web/scripts/make-world.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";
const topo = JSON.parse(readFileSync(new URL("../../../node_modules/world-atlas/land-110m.json", import.meta.url)));
const f = feature(topo, topo.objects.land);
const polys = (f.features ?? [f]).flatMap((x) => (x.geometry.type === "Polygon" ? [x.geometry.coordinates] : x.geometry.coordinates));
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const land = (x, y) => polys.some((p) => inRing(p[0], x, y) && !p.slice(1).some((h) => inRing(h, x, y)));
const STEP = 2.4, TOP = 76, BOTTOM = -55, rows = [];
for (let lat = TOP; lat >= BOTTOM; lat -= STEP) { let bits = ""; for (let lon = -168; lon < 190; lon += STEP) bits += land(lon > 180 ? lon - 360 : lon, lat) ? "1" : "0"; rows.push(bits); }
const runs = rows.map((r) => (r.match(/0+|1+/g) ?? []).map((m, i) => (i === 0 && m[0] === "1" ? `0,${m.length}` : m.length)).join(","));
writeFileSync(new URL("../src/assets/world.ts", import.meta.url), `/** Land as run lengths per latitude row, starting with sea. Made by scripts/make-world.mjs from Natural Earth (public domain). */\nexport const STEP = ${STEP}, TOP = ${TOP}, LEFT = -168, COLS = ${rows[0].length};\nexport const ROWS = ${JSON.stringify(runs)};\n`);

import { build } from "esbuild";

const shared = { bundle: true, platform: "node", target: "node22", format: "esm", sourcemap: true, plugins: [{
  // Bundle workspace sources and the generated Prisma client; leave npm packages external.
  name: "externals",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (a) => (a.path.startsWith("@helloji/") || a.kind === "entry-point" ? undefined : { path: a.path, external: true }));
  },
}] };
await build({ ...shared, entryPoints: { index: "src/index.ts", seed: "src/scripts/seed.ts", "create-admin": "src/scripts/create-admin.ts" }, outdir: "dist" });

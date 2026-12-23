import { execFileSync } from "node:child_process";
import pg from "pg";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://helloji:helloji@localhost:5432/helloji_test";
  if (!new URL(url).pathname.endsWith("_test")) throw new Error("Refusing to run: the test database name must end in _test, because it gets emptied.");
  execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd: "apps/server", env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  const c = new pg.Client(url);
  await c.connect();
  const { rows } = await c.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations'");
  await c.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(",")} cascade`);
  await c.query("insert into interests (id, slug, label) values (gen_random_uuid(),'music','Music'),(gen_random_uuid(),'coding','Coding'),(gen_random_uuid(),'travel','Travel')");
  await c.end();
}

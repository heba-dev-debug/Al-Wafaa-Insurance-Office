// npm run demo:data (or demo:clear) — runs scripts/demo-data.sql (or demo-clear.sql) on the project's database (made-up data for a
// marketing video, D-32). Needs DEMO_DB_PASSWORD in .env.local (the database password; never
// committed). The address is the project's Session pooler; the password is URL-encoded here, so
// symbols in it are fine. Nothing secret is printed.

import { spawnSync } from "node:child_process";

const password = process.env.DEMO_DB_PASSWORD;
if (!password) {
  console.error("DEMO_DB_PASSWORD is missing from .env.local.");
  process.exit(1);
}
const url = `postgresql://postgres.ptmmpkxvxubrsggkytgm:${encodeURIComponent(password)}@aws-1-eu-central-1.pooler.supabase.com:5432/postgres`;

const file = process.argv[2] === "clear" ? "scripts/demo-clear.sql" : "scripts/demo-data.sql";
const run = spawnSync("npx", ["supabase", "db", "query", `--remote=${url}`, "--yes", "-f", file], {
  stdio: ["ignore", "pipe", "pipe"],
  shell: process.platform === "win32",
  encoding: "utf8",
});
// The CLI may echo the target; keep the password out of what's shown.
const hide = (s) => (s ?? "").split(password).join("****").split(encodeURIComponent(password)).join("****");
process.stdout.write(hide(run.stdout));
process.stderr.write(hide(run.stderr));
process.exit(run.status ?? 1);

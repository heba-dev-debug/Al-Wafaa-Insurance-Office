// The restore check's bridge (task 10.1, BACKUP.md 3). Supabase updates its own schemas (auth,
// storage) on the live project before the local images of the CLI catch up, so a column the live
// database already has can be missing on the fresh local copy, and the restore check fails even
// though the backup itself is fine (on 2026-11-17: auth.one_time_tokens.link_token_hash).
//
// This reads the dump's COPY lines for those managed schemas and prints SQL that adds any column
// the local copy lacks, as text, with a warning naming it. Only the throwaway local copy is
// changed; the backup file stays as it was. Our own schema (public) is never touched: a column
// missing there is a real problem and must fail the check.
//
// Run with: node scripts/backup-restore-prep.mjs backup/data.sql > prep.sql
import { readFileSync } from "node:fs";

const MANAGED = new Set(["auth", "storage"]);
const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/backup-restore-prep.mjs <data.sql>");
  process.exit(2);
}

const lit = (s) => `'${s.replaceAll("'", "''")}'`;
const unquote = (s) => s.trim().replace(/^"(.*)"$/, "$1").replaceAll('""', '"');

// COPY "auth"."one_time_tokens" ("id", "user_id", ...) FROM stdin;
const copyLine = /^COPY\s+("?[^".\s]+"?)\.("(?:[^"]|"")+"|[^\s(]+)\s*\((.*)\)\s+FROM\s+stdin;?\s*$/;

const out = [];
for (const line of readFileSync(file, "utf8").split("\n")) {
  const m = copyLine.exec(line);
  if (!m) continue;
  const schema = unquote(m[1]);
  if (!MANAGED.has(schema)) continue;
  const table = unquote(m[2]);
  for (const col of m[3].split(",").map(unquote)) {
    out.push(`do $$ begin
  if to_regclass(${lit(`"${schema}"."${table}"`)}) is not null and not exists (
    select 1 from information_schema.columns
    where table_schema = ${lit(schema)} and table_name = ${lit(table)} and column_name = ${lit(col)}
  ) then
    raise warning 'restore check: % is newer on the live project than the local Supabase; added as text',
      ${lit(`${schema}.${table}.${col}`)};
    execute format('alter table %I.%I add column %I text', ${lit(schema)}, ${lit(table)}, ${lit(col)});
  end if;
end $$;`);
  }
}
console.log(out.join("\n"));

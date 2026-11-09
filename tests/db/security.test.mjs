// 10.3: the security rules that must hold for every table and function, including the ones
// added later (D-16, D-17, D-24, D-36). A new migration that forgets one fails here.

import assert from "node:assert/strict";
import { before, test } from "node:test";

import { freshDb } from "./harness.mjs";

let db;

before(async () => {
  db = await freshDb();
});

const names = (rows) => rows.map((r) => r.name).sort();

test("every table in public has row level security on", async () => {
  const { rows } = await db.query(`
    select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(names(rows), []);
});

test("nobody signed in, or not, can delete or truncate a table (archive instead, D-16)", async () => {
  const { rows } = await db.query(`
    select table_name || ' ' || grantee || ' ' || privilege_type as name
    from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type in ('DELETE', 'TRUNCATE')`);
  assert.deepEqual(names(rows), []);
});

test("anon (no sign-in) has no rights on any table", async () => {
  const { rows } = await db.query(`
    select table_name || ' ' || privilege_type as name
    from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'`);
  assert.deepEqual(names(rows), []);
});

test("every security definer function pins its search_path", async () => {
  const { rows } = await db.query(`
    select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
  assert.deepEqual(names(rows), []);
});

test("anon can't run any security definer function", async () => {
  const { rows } = await db.query(`
    select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')`);
  assert.deepEqual(names(rows), []);
});

test("the tables that hold secrets are closed to staff (only their functions read them)", async () => {
  for (const table of ["staff_invites"]) {
    const { rows } = await db.query(
      `select privilege_type as name from information_schema.role_table_grants
       where table_schema = 'public' and table_name = $1 and grantee in ('anon', 'authenticated')`,
      [table],
    );
    assert.deepEqual(names(rows), [], table);
  }
});

test("every view runs as the person reading it, so RLS still applies (security_invoker)", async () => {
  const { rows } = await db.query(`
    select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and not coalesce('security_invoker=true' = any (c.reloptions) or 'security_invoker=on' = any (c.reloptions), false)`);
  assert.deepEqual(names(rows), []);
});

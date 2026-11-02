// Test database for `npm run test:db`: PGlite (Postgres in Node) + a Supabase stand-in
// + every migration in supabase/migrations, in order. Each test file gets its own copy.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const root = join(import.meta.dirname, "..", "..");
const migrationsDir = join(root, "supabase", "migrations");

// pg_cron only exists on the real server; nothing in the tests schedules jobs.
const skipLine = /^\s*create extension if not exists pg_cron\b.*$/gim;

export async function freshDb() {
  const db = await PGlite.create({ extensions: { btree_gist, pg_trgm, pgcrypto } });
  await db.exec(readFileSync(join(import.meta.dirname, "supabase-stub.sql"), "utf8"));
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(migrationsDir, file), "utf8").replace(skipLine, "-- (skipped in tests)");
    try {
      await db.exec(sql);
    } catch (error) {
      error.message = `${file}: ${error.message}`;
      throw error;
    }
  }
  return db;
}

/**
 * Runs `fn` as a signed-in user (or "anon"), the way requests reach the database through
 * Supabase: role `authenticated` and the user's JWT claims. Changes are kept.
 */
export async function as(db, who, fn) {
  return db.transaction(async (tx) => {
    const claims =
      who === "anon" ? { role: "anon" } : { sub: who.userId, role: "authenticated", aal: who.aal ?? "aal1" };
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await tx.exec(`set local role ${who === "anon" ? "anon" : "authenticated"}`);
    return fn(tx);
  });
}

/** Runs `fn` with the secret key's role (service_role bypasses RLS, like lib/supabase/admin.ts). */
export async function asService(db, fn) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    await tx.exec("set local role service_role");
    return fn(tx);
  });
}

let counter = 0;

/** Adds a login and a staff row (as the database owner, past RLS). Made-up test values only. */
export async function addStaff(db, { role = "office", extra = [], revoked = [], mfa, active = true } = {}) {
  counter += 1;
  const username = `${role}${counter}`;
  const mfaRequired = mfa ?? role === "owner";
  const {
    rows: [user],
  } = await db.query("insert into auth.users (email) values ($1) returning id", [`${username}@example.test`]);
  const {
    rows: [staff],
  } = await db.query(
    `insert into public.staff (user_id, username, name, role, extra_permissions, revoked_permissions, mfa_required, is_active)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [user.id, username, `Test ${username}`, role, extra, revoked, mfaRequired, active],
  );
  return { userId: user.id, staffId: staff.id, username, aal: mfaRequired ? "aal2" : "aal1" };
}

/** First column of the first row. */
export async function one(tx, sql, params = []) {
  const { rows, fields } = await tx.query(sql, params);
  return rows.length ? rows[0][fields[0].name] : undefined;
}

// Every migration has its own version (the 14 digits at the start of the file name).
// Supabase records migrations by that number, so two files sharing it means one is skipped
// or the push fails. It happened twice when A and B merged on the same day (#32/#33, #33/#36).

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const dir = join(import.meta.dirname, "..", "..", "supabase", "migrations");

test("no two migrations share a version number", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql"));
  const byVersion = new Map();
  for (const f of files) {
    const version = f.slice(0, 14);
    assert.match(version, /^\d{14}$/, `${f} should start with a 14-digit version (YYYYMMDDHHMMSS)`);
    byVersion.set(version, [...(byVersion.get(version) ?? []), f]);
  }
  const clashes = [...byVersion.values()].filter((names) => names.length > 1);
  assert.deepEqual(clashes, [], "take a version bigger than the newest one after git pull");
});

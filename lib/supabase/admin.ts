import "server-only";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/database.types";
import { requireEnv } from "@/lib/env";

// Supabase with the secret key: bypasses RLS completely. Server only ("server-only" stops
// the build if a client component imports it). Use it only where RLS can't apply, after
// requirePermission() has checked the user: inviting staff, the Excel import, scripts.
// Never for normal reads or writes.

export function createAdminClient() {
  return createClient<Database>(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

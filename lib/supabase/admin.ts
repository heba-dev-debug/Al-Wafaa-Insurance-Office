import "server-only";
import { createClient } from "@supabase/supabase-js";
import { requireEnv } from "@/lib/env";

/**
 * Supabase with the secret key: it skips RLS, so it can do anything.
 * Only for the few jobs that need it (creating staff accounts, the import, scripts),
 * always after requirePermission() in the same action. Never in a screen (D-24).
 */
export function createAdminClient() {
  return createClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("SUPABASE_SECRET_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

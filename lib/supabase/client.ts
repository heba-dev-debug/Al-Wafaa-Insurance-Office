import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "@/lib/database.types";

// Supabase in the browser ("use client" components). Uses the publishable key only,
// so it can do exactly what RLS allows the signed-in user, nothing more (D-24).
// Writes still go through server actions (D-36); this is for reads like live search.

export function createClient() {
  // Next.js inlines NEXT_PUBLIC_* at build time only when read by their literal names.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set (.env.local).");
  }
  return createBrowserClient<Database>(url, key);
}

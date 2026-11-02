import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import type { Database } from "@/lib/database.types";
import { requireEnv } from "@/lib/env";

// Supabase on the server (pages, lib/queries, lib/actions), as the signed-in staff member.
// The session lives in cookies, so RLS sees who is asking (D-24).

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Pages can't set cookies, only server actions can. middleware.ts refreshes
          // the session on every request, so it's safe to skip here.
        }
      },
    },
  });
}

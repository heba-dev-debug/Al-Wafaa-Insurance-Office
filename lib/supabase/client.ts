import { createBrowserClient } from "@supabase/ssr";

// Supabase in the browser (Client Components). Only the publishable key: RLS decides what it sees (D-24).
// Rarely needed: screens read through lib/queries and write through lib/actions on the server.

export function createClient() {
  // Written out in full so Next.js puts the values into the browser bundle.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "[missing-env] NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set. Copy .env.example to .env.local and fill it from the shared vault (docs/ACCOUNTS.md), then restart npm run dev.",
    );
  }
  return createBrowserClient(url, key);
}

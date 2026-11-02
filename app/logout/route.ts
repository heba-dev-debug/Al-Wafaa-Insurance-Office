import { NextResponse, type NextRequest } from "next/server";

import { SEEN_COOKIE, SESSION_ONLY_COOKIE } from "@/lib/supabase/cookies";
import { createClient } from "@/lib/supabase/server";

// Signs out and goes back to /login with the reason shown there. For when the system ends a
// session itself (account switched off, archived); the sign-out button uses the signOut action.
const REASONS = new Set(["disabled", "idle"]);

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });

  const reason = request.nextUrl.searchParams.get("reason");
  const to = new URL(REASONS.has(reason ?? "") ? `/login?reason=${reason}` : "/login", request.url);
  const response = NextResponse.redirect(to);
  response.cookies.delete(SEEN_COOKIE);
  response.cookies.delete(SESSION_ONLY_COOKIE);
  return response;
}

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import type { Database } from "@/lib/database.types";
import { SEEN_COOKIE, SESSION_ONLY_COOKIE, seenCookieOptions, withSessionLifetime } from "@/lib/supabase/cookies";

// Runs before every page (middleware.ts):
// 1. Refreshes the Supabase token if it expired, and passes the new cookies on.
// 2. Signs out after 12 hours without use (D-26).
// 3. Sends anyone not signed in from a staff page to /login (3.3).
// This is the quick check from the cookie. The real one (active account, two-step code,
// permissions) is requireStaff() on the page and in every server action, and RLS in the database.

// Pages anyone may open. Everything else needs a signed-in session.
const PUBLIC_PATHS = [/^\/$/, /^\/login(\/|$)/, /^\/logout$/, /^\/activate(\/|$)/, /^\/r\//, /^\/c\//, /^\/dev(\/|$)/,
  // The app's files for phones and the morning job, which checks its own secret (D-48).
  /^\/manifest\.webmanifest$/, /^\/sw\.js$/, /^\/api\/daily$/];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Missing settings: let the page load and show its clear message (task 0.11).
  if (!url || !key) return response;

  const sessionOnly = request.cookies.get(SESSION_ONLY_COOKIE)?.value === "1";

  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, withSessionLifetime(options, sessionOnly)),
        );
        // Stops a CDN from caching a response that carries someone's session.
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });

  // Nothing may run between creating the client and this call, or sessions drop at random.
  // getClaims() checks the token's signature, unlike getSession().
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);
  const { pathname, search } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((path) => path.test(pathname));

  if (signedIn && !request.cookies.has(SEEN_COOKIE)) {
    // The "last seen" mark expired: 12 hours without use.
    await supabase.auth.signOut({ scope: "local" });
    return isPublic ? response : redirectTo(request, response, "/login?reason=idle");
  }

  if (signedIn) {
    response.cookies.set(SEEN_COOKIE, String(Date.now()), seenCookieOptions);
    return response;
  }

  if (!isPublic) {
    return redirectTo(request, response, `/login?next=${encodeURIComponent(pathname + search)}`);
  }
  return response;
}

/** A redirect that keeps the cookies already set on `response` (a refreshed or cleared session). */
function redirectTo(request: NextRequest, response: NextResponse, to: string) {
  const redirect = NextResponse.redirect(new URL(to, request.url));
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  response.headers.forEach((value, name) => {
    if (name.toLowerCase().startsWith("cache-control")) redirect.headers.set(name, value);
  });
  return redirect;
}

// Session cookie rules shared by lib/supabase/server.ts and middleware.ts (D-26).

/** "1" when "remember me on this device" was left off: the session ends with the browser. */
export const SESSION_ONLY_COOKIE = "wf-session-only";

/** Last time a signed-in staff member used the system. Missing = idle too long, sign out. */
export const SEEN_COOKIE = "wf-seen";

/** Sign out after this long without using the system (D-26: 12 hours). */
export const IDLE_SECONDS = 12 * 60 * 60;

type CookieOptions = { maxAge?: number; expires?: Date; [key: string]: unknown };

/** Drops the lifetime from Supabase's cookies when the session should end with the browser. */
export function withSessionLifetime<T extends CookieOptions>(options: T, sessionOnly: boolean): T {
  if (!sessionOnly) return options;
  // A cookie being deleted (maxAge 0) must keep its maxAge, or it would never go away.
  if (options.maxAge === 0) return options;
  const rest = { ...options };
  delete rest.maxAge;
  delete rest.expires;
  return rest;
}

export const seenCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: IDLE_SECONDS,
};

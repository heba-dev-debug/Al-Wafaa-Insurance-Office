"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import type { ActionResult } from "@/lib/actions/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { SEEN_COOKIE, SESSION_ONLY_COOKIE, seenCookieOptions } from "@/lib/supabase/cookies";
import { createClient } from "@/lib/supabase/server";
import { passwordProblem } from "@/lib/password-rules";
import { requireEnv } from "@/lib/env";
import { requireStaff } from "@/lib/queries/session";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

// Sign-in, the two-step code, and sign-out (3.1, 3.2). D-25, D-26.
// Every attempt is recorded (login_events + audit_log), and 5 wrong tries (password or code)
// lock the account for 15 minutes. The counting happens in the database.

type SignInNext = "mfa" | "mfa_setup" | "done";

const WRONG_LOGIN = "اسم المستخدم أو كلمة السر غلط.";
const WRONG_CODE = "الرمز غلط أو انتهى وقته.";
const SESSION_GONE = "انتهت الجلسة. ارجع ادخل من جديد.";
const TRY_AGAIN = "صار خطأ بالاتصال. جرّب كمان مرة.";

function minutesText(n: number) {
  if (n === 1) return "دقيقة";
  if (n === 2) return "دقيقتين";
  if (n <= 10) return `${n} دقايق`;
  return `${n} دقيقة`;
}

function locked(until: string): ActionResult<never> {
  // Capped at 15: the server's clock and the database's can differ by a few seconds.
  const minutes = Math.min(15, Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 60_000)));
  return {
    ok: false,
    error: {
      code: "account_locked",
      message: `صار في 5 محاولات غلط، فالحساب موقوف ${minutesText(minutes)}. المحاولات انسجّلت عند المدير.`,
    },
  };
}

const fail = (code: "wrong_credentials" | "invalid_input" | "unknown" | "mfa_required", message: string, field?: string) =>
  ({ ok: false, error: { code, message, field } }) as const;

async function requestInfo() {
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  return { ip, userAgent: h.get("user-agent") };
}

/** Writes the attempt; returns when the account is locked until, or null. */
async function record(login: string, staffId: string | null, success: boolean, reason: string) {
  const { ip, userAgent } = await requestInfo();
  const { data } = await createAdminClient().rpc("record_sign_in", {
    p_login: login,
    // Unknown logins have no staff row; the database takes null here.
    p_staff: staffId as string,
    p_success: success,
    p_reason: reason,
    p_ip: ip ?? undefined,
    p_user_agent: userAgent ?? undefined,
  });
  return data && Date.parse(data) > Date.now() ? data : null;
}

async function markSignedIn(remember: boolean) {
  const store = await cookies();
  store.set(SEEN_COOKIE, String(Date.now()), seenCookieOptions);
  // Without "remember me" the session ends when the browser closes.
  store.set(SESSION_ONLY_COOKIE, remember ? "0" : "1", { ...seenCookieOptions, maxAge: remember ? 400 * 24 * 60 * 60 : undefined });
}

async function clearSignInCookies() {
  const store = await cookies();
  store.delete(SEEN_COOKIE);
  store.delete(SESSION_ONLY_COOKIE);
}

export async function signIn(input: {
  username: string;
  password: string;
  remember: boolean;
}): Promise<ActionResult<{ next: SignInNext }>> {
  const login = input.username?.trim() ?? "";
  const password = input.password ?? "";
  if (!login || !password) return fail("invalid_input", "اسم المستخدم وكلمة السر لازم ينكتبوا.");
  if (login.length > 200 || password.length > 200) return fail("wrong_credentials", WRONG_LOGIN);

  const admin = createAdminClient();
  const { data: rows, error: lookupError } = await admin.rpc("sign_in_lookup", { p_login: login });
  if (lookupError) return fail("unknown", TRY_AGAIN);
  const who = rows?.[0];

  if (!who) {
    // Same answer as a wrong password, so usernames can't be guessed.
    const until = await record(login, null, false, "unknown_login");
    return until ? locked(until) : fail("wrong_credentials", WRONG_LOGIN);
  }
  if (who.locked_until && Date.parse(who.locked_until) > Date.now()) {
    await record(login, who.staff_id, false, "locked");
    return locked(who.locked_until);
  }
  if (!who.auth_email) {
    // Added by the manager but never activated: no password yet.
    const until = await record(login, who.staff_id, false, "wrong_password");
    return until ? locked(until) : fail("wrong_credentials", WRONG_LOGIN);
  }

  const supabase = await createClient({ sessionOnly: !input.remember });
  const { error } = await supabase.auth.signInWithPassword({ email: who.auth_email, password });
  if (error) {
    const until = await record(login, who.staff_id, false, "wrong_password");
    return until ? locked(until) : fail("wrong_credentials", WRONG_LOGIN);
  }

  // The password was right; only now say the account is off (D-25).
  if (!who.can_sign_in) {
    await supabase.auth.signOut({ scope: "local" });
    await record(login, who.staff_id, false, "disabled");
    return {
      ok: false,
      error: { code: "account_disabled", message: "هاد الحساب موقوف من المدير. بس المدير بيقدر يرجّعه." },
    };
  }

  await record(login, who.staff_id, true, "ok");
  await markSignedIn(input.remember);

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2") return { ok: true, data: { next: "mfa" } };
  if (who.mfa_required) return { ok: true, data: { next: "mfa_setup" } };
  return { ok: true, data: { next: "done" } };
}

/** The signed-in person, before the code. Null when the session is gone. */
async function signedInPerson() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return null;
  const { data: rows } = await supabase.rpc("my_sign_in_state");
  const me = rows?.[0];
  if (!me || !me.can_sign_in) return null;
  return { supabase, me };
}

/** The 6-digit code from the authenticator app (D-26). */
export async function verifyMfa(code: string): Promise<ActionResult<{ next: "/today" }>> {
  if (!/^\d{6}$/.test(code ?? "")) return fail("invalid_input", "الرمز 6 أرقام.", "code");
  const person = await signedInPerson();
  if (!person) return fail("mfa_required", SESSION_GONE);
  const { supabase, me } = person;

  const { data: until } = await createAdminClient().rpc("login_locked_until", { p_login: me.username, p_staff: me.staff_id });
  if (until && Date.parse(until) > Date.now()) {
    await record(me.username, me.staff_id, false, "locked");
    await supabase.auth.signOut({ scope: "local" });
    return locked(until);
  }

  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp?.[0];
  if (!factor) return fail("mfa_required", "التحقق بخطوتين مش مفعّل لهالحساب لسا.");

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) {
    const lockedUntil = await record(me.username, me.staff_id, false, "mfa_wrong");
    if (lockedUntil) {
      await supabase.auth.signOut({ scope: "local" });
      return locked(lockedUntil);
    }
    return fail("wrong_credentials", WRONG_CODE, "code");
  }
  await record(me.username, me.staff_id, true, "mfa_ok");
  return { ok: true, data: { next: "/today" } };
}

/** First time for the manager: a new authenticator entry, shown as a QR code (3.2). */
export async function startMfaSetup(): Promise<ActionResult<{ factorId: string; qrCode: string; secret: string }>> {
  const person = await signedInPerson();
  if (!person) return fail("mfa_required", SESSION_GONE);
  const { supabase } = person;

  const { data: factors } = await supabase.auth.mfa.listFactors();
  if (factors?.totp?.length) return fail("invalid_input", "التحقق بخطوتين مفعّل أصلًا. ادخل الرمز من التطبيق.");
  // A setup that was started and never finished: start clean.
  for (const factor of factors?.all ?? []) {
    if (factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "مكتب الوفاء للتأمين",
    friendlyName: `الوفاء ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error || !data) return fail("unknown", TRY_AGAIN);
  return { ok: true, data: { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret } };
}

/** Confirms the new authenticator entry with its first code. */
export async function confirmMfaSetup(factorId: string, code: string): Promise<ActionResult<{ next: "/today" }>> {
  if (!/^\d{6}$/.test(code ?? "")) return fail("invalid_input", "الرمز 6 أرقام.", "code");
  const person = await signedInPerson();
  if (!person) return fail("mfa_required", SESSION_GONE);
  const { supabase, me } = person;

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) {
    const lockedUntil = await record(me.username, me.staff_id, false, "mfa_wrong");
    if (lockedUntil) {
      await supabase.auth.signOut({ scope: "local" });
      return locked(lockedUntil);
    }
    return fail("wrong_credentials", WRONG_CODE, "code");
  }
  await record(me.username, me.staff_id, true, "mfa_ok");
  return { ok: true, data: { next: "/today" } };
}

/** Sign out on this device. */
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  await clearSignInCookies();
  redirect("/login");
}

/** Sign out on every device (D-26). */
export async function signOutEverywhere() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "global" });
  await clearSignInCookies();
  redirect("/login");
}

/**
 * The activation link (3.5, D-25): the person chooses their own password, nobody else ever sees
 * it. The server creates their login with the secret key and ties it to the staff row; the link
 * then stops working. They sign in at /login after.
 */
export async function activateAccount(token: string, password: string): Promise<ActionResult<{ username: string }>> {
  const expired = {
    ok: false as const,
    error: { code: "not_found" as const, message: "الرابط انتهى أو انستعمل قبل. اطلب من المدير رابط جديد." },
  };
  if (!/^[0-9a-f]{48}$/.test(token ?? "")) return expired;
  if (typeof password !== "string") return { ok: false, error: { code: "invalid_input", message: "كلمة السر لازم تنكتب.", field: "password" } };

  const admin = createAdminClient();
  const { data: rows } = await admin.rpc("invite_lookup", { p_token: token });
  const who = rows?.[0];
  if (!who) return expired;
  // The same rules as the screen (lib/password-rules.ts); the secret key skips Supabase's own.
  const problem = passwordProblem(password, who.username);
  if (problem) return { ok: false, error: { code: "invalid_input", message: problem, field: "password" } };

  const { data: email } = await admin.rpc("staff_auth_email", { p_staff: who.staff_id });
  if (!email) return fail("unknown", TRY_AGAIN);
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { staff_id: who.staff_id },
  });
  if (createError || !created.user) {
    const weak = createError?.message?.toLowerCase().includes("password");
    return weak
      ? { ok: false, error: { code: "invalid_input", message: "كلمة السر ضعيفة. اختار وحدة أطول أو فيها أرقام وحروف.", field: "password" } }
      : fail("unknown", TRY_AGAIN);
  }

  const { data: used } = await admin.rpc("use_staff_invite", { p_token: token, p_user: created.user.id });
  if (used !== true) {
    // The link stopped working meanwhile (used in another tab, replaced, or the account switched off).
    await admin.auth.admin.deleteUser(created.user.id);
    return expired;
  }
  return { ok: true, data: { username: who.username } };
}

/**
 * A new password from the manager's link (D-25): like activation, the person chooses it and nobody
 * else sees it. The link works once; their old sessions end; it's logged. They sign in after.
 */
export async function resetPassword(token: string, password: string): Promise<ActionResult<{ username: string }>> {
  const expired = {
    ok: false as const,
    error: { code: "not_found" as const, message: "الرابط انتهى أو انستعمل قبل. اطلب من المدير رابط جديد." },
  };
  if (!/^[0-9a-f]{48}$/.test(token ?? "")) return expired;
  if (typeof password !== "string") return { ok: false, error: { code: "invalid_input", message: "كلمة السر لازم تنكتب.", field: "password" } };

  const admin = createAdminClient();
  const { data: rows } = await admin.rpc("reset_lookup", { p_token: token });
  const who = rows?.[0];
  if (!who) return expired;
  const problem = passwordProblem(password, who.username);
  if (problem) return { ok: false, error: { code: "invalid_input", message: problem, field: "password" } };

  // The link is used up first (once only, and the old sessions end), then the password is set.
  const { data: userId } = await admin.rpc("use_password_reset", { p_token: token });
  if (!userId) return expired;
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) return fail("unknown", "ما انحفظت كلمة السر. اطلب من المدير رابط جديد.");
  return { ok: true, data: { username: who.username } };
}

/**
 * «تغيير كلمة السر» for whoever is signed in: the current password first (so an open screen left
 * unattended isn't enough), then the new one by the same rules. Logged in audit_log.
 */
export async function changePassword(current: string, next: string): Promise<ActionResult<null>> {
  const viewer = await requireStaff();
  if (typeof current !== "string" || !current || typeof next !== "string") {
    return { ok: false, error: { code: "invalid_input", message: "اكتب كلمة السر الحالية والجديدة.", field: "current" } };
  }
  const admin = createAdminClient();
  const { data: me } = await admin.from("staff").select("username").eq("id", viewer.staffId).single();
  if (!me) return fail("unknown", TRY_AGAIN);
  const problem = passwordProblem(next, me.username);
  if (problem) return { ok: false, error: { code: "invalid_input", message: problem, field: "next" } };
  if (next === current) return { ok: false, error: { code: "invalid_input", message: "الجديدة لازم تكون غير الحالية.", field: "next" } };

  const { data: email } = await admin.rpc("staff_auth_email", { p_staff: viewer.staffId });
  if (!email) return fail("unknown", TRY_AGAIN);
  // Check the current password on a separate client, so this session's cookies stay as they are.
  const check = createSupabaseClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error: wrong } = await check.auth.signInWithPassword({ email, password: current });
  if (wrong) {
    // Counts toward the 5-tries lock like a wrong sign-in.
    const until = await record(me.username, viewer.staffId, false, "wrong_password");
    return until ? locked(until) : { ok: false, error: { code: "wrong_credentials", message: "كلمة السر الحالية غلط.", field: "current" } };
  }
  await check.auth.signOut({ scope: "local" });

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) return fail("unknown", TRY_AGAIN);
  await admin.rpc("audit_event", {
    p_action: "update",
    p_table: "staff",
    p_record: viewer.staffId,
    p_reason: "غيّر كلمة السر بنفسه",
    p_data: { password: "changed" },
    p_staff: viewer.staffId,
  });
  return { ok: true, data: null };
}

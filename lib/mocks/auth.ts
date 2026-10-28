"use server";

import type { ActionResult } from "@/lib/actions/types";

// Stand-ins for lib/actions/auth.ts until real sign-in lands (A, tasks 3.1 and 3.2).
// Same names and shapes, so the screens switch with one import. Made-up test values only:
//   username "demo" + any password → asks for the code; code 123456 → in
//   "locked" → account_locked, "disabled" → account_disabled, anything else → wrong_credentials

const wait = () => new Promise((r) => setTimeout(r, 600));

export async function signIn(input: {
  username: string;
  password: string;
  remember: boolean;
}): Promise<ActionResult<{ next: "mfa" | "done" }>> {
  await wait();
  const username = input.username.trim().toLowerCase();
  if (!username || !input.password) {
    return { ok: false, error: { code: "invalid_input", message: "اسم المستخدم وكلمة السر لازم ينكتبوا." } };
  }
  if (username === "locked") {
    return {
      ok: false,
      error: {
        code: "account_locked",
        message: "صار في 5 محاولات غلط، فالحساب موقوف 15 دقيقة. المدير وصله تنبيه.",
      },
    };
  }
  if (username === "disabled") {
    return {
      ok: false,
      error: { code: "account_disabled", message: "هاد الحساب موقوف من المدير. بس المدير بيقدر يرجّعه." },
    };
  }
  if (username !== "demo") {
    return { ok: false, error: { code: "wrong_credentials", message: "اسم المستخدم أو كلمة السر غلط." } };
  }
  return { ok: true, data: { next: "mfa" } };
}

export async function verifyMfa(code: string): Promise<ActionResult<{ next: "/today" }>> {
  await wait();
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: { code: "invalid_input", message: "الرمز 6 أرقام.", field: "code" } };
  }
  if (code !== "123456") {
    return { ok: false, error: { code: "wrong_credentials", message: "الرمز غلط أو انتهى وقته.", field: "code" } };
  }
  return { ok: true, data: { next: "/today" } };
}

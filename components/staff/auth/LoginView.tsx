"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/Button";
import { CheckboxField, Field, TextField, inputClass } from "@/components/Field";
import { Note } from "@/components/Note";
import type { ActionErrorCode } from "@/lib/actions/types";
import { signIn } from "@/lib/actions/auth";

type ServerError = { code: ActionErrorCode; message: string } | null;

const NEXT_PAGE = { mfa: "/login/verify", mfa_setup: "/login/setup", done: "/today" } as const;

/** Why the last session ended, when the system ended it (from /login?reason=…). */
export type LoginNotice = "idle" | "disabled" | "activated" | "password_reset" | null;

export function LoginView({ notice = null }: { notice?: LoginNotice }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState({ username: false, password: false });
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<ServerError>(null);
  const [forgotOpen, setForgotOpen] = useState(false);

  const errors = {
    username: username.trim() ? null : "اسم المستخدم لازم ينكتب.",
    password: password ? null : "كلمة السر لازم تنكتب.",
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched({ username: true, password: true });
    if (errors.username || errors.password) return;
    setPending(true);
    setServerError(null);
    const result = await signIn({ username, password, remember });
    if (result.ok) {
      router.push(NEXT_PAGE[result.data.next]);
      return;
    }
    setPending(false);
    setServerError(result.error);
    if (result.error.code === "wrong_credentials") setPassword("");
  }

  const blocked = serverError?.code === "account_locked" || serverError?.code === "account_disabled";

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-[18px]">
      <div>
        <h1 className="text-xl font-semibold text-ink">تسجيل الدخول</h1>
        <p className="mt-1.5 text-[13.5px] text-muted">أهلًا وسهلًا، الدخول بحساب الموظف.</p>
      </div>

      {serverError && <ServerNote error={serverError} />}
      {!serverError && notice === "idle" && <Note tone="info">طلعت من النظام لأنه مرّ 12 ساعة بدون استعمال. ادخل من جديد.</Note>}
      {!serverError && notice === "activated" && (
        <Note tone="secure" role="status">
          انفعّل حسابك. ادخل باسم المستخدم وكلمة السر اللي اخترتها.
        </Note>
      )}
      {!serverError && notice === "password_reset" && (
        <Note tone="secure" role="status">
          انحفظت كلمة السر الجديدة. ادخل فيها هلّق.
        </Note>
      )}
      {!serverError && notice === "disabled" && (
        <Note tone="danger" title="الحساب معطّل">
          هاد الحساب موقوف من المدير. بس المدير بيقدر يرجّعه.
        </Note>
      )}

      <TextField
        label="اسم المستخدم أو الإيميل"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        dir="ltr"
        className="text-end"
        value={username}
        onChange={(e) => {
          setUsername(e.target.value);
          // A different account: the lock message (and the disabled button) was about the old one.
          if (blocked) setServerError(null);
        }}
        onBlur={() => setTouched((t) => ({ ...t, username: true }))}
        error={touched.username ? errors.username : null}
      />

      <Field label="كلمة السر" error={touched.password ? errors.password : null}>
        {(aria) => (
          <div className="relative">
            <input
              {...aria}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              className={`${inputClass} ps-12 text-end`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "إخفاء كلمة السر" : "إظهار كلمة السر"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-control text-muted hover:text-ink"
            >
              {showPassword ? <Eye className="size-5" aria-hidden="true" /> : <EyeOff className="size-5" aria-hidden="true" />}
            </button>
          </div>
        )}
      </Field>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
        <CheckboxField label="تذكّرني على هالجهاز" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        <button
          type="button"
          onClick={() => setForgotOpen((o) => !o)}
          aria-expanded={forgotOpen}
          aria-controls="forgot-help"
          className="min-h-11 font-medium text-ink-2 underline-offset-4 hover:underline"
        >
          نسيت كلمة السر؟
        </button>
      </div>
      {forgotOpen && (
        <div id="forgot-help">
          <Note tone="info">المدير بيبعتلك رابط جديد على واتساب، ومن خلاله بتختار كلمة سر جديدة.</Note>
        </div>
      )}

      <Button
        type="submit"
        variant="primary"
        pending={pending}
        pendingLabel="جاري الدخول…"
        disabled={blocked}
        className="min-h-[50px] w-full text-md"
      >
        دخول
      </Button>

      <Note tone="secure">بعد 5 محاولات غلط، الحساب بيتوقف 15 دقيقة، وبيوصل تنبيه للمدير.</Note>
    </form>
  );
}

function ServerNote({ error }: { error: NonNullable<ServerError> }) {
  if (error.code === "account_locked") {
    return (
      <Note tone="warn" role="alert" title="الحساب موقوف مؤقتًا">
        {error.message}
      </Note>
    );
  }
  if (error.code === "account_disabled") {
    return (
      <Note tone="danger" role="alert" title="الحساب معطّل">
        {error.message}
      </Note>
    );
  }
  return (
    <Note tone="danger" role="alert">
      {error.message}
    </Note>
  );
}

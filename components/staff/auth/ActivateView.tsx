"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
import { Note } from "@/components/Note";
import { activateAccount, resetPassword } from "@/lib/actions/auth";
import { PASSWORD_MAX, passwordProblem, passwordRules } from "@/lib/password-rules";

// Activating an account from the manager's link (3.5, D-25): choose a password, twice. The rules
// (lib/password-rules.ts) show as a live checklist, and the server checks the same ones.

function PasswordField({
  label,
  value,
  onChange,
  show,
  onToggle,
  error,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggle: () => void;
  error: string | null;
  autoFocus?: boolean;
}) {
  return (
    <Field label={label} error={error} required>
      {(aria) => (
        <div className="relative">
          <input
            {...aria}
            type={show ? "text" : "password"}
            autoComplete="new-password"
            dir="ltr"
            autoFocus={autoFocus}
            value={value}
            maxLength={PASSWORD_MAX}
            onChange={(e) => onChange(e.target.value)}
            className={`${inputClass} ps-12 text-end`}
          />
          <button
            type="button"
            onClick={onToggle}
            aria-label={show ? "إخفاء كلمة السر" : "إظهار كلمة السر"}
            aria-pressed={show}
            className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-control text-muted hover:text-heading"
          >
            {show ? <Eye className="size-5" aria-hidden="true" /> : <EyeOff className="size-5" aria-hidden="true" />}
          </button>
        </div>
      )}
    </Field>
  );
}

export function ActivateView({
  token,
  name,
  username,
  mode = "activate",
}: {
  token: string;
  name: string;
  username: string;
  mode?: "activate" | "reset";
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const tooShort = passwordProblem(password, username);
  const rules = passwordRules(password, username);
  const mismatch = again !== password ? "الكلمتين مش زي بعض." : null;

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (tooShort || mismatch) return;
        setPending(true);
        setServerError(null);
        const result = mode === "reset" ? await resetPassword(token, password) : await activateAccount(token, password);
        setPending(false);
        if (!result.ok) {
          setServerError(result.error.message);
          return;
        }
        router.push(mode === "reset" ? "/login?reason=password_reset" : "/login?reason=activated");
      }}
    >
      <div>
        <h1 className="text-xl font-semibold text-heading">أهلا {name}</h1>
        <p className="mt-1.5 text-base text-muted">
          {mode === "reset" ? "اختار كلمة سر جديدة لحسابك. القديمة بتوقف، وبتفوت بعدها" : "اختار كلمة سر لحسابك. بتفوت بعدها"} باسم المستخدم{" "}
          <span dir="ltr" className="font-semibold text-heading">
            {username}
          </span>
          .
        </p>
      </div>

      {serverError && (
        <Note tone="danger" role="alert">
          {serverError}
        </Note>
      )}

      <PasswordField
        label="كلمة السر"
        value={password}
        onChange={setPassword}
        show={show}
        onToggle={() => setShow((s) => !s)}
        error={tried ? tooShort : null}
        autoFocus
      />
      <PasswordField
        label="كلمة السر مرة ثانية"
        value={again}
        onChange={setAgain}
        show={show}
        onToggle={() => setShow((s) => !s)}
        error={tried ? mismatch : null}
      />
      <ul className="space-y-1 text-sm" aria-label="شروط كلمة السر">
        {rules.map((r) => (
          <li key={r.key} className={`flex items-center gap-2 ${r.ok ? "text-ok" : "text-muted"}`}>
            {r.ok ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <X className="size-4 shrink-0" aria-hidden="true" />}
            {r.label}
            <span className="sr-only">{r.ok ? "(تمام)" : "(لسا)"}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">ما حدا بيشوفها، ولا حتى المدير. لا تعطيها لحدا.</p>

      <Button type="submit" variant="primary" pending={pending}>
        {mode === "reset" ? "احفظ كلمة السر الجديدة" : "فعّل الحساب"}
      </Button>
    </form>
  );
}

"use client";

import { useState } from "react";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
import { Note } from "@/components/Note";
import { changePassword } from "@/lib/actions/auth";
import { PASSWORD_MAX, passwordProblem, passwordRules } from "@/lib/password-rules";

// «تغيير كلمة السر» (D-25): the current one first, then the new one twice, with the rules as a live
// checklist (the server checks the same ones, lib/password-rules.ts).

export function ChangePasswordForm({ username }: { username: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const rules = passwordRules(next, username);
  const errors = {
    current: current ? null : "اكتب كلمة السر الحالية.",
    next: passwordProblem(next, username) ?? (next === current && next ? "الجديدة لازم تكون غير الحالية." : null),
    again: again !== next ? "الكلمتين مش زي بعض." : null,
  };

  if (done) {
    return (
      <Note tone="secure" role="status" title="انحفظت كلمة السر الجديدة">
        من هلّق بتفوت فيها. ما حدا بيشوفها، ولا حتى المدير.
      </Note>
    );
  }

  return (
    <form
      className="flex max-w-md flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (errors.current || errors.next || errors.again) return;
        setPending(true);
        setServerError(null);
        const result = await changePassword(current, next);
        setPending(false);
        if (!result.ok) setServerError(result.error.message);
        else setDone(true);
      }}
    >
      {serverError && (
        <Note tone="danger" role="alert">
          {serverError}
        </Note>
      )}
      <Field label="كلمة السر الحالية" error={tried ? errors.current : null} required>
        {(aria) => <PasswordInput aria={aria} value={current} onChange={setCurrent} show={show} autoComplete="current-password" />}
      </Field>
      <Field label="كلمة السر الجديدة" error={tried ? errors.next : null} required>
        {(aria) => <PasswordInput aria={aria} value={next} onChange={setNext} show={show} autoComplete="new-password" />}
      </Field>
      <Field label="كلمة السر الجديدة مرة ثانية" error={tried ? errors.again : null} required>
        {(aria) => <PasswordInput aria={aria} value={again} onChange={setAgain} show={show} autoComplete="new-password" />}
      </Field>
      <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} className="flex items-center gap-2 self-start text-sm text-muted hover:text-heading">
        {show ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
        {show ? "إخفاء كلمات السر" : "إظهار كلمات السر"}
      </button>
      <ul className="space-y-1 text-sm" aria-label="شروط كلمة السر">
        {rules.map((r) => (
          <li key={r.key} className={`flex items-center gap-2 ${r.ok ? "text-ok" : "text-muted"}`}>
            {r.ok ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <X className="size-4 shrink-0" aria-hidden="true" />}
            {r.label}
            <span className="sr-only">{r.ok ? "(تمام)" : "(لسا)"}</span>
          </li>
        ))}
      </ul>
      <Button type="submit" variant="primary" pending={pending}>
        غيّر كلمة السر
      </Button>
    </form>
  );
}

function PasswordInput({
  aria,
  value,
  onChange,
  show,
  autoComplete,
}: {
  aria: object;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  autoComplete: string;
}) {
  return (
    <input
      {...aria}
      type={show ? "text" : "password"}
      autoComplete={autoComplete}
      dir="ltr"
      value={value}
      maxLength={PASSWORD_MAX}
      onChange={(e) => onChange(e.target.value)}
      className={`${inputClass} text-end`}
    />
  );
}

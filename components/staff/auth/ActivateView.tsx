"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
import { Note } from "@/components/Note";
import { activateAccount } from "@/lib/actions/auth";

// Activating an account from the manager's link (3.5, D-25): choose a password, twice.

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
            maxLength={72}
            onChange={(e) => onChange(e.target.value)}
            className={`${inputClass} ps-12 text-end`}
          />
          <button
            type="button"
            onClick={onToggle}
            aria-label={show ? "إخفاء كلمة السر" : "إظهار كلمة السر"}
            aria-pressed={show}
            className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-control text-muted hover:text-ink"
          >
            {show ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
          </button>
        </div>
      )}
    </Field>
  );
}

export function ActivateView({ token, name, username }: { token: string; name: string; username: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const tooShort = password.length < 8 ? "كلمة السر لازم تكون 8 أحرف على الأقل." : null;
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
        const result = await activateAccount(token, password);
        setPending(false);
        if (!result.ok) {
          setServerError(result.error.message);
          return;
        }
        router.push("/login?reason=activated");
      }}
    >
      <div>
        <h1 className="text-xl font-semibold text-ink">أهلا {name}</h1>
        <p className="mt-1.5 text-base text-muted">
          اختار كلمة سر لحسابك. بتفوت بعدها باسم المستخدم{" "}
          <span dir="ltr" className="font-semibold text-ink">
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
      <ul className="list-disc space-y-1 ps-5 text-sm text-muted">
        <li>8 أحرف على الأقل. الأطول أأمن، وجملة بتتذكّرها بتزبط.</li>
        <li>ما حدا بيشوفها، ولا حتى المدير. لا تعطيها لحدا.</li>
      </ul>

      <Button type="submit" variant="primary" pending={pending}>
        فعّل الحساب
      </Button>
    </form>
  );
}

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
import { Note } from "@/components/Note";
import { confirmMfaSetup, startMfaSetup } from "@/lib/actions/auth";

const toLatinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

type Setup = { factorId: string; qrCode: string; secret: string };

/** First sign-in of the manager: scan the QR with the authenticator app, then type its code (D-26, 3.2). */
export function MfaSetupView() {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startMfaSetup().then((result) => {
      if (result.ok) setSetup(result.data);
      else setLoadError(result.error.message);
    });
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!setup) return;
    if (code.length !== 6) {
      setError("الرمز 6 أرقام.");
      return;
    }
    setPending(true);
    setError(null);
    const result = await confirmMfaSetup(setup.factorId, code);
    if (result.ok) {
      router.push(result.data.next);
      return;
    }
    setPending(false);
    setError(result.error.message);
    setCode("");
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-[18px]">
      <Link href="/login" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-medium text-heading-2 hover:underline">
        <ArrowRight className="size-4" aria-hidden="true" />
        رجوع لتسجيل الدخول
      </Link>
      <div>
        <h1 className="text-xl font-semibold text-heading">فعّل التحقق بخطوتين</h1>
        <p className="mt-1.5 text-[13.5px] text-muted">
          حساب المدير بيحتاج رمز من التلفون مع كلمة السر. بتعملها مرة وحدة بس.
        </p>
      </div>

      {loadError && (
        <Note tone="danger" role="alert">
          {loadError}
        </Note>
      )}

      {!loadError && (
        <ol className="flex list-decimal flex-col gap-2 ps-5 text-[13.5px] text-heading-2">
          <li>نزّل تطبيق مصادقة على التلفون (Google Authenticator أو Microsoft Authenticator).</li>
          <li>من التطبيق اختار «إضافة» وبعدين «امسح رمز QR»، وامسح الصورة هون.</li>
          <li>اكتب الرمز اللي طلع بالتطبيق (6 أرقام).</li>
        </ol>
      )}

      {!loadError && (
        <div className="flex flex-col items-center gap-2">
          <div className="flex size-[200px] items-center justify-center rounded-card border border-line bg-white p-2">
            {setup ? (
              // A data: URL from Supabase, not a file next/image could optimise.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={setup.qrCode} alt="رمز QR لتطبيق المصادقة" className="size-full" />
            ) : (
              <span className="text-sm text-muted">جاري التحضير…</span>
            )}
          </div>
          {setup && (
            <button
              type="button"
              onClick={() => setShowSecret((s) => !s)}
              aria-expanded={showSecret}
              className="min-h-11 text-[13.5px] font-medium text-heading-2 underline-offset-4 hover:underline"
            >
              ما بقدر أمسح الصورة
            </button>
          )}
          {setup && showSecret && (
            <p className="text-center text-[13px] text-muted">
              اختار «إدخال مفتاح» بالتطبيق واكتب:
              <span dir="ltr" className="num mt-1 block font-semibold tracking-wider break-all text-heading select-all">
                {setup.secret}
              </span>
            </p>
          )}
        </div>
      )}

      {setup && (
        <Field label="الرمز من التطبيق" error={error} hint="6 أرقام، وبيتغيّر كل 30 ثانية">
          {(aria) => (
            <input
              {...aria}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              dir="ltr"
              maxLength={12}
              value={code}
              onChange={(e) => {
                setCode(toLatinDigits(e.target.value).replace(/\D/g, "").slice(0, 6));
                setError(null);
              }}
              className={`${inputClass} num min-h-14 text-center text-[26px] font-semibold tracking-[0.5em]`}
            />
          )}
        </Field>
      )}

      {setup && (
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري التفعيل…" className="min-h-[50px] w-full text-md">
          فعّل وادخل
        </Button>
      )}

      <Note tone="secure">إذا ضاع التلفون، المدير الثاني أو المطوّرة بتشيل التحقق وبتعيد تفعيله.</Note>
    </form>
  );
}

"use client";

import { useState } from "react";
import { CheckCircle2, LoaderCircle, MessageCircle, RefreshCw } from "lucide-react";
import { answerConfirmation } from "@/lib/actions/confirm";
import { daysLeftLabel, formatDate } from "@/lib/format";
import type { ConfirmAnswer } from "@/lib/queries/types";

// The customer's side of the reminder (6.6, D-23): their document and its date, and two big
// buttons, «استلمت» and «بدي أجدد». Phone first. After an answer: «وصلنا ردّك».

const whatsappHref = (phone: string | null) => (phone ? `https://wa.me/${phone.replace(/\D/g, "")}` : null);

export function OfficeWhatsapp({ phone, label = "تواصل مع المكتب على واتساب" }: { phone: string | null; label?: string }) {
  const href = whatsappHref(phone);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-control border border-ok/30 bg-ok-bg px-4 font-medium text-ok"
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      {label}
    </a>
  );
}

export function ConfirmView({
  token,
  firstName,
  document,
  detail,
  expiresOn,
  daysLeft,
  answered: initial,
  officeWhatsapp,
}: {
  token: string;
  firstName: string;
  document: string;
  detail: string | null;
  expiresOn: string;
  daysLeft: number;
  answered: ConfirmAnswer | null;
  officeWhatsapp: string | null;
}) {
  const [answered, setAnswered] = useState<ConfirmAnswer | null>(initial);
  const [pending, setPending] = useState<ConfirmAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(a: ConfirmAnswer) {
    setPending(a);
    setError(null);
    const res = await answerConfirmation(token, a);
    setPending(null);
    if (res.ok) setAnswered(res.data.answered);
    else setError(res.error.message);
  }

  const expired = daysLeft < 0;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-xl font-semibold text-heading">أهلًا {firstName}</p>

      <article className={`rounded-card border bg-card px-4 py-4 ${expired ? "border-danger/30" : "border-line"}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold text-heading">{document}</div>
            {detail && (
              <bdi dir="ltr" className="num text-muted">
                {detail}
              </bdi>
            )}
          </div>
          <span
            className={`shrink-0 rounded-pill px-3 py-1 text-sm font-medium ${
              expired ? "bg-danger-bg text-danger" : daysLeft <= 7 ? "bg-warn-bg text-warn" : "bg-ok-bg text-ok"
            }`}
          >
            {daysLeftLabel(daysLeft)}
          </span>
        </div>
        <div className="mt-2 text-muted">
          {expired ? "انتهت" : "بتنتهي"} بتاريخ <span className="num">{formatDate(expiresOn)}</span>
        </div>
      </article>

      {answered ? (
        <div role="status" className="flex flex-col items-center gap-2 rounded-card border border-ok/30 bg-ok-bg px-4 py-6 text-center">
          <CheckCircle2 className="size-9 text-ok" aria-hidden="true" />
          <p className="text-lg font-semibold text-ok">وصلنا ردّك، شكرًا</p>
          <p className="text-heading-2">
            {answered === "renew" ? "رح نتواصل معك قريبًا عشان التجديد." : "رح نذكّرك قبل الموعد، وإذا بدك تجدد تواصل معنا."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => answer("renew")}
            disabled={pending !== null}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-control bg-ok px-4 text-lg font-semibold text-white disabled:opacity-60"
          >
            {pending === "renew" ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw className="size-5" aria-hidden="true" />}
            بدي أجدد
          </button>
          <button
            type="button"
            onClick={() => answer("received")}
            disabled={pending !== null}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-control border border-field-border bg-card px-4 text-lg font-semibold text-heading disabled:opacity-60"
          >
            {pending === "received" ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <CheckCircle2 className="size-5" aria-hidden="true" />}
            استلمت
          </button>
          {error && (
            <p role="alert" className="text-center text-danger">
              {error}
            </p>
          )}
        </div>
      )}

      <OfficeWhatsapp phone={officeWhatsapp} />
    </div>
  );
}

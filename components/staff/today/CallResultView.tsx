"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonClass } from "@/components/Button";
import { DateField, SelectField, TextArea } from "@/components/Field";
import { FormActions, FormGrid } from "@/components/FormSection";
import { Note } from "@/components/Note";
import { RadioChips } from "@/components/RadioChips";
import { StatusTag } from "@/components/StatusTag";
import { WhatsAppButtons } from "@/components/staff/today/WhatsAppButtons";
import { saveContactResult } from "@/lib/actions/followup";
import { daysLeftLabel, formatDate } from "@/lib/format";
import type { ContactOutcome, FollowUpDetail, NextStep } from "@/lib/queries/types";

// «تسجيل نتيجة الاتصال» (6.4), on the approved design: who and which document, the WhatsApp
// buttons, then what happened, the next step, its date and a note. The blue note says what the
// server will do with it (save_contact_result decides; this only describes it).

const OUTCOMES: { value: ContactOutcome; label: string }[] = [
  { value: "will_renew", label: "ردّ، رح يجي يجدد" },
  { value: "no_answer", label: "ما ردّ" },
  { value: "remind_later", label: "بده تذكير لاحقًا" },
  { value: "renewed_elsewhere", label: "جدّد بمكان ثاني" },
  { value: "declined", label: "ما بده يجدد" },
  { value: "wrong_number", label: "الرقم غلط" },
];

const NEXT_STEPS: { value: NextStep; label: string }[] = [
  { value: "default", label: "حسب النتيجة" },
  { value: "wait_renewal", label: "انتظار التجديد" },
  { value: "call_again", label: "اتصال ثاني" },
  { value: "escalate", label: "تحويل للمدير" },
  { value: "close", label: "إغلاق الحالة" },
];

const CLOSING: ContactOutcome[] = ["renewed_elsewhere", "declined", "wrong_number"];
const REPLIED: ContactOutcome[] = ["will_renew", "remind_later", "renewed_elsewhere", "declined"];

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** What will happen, in one or two sentences (the same rules as save_contact_result). */
function effect(outcome: ContactOutcome | "", next: NextStep, nextOn: string, today: string): string | null {
  if (!outcome) return null;
  const closes = next === "close" || (CLOSING.includes(outcome) && next !== "wait_renewal" && next !== "call_again");
  const stops = REPLIED.includes(outcome) || closes ? "الرسائل التلقائية رح توقف لهاد العميل" : "الرسائل التلقائية بتكمل حسب مواعيدها";
  if (closes) return `${stops}، والحالة بتتسكّر.`;
  if (next === "escalate") return `${stops}، والحالة بتتحوّل للمدير.`;
  const on = nextOn || (outcome === "no_answer" ? addDays(today, 1) : outcome === "will_renew" ? addDays(today, 3) : "");
  if (!on) return `${stops}. اختاري موعد المتابعة.`;
  return `${stops}، والحالة بترجعلك يوم ${formatDate(on)} إذا ما تجددت.`;
}

export function CallResultView({ followUp, today }: { followUp: FollowUpDetail; today: string }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<ContactOutcome | "">("");
  const [next, setNext] = useState<NextStep>("default");
  const [nextOn, setNextOn] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const r = followUp;
  const needsDate = outcome === "remind_later" && next !== "close" && next !== "escalate";
  const sentText = r.messagesSent === 0 ? null : r.messagesSent === 1 ? "رسالة" : r.messagesSent === 2 ? "رسالتين" : `${r.messagesSent} رسائل`;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!outcome) local.outcome = "اختاري شو صار بالاتصال.";
    if (needsDate && !nextOn) local.next_on = "اختاري موعد المتابعة.";
    if (next === "close" && !CLOSING.includes(outcome as ContactOutcome) && !note.trim()) local.note = "اكتبي ليش الحالة بتتسكّر.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setPending(true);
    setFormError(null);
    const res = await saveContactResult({ followUpId: r.id, outcome: outcome as ContactOutcome, nextStep: next, nextOn: nextOn || null, note });
    if (res.ok) {
      router.push("/today");
      router.refresh();
      return;
    }
    setPending(false);
    if (res.error.field) setErrors({ [res.error.field]: res.error.message });
    else setFormError(res.error.message);
  }

  const preview = effect(outcome, next, nextOn, today);

  return (
    <div className="flex max-w-[760px] flex-col gap-6">
      <section className="flex flex-wrap items-center gap-4 rounded-card border border-line bg-card px-[22px] py-5">
        <span
          className={`flex size-[52px] shrink-0 items-center justify-center rounded-pill text-xl font-semibold ${
            r.daysLeft < 0 ? "bg-danger-bg text-danger" : "bg-table-head text-heading"
          }`}
          aria-hidden="true"
        >
          {r.customer.name.charAt(0)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-heading">
            <Link href={`/customers/${r.customer.id}`} className="hover:underline">
              {r.customer.name}
            </Link>
            {r.customer.phone && (
              <>
                {" "}
                · <bdi dir="ltr" className="num font-normal">{r.customer.phone}</bdi>
              </>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
            <span>
              {r.subject.kind}
              {r.subject.detail && (
                <>
                  {" "}
                  <bdi dir="ltr" className="num">{r.subject.detail}</bdi>
                </>
              )}
            </span>
            <StatusTag tone={r.daysLeft < 0 ? "danger" : r.daysLeft <= 3 ? "warn" : "neutral"}>{daysLeftLabel(r.daysLeft)}</StatusTag>
            {sentText && <span>· {sentText}{r.replied ? "" : " بدون رد"}</span>}
          </div>
        </div>
        <WhatsAppButtons followUpId={r.id} canMessage={r.customer.whatsappConsent} hasPhone={Boolean(r.customer.phone)} />
      </section>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5 rounded-card border border-line bg-card px-[22px] py-5">
        {formError && (
          <Note tone="danger" role="alert">
            {formError}
          </Note>
        )}
        <RadioChips
          label="شو صار بالاتصال؟"
          name="outcome"
          required
          value={outcome}
          onChange={(v) => {
            setOutcome(v as ContactOutcome);
            setErrors((x) => ({ ...x, outcome: "" }));
          }}
          options={OUTCOMES}
          error={errors.outcome}
        />
        <FormGrid min={220}>
          <SelectField label="الخطوة الجاية" value={next} onChange={(e) => setNext(e.target.value as NextStep)} options={NEXT_STEPS} />
          <DateField
            label="موعد المتابعة"
            required={needsDate}
            value={nextOn}
            min={today}
            onChange={(e) => {
              setNextOn(e.target.value);
              setErrors((x) => ({ ...x, next_on: "" }));
            }}
            error={errors.next_on}
            hint={!needsDate ? "فاضي = حسب النتيجة" : undefined}
          />
          <TextArea
            label="ملاحظات"
            full
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setErrors((x) => ({ ...x, note: "" }));
            }}
            maxLength={1000}
            placeholder="مثلًا: قال رح يمرق الخميس الصبح يجدد"
            error={errors.note}
          />
        </FormGrid>
        {preview && <Note tone="info">{preview}</Note>}
        <FormActions>
          <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
            حفظ النتيجة
          </Button>
          <Link href="/today" className={buttonClass("secondary")}>
            إلغاء
          </Link>
        </FormActions>
      </form>

      {r.history.length > 0 && (
        <section className="rounded-card border border-line bg-card px-[22px] py-5">
          <h2 className="mb-3 text-lg font-semibold text-heading">التواصل قبل</h2>
          <ul className="flex flex-col gap-3">
            {r.history.map((h, i) => (
              <li key={i} className="text-heading-2">
                <span className="font-medium">{OUTCOMES.find((o) => o.value === h.outcome)?.label}</span>
                <span className="text-muted">
                  {" "}
                  · {formatDate(h.at, "datetime")}
                  {h.staff ? ` · ${h.staff}` : ""}
                </span>
                {h.note && <div className="text-[13.5px] text-muted">{h.note}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

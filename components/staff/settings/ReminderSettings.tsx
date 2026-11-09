"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, MessageSquareOff, Send } from "lucide-react";
import { Button } from "@/components/Button";
import { CheckboxField, SelectField, TextField } from "@/components/Field";
import { FormActions, FormGrid } from "@/components/FormSection";
import { Note } from "@/components/Note";
import { PhoneInput } from "@/components/PhoneInput";
import { StatusTag } from "@/components/StatusTag";
import { saveReminderSettings } from "@/lib/actions/settings";
import { formatDate } from "@/lib/format";
import type { ReminderSettings } from "@/lib/queries/types";

// «مواعيد التنبيه» and «قنوات الإرسال» (6.8), on the approved design (D-21, D-22): each step on or
// off, the messages after expiry, escalation, the send time, and the office's WhatsApp number.

const STEP_TEXT: Record<string, { when: string; what: string; danger?: boolean }> = {
  first: { when: "قبل 7 أيام", what: "تنبيه أول للعميل، والحالة بتطلع بـ «شغل اليوم»" },
  reminder: { when: "قبل 3 أيام", what: "تذكير" },
  last: { when: "قبل يوم", what: "تذكير أخير" },
  today: { when: "يوم الانتهاء", what: "«بتنتهي اليوم»", danger: true },
};

const stepText = (key: string, offset: number) =>
  STEP_TEXT[key] ?? { when: offset === 0 ? "يوم الانتهاء" : `قبل ${-offset} أيام`, what: "تنبيه" };

export function ReminderSettingsForm({ settings }: { settings: ReminderSettings }) {
  const router = useRouter();
  const [steps, setSteps] = useState(settings.steps);
  const [afterEnabled, setAfterEnabled] = useState(settings.afterEnabled);
  const [afterEvery, setAfterEvery] = useState(String(settings.afterEvery));
  const [afterMax, setAfterMax] = useState(String(settings.afterEnabled ? settings.afterMax : 14));
  const [escalateAfter, setEscalateAfter] = useState(String(settings.escalateAfter));
  const [managerAfter, setManagerAfter] = useState(String(settings.managerAfterDays));
  const [sendTime, setSendTime] = useState(settings.sendTime);
  const [whatsapp, setWhatsapp] = useState(settings.officeWhatsapp ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setMessage(null);
    setErrors({});
    const res = await saveReminderSettings({
      steps: steps.map((s) => ({ key: s.key, enabled: s.enabled })),
      afterEnabled,
      afterEvery: Number(afterEvery),
      afterMax: Number(afterMax),
      sendTime,
      escalateAfter: Number(escalateAfter),
      managerAfterDays: Number(managerAfter),
      officeWhatsapp: whatsapp || null,
    });
    setPending(false);
    if (!res.ok) {
      if (res.error.field) setErrors({ [res.error.field]: res.error.message });
      setMessage({ tone: "danger", text: res.error.message });
      return;
    }
    setMessage({ tone: "ok", text: "انحفظت. المواعيد الجديدة بتنطبق من تنبيهات بكرة الصبح." });
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <section className="rounded-card border border-line bg-card px-[22px] py-5">
        <h2 className="text-lg font-semibold text-ink">مواعيد التنبيه</h2>
        <p className="mt-1 mb-4 text-[13.5px] text-muted">للبوالص والرخص. كل خطوة بتعمل رسالة جاهزة للعميل بـ «شغل اليوم».</p>
        <ul className="flex flex-col divide-y divide-line-2">
          {steps.map((s, i) => {
            const t = stepText(s.key, s.offset);
            return (
              <li key={s.key} className="flex flex-wrap items-center gap-3.5 py-3">
                <StatusTag tone={t.danger ? "danger" : "info"}>{t.when}</StatusTag>
                <span className="min-w-0 flex-1 text-ink-2">{t.what}</span>
                <CheckboxField
                  label={s.enabled ? "شغّال" : "موقوف"}
                  checked={s.enabled}
                  onChange={(e) => setSteps((list) => list.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))}
                />
              </li>
            );
          })}
          <li className="flex flex-wrap items-center gap-3.5 py-3">
            <StatusTag tone="danger">بعد الانتهاء</StatusTag>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-ink-2">
              كل
              <input
                aria-label="كل كم يوم"
                inputMode="numeric"
                value={afterEvery}
                onChange={(e) => setAfterEvery(e.target.value.replace(/\D/g, ""))}
                disabled={!afterEnabled}
                className="num h-9 w-14 rounded-small border border-field-border text-center disabled:bg-table-head"
              />
              أيام، لمدة
              <input
                aria-label="لمدة كم يوم"
                inputMode="numeric"
                value={afterMax}
                onChange={(e) => setAfterMax(e.target.value.replace(/\D/g, ""))}
                disabled={!afterEnabled}
                className="num h-9 w-14 rounded-small border border-field-border text-center disabled:bg-table-head"
              />
              يوم
            </span>
            <CheckboxField label={afterEnabled ? "شغّال" : "موقوف"} checked={afterEnabled} onChange={(e) => setAfterEnabled(e.target.checked)} />
          </li>
        </ul>
        {(errors.afterEvery || errors.afterMax) && <p className="mt-1 text-sm text-danger">{errors.afterEvery || errors.afterMax}</p>}
        <p className="mt-2 text-[12.5px] text-muted">بعد الانتهاء الحالة بتضل بـ «شغل اليوم» كل يوم لحد التجديد، حتى لو الرسائل موقوفة.</p>

        <div className="mt-5">
          <FormGrid min={220}>
            <SelectField
              label="إذا ما في رد، حوّل للمسؤول بعد"
              value={escalateAfter}
              onChange={(e) => setEscalateAfter(e.target.value)}
              options={[
                { value: "1", label: "رسالة وحدة بدون رد" },
                { value: "2", label: "رسالتين بدون رد" },
                { value: "3", label: "3 رسائل بدون رد" },
              ]}
              error={errors.escalateAfter}
            />
            <SelectField
              label="المتأخر بيروح للمدير بعد"
              value={managerAfter}
              onChange={(e) => setManagerAfter(e.target.value)}
              options={[1, 2, 3, 5, 7, 14].map((d) => ({ value: String(d), label: d === 1 ? "يوم بدون تواصل" : d === 2 ? "يومين بدون تواصل" : `${d} أيام بدون تواصل` }))}
              error={errors.managerAfterDays}
              hint="من الانتهاء أو من التحويل، إذا ما حدا تواصل مع العميل."
            />
            <TextField
              label="وقت تجهيز التنبيهات"
              type="time"
              value={sendTime}
              onChange={(e) => setSendTime(e.target.value)}
              error={errors.sendTime}
              hint="بتوقيت فلسطين. وقتها بتطلع الرسائل الجاهزة بـ «شغل اليوم»."
            />
          </FormGrid>
        </div>
        {settings.lastRun && (
          <p className="mt-3 text-[12.5px] text-muted">
            آخر تجهيز: <span className="num">{formatDate(settings.lastRun.ranAt, "datetime")}</span> · {settings.lastRun.reminders} تنبيه ·{" "}
            {settings.lastRun.tasksOpened} متابعة جديدة
          </p>
        )}
      </section>

      <section className="rounded-card border border-line bg-card px-[22px] py-5">
        <h2 className="mb-4 text-lg font-semibold text-ink">قنوات الإرسال</h2>
        <ul className="flex flex-col gap-4">
          <li className="flex items-center gap-3.5">
            <span className="flex size-10 items-center justify-center rounded-control bg-ok-bg text-ok">
              <MessageCircle className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-medium text-ink">واتساب من تلفون الموظف</div>
              <div className="text-[13.5px] text-muted">رسائل ومكالمات بكبسة، والرسالة مكتوبة جاهزة. ببلاش مهما كان العدد.</div>
            </div>
            <StatusTag tone="ok">شغّال</StatusTag>
          </li>
          <li className="flex items-center gap-3.5">
            <span className="flex size-10 items-center justify-center rounded-control bg-table-head text-muted">
              <Send className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-medium text-ink">الإرسال التلقائي (واتساب للأعمال)</div>
              <div className="text-[13.5px] text-muted">النظام بيبعت لحاله. بدها توثيق حساب المكتب عند Meta، ومدفوعة لكل رسالة.</div>
            </div>
            <StatusTag tone="neutral">مش مفعّل</StatusTag>
          </li>
          <li className="flex items-center gap-3.5">
            <span className="flex size-10 items-center justify-center rounded-control bg-table-head text-muted">
              <MessageSquareOff className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-medium text-ink">رسائل نصية SMS</div>
              <div className="text-[13.5px] text-muted">جاهزة بالنظام، وبتتفعّل لاحقًا وقت ما بدكم.</div>
            </div>
            <StatusTag tone="neutral">معطّلة حاليًا</StatusTag>
          </li>
        </ul>
        <div className="mt-5 max-w-[420px]">
          <PhoneInput
            label="رقم واتساب المكتب"
            value={whatsapp}
            onChange={setWhatsapp}
            error={errors.officeWhatsapp}
            hint="بيطلع للعميل كزر «تواصل مع المكتب على واتساب» بصفحة التأكيد."
          />
        </div>
      </section>

      {message && (
        <Note tone={message.tone === "ok" ? "info" : "danger"} role={message.tone === "ok" ? "status" : "alert"}>
          {message.text}
        </Note>
      )}
      <FormActions>
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
          حفظ الإعدادات
        </Button>
      </FormActions>
    </form>
  );
}

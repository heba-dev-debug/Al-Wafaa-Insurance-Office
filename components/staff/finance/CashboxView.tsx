import Form from "next/form";
import { Wallet } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/Button";
import { Card, CardHeader } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { inputClass } from "@/components/Field";
import { MoneyText } from "@/components/MoneyText";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { CloseCashboxForm } from "@/components/staff/finance/CloseCashboxForm";
import { formatCount, formatDate } from "@/lib/format";
import type { CashAmount, Cashbox, CashboxStaff, PaymentMethod } from "@/lib/queries/types";

// The day's cashbox (5.5, D-39): what each person received by method and currency, and
// "إغلاق اليوم". Every total and difference comes from the database; nothing is added up here.

export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: "نقدي", cheque: "شيك", transfer: "تحويل", card: "بطاقة" };

const key = (a: CashAmount) => `${a.method}:${a.amount.currency}`;

function ReceivedTable({ person }: { person: CashboxStaff }) {
  if (person.received.length === 0) {
    return <p className="px-[22px] pb-5 text-muted">ما في دفعات مسجّلة باسمه بهاليوم.</p>;
  }
  return (
    <div className="overflow-x-auto px-[22px] pb-4">
      <table className="w-full min-w-[360px] text-base">
        <thead>
          <tr className="border-b border-line text-start text-sm text-muted">
            <th className="py-2 text-start font-medium">الطريقة</th>
            <th className="py-2 text-start font-medium">عدد الدفعات</th>
            <th className="py-2 text-end font-medium">المستلم</th>
          </tr>
        </thead>
        <tbody>
          {person.received.map((l) => (
            <tr key={key(l)} className="border-b border-line last:border-0">
              <td className="py-2.5">{METHOD_LABEL[l.method]}</td>
              <td className="num py-2.5">{formatCount(l.count)}</td>
              <td className="py-2.5 text-end">
                <MoneyText value={l.amount} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {person.reversed > 0 && (
        <p className="mt-2 text-sm text-muted">
          <span className="num">{formatCount(person.reversed)}</span> دفعة مصحّحة بهاليوم ما انحسبت.
        </p>
      )}
    </div>
  );
}

function ClosingTable({ closing }: { closing: NonNullable<CashboxStaff["closing"]> }) {
  const rows = closing.difference;
  const find = (list: CashAmount[], k: string) => list.find((a) => key(a) === k)?.amount ?? null;
  return (
    <div className="space-y-3 px-[22px] pb-5">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-base">
          <thead>
            <tr className="border-b border-line text-sm text-muted">
              <th className="py-2 text-start font-medium">الطريقة</th>
              <th className="py-2 text-end font-medium">حسب النظام</th>
              <th className="py-2 text-end font-medium">اللي كان بالإيد</th>
              <th className="py-2 text-end font-medium">الفرق</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const k = key(d);
              const zero = /^-?0+\.00$/.test(d.amount.amount);
              const short = d.amount.amount.startsWith("-");
              return (
                <tr key={k} className="border-b border-line last:border-0">
                  <td className="py-2.5">{METHOD_LABEL[d.method]}</td>
                  <td className="py-2.5 text-end">
                    <MoneyText value={find(closing.expected, k) ?? { amount: "0.00", currency: d.amount.currency }} className="font-normal" />
                  </td>
                  <td className="py-2.5 text-end">
                    <MoneyText value={find(closing.counted, k) ?? { amount: "0.00", currency: d.amount.currency }} className="font-normal" />
                  </td>
                  <td className="py-2.5 text-end">
                    {zero ? (
                      <span className="text-ok">مطابق</span>
                    ) : (
                      <MoneyText value={d.amount} tone={short ? "danger" : "ok"} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="text-muted">انسكّر بدون ولا دفعة.</p>}
      {closing.note && (
        <p className="text-base">
          <span className="text-muted">ملاحظة: </span>
          {closing.note}
        </p>
      )}
      <p className="text-sm text-muted">
        انسكّر <DateText value={closing.at} style="datetime" />. الإغلاق ما بيتعدّل.
      </p>
      {closing.changedSince && (
        <Note tone="warn" title="في تغيير بعد الإغلاق">
          انسجلت أو انصحّحت دفعة بهاليوم بعد ما انسكّر الصندوق، فالمستلم فوق صار غير اللي بالإغلاق. راجعيها مع المدير.
        </Note>
      )}
    </div>
  );
}

function PersonCard({ person, date }: { person: CashboxStaff; date: string }) {
  const closed = person.closing !== null;
  return (
    <Card padded={false}>
      <CardHeader
        title={
          <>
            {person.name}
            {person.isMe && <span className="ms-2 text-base font-normal text-muted">(أنا)</span>}
          </>
        }
      >
        {closed ? (
          person.closing!.difference.some((d) => !/^-?0+\.00$/.test(d.amount.amount)) ? (
            <StatusTag tone="warn">انسكّر بفرق</StatusTag>
          ) : (
            <StatusTag tone="ok">انسكّر ومطابق</StatusTag>
          )
        ) : (
          <StatusTag tone="neutral">لسا ما انسكّر</StatusTag>
        )}
      </CardHeader>
      <ReceivedTable person={person} />
      {closed ? (
        <>
          <h3 className="px-[22px] pb-2 font-semibold text-heading">إغلاق اليوم</h3>
          <ClosingTable closing={person.closing!} />
        </>
      ) : (
        person.isMe && <CloseCashboxForm date={date} received={person.received} />
      )}
    </Card>
  );
}

export function CashboxView({ cashbox }: { cashbox: Cashbox }) {
  const others = cashbox.staff.filter((s) => !s.isMe);
  return (
    <>
      <PageHeader
        title="صندوق اليوم"
        eyebrow={formatDate(cashbox.date, "long")}
        actions={
          <Form action="/finance/cashbox" className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="cashbox-date">
              اليوم
            </label>
            <input id="cashbox-date" type="date" name="date" defaultValue={cashbox.date} className={`${inputClass} num w-auto`} />
            <button type="submit" className={buttonClass("secondary")}>
              اعرضي
            </button>
            <ButtonLink href="/finance/cashbox" icon={<Wallet className="size-4" aria-hidden="true" />}>
              اليوم
            </ButtonLink>
          </Form>
        }
      />

      <Note>
        كل موظف بآخر اليوم بيعدّ اللي بإيده لكل طريقة وبيسكّر الصندوق. النظام بيحسب الفرق، والإغلاق ما بيتعدّل.
        {cashbox.isOwner && " كمدير، بتشوفي صناديق كل الموظفين."}
      </Note>

      {cashbox.staff.map((person) => (
        <PersonCard key={person.staffId} person={person} date={cashbox.date} />
      ))}

      {cashbox.isOwner && others.length === 0 && (
        <Card>
          <EmptyState title="ولا موظف ثاني استلم دفعات بهاليوم" text="لما حدا يسجّل دفعة، صندوقه بيطلع هون." />
        </Card>
      )}
    </>
  );
}

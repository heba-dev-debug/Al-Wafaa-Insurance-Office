import Link from "next/link";
import { Car, FileText, IdCard, Plus } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { daysLeftLabel } from "@/lib/format";
import type { CustomerDoc } from "@/lib/queries/types";

// The customer's documents on their file (4.3), on the design: a card for each policy and license,
// expired first, with its state and a button to it. The days come from the server (D-36).

const ICON = { policy: FileText, vehicle_license: Car, personal_license: IdCard };
const TILE: Record<StatusTone, string> = {
  danger: "bg-danger-bg text-danger",
  warn: "bg-warn-bg text-warn",
  ok: "bg-ok-bg text-ok",
  neutral: "bg-neutral-bg text-neutral",
  info: "bg-info-bg text-info",
};

export const docHref = (d: Pick<CustomerDoc, "kind" | "id">) =>
  d.kind === "policy" ? `/policies/${d.id}` : `/licenses/${d.kind === "vehicle_license" ? "vehicle" : "personal"}/${d.id}`;

function state(d: CustomerDoc): { tone: StatusTone; label: string; line: string } {
  if (d.status === "draft") return { tone: "neutral", label: "مسودة", line: "بتنتهي" };
  if (d.daysLeft < 0) return { tone: "danger", label: daysLeftLabel(d.daysLeft), line: "انتهت" };
  if (d.status === "awaiting_renewal") return { tone: "warn", label: "بانتظار التجديد", line: "بتنتهي" };
  if (d.daysLeft <= 30) return { tone: "warn", label: daysLeftLabel(d.daysLeft), line: "بتنتهي" };
  return { tone: "ok", label: "سارية", line: "لحد" };
}

export function CustomerDocs({ customerId, documents, canAddPolicy }: { customerId: string; documents: CustomerDoc[]; canAddPolicy: boolean }) {
  if (!documents.length) {
    return (
      <Card padded={false}>
        <EmptyState
          icon={FileText}
          title="ما في وثائق سارية"
          text="ما إله بوالص أو رخص سارية أو منتهية من أقل من سنة."
          action={
            canAddPolicy ? (
              <Link href={`/policies/new?customer=${customerId}`} className={buttonClass("primary")}>
                <Plus className="size-4" aria-hidden="true" />
                بوليصة جديدة
              </Link>
            ) : undefined
          }
        />
      </Card>
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {documents.map((d) => {
        const Icon = ICON[d.kind];
        const s = state(d);
        const urgent = s.tone === "danger" || s.tone === "warn";
        return (
          <li key={`${d.kind}-${d.id}`}>
            <Card className={`flex flex-wrap items-center gap-5 ${s.tone === "danger" ? "border-danger/30" : s.tone === "warn" ? "border-warn/30" : ""}`}>
              <span className={`flex size-12 shrink-0 items-center justify-center rounded-[14px] ${TILE[s.tone]}`}>
                <Icon className="size-6" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-[1_1_220px]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-base font-semibold text-heading">
                    {d.title}
                    {d.detail && (
                      <>
                        {" "}
                        <bdi dir="ltr" className="num">
                          {d.detail}
                        </bdi>
                      </>
                    )}
                  </h3>
                  <StatusTag tone={s.tone}>{s.label}</StatusTag>
                </div>
                <p className="mt-1 text-muted">
                  {s.line} <DateText value={d.expiresOn} />
                </p>
              </div>
              <Link href={docHref(d)} className={buttonClass(urgent ? "primary" : "secondary")}>
                {urgent ? "جدّد" : "التفاصيل"}
              </Link>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

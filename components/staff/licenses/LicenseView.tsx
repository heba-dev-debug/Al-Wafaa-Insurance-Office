import type { ReactNode } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { Note } from "@/components/Note";
import { Timeline } from "@/components/Timeline";
import { IdentityField } from "@/components/staff/customers/IdentityField";
import { CancelLicense } from "@/components/staff/licenses/CancelLicense";
import { LicenseForm } from "@/components/staff/licenses/LicenseForm";
import { stateTag } from "@/components/staff/licenses/LicensesView";
import { POLICY_STATE } from "@/components/staff/policies/PoliciesView";
import { revealLicenseNumber } from "@/lib/actions/licenses";
import type { LicenseDetail } from "@/lib/queries/types";

// One license (4.9): its data, the number masked (D-28), the renewal history, and its files.
// «تجديد» opens the renewal form right here (?renew=1).

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className="mt-1 font-medium text-heading">{children}</div>
    </div>
  );
}

export function LicenseView({
  license,
  canWrite,
  canReveal,
  renewing,
  documents,
}: {
  license: LicenseDetail;
  canWrite: boolean;
  canReveal: boolean;
  renewing: boolean;
  documents: ReactNode;
}) {
  const live = license.status === "active" || license.status === "awaiting_renewal";
  const base = `/licenses/${license.kind}/${license.id}`;
  // The plate is isolated left-to-right, or "9-1234-95" reads backwards inside Arabic text.
  const title = license.vehicle ? (
    <>
      رخصة مركبة{" "}
      <bdi dir="ltr" className="num">
        {license.vehicle.plate}
      </bdi>
    </>
  ) : (
    (license.type?.name ?? "رخصة")
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label="مسار الصفحة" className="text-[13.5px] text-muted">
            <Link href={license.kind === "vehicle" ? "/licenses" : "/licenses?kind=personal"} className="hover:underline">
              الرخص
            </Link>{" "}
            /{" "}
            {license.vehicle ? (
              <bdi dir="ltr" className="num">
                {license.vehicle.plate}
              </bdi>
            ) : (
              license.customer.name
            )}
          </nav>
          <h1 className="mt-2 flex flex-wrap items-center gap-3 text-xl font-semibold text-heading">
            <span>{title}</span>
            {stateTag(license.state, license.daysLeft)}
          </h1>
        </div>
        {canWrite && live && !renewing && (
          <div className="flex flex-wrap items-center gap-2.5">
            <CancelLicense kind={license.kind} licenseId={license.id} />
            <Link href={`${base}?renew=1`} className={buttonClass("primary")}>
              <RefreshCw className="size-4" aria-hidden="true" />
              تجديد
            </Link>
          </div>
        )}
      </div>

      {license.status === "cancelled" && <Note tone="danger">الرخصة ملغاة. السبب: {license.cancelReason}</Note>}
      {license.status === "renewed" && <Note tone="info">هاي الرخصة انجددت. الجديدة أول وحدة بتاريخ التجديدات تحت.</Note>}

      {renewing && canWrite && live && (
        <section aria-label="تجديد الرخصة" className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-heading">تجديد الرخصة</h2>
          <LicenseForm renewFrom={license} />
        </section>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
          <Card>
            <h2 className="mb-[18px] text-lg font-semibold text-heading">بيانات الرخصة</h2>
            <div className="grid gap-x-6 gap-y-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(180px, 100%), 1fr))" }}>
              <Field label="العميل">
                <Link href={`/customers/${license.customer.id}`} className="hover:underline">
                  {license.customer.name}
                </Link>
              </Field>
              {license.vehicle && (
                <Field label="المركبة">
                  {[license.vehicle.make, license.vehicle.model, license.vehicle.year, license.vehicle.plate].filter(Boolean).join(" · ")}
                </Field>
              )}
              {license.type && <Field label="نوع الرخصة">{license.type.name}</Field>}
              {license.category && <Field label="الفئة">{license.category}</Field>}
              <Field label="رقم الرخصة">
                {license.last4 ? (
                  <IdentityField
                    last4={license.last4}
                    canReveal={canReveal}
                    label="رقم الرخصة"
                    reveal={revealLicenseNumber.bind(null, license.kind, license.id)}
                  />
                ) : (
                  "—"
                )}
              </Field>
              <Field label="تاريخ الإصدار">{license.issuedOn ? <DateText value={license.issuedOn} /> : "—"}</Field>
              <Field label="الانتهاء">
                <DateText value={license.expiresOn} />
              </Field>
              {license.vehicle && (
                <Field label="مربوطة ببوليصة">
                  {license.policy ? (
                    <Link href={`/policies/${license.policy.id}`} className="num hover:underline">
                      {license.policy.number}
                    </Link>
                  ) : (
                    "لا"
                  )}
                </Field>
              )}
              <Field label="سجّلها">
                {license.createdBy ?? "—"} · <DateText value={license.createdAt} />
              </Field>
              {license.responsible && <Field label="المسؤول">{license.responsible}</Field>}
            </div>
            {license.notes && <p className="mt-5 border-t border-line-2 pt-4 whitespace-pre-line text-heading-2">{license.notes}</p>}
          </Card>

          <Card>
            <h2 className="mb-3.5 text-lg font-semibold text-heading">تاريخ التجديدات</h2>
            {license.chain.length <= 1 ? (
              <p className="text-muted">هاي أول رخصة بالسلسلة. لما تتجدد، الجديدة بتطلع هون.</p>
            ) : (
              <Timeline
                label="تاريخ التجديدات"
                items={license.chain.map((c) => {
                  const label = (
                    <>
                      لـ <DateText value={c.expiresOn} />
                    </>
                  );
                  return {
                    id: c.id,
                    tone: c.isThis ? "current" : "default",
                    title: c.isThis ? (
                      label
                    ) : (
                      <Link href={`/licenses/${license.kind}/${c.id}`} className="hover:underline">
                        {label}
                      </Link>
                    ),
                    meta: c.isThis ? "هاي الرخصة" : POLICY_STATE[c.status].label,
                  };
                })}
              />
            )}
          </Card>
        </div>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
          <Card>
            <h2 className="mb-3.5 text-lg font-semibold text-heading">التنبيهات</h2>
            <p className="text-muted">
              تنبيهات واتساب قبل الانتهاء بتطلع هون لما يجهز محرّك التنبيهات (6.1). النظام بيذكّر بس، والتجديد الرسمي عند الجهات المختصة.
            </p>
          </Card>
          {documents}
        </aside>
      </div>
    </div>
  );
}

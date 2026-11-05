import type { ReactNode } from "react";
import Link from "next/link";
import { Building2, Car, FileText, Pencil, Receipt } from "lucide-react";
import { Card, KpiCard, KpiGrid } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { MoneyText } from "@/components/MoneyText";
import { StatusTag } from "@/components/StatusTag";
import { ArchiveCustomer } from "@/components/staff/customers/ArchiveCustomer";
import { IdentityField } from "@/components/staff/customers/IdentityField";
import type { CustomerFile, Money, StaffViewer, StatementTotals } from "@/lib/queries/types";

// The customer file (4.3), on the approved design: the ink header, the balance, their documents,
// and their contact details. Policies and licenses (4.6, 4.9), follow-ups (6.x), WhatsApp buttons
// (6.3) and the portal link (9.1) join it with their tasks.

const PROPERTY_KIND: Record<string, string> = {
  house: "منزل",
  apartment: "شقة",
  shop: "محل",
  building: "مبنى",
  land: "أرض",
  warehouse: "مخزن",
  other: "عقار",
};

const ID_TYPE: Record<string, string> = {
  national_id: "رقم الهوية",
  passport: "جواز السفر",
  company: "رقم الشركة",
  other: "رقم الإثبات",
};

// Text checks only: amounts are never turned into JS numbers (D-15).
const isZero = (m: Money) => /^-?0+(\.0+)?$/.test(m.amount);

const heroButton =
  "inline-flex min-h-control items-center gap-2 rounded-control border border-ink-border px-4 font-medium text-on-ink hover:bg-ink-3";

export function CustomerFileView({
  customer,
  totals,
  viewer,
}: {
  customer: CustomerFile;
  totals: StatementTotals[] | null; // null: no finance permission, so no balance at all
  viewer: StaffViewer;
}) {
  const canEdit = viewer.role !== "followup";
  const canPay = viewer.permissions.includes("finance");
  const canReveal = viewer.permissions.includes("sensitive");

  return (
    <>
      {/* Header */}
      <section className="rounded-[20px] bg-ink px-5 pt-6 pb-6 text-on-ink sm:px-7">
        <nav aria-label="مسار الصفحة" className="text-[13.5px] text-on-ink-faint">
          <Link href="/customers" className="text-nav-text hover:underline">
            العملاء
          </Link>{" "}
          / {customer.name}
        </nav>
        <div className="mt-4 flex flex-wrap items-center gap-5">
          <span className="flex size-[72px] shrink-0 items-center justify-center rounded-[20px] bg-ink-3 text-[28px] font-semibold text-gold" aria-hidden="true">
            {customer.name.charAt(0)}
          </span>
          <div className="min-w-0 flex-[1_1_260px]">
            <h1 className="text-xl font-semibold text-on-ink">{customer.name}</h1>
            <p className="mt-1.5 text-on-ink-muted">
              رقم العميل <span className="num">{customer.number}</span> · عميل من <DateText value={customer.createdAt} />
              {customer.referral && <> · أحاله: {customer.referral}</>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {canEdit && (
              <Link href={`/customers/${customer.id}/edit`} className={heroButton}>
                <Pencil className="size-4" aria-hidden="true" />
                تعديل
              </Link>
            )}
            {canPay && (
              <Link
                href={`/finance/pay?customer=${customer.id}`}
                className="inline-flex min-h-control items-center gap-2 rounded-control bg-gold px-4 font-medium text-ink hover:bg-gold/90"
              >
                <Receipt className="size-4" aria-hidden="true" />
                تسجيل دفعة
              </Link>
            )}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
          {/* Balance (A's statement totals, 5.8) */}
          {totals && (
            <section aria-labelledby="balance-title" className="flex flex-col gap-3">
              <h2 id="balance-title" className="sr-only">
                الرصيد
              </h2>
              {totals.length === 0 ? (
                <Card>
                  <p className="text-muted">ما عليه ذمم ولا دفعات لسا.</p>
                </Card>
              ) : (
                totals.map((t) => (
                  <KpiGrid key={t.currency}>
                    <KpiCard label="إجمالي المستحق" value={<MoneyText value={t.due} className="font-[inherit]" />} />
                    <KpiCard
                      label="المدفوع"
                      value={<MoneyText value={t.paid} tone="ok" className="font-[inherit]" />}
                      sub={t.payments ? <><span className="num">{t.payments}</span> دفعات</> : undefined}
                    />
                    <KpiCard
                      label="المتبقي"
                      value={<MoneyText value={t.remaining} tone={isZero(t.remaining) ? "ok" : "danger"} className="font-[inherit]" />}
                      sub={isZero(t.remaining) ? "مسدّد كل إشي" : undefined}
                      subTone="ok"
                    />
                  </KpiGrid>
                ))
              )}
              <Link href={`/finance/statement/${customer.id}`} className="self-start font-medium text-ink-2 hover:underline">
                كشف الحساب الكامل: كل الحركات من البداية ←
              </Link>
            </section>
          )}

          {/* Their documents */}
          <section aria-labelledby="docs-title" className="flex flex-col gap-4">
            <h2 id="docs-title" className="text-lg font-semibold text-ink">
              الوثائق والممتلكات
            </h2>
            <Card padded={false}>
              <EmptyState
                icon={FileText}
                title="البوالص والرخص بتطلع هون"
                text="لما يجهز قسم البوالص والرخص، كل وثيقة إلها كرت هون، والمنتهي أول."
              />
            </Card>
            {customer.vehicles.map((v) => (
              <AssetCard
                key={v.id}
                icon={<Car className="size-6" strokeWidth={1.7} aria-hidden="true" />}
                title={[v.make, v.model].filter(Boolean).join(" ") || "مركبة"}
                sub={
                  <>
                    لوحة <span className="num">{v.plate}</span>
                    {v.year && (
                      <>
                        {" "}
                        · موديل <span className="num">{v.year}</span>
                      </>
                    )}
                  </>
                }
              />
            ))}
            {customer.properties.map((p) => (
              <AssetCard
                key={p.id}
                icon={<Building2 className="size-6" strokeWidth={1.7} aria-hidden="true" />}
                title={PROPERTY_KIND[p.kind] ?? "عقار"}
                sub={[p.address, p.area, p.description].filter(Boolean).join(" · ")}
              />
            ))}
          </section>
        </div>

        {/* Contact */}
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
          <Card className="flex flex-col gap-3.5">
            <h2 className="text-lg font-semibold text-ink">بيانات التواصل</h2>
            {customer.phones.map((p, i) => (
              <Item key={p.number} label={i === 0 ? "الهاتف" : p.label ? `هاتف إضافي (${p.label})` : "هاتف إضافي"}>
                <a href={`tel:${p.number}`} className="num hover:underline">
                  {p.number}
                </a>
              </Item>
            ))}
            {customer.email && (
              <Item label="الإيميل">
                <span dir="ltr">{customer.email}</span>
              </Item>
            )}
            <Item label="المنطقة">{customer.area ?? "—"}</Item>
            {customer.address && <Item label="العنوان">{customer.address}</Item>}
            <Item label="تذكير على واتساب">
              {customer.whatsappConsent ? (
                <StatusTag tone="ok">
                  موافق{customer.consentAt && <> من <DateText value={customer.consentAt} /></>}
                </StatusTag>
              ) : (
                <StatusTag tone="neutral">بدون موافقة</StatusTag>
              )}
            </Item>
            {customer.identity && (
              <Item label={ID_TYPE[customer.identity.type] ?? "رقم الإثبات"}>
                <IdentityField customerId={customer.id} last4={customer.identity.last4} canReveal={canReveal} />
              </Item>
            )}
            {customer.notes && (
              <Item label="ملاحظات">
                <p className="whitespace-pre-line">{customer.notes}</p>
              </Item>
            )}
          </Card>

          {canEdit && (
            <div className="flex flex-col gap-2">
              <ArchiveCustomer customerId={customer.id} />
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function AssetCard({ icon, title, sub }: { icon: ReactNode; title: string; sub: ReactNode }) {
  return (
    <Card className="flex flex-wrap items-center gap-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-note-info-bg text-ink-2">{icon}</span>
      <div className="min-w-0 flex-[1_1_220px]">
        <div className="text-md font-medium">{title}</div>
        {sub && <div className="mt-1 text-muted">{sub}</div>}
      </div>
    </Card>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className="mt-0.5 text-[14.5px] font-medium">{children}</div>
    </div>
  );
}

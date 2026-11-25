import type { ReactNode } from "react";
import Link from "next/link";
import { MessageCircle, Pencil, Phone, Plus, Receipt } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card, KpiCard, KpiGrid } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { MoneyText } from "@/components/MoneyText";
import { StatusTag } from "@/components/StatusTag";
import { ArchiveCustomer } from "@/components/staff/customers/ArchiveCustomer";
import { AssetsSection } from "@/components/staff/customers/AssetsSection";
import { CustomerDocs } from "@/components/staff/customers/CustomerDocs";
import { CustomerTimeline } from "@/components/staff/customers/CustomerTimeline";
import { IdentityField } from "@/components/staff/customers/IdentityField";
import { PortalLinkCard } from "@/components/staff/customers/PortalLinkCard";
import type { CustomerFile, Money, PortalLinkState, StaffViewer, StatementTotals } from "@/lib/queries/types";

// The customer file (4.3), on the approved design: the ink header with the WhatsApp call and
// message buttons, the balance, their documents (a card each, expired first), their contact
// details, the timeline («سجل المتابعة»), and the portal link (9.1).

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
// The design's round WhatsApp buttons on the ink header.
const heroIcon = "flex size-11 items-center justify-center rounded-control border border-ink-border text-ok hover:bg-ink-3";

export function CustomerFileView({
  customer,
  totals,
  portalLink,
  viewer,
}: {
  customer: CustomerFile;
  totals: StatementTotals[] | null; // null: no finance permission, so no balance at all
  portalLink: PortalLinkState | null;
  viewer: StaffViewer;
}) {
  const canEdit = viewer.role !== "followup";
  const canPay = viewer.permissions.includes("finance");
  const canAddPolicy = canEdit && viewer.permissions.includes("policies");
  const canReveal = viewer.permissions.includes("sensitive");
  // wa.me opens the WhatsApp chat: a message from there, or the call icon in it (D-22).
  const wa = customer.whatsappPhone ? `https://wa.me/${customer.whatsappPhone.replace(/\D/g, "")}` : null;

  return (
    <>
      {/* Header */}
      <section className="rounded-[20px] border border-line bg-ink px-5 pt-6 pb-6 text-on-ink sm:px-7">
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
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" aria-label="مكالمة واتساب" title="مكالمة واتساب" className={heroIcon}>
                <Phone className="size-5" aria-hidden="true" />
              </a>
            )}
            {wa && customer.whatsappConsent && (
              <a href={wa} target="_blank" rel="noopener noreferrer" aria-label="رسالة واتساب" title="رسالة واتساب" className={heroIcon}>
                <MessageCircle className="size-5" aria-hidden="true" />
              </a>
            )}
            {canEdit && (
              <Link href={`/customers/${customer.id}/edit`} className={heroButton}>
                <Pencil className="size-4" aria-hidden="true" />
                تعديل
              </Link>
            )}
            {canPay && (
              <Link href={`/finance/pay?customer=${customer.id}`} className={heroButton}>
                <Receipt className="size-4" aria-hidden="true" />
                تسجيل دفعة
              </Link>
            )}
            {canPay && (
              <Link href={`/finance/debt?customer=${customer.id}`} className={heroButton}>
                <Plus className="size-4" aria-hidden="true" />
                إضافة دين
              </Link>
            )}
            {canAddPolicy && (
              <Link
                href={`/policies/new?customer=${customer.id}`}
                className="inline-flex min-h-control items-center gap-2 rounded-control bg-brand px-4 font-medium text-on-brand hover:bg-brand-hover"
              >
                <Plus className="size-4" aria-hidden="true" />
                بوليصة جديدة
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
              <Link href={`/finance/statement/${customer.id}`} className="self-start font-medium text-heading-2 hover:underline">
                كشف الحساب الكامل: كل الحركات من البداية ←
              </Link>
            </section>
          )}

          {/* Their documents */}
          <section aria-labelledby="docs-title" className="flex flex-col gap-4">
            <h2 id="docs-title" className="text-lg font-semibold text-heading">
              الوثائق والممتلكات
            </h2>
            <CustomerDocs customerId={customer.id} documents={customer.documents} canAddPolicy={canAddPolicy} />
            <AssetsSection
              customerId={customer.id}
              vehicles={customer.vehicles}
              properties={customer.properties}
              canEdit={canEdit}
            />
          </section>
        </div>

        {/* Contact */}
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
          <Card className="flex flex-col gap-3.5">
            <h2 className="text-lg font-semibold text-heading">بيانات التواصل</h2>
            {customer.phones.map((p, i) => (
              <Item key={p.number} label={i === 0 ? "الهاتف" : p.label ? `هاتف إضافي (${p.label})` : "هاتف إضافي"}>
                <a href={`tel:${p.number}`} className="num hover:underline">
                  {p.number}
                </a>
              </Item>
            ))}
            {customer.phones.length === 0 && (
              // Most customers from the old ledger came without a phone (8.1): no WhatsApp reminder reaches them.
              <Item label="الهاتف">
                <StatusTag tone="warn">ما في رقم موبايل</StatusTag>
                {canEdit && <p className="mt-1 text-sm text-muted">ضيفي رقمه من «تعديل» عشان توصله تنبيهات واتساب.</p>}
              </Item>
            )}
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
                <p className="whitespace-pre-line break-words">{customer.notes}</p>
              </Item>
            )}
          </Card>

          <Card className="flex flex-col gap-3.5">
            <h2 className="text-lg font-semibold text-heading">سجل المتابعة</h2>
            <CustomerTimeline items={customer.timeline} />
          </Card>

          <PortalLinkCard customerId={customer.id} link={portalLink} canRevoke={viewer.role === "owner"} />

          {canEdit && (
            <div className="flex flex-col gap-2">
              {viewer.role === "owner" && (
                <Link href={`/customers/${customer.id}/merge`} className={buttonClass("secondary")}>
                  دمج مع عميل مكرر
                </Link>
              )}
              <ArchiveCustomer customerId={customer.id} />
            </div>
          )}
        </aside>
      </div>
    </>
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

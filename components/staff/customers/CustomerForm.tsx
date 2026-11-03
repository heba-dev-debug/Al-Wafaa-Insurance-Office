"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { Button, buttonClass } from "@/components/Button";
import { CheckboxField, SelectField, TextArea, TextField } from "@/components/Field";
import { FormActions, FormGrid } from "@/components/FormSection";
import { Note } from "@/components/Note";
import { PhoneInput } from "@/components/PhoneInput";
import { SimilarCustomers } from "@/components/staff/customers/SimilarCustomers";
import { checkSimilarCustomers, createCustomer, updateCustomer } from "@/lib/actions/customers";
import type { CustomerForEdit, CustomerInput, ReferralSource, SimilarCustomer } from "@/lib/queries/types";

// Add or edit a customer (4.2). onSubmit + useState, errors under each box after leaving it,
// "جاري الحفظ…" so it's never saved twice (BUILD.md: النماذج).

type Phone = { key: number; phone: string; label: string };
let nextKey = 1;
const newPhone = (phone = "", label = ""): Phone => ({ key: nextKey++, phone, label });
const MAX_PHONES = 5;
const ID_TYPES = [
  { value: "national_id", label: "هوية" },
  { value: "passport", label: "جواز سفر" },
  { value: "company", label: "رقم شركة" },
  { value: "other", label: "غيره" },
];

export function CustomerForm({ customer, sources }: { customer?: CustomerForEdit; sources: ReferralSource[] }) {
  const router = useRouter();
  const editing = Boolean(customer);

  const [fullName, setFullName] = useState(customer?.fullName ?? "");
  const [phones, setPhones] = useState<Phone[]>(
    customer?.phones.length ? customer.phones.map((p) => newPhone(p.phone, p.label ?? "")) : [newPhone()],
  );
  const [email, setEmail] = useState(customer?.email ?? "");
  const [area, setArea] = useState(customer?.area ?? "");
  const [address, setAddress] = useState(customer?.address ?? "");
  const [referral, setReferral] = useState(customer?.referralSourceId ?? "");
  const [notes, setNotes] = useState(customer?.notes ?? "");
  const [consent, setConsent] = useState(customer?.whatsappConsent ?? false);
  const [idType, setIdType] = useState(customer?.identityType ?? "national_id");
  const [idNumber, setIdNumber] = useState("");

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [similar, setSimilar] = useState<SimilarCustomer[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [mustDecide, setMustDecide] = useState(false);

  const localErrors: Record<string, string | undefined> = {
    full_name: fullName.trim().length < 2 ? "الاسم لازم ينكتب." : undefined,
    "phones.0": phones[0]?.phone ? undefined : "رقم الموبايل لازم ينكتب، عليه بتوصل تنبيهات واتساب.",
  };
  const errorFor = (key: string) => serverErrors[key] ?? (touched[key] ? localErrors[key] : undefined);
  const touch = (key: string) => () => setTouched((t) => ({ ...t, [key]: true }));
  const clearServer = (key: string) => setServerErrors((e) => ({ ...e, [key]: "" }));

  // "في عميل مشابه" while typing: 400ms after the last key (PLAN-B 4.2).
  const lastCheck = useRef("");
  useEffect(() => {
    const phoneList = phones.map((p) => p.phone).filter((p) => p.replace(/\D/g, "").length >= 9);
    const key = JSON.stringify([fullName.trim(), phoneList, idNumber.trim()]);
    if (key === lastCheck.current) return;
    if (fullName.trim().length < 5 && phoneList.length === 0 && idNumber.trim().length < 4) return;
    const timer = setTimeout(async () => {
      lastCheck.current = key;
      const found = await checkSimilarCustomers({ name: fullName, phones: phoneList, nationalId: idNumber, excludeId: customer?.id });
      setSimilar(found);
    }, 400);
    return () => clearTimeout(timer);
  }, [fullName, phones, idNumber, customer?.id]);

  const shownSimilar = similar.filter((s) => !dismissed.includes(s.id));

  function input(): CustomerInput {
    return {
      fullName,
      phones: phones.map((p) => ({ phone: p.phone, label: p.label || null })),
      email: email || null,
      area: area || null,
      address: address || null,
      referralSourceId: referral || null,
      notes: notes || null,
      whatsappConsent: consent,
      identity: idNumber.trim() ? { type: idType as NonNullable<CustomerInput["identity"]>["type"], number: idNumber } : null,
    };
  }

  async function submit(confirmNew: boolean) {
    setPending(true);
    setFormError(null);
    setServerErrors({});
    const result = customer ? await updateCustomer(customer.id, input(), { confirmNew }) : await createCustomer(input(), { confirmNew });
    if (result.ok) {
      // Until the customer file (4.3) exists, land on the list showing the saved customer.
      router.push(`/customers?q=${encodeURIComponent(result.data.number)}`);
      router.refresh();
      return;
    }
    setPending(false);
    const { code, field, message, similar: found } = result.error;
    if (code === "duplicate_customer") {
      setSimilar(found ?? []);
      setDismissed([]);
      setMustDecide(true);
      return;
    }
    if (field) setServerErrors({ [field]: message });
    else setFormError(message);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched({ full_name: true, "phones.0": true });
    if (localErrors.full_name || localErrors["phones.0"]) return;
    // Similar ones the person already said "مش نفس الشخص" to don't stop the save again.
    submit(similar.length > 0 && shownSimilar.length === 0);
  }

  const setPhone = (i: number, patch: Partial<Phone>) => {
    setPhones((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));
    clearServer(`phones.${i}`);
  };

  return (
    <div className="flex flex-wrap items-start gap-6">
      <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-[999_1_560px] flex-col gap-[22px] rounded-card border border-line bg-card px-[22px] py-5">
        {formError && (
          <Note tone="danger" role="alert">
            {formError}
          </Note>
        )}

        <FormGrid>
          <TextField
            label="الاسم الكامل"
            required
            autoComplete="off"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              clearServer("full_name");
            }}
            onBlur={touch("full_name")}
            error={errorFor("full_name")}
          />
          <PhoneInput
            label="رقم الموبايل"
            required
            value={phones[0].phone}
            onChange={(phone) => setPhone(0, { phone })}
            onBlur={touch("phones.0")}
            error={errorFor("phones.0")}
            hint="عليه بتوصل تنبيهات الواتساب"
          />

          {phones.slice(1).map((p, k) => {
            const i = k + 1;
            return (
              <div key={p.key} className="col-span-full grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] items-start gap-x-5 gap-y-2">
                <PhoneInput
                  label={`هاتف إضافي ${i}`}
                  value={p.phone}
                  onChange={(phone) => setPhone(i, { phone })}
                  error={errorFor(`phones.${i}`)}
                />
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <TextField label="لمين؟" placeholder="البيت، الشغل، الابن…" value={p.label} onChange={(e) => setPhone(i, { label: e.target.value })} />
                  </div>
                  <button
                    type="button"
                    onClick={() => setPhones((list) => list.filter((_, j) => j !== i))}
                    aria-label={`إزالة الهاتف الإضافي ${i}`}
                    className={`${buttonClass("secondary")} px-3`}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
          {phones.length < MAX_PHONES && (
            <div className="col-span-full">
              <Button size="sm" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setPhones((l) => [...l, newPhone()])}>
                هاتف إضافي
              </Button>
            </div>
          )}

          <TextField label="المنطقة" placeholder="رام الله، البالوع" value={area} onChange={(e) => setArea(e.target.value)} />
          <TextField label="العنوان" placeholder="اختياري" value={address} onChange={(e) => setAddress(e.target.value)} />
          <TextField
            label="الإيميل"
            type="email"
            dir="ltr"
            placeholder="اختياري"
            className="text-end"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearServer("email");
            }}
            error={errorFor("email")}
          />
          <SelectField
            label="مين أحاله؟"
            placeholder="—"
            value={referral}
            onChange={(e) => setReferral(e.target.value)}
            options={sources.map((s) => ({ value: s.id, label: s.name }))}
          />
          <SelectField label="نوع الإثبات" value={idType} onChange={(e) => setIdType(e.target.value)} options={ID_TYPES} />
          <TextField
            label="رقم الهوية"
            inputMode="numeric"
            autoComplete="off"
            dir="ltr"
            className="text-end"
            placeholder={customer?.identityLast4 ? "فاضي = بيضل المحفوظ" : "اختياري"}
            value={idNumber}
            onChange={(e) => {
              setIdNumber(e.target.value);
              clearServer("identity");
            }}
            error={errorFor("identity")}
            hint={
              customer?.identityLast4 ? (
                <>
                  محفوظ: <span className="num">•••• {customer.identityLast4}</span>. بينحفظ مشفّر، وبيظهر بس للمخوّلين
                </>
              ) : (
                "بينحفظ مشفّر، وبيظهر بس للمخوّلين"
              )
            }
          />
          <TextArea full label="ملاحظات" placeholder="أي إشي مهم عن العميل" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <CheckboxField full label="العميل موافق يوصله تذكير على واتساب" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        </FormGrid>

        <FormActions>
          <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
            {editing ? "حفظ التعديل" : "حفظ العميل"}
          </Button>
          <Link href={customer ? `/customers/${customer.id}` : "/customers"} className={buttonClass("secondary")}>
            إلغاء
          </Link>
        </FormActions>
      </form>

      {/* Above the form when the screen is too narrow for both side by side, so it is never missed. */}
      <aside className="order-first flex min-w-0 flex-[1_1_300px] flex-col gap-4 xl:order-none">
        <SimilarCustomers
          similar={shownSimilar}
          mustDecide={mustDecide}
          onNotSame={() => {
            setDismissed(similar.map((s) => s.id));
            if (mustDecide) {
              setMustDecide(false);
              submit(true);
            }
          }}
        />
      </aside>
    </div>
  );
}

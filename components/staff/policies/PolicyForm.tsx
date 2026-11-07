"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonClass } from "@/components/Button";
import { DateField, SelectField, TextArea, TextField } from "@/components/Field";
import { FormActions, FormGrid, FormSection } from "@/components/FormSection";
import { MoneyField } from "@/components/MoneyField";
import { Note } from "@/components/Note";
import { RadioChips } from "@/components/RadioChips";
import { PROPERTY_KINDS } from "@/components/staff/customers/AssetsSection";
import { createPolicy, renewPolicy } from "@/lib/actions/policies";
import type { Money, PolicyDetail, PolicyFormData, PolicyInput } from "@/lib/queries/types";

// A new policy (4.7). The fields follow the insurance type: a vehicle (choose one or add one), a
// property, or nothing. Saving makes the receivable for the premium by itself (create_policy).

const CURRENCIES: { value: Money["currency"]; label: string }[] = [
  { value: "ILS", label: "شيكل" },
  { value: "JOD", label: "دينار" },
  { value: "USD", label: "دولار" },
];
const NEW = "new";

// "2026-11-06" → "2027-11-06": a year later, the usual length (29 Feb → 28 Feb).
function nextYear(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return "";
  const day = m[2] === "02" && m[3] === "29" ? "28" : m[3];
  return `${Number(m[1]) + 1}-${m[2]}-${day}`;
}

/**
 * `renewFrom`: the renewal form (4.8). Filled from the old policy (type, company, the vehicle or
 * property, the amounts); the number and the new dates are left empty (PLAN-B 4.8).
 */
export function PolicyForm({ data, renewFrom }: { data: PolicyFormData; renewFrom?: PolicyDetail }) {
  const router = useRouter();
  const { customer, types, companies, ledgers, canAddAssets } = data;
  const old = renewFrom;
  // Only offer the old type or company if they're still in use (not stopped in settings).
  const oldType = old && types.some((t) => t.id === old.type.id) ? old.type.id : "";
  const oldCompany = old && companies.some((c) => c.id === old.company.id) ? old.company.id : "";

  const [typeId, setTypeId] = useState(oldType);
  const [companyId, setCompanyId] = useState(oldCompany);
  const [number, setNumber] = useState("");
  const [issuedOn, setIssuedOn] = useState("");
  // A renewal usually starts the day the old one ends; the date is still left for the person to set.
  const [startsOn, setStartsOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [premium, setPremium] = useState(old?.premium.amount ?? "");
  const [sumInsured, setSumInsured] = useState(old?.sumInsured?.amount ?? "");
  const [currency, setCurrency] = useState<Money["currency"]>(old?.premium.currency ?? "ILS");
  const [notes, setNotes] = useState("");

  const [vehicleId, setVehicleId] = useState(
    old?.vehicle && customer.vehicles.some((v) => v.id === old.vehicle!.id)
      ? old.vehicle.id
      : customer.vehicles.length
        ? customer.vehicles[0].id
        : canAddAssets
          ? NEW
          : "",
  );
  const [plate, setPlate] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [propertyId, setPropertyId] = useState(
    old?.property && customer.properties.some((x) => x.id === old.property!.id)
      ? old.property.id
      : customer.properties.length
        ? customer.properties[0].id
        : canAddAssets
          ? NEW
          : "",
  );
  const [propertyKind, setPropertyKind] = useState("house");
  const [propertyAddress, setPropertyAddress] = useState("");
  const [propertyArea, setPropertyArea] = useState("");

  const [ledgerId, setLedgerId] = useState(ledgers[0]?.id ?? "");
  const [page, setPage] = useState("");
  const [line, setLine] = useState("");
  const [receiptNo, setReceiptNo] = useState("");

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const subject = types.find((t) => t.id === typeId)?.subject ?? null;
  const hasPaperRef = Boolean(ledgerId && (page || receiptNo));

  const localErrors: Record<string, string | undefined> = {
    type_id: typeId ? undefined : "اختاري نوع التأمين.",
    company_id: companyId ? undefined : "اختاري شركة التأمين.",
    number: number.trim() ? undefined : "رقم البوليصة لازم ينكتب.",
    starts_on: startsOn ? undefined : "تاريخ البداية لازم ينكتب.",
    expires_on: !expiresOn ? "تاريخ الانتهاء لازم ينكتب." : startsOn && expiresOn <= startsOn ? "تاريخ الانتهاء لازم يكون بعد البداية." : undefined,
    premium: premium ? undefined : "القسط لازم ينكتب.",
    vehicle: subject === "vehicle" && !vehicleId ? "اختاري المركبة." : undefined,
    "vehicle.plate": subject === "vehicle" && vehicleId === NEW && !/[0-9٠-٩]/.test(plate) ? "رقم اللوحة لازم ينكتب، وفيه أرقام." : undefined,
    property: subject === "property" && !propertyId ? "اختاري العقار." : undefined,
    "property.address":
      subject === "property" && propertyId === NEW && !propertyAddress.trim() && !propertyArea.trim() ? "العنوان أو المنطقة لازم ينكتب." : undefined,
    "paper_ref.page": hasPaperRef && !/^\d{1,5}$/.test(page) ? "رقم الصفحة لازم ينكتب مع المرجع الورقي." : undefined,
  };
  const errorFor = (key: string) => serverErrors[key] || (touched[key] ? localErrors[key] : undefined);
  const touch = (key: string) => () => setTouched((t) => ({ ...t, [key]: true }));
  const edit = (key: string, set: (v: string) => void) => (v: string) => {
    set(v);
    setServerErrors((e) => ({ ...e, [key]: "" }));
  };

  function input(): PolicyInput {
    return {
      customerId: customer.id,
      typeId,
      companyId,
      number,
      issuedOn: issuedOn || null,
      startsOn,
      expiresOn,
      premium,
      sumInsured: sumInsured || null,
      currency,
      notes: notes || null,
      vehicleId: subject === "vehicle" && vehicleId !== NEW ? vehicleId : null,
      newVehicle: subject === "vehicle" && vehicleId === NEW ? { plate, make, model, year } : null,
      propertyId: subject === "property" && propertyId !== NEW ? propertyId : null,
      newProperty: subject === "property" && propertyId === NEW ? { kind: propertyKind, address: propertyAddress, area: propertyArea } : null,
      paperRef: hasPaperRef ? { ledgerId, page, line: line || null, receiptNo: receiptNo || null } : null,
    };
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(Object.fromEntries(Object.keys(localErrors).map((k) => [k, true])));
    if (Object.values(localErrors).some(Boolean)) {
      setFormError("في خانات ناقصة، مأشّر عليها تحت.");
      return;
    }
    setPending(true);
    setFormError(null);
    setServerErrors({});
    const result = old ? await renewPolicy(old.id, input()) : await createPolicy(input());
    if (result.ok) {
      router.push(`/policies/${result.data.id}`);
      router.refresh();
      return;
    }
    setPending(false);
    const { field, message } = result.error;
    if (field) setServerErrors({ [field]: message });
    else setFormError(message);
  }

  const vehicleOptions = [
    ...customer.vehicles.map((v) => ({ value: v.id, label: [v.plate, v.make, v.model, v.year].filter(Boolean).join(" · ") })),
    ...(canAddAssets ? [{ value: NEW, label: "+ مركبة جديدة" }] : []),
  ];
  const propertyOptions = [
    ...customer.properties.map((p) => ({
      value: p.id,
      label: [PROPERTY_KINDS.find((k) => k.value === p.kind)?.label, p.address, p.area].filter(Boolean).join(" · "),
    })),
    ...(canAddAssets ? [{ value: NEW, label: "+ عقار جديد" }] : []),
  ];

  return (
    <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-[22px] rounded-card border border-line bg-card px-[22px] py-5">
      {formError && (
        <Note tone="danger" role="alert">
          {formError}
        </Note>
      )}

      <FormGrid>
        <SelectField
          label="نوع التأمين"
          required
          value={typeId}
          onChange={(e) => edit("type_id", setTypeId)(e.target.value)}
          onBlur={touch("type_id")}
          placeholder="اختاري…"
          options={types.map((t) => ({ value: t.id, label: t.name }))}
          error={errorFor("type_id")}
          hint={types.length === 0 ? "ما في أنواع لسا: بتنضاف من الإعدادات (4.10)." : undefined}
        />
        <SelectField
          label="شركة التأمين"
          required
          value={companyId}
          onChange={(e) => edit("company_id", setCompanyId)(e.target.value)}
          onBlur={touch("company_id")}
          placeholder="اختاري…"
          options={companies.map((c) => ({ value: c.id, label: c.name }))}
          error={errorFor("company_id")}
        />
        <TextField
          label="رقم البوليصة"
          required
          dir="ltr"
          value={number}
          onChange={(e) => edit("number", setNumber)(e.target.value)}
          onBlur={touch("number")}
          maxLength={60}
          placeholder="TK-2026-90411"
          error={errorFor("number")}
        />
      </FormGrid>

      {subject === "vehicle" && (
        <FormSection title="المركبة">
          <FormGrid>
            <SelectField
              label="المركبة"
              required
              value={vehicleId}
              onChange={(e) => edit("vehicle", setVehicleId)(e.target.value)}
              placeholder={vehicleOptions.length ? undefined : "ما في مركبات لهاد العميل"}
              options={vehicleOptions}
              error={errorFor("vehicle")}
            />
          </FormGrid>
          {vehicleId === NEW && (
            <div className="mt-[18px]">
              <FormGrid min={160}>
                <TextField
                  label="رقم اللوحة"
                  required
                  dir="ltr"
                  value={plate}
                  onChange={(e) => edit("vehicle.plate", setPlate)(e.target.value)}
                  onBlur={touch("vehicle.plate")}
                  placeholder="7-4521-95"
                  maxLength={20}
                  error={errorFor("vehicle.plate")}
                />
                <TextField label="الشركة" value={make} onChange={(e) => setMake(e.target.value)} placeholder="Kia" maxLength={60} />
                <TextField label="الموديل" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Picanto" maxLength={60} />
                <TextField label="سنة الصنع" value={year} onChange={(e) => setYear(e.target.value)} inputMode="numeric" maxLength={4} placeholder="2019" />
              </FormGrid>
            </div>
          )}
        </FormSection>
      )}

      {subject === "property" && (
        <FormSection title="العقار">
          <FormGrid>
            <SelectField
              label="العقار"
              required
              value={propertyId}
              onChange={(e) => edit("property", setPropertyId)(e.target.value)}
              placeholder={propertyOptions.length ? undefined : "ما في عقارات لهاد العميل"}
              options={propertyOptions}
              error={errorFor("property")}
            />
          </FormGrid>
          {propertyId === NEW && (
            <div className="mt-[18px]">
              <FormGrid min={160}>
                <SelectField label="النوع" value={propertyKind} onChange={(e) => setPropertyKind(e.target.value)} options={PROPERTY_KINDS} />
                <TextField
                  label="العنوان"
                  value={propertyAddress}
                  onChange={(e) => edit("property.address", setPropertyAddress)(e.target.value)}
                  onBlur={touch("property.address")}
                  maxLength={300}
                  error={errorFor("property.address")}
                />
                <TextField label="المنطقة" value={propertyArea} onChange={(e) => setPropertyArea(e.target.value)} placeholder="رام الله، البالوع" maxLength={100} />
              </FormGrid>
            </div>
          )}
        </FormSection>
      )}

      <FormGrid min={180}>
        <DateField
          label="من"
          required
          value={startsOn}
          onChange={(e) => {
            edit("starts_on", setStartsOn)(e.target.value);
            if (!expiresOn) setExpiresOn(nextYear(e.target.value));
          }}
          onBlur={touch("starts_on")}
          error={errorFor("starts_on")}
        />
        <DateField
          label="لـ"
          required
          value={expiresOn}
          onChange={(e) => edit("expires_on", setExpiresOn)(e.target.value)}
          onBlur={touch("expires_on")}
          error={errorFor("expires_on")}
          hint="بتنعبى سنة من البداية، وبتتغيّر"
        />
        <DateField label="تاريخ الإصدار" value={issuedOn} onChange={(e) => edit("issued_on", setIssuedOn)(e.target.value)} error={errorFor("issued_on")} hint="اختياري" />
      </FormGrid>

      <FormGrid min={180}>
        <MoneyField
          label="القسط"
          required
          value={premium}
          onChange={edit("premium", setPremium)}
          onBlur={touch("premium")}
          currency={currency}
          error={errorFor("premium")}
        />
        <MoneyField label="قيمة التأمين" value={sumInsured} onChange={edit("sum_insured", setSumInsured)} currency={currency} error={errorFor("sum_insured")} hint="اختياري" />
        <RadioChips label="العملة" name="currency" value={currency} onChange={(v) => setCurrency(v as Money["currency"])} options={CURRENCIES} />
      </FormGrid>

      {ledgers.length > 0 && (
        <FormSection title="المرجع الورقي" description="وين البوليصة بالدفتر، عشان نلاقيها بالورق. اختياري.">
          <FormGrid min={140}>
            <SelectField
              label="الدفتر"
              value={ledgerId}
              onChange={(e) => edit("paper_ref.ledger_id", setLedgerId)(e.target.value)}
              options={ledgers.map((l) => ({ value: l.id, label: `دفتر ${l.number}${l.label ? ` · ${l.label}` : ""}` }))}
              error={errorFor("paper_ref.ledger_id")}
            />
            <TextField
              label="الصفحة"
              value={page}
              onChange={(e) => edit("paper_ref.page", setPage)(e.target.value.replace(/\D/g, ""))}
              onBlur={touch("paper_ref.page")}
              inputMode="numeric"
              maxLength={5}
              error={errorFor("paper_ref.page")}
            />
            <TextField
              label="السطر"
              value={line}
              onChange={(e) => setLine(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              maxLength={4}
              placeholder="اختياري"
            />
            <TextField
              label="رقم السند"
              value={receiptNo}
              onChange={(e) => edit("paper_ref.receipt_no", setReceiptNo)(e.target.value)}
              inputMode="numeric"
              maxLength={30}
              placeholder="اختياري"
              error={errorFor("paper_ref.receipt_no")}
            />
          </FormGrid>
        </FormSection>
      )}

      <TextArea label="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="اختياري" maxLength={2000} />

      <Note tone="info">الذمة بتنعمل لحالها بقيمة القسط، وبتطلع بحساب العميل.</Note>

      <FormActions>
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
          {old ? "حفظ التجديد" : "حفظ البوليصة"}
        </Button>
        <Link href={old ? `/policies/${old.id}` : `/customers/${customer.id}`} className={buttonClass("secondary")}>
          إلغاء
        </Link>
      </FormActions>
    </form>
  );
}

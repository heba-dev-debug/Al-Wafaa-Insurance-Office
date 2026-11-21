"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonClass } from "@/components/Button";
import { DateField, SelectField, TextArea, TextField } from "@/components/Field";
import { FormActions, FormGrid, FormSection } from "@/components/FormSection";
import { Note } from "@/components/Note";
import { RadioChips } from "@/components/RadioChips";
import { createLicense, renewLicense } from "@/lib/actions/licenses";
import type { LicenseDetail, LicenseFormData, LicenseInput, LicenseKind } from "@/lib/queries/types";

// A new license, or a renewal (4.9), the same way as a policy: a vehicle license (choose the
// vehicle or add one, and optionally its policy) or a personal one (its type and class). The
// number is saved encrypted (D-28). On a renewal the vehicle or type stays the old one's, and an
// empty number keeps the old number.

const NEW = "new";

// "2026-11-06" → "2027-11-06" (29 Feb → 28 Feb).
function nextYear(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return "";
  const day = m[2] === "02" && m[3] === "29" ? "28" : m[3];
  return `${Number(m[1]) + 1}-${m[2]}-${day}`;
}

export function LicenseForm({ data, renewFrom, initialKind }: { data?: LicenseFormData; renewFrom?: LicenseDetail; initialKind?: LicenseKind }) {
  const router = useRouter();
  const old = renewFrom;
  const customerId = old?.customer.id ?? data!.customer.id;
  const vehicles = data?.customer.vehicles ?? [];
  const canAddAssets = data?.canAddAssets ?? false;

  const [kind, setKind] = useState<LicenseKind>(old?.kind ?? initialKind ?? "vehicle");
  const [vehicleId, setVehicleId] = useState(vehicles.length ? vehicles[0].id : canAddAssets ? NEW : "");
  const [plate, setPlate] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [typeId, setTypeId] = useState("");
  const [category, setCategory] = useState(old?.category ?? "");
  const [number, setNumber] = useState("");
  const [issuedOn, setIssuedOn] = useState("");
  // A renewal: a year after the old end, which the person changes if it's different.
  const [expiresOn, setExpiresOn] = useState(old ? nextYear(old.expiresOn) : "");
  const [notes, setNotes] = useState("");

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const isVehicle = kind === "vehicle";
  const policies = (data?.policies ?? []).filter((p) => p.vehicleId === vehicleId);

  const localErrors: Record<string, string | undefined> = {
    vehicle: !old && isVehicle && !vehicleId ? "اختاري المركبة." : undefined,
    "vehicle.plate": !old && isVehicle && vehicleId === NEW && !/[0-9٠-٩]/.test(plate) ? "رقم اللوحة لازم ينكتب، وفيه أرقام." : undefined,
    type_id: !old && !isVehicle && !typeId ? "اختاري نوع الرخصة." : undefined,
    expires_on: !expiresOn
      ? "تاريخ الانتهاء لازم ينكتب."
      : old && expiresOn <= old.expiresOn
        ? "الانتهاء الجديد لازم يكون بعد انتهاء القديمة."
        : issuedOn && issuedOn > expiresOn
          ? "الانتهاء قبل الإصدار؟"
          : undefined,
  };
  const errorFor = (key: string) => serverErrors[key] || (touched[key] ? localErrors[key] : undefined);
  const touch = (key: string) => () => setTouched((t) => ({ ...t, [key]: true }));
  const edit = (key: string, set: (v: string) => void) => (v: string) => {
    set(v);
    setServerErrors((e) => ({ ...e, [key]: "" }));
  };

  function input(): LicenseInput {
    return {
      kind,
      customerId,
      issuedOn: issuedOn || null,
      expiresOn,
      number: number || null,
      notes: notes || null,
      vehicleId: !old && isVehicle && vehicleId !== NEW ? vehicleId : null,
      newVehicle: !old && isVehicle && vehicleId === NEW ? { plate, make, model, year } : null,
      policyId: isVehicle && policyId ? policyId : null,
      typeId: old ? (old.type?.id ?? null) : !isVehicle ? typeId : null,
      category: !isVehicle ? category || null : null,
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
    const result = old ? await renewLicense(old.id, input()) : await createLicense(input());
    if (result.ok) {
      router.push(`/licenses/${result.data.kind}/${result.data.id}`);
      router.refresh();
      return;
    }
    setPending(false);
    const { field, message } = result.error;
    if (field) setServerErrors({ [field]: message });
    else setFormError(message);
  }

  const vehicleOptions = [
    ...vehicles.map((v) => ({ value: v.id, label: [v.plate, v.make, v.model, v.year].filter(Boolean).join(" · ") })),
    ...(canAddAssets ? [{ value: NEW, label: "+ مركبة جديدة" }] : []),
  ];

  return (
    <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-[22px] rounded-card border border-line bg-card px-[22px] py-5">
      {formError && (
        <Note tone="danger" role="alert">
          {formError}
        </Note>
      )}

      {old ? (
        <p className="text-heading-2">
          {old.vehicle ? (
            <>
              رخصة المركبة{" "}
              <bdi dir="ltr" className="num font-medium">
                {old.vehicle.plate}
              </bdi>
            </>
          ) : (
            <>
              {old.type?.name}
              {old.category && <> · فئة {old.category}</>}
            </>
          )}
          {" "}لـ {old.customer.name}. بعد الحفظ، القديمة بتصير «مجددة».
        </p>
      ) : (
        <RadioChips
          label="نوع الرخصة"
          name="kind"
          value={kind}
          onChange={(v) => setKind(v as LicenseKind)}
          options={[
            { value: "vehicle", label: "رخصة مركبة" },
            { value: "personal", label: "رخصة شخصية" },
          ]}
        />
      )}

      {!old && isVehicle && (
        <FormSection title="المركبة">
          <FormGrid>
            <SelectField
              label="المركبة"
              required
              value={vehicleId}
              onChange={(e) => {
                edit("vehicle", setVehicleId)(e.target.value);
                setPolicyId("");
              }}
              placeholder={vehicleOptions.length ? undefined : "ما في مركبات لهاد العميل"}
              options={vehicleOptions}
              error={errorFor("vehicle")}
            />
            {vehicleId !== NEW && (
              <SelectField
                label="مربوطة ببوليصة"
                value={policyId}
                onChange={(e) => edit("policy_id", setPolicyId)(e.target.value)}
                placeholder="لا"
                options={policies.map((p) => ({ value: p.id, label: p.number }))}
                error={errorFor("policy_id")}
                hint="اختياري. تواريخ الرخصة بتضل إلها."
              />
            )}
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

      {!old && !isVehicle && (
        <FormGrid>
          <SelectField
            label="نوع الرخصة"
            required
            value={typeId}
            onChange={(e) => edit("type_id", setTypeId)(e.target.value)}
            onBlur={touch("type_id")}
            placeholder="اختاري…"
            options={(data?.personalTypes ?? []).map((t) => ({ value: t.id, label: t.name }))}
            error={errorFor("type_id")}
            hint={data?.personalTypes.length === 0 ? "ما في أنواع لسا: بتنضاف من الإعدادات." : undefined}
          />
          <TextField label="الفئة" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={20} placeholder="B" hint="اختياري، زي B أو C1" />
        </FormGrid>
      )}

      {old && !isVehicle && (
        <FormGrid>
          <TextField label="الفئة" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={20} placeholder="B" hint="اختياري" />
        </FormGrid>
      )}

      <FormGrid min={180}>
        <TextField
          label="رقم الرخصة"
          dir="ltr"
          value={number}
          onChange={(e) => edit("number", setNumber)(e.target.value)}
          maxLength={30}
          autoComplete="off"
          error={errorFor("number")}
          hint={old?.last4 ? `فاضي = نفس الرقم (•••• ${old.last4})` : "اختياري. بينحفظ مشفّر، وبيبين آخر 4 أرقام بس."}
        />
        <DateField label="تاريخ الإصدار" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} hint="اختياري" />
        <DateField
          label="تاريخ الانتهاء"
          required
          value={expiresOn}
          onChange={(e) => edit("expires_on", setExpiresOn)(e.target.value)}
          onBlur={touch("expires_on")}
          error={errorFor("expires_on")}
          hint={old ? "معبّى سنة بعد القديمة، وبيتغيّر" : undefined}
        />
      </FormGrid>

      <TextArea label="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="اختياري" maxLength={2000} />

      <FormActions>
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
          {old ? "حفظ التجديد" : "حفظ الرخصة"}
        </Button>
        <Link href={old ? `/licenses/${old.kind}/${old.id}` : `/customers/${customerId}`} className={buttonClass("secondary")}>
          إلغاء
        </Link>
      </FormActions>
    </form>
  );
}

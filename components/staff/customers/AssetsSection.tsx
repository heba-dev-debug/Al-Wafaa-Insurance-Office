"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Building2, Car, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/Button";
import { ConfirmInline } from "@/components/ConfirmInline";
import { SelectField, TextField } from "@/components/Field";
import { FormActions, FormGrid } from "@/components/FormSection";
import { Note } from "@/components/Note";
import { archiveAsset, saveProperty, saveVehicle, type PropertyInput } from "@/lib/actions/assets";
import type { Property, Vehicle } from "@/lib/queries/types";

// Vehicles and properties on the customer file (4.5): add, edit and archive, each written once
// and pointed at by policies and licenses later (D-38).

export const PROPERTY_KINDS: { value: PropertyInput["kind"]; label: string }[] = [
  { value: "house", label: "منزل" },
  { value: "apartment", label: "شقة" },
  { value: "shop", label: "محل" },
  { value: "building", label: "مبنى" },
  { value: "land", label: "أرض" },
  { value: "warehouse", label: "مخزن" },
  { value: "other", label: "غيره" },
];
const kindLabel = (k: string) => PROPERTY_KINDS.find((p) => p.value === k)?.label ?? "عقار";

type Editing = { kind: "vehicle"; vehicle?: Vehicle } | { kind: "property"; property?: Property } | null;

export function AssetsSection({
  customerId,
  vehicles,
  properties,
  canEdit,
}: {
  customerId: string;
  vehicles: Vehicle[];
  properties: Property[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const close = () => setEditing(null);

  return (
    <div className="flex flex-col gap-4">
      {canEdit && !editing && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing({ kind: "vehicle" })}>
            إضافة مركبة
          </Button>
          <Button size="sm" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setEditing({ kind: "property" })}>
            إضافة عقار
          </Button>
        </div>
      )}

      {editing?.kind === "vehicle" && !editing.vehicle && <VehicleForm customerId={customerId} onDone={close} />}
      {editing?.kind === "property" && !editing.property && <PropertyForm customerId={customerId} onDone={close} />}

      {vehicles.map((v) =>
        editing?.kind === "vehicle" && editing.vehicle?.id === v.id ? (
          <VehicleForm key={v.id} customerId={customerId} vehicle={v} onDone={close} />
        ) : (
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
                {v.chassisNo && (
                  <>
                    {" "}
                    · شاصي <span className="num">{v.chassisNo}</span>
                  </>
                )}
              </>
            }
            actions={
              canEdit && !editing ? (
                <AssetActions
                  onEdit={() => setEditing({ kind: "vehicle", vehicle: v })}
                  onArchive={(reason) => archiveAsset("vehicle", v.id, customerId, reason)}
                  what="المركبة"
                />
              ) : null
            }
          />
        ),
      )}

      {properties.map((p) =>
        editing?.kind === "property" && editing.property?.id === p.id ? (
          <PropertyForm key={p.id} customerId={customerId} property={p} onDone={close} />
        ) : (
          <AssetCard
            key={p.id}
            icon={<Building2 className="size-6" strokeWidth={1.7} aria-hidden="true" />}
            title={kindLabel(p.kind)}
            sub={[p.address, p.area, p.description].filter(Boolean).join(" · ")}
            actions={
              canEdit && !editing ? (
                <AssetActions
                  onEdit={() => setEditing({ kind: "property", property: p })}
                  onArchive={(reason) => archiveAsset("property", p.id, customerId, reason)}
                  what="العقار"
                />
              ) : null
            }
          />
        ),
      )}
    </div>
  );
}

function AssetCard({ icon, title, sub, actions }: { icon: ReactNode; title: string; sub: ReactNode; actions?: ReactNode }) {
  return (
    <section className="flex flex-wrap items-start gap-5 rounded-card border border-line bg-card px-[22px] py-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-note-info-bg text-ink-2">{icon}</span>
      <div className="min-w-0 flex-[1_1_220px]">
        <div className="text-md font-medium">{title}</div>
        {sub && <div className="mt-1 text-muted">{sub}</div>}
      </div>
      {actions}
    </section>
  );
}

function AssetActions({
  onEdit,
  onArchive,
  what,
}: {
  onEdit: () => void;
  onArchive: (reason: string) => Promise<{ ok: boolean; error?: { message: string } }>;
  what: string;
}) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-start gap-2">
      <Button size="sm" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={onEdit}>
        تعديل
      </Button>
      <ConfirmInline
        label="أرشفة"
        confirmLabel="أرشف"
        variant="danger"
        requireReason
        reasonLabel="السبب"
        warning={`${what} بتختفي من الملف وبتضل محفوظة بالأرشيف.`}
        onConfirm={async (reason) => {
          const res = await onArchive(reason);
          if (!res.ok) return { ok: false, message: res.error?.message ?? "ما انأرشفت." };
          router.refresh();
          return { ok: true };
        }}
      />
    </div>
  );
}

function useSave() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  async function run(
    save: () => Promise<{ ok: true } | { ok: false; error: { message: string; field?: string } }>,
    onDone: () => void,
  ) {
    setPending(true);
    setErrors({});
    setFormError(null);
    const res = await save();
    setPending(false);
    if (res.ok) {
      onDone();
      router.refresh();
    } else if (res.error.field) setErrors({ [res.error.field]: res.error.message });
    else setFormError(res.error.message);
  }
  return { pending, errors, formError, run };
}

function VehicleForm({ customerId, vehicle, onDone }: { customerId: string; vehicle?: Vehicle; onDone: () => void }) {
  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [make, setMake] = useState(vehicle?.make ?? "");
  const [model, setModel] = useState(vehicle?.model ?? "");
  const [year, setYear] = useState(vehicle?.year ? String(vehicle.year) : "");
  const [chassis, setChassis] = useState(vehicle?.chassisNo ?? "");
  const { pending, errors, formError, run } = useSave();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    run(() => saveVehicle({ customerId, plate, make, model, year, chassisNo: chassis }, vehicle?.id), onDone);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 rounded-card border border-ink bg-card px-[22px] py-5">
      <h3 className="font-semibold text-ink">{vehicle ? "تعديل المركبة" : "مركبة جديدة"}</h3>
      {formError && (
        <Note tone="danger" role="alert">
          {formError}
        </Note>
      )}
      <FormGrid min={180}>
        <TextField
          label="رقم اللوحة"
          required
          dir="ltr"
          className="text-end"
          placeholder="7-4521-95"
          value={plate}
          onChange={(e) => setPlate(e.target.value)}
          error={errors.plate}
          hint="زي ما هو مكتوب، والنظام بيوحّده للبحث"
        />
        <TextField label="الشركة" placeholder="Kia" dir="ltr" className="text-end" value={make} onChange={(e) => setMake(e.target.value)} />
        <TextField label="الموديل" placeholder="Picanto" dir="ltr" className="text-end" value={model} onChange={(e) => setModel(e.target.value)} />
        <TextField label="سنة الصنع" inputMode="numeric" dir="ltr" className="text-end" placeholder="2019" value={year} onChange={(e) => setYear(e.target.value)} error={errors.year} />
        <TextField label="رقم الشاصي" dir="ltr" className="text-end" placeholder="اختياري" value={chassis} onChange={(e) => setChassis(e.target.value)} error={errors.chassisNo} />
      </FormGrid>
      <FormActions>
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
          حفظ
        </Button>
        <Button onClick={onDone} disabled={pending}>
          إلغاء
        </Button>
      </FormActions>
    </form>
  );
}

function PropertyForm({ customerId, property, onDone }: { customerId: string; property?: Property; onDone: () => void }) {
  const [kind, setKind] = useState<PropertyInput["kind"]>((property?.kind as PropertyInput["kind"]) ?? "house");
  const [address, setAddress] = useState(property?.address ?? "");
  const [area, setArea] = useState(property?.area ?? "");
  const [description, setDescription] = useState(property?.description ?? "");
  const { pending, errors, formError, run } = useSave();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    run(() => saveProperty({ customerId, kind, address, area, description }, property?.id), onDone);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 rounded-card border border-ink bg-card px-[22px] py-5">
      <h3 className="font-semibold text-ink">{property ? "تعديل العقار" : "عقار جديد"}</h3>
      {formError && (
        <Note tone="danger" role="alert">
          {formError}
        </Note>
      )}
      <FormGrid min={180}>
        <SelectField label="النوع" value={kind} onChange={(e) => setKind(e.target.value as PropertyInput["kind"])} options={PROPERTY_KINDS} />
        <TextField label="العنوان" value={address} onChange={(e) => setAddress(e.target.value)} error={errors.address} />
        <TextField label="المنطقة" placeholder="رام الله، البالوع" value={area} onChange={(e) => setArea(e.target.value)} hint="العنوان أو المنطقة، واحد منهم على الأقل" />
        <TextField full label="الوصف" placeholder="مثلًا: طابق أرضي، 120 متر" value={description} onChange={(e) => setDescription(e.target.value)} />
      </FormGrid>
      <FormActions>
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
          حفظ
        </Button>
        <Button onClick={onDone} disabled={pending}>
          إلغاء
        </Button>
      </FormActions>
    </form>
  );
}

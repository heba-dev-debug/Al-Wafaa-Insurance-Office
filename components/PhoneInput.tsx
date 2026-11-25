"use client";

import { useState } from "react";
import { Field, inputBaseClass, type FieldProps } from "@/components/Field";

// Every phone box in the system (D-13): the country code and the number, sent as one value.
// "0599123456" with +970 → "+970599123456". The server normalizes and checks it again
// (normalize_phone), so a number typed with its own +972 or 00972 also works.

const COUNTRIES = [
  { code: "970", label: "+970" },
  { code: "972", label: "+972" },
];

const toLatinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

function split(value: string) {
  const v = value.trim();
  for (const c of COUNTRIES) if (v.startsWith(`+${c.code}`)) return { code: c.code, local: `0${v.slice(c.code.length + 1)}` };
  return { code: "970", local: v };
}

export function joinPhone(code: string, local: string) {
  const digits = toLatinDigits(local).replace(/[\s\-.()]/g, "");
  if (!digits) return "";
  if (digits.startsWith("+")) return digits; // already has its own code
  if (digits.startsWith("00")) return `+${digits.slice(2)}`; // 00970… is the same as +970…
  return `+${code}${digits.replace(/^0/, "")}`;
}

export function PhoneInput({
  label,
  hint,
  error,
  required,
  full,
  value,
  onChange,
  onBlur,
  name,
}: FieldProps & {
  value: string;
  onChange: (phone: string) => void;
  onBlur?: () => void;
  name?: string;
}) {
  const [{ code, local }, setParts] = useState(() => split(value));

  const update = (next: { code: string; local: string }) => {
    setParts(next);
    onChange(joinPhone(next.code, next.local));
  };

  return (
    <Field label={label} hint={hint} error={error} required={required} full={full}>
      {(aria) => (
        <div dir="ltr" className="flex min-w-0 gap-2">
          <select
            aria-label="مقدّمة الدولة"
            value={code}
            onChange={(e) => update({ code: e.target.value, local })}
            className={`${inputBaseClass} num w-[92px] shrink-0 px-2`}
          >
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            {...aria}
            name={name}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0599 123 456"
            value={local}
            onChange={(e) => update({ code, local: e.target.value })}
            onBlur={onBlur}
            className={`${inputBaseClass} num min-w-0 flex-1 text-left`}
          />
        </div>
      )}
    </Field>
  );
}

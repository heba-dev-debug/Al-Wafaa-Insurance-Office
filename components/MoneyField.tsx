"use client";

import { useState, type ComponentProps } from "react";
import { Field, inputClass, type FieldProps } from "@/components/Field";
import { currencyDecimals, currencySymbol, formatAmount, parseAmountInput } from "@/lib/format";
import type { Money } from "@/lib/queries/types";

/**
 * An amount box. It is a text box, not type="number": it takes "1,250.50" or Arabic digits,
 * tidies to "1,250.50" when the person leaves it, and hands the form "1250.50" (D-15).
 * `onChange` gets "" while it is empty or unreadable; the reason shows under the box.
 */
export function MoneyField({
  label,
  hint,
  error,
  required,
  full,
  value,
  onChange,
  currency = "ILS",
  large = false,
  onBlur,
  ...props
}: FieldProps &
  Omit<ComponentProps<"input">, "id" | "value" | "onChange" | "type" | "required"> & {
    value: string;
    onChange: (amount: string) => void;
    currency?: Money["currency"];
    large?: boolean;
  }) {
  const decimals = currencyDecimals(currency);
  const [text, setText] = useState(value ? formatAmount(value, decimals) : "");
  const [lastValue, setLastValue] = useState(value);
  const [ownError, setOwnError] = useState<string | null>(null);

  // The form changed the value itself (reset, or loaded a record): show the new one.
  if (value !== lastValue) {
    setLastValue(value);
    const typed = parseAmountInput(text, decimals);
    if (!typed.ok || typed.value !== value) setText(value ? formatAmount(value, decimals) : "");
  }

  function handleChange(next: string) {
    setText(next);
    const parsed = parseAmountInput(next, decimals);
    const amount = parsed.ok ? parsed.value : "";
    setLastValue(amount);
    onChange(amount);
    if (parsed.ok) setOwnError(null);
  }

  return (
    <Field label={label} hint={hint} error={ownError ?? error} required={required} full={full}>
      {(aria) => (
        <div className="relative">
          <input
            {...aria}
            {...props}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            dir="ltr"
            value={text}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={(e) => {
              const parsed = parseAmountInput(text, decimals);
              if (parsed.ok) {
                setText(parsed.value ? formatAmount(parsed.value, decimals) : "");
                setOwnError(null);
              } else {
                setOwnError(parsed.message);
              }
              onBlur?.(e);
            }}
            // The box is ltr, so ps-12 is the left side, where the currency sign sits.
            className={`${inputClass} num ps-12 text-end ${large ? "text-xl font-semibold" : ""}`}
          />
          <span
            className="pointer-events-none absolute inset-y-0 end-3.5 flex items-center text-muted"
            aria-hidden="true"
          >
            {currencySymbol(currency)}
          </span>
        </div>
      )}
    </Field>
  );
}

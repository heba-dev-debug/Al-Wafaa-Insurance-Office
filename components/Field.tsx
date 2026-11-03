import { useId, type ComponentProps, type ReactNode } from "react";

// Form fields (task 2.3). Each one has a label, an optional hint and an error under it.
// The form decides when to show the error: after the person leaves the field, or on submit.

// Without a width, for boxes that sit side by side (PhoneInput); inputClass adds w-full.
export const inputBaseClass =
  "min-h-[46px] min-w-0 rounded-control border border-field-border bg-card px-3.5 text-[14.5px] text-text placeholder:text-muted focus:outline-2 focus:outline-offset-1 focus:outline-gold disabled:cursor-not-allowed disabled:bg-table-head disabled:text-muted aria-invalid:border-danger";

export const inputClass = `${inputBaseClass} w-full`;

export type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  /** Takes the whole row of a FormGrid. */
  full?: boolean;
};

/**
 * The frame around any control. `children` gets the ids to wire up:
 * <Field label="…">{(a) => <input {...a} />}</Field>
 */
export function Field({
  label,
  hint,
  error,
  required,
  full,
  children,
}: FieldProps & {
  children: (aria: {
    id: string;
    "aria-describedby"?: string;
    "aria-invalid"?: true;
    "aria-required"?: true;
  }) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${full ? "col-span-full" : ""}`}>
      <label htmlFor={id} className="text-[13.5px] font-medium text-text">
        {label}
        {required && (
          <span className="text-danger" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </label>
      {children({
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        "aria-required": required ? true : undefined,
      })}
      {error && (
        <span id={errorId} className="text-[12.5px] font-medium text-danger">
          {error}
        </span>
      )}
      {hint && (
        <span id={hintId} className="text-[12.5px] text-muted">
          {hint}
        </span>
      )}
    </div>
  );
}

type NativeInput = Omit<ComponentProps<"input">, "id" | "required">;

export function TextField({ label, hint, error, required, full, className = "", ...props }: FieldProps & NativeInput) {
  return (
    <Field label={label} hint={hint} error={error} required={required} full={full}>
      {(aria) => <input {...aria} {...props} className={`${inputClass} ${className}`} />}
    </Field>
  );
}

export function TextArea({
  label,
  hint,
  error,
  required,
  full,
  className = "",
  ...props
}: FieldProps & Omit<ComponentProps<"textarea">, "id" | "required">) {
  return (
    <Field label={label} hint={hint} error={error} required={required} full={full}>
      {(aria) => <textarea {...aria} {...props} className={`${inputClass} min-h-[90px] py-3 ${className}`} />}
    </Field>
  );
}

export type SelectOption = { value: string; label: string; disabled?: boolean };

export function SelectField({
  label,
  hint,
  error,
  required,
  full,
  options,
  placeholder,
  className = "",
  ...props
}: FieldProps & Omit<ComponentProps<"select">, "id" | "required"> & { options: SelectOption[]; placeholder?: string }) {
  return (
    <Field label={label} hint={hint} error={error} required={required} full={full}>
      {(aria) => (
        <select {...aria} {...props} className={`${inputClass} pe-3 ${className}`}>
          {placeholder !== undefined && (
            <option value="" disabled={required}>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/**
 * A date ("2026-10-20") or, with `withTime`, a date and time ("2026-10-20T11:05").
 * The time is wall-clock time in Palestine; the server reads it as Asia/Hebron (D-12).
 */
export function DateField({
  label,
  hint,
  error,
  required,
  full,
  withTime = false,
  className = "",
  ...props
}: FieldProps & Omit<NativeInput, "type"> & { withTime?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error} required={required} full={full}>
      {(aria) => (
        <input
          {...aria}
          {...props}
          type={withTime ? "datetime-local" : "date"}
          className={`${inputClass} num text-end ${className}`}
        />
      )}
    </Field>
  );
}

/** A checkbox with its sentence, like "العميل موافق يوصله تذكير على واتساب". */
export function CheckboxField({
  label,
  hint,
  full,
  ...props
}: { label: ReactNode; hint?: ReactNode; full?: boolean } & Omit<ComponentProps<"input">, "type">) {
  return (
    <div className={`flex flex-col gap-1 ${full ? "col-span-full" : ""}`}>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[14.5px]">
        <input type="checkbox" {...props} className="size-5 shrink-0 accent-ink" />
        {label}
      </label>
      {hint && <span className="text-[12.5px] text-muted">{hint}</span>}
    </div>
  );
}

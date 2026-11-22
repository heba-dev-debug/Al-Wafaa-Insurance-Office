import { useId, type ReactNode } from "react";

export type ChipOption = { value: string; label: ReactNode; disabled?: boolean };

/**
 * One choice from a few, shown as chips (like "شو صار بالاتصال؟" and "طريقة الدفع").
 * Real radio inputs underneath, so arrow keys and screen readers work.
 */
export function RadioChips({
  label,
  name,
  options,
  value,
  onChange,
  error,
  hint,
  required,
  full,
}: {
  label: ReactNode;
  name: string;
  options: ChipOption[];
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  hint?: ReactNode;
  required?: boolean;
  full?: boolean;
}) {
  const id = useId();
  const describedBy = [error ? `${id}-error` : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined;

  return (
    <fieldset
      aria-describedby={describedBy}
      aria-invalid={error ? true : undefined}
      className={`m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0 ${full ? "col-span-full" : ""}`}
    >
      <legend className="mb-1.5 p-0 text-[13.5px] font-medium text-text">
        {label}
        {required && (
          <span className="text-danger" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const on = option.value === value;
          return (
            <label
              key={option.value}
              className={`inline-flex min-h-control-sm cursor-pointer items-center rounded-small border px-3 text-sm font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 ${
                on ? "border-brand bg-brand text-on-brand" : "border-field-border bg-card text-text hover:bg-table-head"
              }`}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={on}
                disabled={option.disabled}
                required={required}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
      {error && (
        <span id={`${id}-error`} className="text-[12.5px] font-medium text-danger">
          {error}
        </span>
      )}
      {hint && (
        <span id={`${id}-hint`} className="text-[12.5px] text-muted">
          {hint}
        </span>
      )}
    </fieldset>
  );
}

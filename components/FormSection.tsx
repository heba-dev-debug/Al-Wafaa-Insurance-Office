import type { ReactNode } from "react";

/** Fields side by side: as many columns as fit, each at least `min` px (one column on phones). */
export function FormGrid({ min = 240, children }: { min?: number; children: ReactNode }) {
  return (
    <div
      className="grid gap-x-5 gap-y-[18px]"
      style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))` }}
    >
      {children}
    </div>
  );
}

/** A group of fields with a title, like "المرجع الورقي" on the payment form. */
export function FormSection({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fieldset className="m-0 min-w-0 rounded-[12px] border border-line px-[18px] pt-2 pb-4">
      <legend className="px-2 font-medium text-heading">{title}</legend>
      {description && <p className="mb-3 text-[12.5px] text-muted">{description}</p>}
      {children}
    </fieldset>
  );
}

/** The row of buttons at the end of a form. */
export function FormActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2.5">{children}</div>;
}

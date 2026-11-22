import { Check } from "lucide-react";

/** Wizard steps, like the four steps of the Excel import. `current` is 0-based. */
export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label="الخطوات">
      {steps.map((label, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
        return (
          <li
            key={label}
            aria-current={state === "current" ? "step" : undefined}
            className={`flex items-center gap-2.5 rounded-[12px] border bg-card px-4 py-2.5 font-medium ${
              state === "current" ? "border-brand text-heading" : state === "done" ? "border-line text-ok" : "border-line text-muted"
            }`}
          >
            <span
              className={`num flex size-[26px] items-center justify-center rounded-pill text-sm ${
                state === "current" ? "bg-brand text-on-brand" : state === "done" ? "bg-ok-bg" : "bg-neutral-bg"
              }`}
            >
              {state === "done" ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" /> : i + 1}
            </span>
            {label}
            {state === "done" && <span className="sr-only">(خلصت)</span>}
          </li>
        );
      })}
    </ol>
  );
}

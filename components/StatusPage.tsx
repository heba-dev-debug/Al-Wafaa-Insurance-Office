import type { ReactNode } from "react";
import { LogoMark } from "@/components/Logo";

/** Full-page message for 404 and errors, outside the staff shell. */
export function StatusPage({
  code,
  title,
  text,
  actions,
  children,
}: {
  code?: string;
  title: string;
  text: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
        <LogoMark className="size-12" />
        {code && (
          <p className="num text-[56px] leading-none font-bold text-heading/15" aria-hidden="true">
            {code}
          </p>
        )}
        <h1 className="text-xl font-semibold text-heading">{title}</h1>
        <p className="max-w-sm text-muted">{text}</p>
        {children}
        {actions && <div className="mt-2 flex flex-wrap justify-center gap-2.5">{actions}</div>}
      </div>
    </main>
  );
}

/** The same message inside the staff shell, so the menu stays. */
export function StatusCard({ title, text, actions, children }: { title: string; text: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="flex flex-col items-center gap-3 rounded-card border border-line bg-card px-6 py-14 text-center">
      <h1 className="text-xl font-semibold text-heading">{title}</h1>
      <p className="max-w-sm text-muted">{text}</p>
      {children}
      {actions && <div className="mt-2 flex flex-wrap justify-center gap-2.5">{actions}</div>}
    </section>
  );
}

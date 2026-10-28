import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";

const TZ = "Asia/Hebron"; // D-12

// "الثلاثاء، 20 تشرين الأول 2026", today in Palestine time.
async function TodayDate() {
  await connection();
  return (
    <>
      {new Intl.DateTimeFormat("ar-PS-u-nu-latn", {
        timeZone: TZ,
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date())}
    </>
  );
}

// Page title with a small line above it (today's date unless the page passes its own).
export function PageHeader({
  title,
  eyebrow,
  actions,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="min-w-0 flex-[1_1_260px]">
        <div className="text-[13.5px] text-muted">
          {eyebrow ?? (
            <Suspense fallback={<span aria-hidden="true">&nbsp;</span>}>
              <TodayDate />
            </Suspense>
          )}
        </div>
        <h1 className="mt-1 text-xl font-semibold text-ink">{title}</h1>
      </div>
      {actions}
    </div>
  );
}

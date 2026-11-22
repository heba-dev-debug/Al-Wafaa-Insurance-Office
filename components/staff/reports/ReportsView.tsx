import Link from "next/link";
import { ArrowLeft, FileBarChart } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { GROUPS, type ReportDef, type ReportLink } from "@/lib/reports";

// «التقارير» (7.5, R-14), on the approved design: the reports in three groups, each a tile. Only
// the ones the person may open are shown. Excel and PDF are on each report (7.6).

export function ReportsView({ reports, links }: { reports: ReportDef[]; links: ReportLink[] }) {
  return (
    <>
      <PageHeader title="التقارير" eyebrow="عرض بالفلاتر، طباعة، وتصدير Excel أو PDF" />
      {GROUPS.map((g) => {
        const items = [
          ...reports.filter((r) => r.group === g.value).map((r) => ({ key: r.key, title: r.title, description: r.description, href: `/reports/${r.key}` })),
          ...links.filter((l) => l.group === g.value),
        ];
        if (items.length === 0) return null;
        return (
          <section key={g.value} className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold text-heading">{g.title}</h2>
            <div className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))] sm:gap-4">
              {items.map((r) => (
                <Link
                  key={r.key}
                  href={r.href}
                  className="group flex flex-col gap-2 rounded-card border border-line bg-card px-[18px] py-4 hover:border-brand"
                >
                  <span className="flex size-10 items-center justify-center rounded-control bg-table-head text-heading-2">
                    <FileBarChart className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex items-center justify-between gap-2 font-semibold text-heading">
                    {r.title}
                    <ArrowLeft className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                  </span>
                  <span className="text-[13.5px] text-muted">{r.description}</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

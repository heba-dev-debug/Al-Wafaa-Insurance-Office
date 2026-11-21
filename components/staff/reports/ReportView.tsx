import Link from "next/link";
import Form from "next/form";
import { FileBarChart } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { DateField, SelectField } from "@/components/Field";
import { MoneyText } from "@/components/MoneyText";
import { PageHeader } from "@/components/PageHeader";
import { ExportButtons } from "@/components/staff/reports/ExportButtons";
import { formatCount } from "@/lib/format";
import type { Money, Option, Page } from "@/lib/queries/types";
import type { ReportColumn, ReportDef } from "@/lib/reports";
import type { Query } from "@/lib/url";

// One report (7.5, R-14, D-37): its filters, the table one page at a time, and the totals for the
// whole period (not only the page). Excel and print/PDF join with 7.6.

type Row = Record<string, unknown>;

export function cell(col: ReportColumn, row: Row) {
  const v = row[col.key];
  if (v === null || v === undefined || v === "") return <span className="text-muted">—</span>;
  switch (col.kind) {
    case "money":
      return <MoneyText value={{ amount: String(v), currency: String(row.currency ?? "ILS") as Money["currency"] }} />;
    case "date":
      return <DateText value={String(v)} />;
    case "datetime":
      return <DateText value={String(v)} style="datetime" />;
    case "number":
      return <span className="num">{formatCount(Number(v))}</span>;
    case "bool":
      return v ? "آه" : "لأ";
    case "enum": {
      const s = String(v);
      const after = /^after_(\d+)$/.exec(s);
      return col.labels?.[s] ?? (after ? `بعد الانتهاء بـ ${after[1]} أيام` : s);
    }
    default:
      return <bdi>{String(v)}</bdi>;
  }
}

export function ReportView({
  def,
  data,
  totals,
  values,
  lookups,
  query,
  canExport,
}: {
  def: ReportDef;
  data: Page<Row>;
  totals: Record<string, string | number>;
  values: { from: string; to: string; type: string; company: string; state: string };
  lookups: { types: Option[]; companies: Option[] };
  query: Query;
  canExport: boolean;
}) {
  const columns: Column<Row>[] = def.columns.map((c) => ({
    key: c.key,
    header: c.header,
    align: c.kind === "money" || c.kind === "number" ? "end" : undefined,
    cell: (row: Row) => cell(c, row),
  }));
  const totalEntries = Object.entries(totals);

  return (
    <>
      <PageHeader
        title={def.title}
        eyebrow={
          <>
            <Link href="/reports" className="hover:underline">
              التقارير
            </Link>{" "}
            / {def.description}
          </>
        }
      />

      <Card>
        <Form action={`/reports/${def.key}`} className="flex flex-col gap-4">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-3">
            <DateField label="من" name="from" defaultValue={values.from} />
            <DateField label="لحد" name="to" defaultValue={values.to} hint={def.periodOf} />
            {def.filters.includes("state") && def.states && (
              <SelectField label="الحالة" name="state" defaultValue={values.state || "all"} options={def.states} />
            )}
            {def.filters.includes("type") && (
              <SelectField label="نوع التأمين" name="type" defaultValue={values.type} placeholder="الكل" options={lookups.types.map((t) => ({ value: t.id, label: t.name }))} />
            )}
            {def.filters.includes("company") && (
              <SelectField label="الشركة" name="company" defaultValue={values.company} placeholder="الكل" options={lookups.companies.map((c) => ({ value: c.id, label: c.name }))} />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass("primary", "sm")}>
              عرض
            </button>
            <Link href={`/reports/${def.key}`} className={buttonClass("secondary", "sm")}>
              هالشهر
            </Link>
          </div>
        </Form>
        {canExport && (
          <div className="mt-4 border-t border-line-2 pt-4">
            <ExportButtons
              def={def}
              total={data.total}
              params={{
                from: values.from,
                to: values.to,
                type: values.type || undefined,
                company: values.company || undefined,
                state: values.state || undefined,
              }}
            />
          </div>
        )}
      </Card>

      {totalEntries.length > 0 && (
        <Card>
          <h2 className="mb-3 font-semibold text-heading">المجموع للفترة كلها</h2>
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            {totalEntries.map(([k, v]) => (
              <div key={k}>
                {def.totals === "money" ? (
                  <span className="text-xl">
                    <MoneyText value={{ amount: String(v), currency: k as Money["currency"] }} />
                  </span>
                ) : (
                  <>
                    <div className="text-muted">{(typeof def.totals === "object" && def.totals.labels?.[k]) || k}</div>
                    <div className="num text-xl font-semibold text-heading">{formatCount(Number(v))}</div>
                  </>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card padded={false}>
        <DataTable
          caption={def.title}
          columns={columns}
          data={data}
          rowKey={(row) => String(row.id ?? JSON.stringify(row))}
          pathname={`/reports/${def.key}`}
          query={query}
          empty={<EmptyState icon={FileBarChart} title="ما في اشي بهالفترة" text="جرّبي فترة أطول." />}
        />
      </Card>
    </>
  );
}

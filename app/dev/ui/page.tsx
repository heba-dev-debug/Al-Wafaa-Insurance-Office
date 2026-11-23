import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { Download, Plus, Search } from "lucide-react";
import { Button, ButtonLink } from "@/components/Button";
import { Card, CardHeader, KpiCard, KpiGrid } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { MoneyText } from "@/components/MoneyText";
import { StatusTag, toneForDaysLeft } from "@/components/StatusTag";
import { Steps } from "@/components/Steps";
import { Timeline } from "@/components/Timeline";
import { FormDemo } from "@/components/dev/FormDemo";
import { InteractiveDemo } from "@/components/dev/InteractiveDemo";
import { WipeOfficeData } from "@/components/staff/import/WipeOfficeData";
import { daysLeftLabel } from "@/lib/format";
import { DEMO_FILTERS, countDemo, getDemoRows, type DemoRow } from "@/lib/mocks/ui";
import { one } from "@/lib/url";

// Every shared component with mock data and the hard cases (tasks 2.2, 2.4). Not in production.

const PATH = "/dev/ui";

export default function Page({ searchParams }: PageProps<"/dev/ui">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 md:px-10">
      <div>
        <p className="text-[13.5px] text-muted">للفريق بس، مش بالإنتاج</p>
        <h1 className="mt-1 text-xl font-semibold text-heading">المكوّنات المشتركة</h1>
      </div>

      <Section title="Button">
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />}>
            primary
          </Button>
          <Button variant="gold">gold</Button>
          <Button variant="secondary">secondary</Button>
          <Button variant="ok">ok: جدّد الآن</Button>
          <Button variant="danger">danger: إلغاء</Button>
          <Button variant="primary" pending>
            جاري
          </Button>
          <Button disabled>معطّل</Button>
          <ButtonLink href="#table" size="sm" icon={<Download className="size-4" aria-hidden="true" />}>
            sm رابط
          </ButtonLink>
        </div>
      </Section>

      <Section title="KpiCard">
        <KpiGrid>
          <KpiCard label="بدهم اتصال اليوم" value="31" sub="8 منهم انتهت وثيقتهم" subTone="danger" />
          <KpiCard label="بتنتهي خلال 7 أيام" value="143" sub="96 بوليصة · 47 رخصة" />
          <KpiCard
            label="ذمم متأخرة"
            value={<MoneyText value={{ amount: "1234567.00", currency: "ILS" }} compact className="font-[inherit]" />}
            sub="مبلغ كبير"
          />
          <KpiCard
            dark
            label="محصّل اليوم"
            value={<MoneyText value={{ amount: "12350.00", currency: "ILS" }} compact className="font-[inherit]" />}
            sub="23 دفعة · آخرها 10:42"
          />
        </KpiGrid>
      </Section>

      <Section title="StatusTag">
        <div className="flex flex-wrap gap-2">
          <StatusTag tone="danger">انتهت أمس</StatusTag>
          <StatusTag tone="warn">بعد يومين</StatusTag>
          <StatusTag tone="ok">سارية</StatusTag>
          <StatusTag tone="neutral">بعد 6 أيام</StatusTag>
          <StatusTag tone="info">واتساب</StatusTag>
        </div>
      </Section>

      <Section title="MoneyText و DateText">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          <Item label="شيكل">
            <MoneyText value={{ amount: "1250", currency: "ILS" }} />
          </Item>
          <Item label="دينار">
            <MoneyText value={{ amount: "1250.5", currency: "JOD" }} />
          </Item>
          <Item label="مبلغ كبير جدًا">
            <MoneyText value={{ amount: "98765432109.99", currency: "ILS" }} />
          </Item>
          <Item label="دفعة (أخضر)">
            <MoneyText value={{ amount: "600", currency: "ILS" }} tone="ok" />
          </Item>
          <Item label="متبقي (أحمر)">
            <MoneyText value={{ amount: "-300.00", currency: "USD" }} tone="danger" />
          </Item>
          <Item label="بدون صلاحية finance">
            <MoneyText value={null} />
          </Item>
          <Item label="تاريخ بجدول">
            <DateText value="2026-10-20" />
          </Item>
          <Item label="تاريخ بعنوان">
            <DateText value="2026-10-20" style="long" />
          </Item>
          <Item label="وقت الدفعة (UTC 07:42)">
            <DateText value="2026-10-20T07:42:00Z" style="datetime" />
          </Item>
        </dl>
      </Section>

      <Section title="DataTable و FilterChips" id="table">
        <Card padded={false}>
          <Suspense fallback={<div className="h-96" />}>
            <DemoTable searchParams={searchParams} />
          </Suspense>
        </Card>
      </Section>

      <Section title="EmptyState">
        <Card padded={false}>
          <EmptyState
            icon={Search}
            title="ما في عملاء بهالاسم"
            text="جرّب رقم الموبايل أو رقم اللوحة بدل الاسم."
            action={<ButtonLink href="#table" variant="primary">إضافة عميل</ButtonLink>}
          />
        </Card>
      </Section>

      <Section title="Button «جاري…»، UndoToast، ConfirmInline">
        <Card>
          <InteractiveDemo />
        </Card>
      </Section>

      <Section title="النماذج: Field، MoneyField، RadioChips، FormSection، FileDrop">
        <Card>
          <FormDemo />
        </Card>
      </Section>

      <Section title="Steps">
        <Steps steps={["رفع الملف", "مطابقة الأعمدة", "التحقق والمعاينة", "الاعتماد"]} current={2} />
      </Section>

      <Section title="Timeline">
        <Card className="max-w-md">
          <Timeline
            label="سجل المتابعة"
            items={[
              { id: "1", tone: "danger", title: "يوم الانتهاء: واتساب", meta: "19/10 · تم التسليم · ما ردّ" },
              { id: "2", title: "قبل بيوم: واتساب", meta: "18/10 · تم التسليم" },
              { id: "3", tone: "current", title: "TK-2025-88140 · 2025–2026", meta: "الحالية" },
              { id: "4", title: "TK-2024-71002 · 2024–2025", meta: "انتجدّدت بـ 17/10/2025 · ₪ 2,450" },
            ]}
          />
        </Card>
      </Section>

      <Section title="مسح كل البيانات (صفحة الاستيراد)">
        <WipeOfficeData counts={{ customers: 13, policies: 12, licenses: 4, receivables: 12, payments: 12, documents: 1, imports: 0 }} />
      </Section>
    </main>
  );
}

async function DemoTable({ searchParams }: { searchParams: PageProps<"/dev/ui">["searchParams"] }) {
  const query = await searchParams;
  const filter = one(query.filter) ?? "all";
  const sort = one(query.sort);
  const dir = one(query.dir) === "desc" ? "desc" : "asc";
  const data = getDemoRows({ filter, sort, dir, page: Number(one(query.page) ?? 1) });

  const columns: Column<DemoRow>[] = [
    {
      key: "name",
      header: "العميل",
      sortKey: "name",
      cell: (r) => (
        <>
          <span className="font-medium">{r.name}</span>
          <div className="num text-[12.5px] text-muted">{r.phone}</div>
        </>
      ),
    },
    { key: "doc", header: "الوثيقة", cell: (r) => r.doc },
    {
      key: "expires",
      header: "الانتهاء",
      sortKey: "expires",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <StatusTag tone={toneForDaysLeft(r.daysLeft)}>{daysLeftLabel(r.daysLeft)}</StatusTag>
          <span className="text-[12.5px] text-muted">
            <DateText value={r.expiresOn} />
          </span>
        </div>
      ),
    },
    { key: "balance", header: "المتبقي", align: "end", cell: (r) => <MoneyText value={r.balance} tone="danger" /> },
    {
      key: "actions",
      header: "إجراءات",
      srOnlyHeader: true,
      align: "end",
      cell: () => (
        <ButtonLink href="#table" size="sm">
          النتيجة
        </ButtonLink>
      ),
    },
  ];

  return (
    <>
      <CardHeader title="مين لازم نتصل فيه">
        <FilterChips
          pathname={PATH}
          query={query}
          value={filter}
          options={DEMO_FILTERS.map((f) => ({ ...f, count: countDemo(f.value) }))}
        />
      </CardHeader>
      <DataTable
        caption="قائمة تجريبية"
        columns={columns}
        data={data}
        rowKey={(r) => r.id}
        pathname={PATH}
        query={query}
        sort={{ key: sort, dir }}
        empty={<EmptyState title="ما في حالات بهالفلتر" text="هاد شكل القائمة لما تكون فاضية." />}
      />
    </>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-6 flex-col gap-3">
      <h2 className="num self-start text-lg font-semibold text-heading">{title}</h2>
      {children}
    </section>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-control border border-line bg-card px-4 py-3">
      <dt className="text-[12.5px] text-muted">{label}</dt>
      <dd className="mt-1 text-[14.5px]">{children}</dd>
    </div>
  );
}

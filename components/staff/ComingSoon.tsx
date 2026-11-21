import { PageHeader } from "@/components/PageHeader";

// Placeholder for a staff screen that is not built yet. Each module replaces its own page.
export function ComingSoon({ title, task }: { title: string; task: string }) {
  return (
    <>
      <PageHeader title={title} />
      <section className="rounded-card border border-line bg-card px-[22px] py-10 text-center">
        <p className="font-medium text-heading">هاي الشاشة لسا قيد البناء.</p>
        <p className="mt-1 text-sm text-muted">
          المهمة <span className="num">{task}</span> بـ docs/PLAN.md
        </p>
      </section>
    </>
  );
}

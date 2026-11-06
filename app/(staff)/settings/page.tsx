import { Suspense } from "react";
import type { Metadata } from "next";
import { Card } from "@/components/Card";
import { FilterChips } from "@/components/FilterChips";
import { PageHeader } from "@/components/PageHeader";
import { ListsEditor } from "@/components/staff/settings/ListsEditor";
import { LIST_INFO } from "@/components/staff/settings/lists";
import { SETTINGS_LISTS, getSettingsList } from "@/lib/queries/settings";
import type { SettingsList } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "الإعدادات · مكتب الوفاء" };

// Settings (BUILD.md: التنبيه، القنوات، القوائم، المكتب، النسخ). The lists come first (4.10); the
// reminder steps, channels and the monthly cap join with 6.8 and 6.10.

export default function Page({ searchParams }: PageProps<"/settings">) {
  return (
    <>
      <PageHeader title="الإعدادات" eyebrow="القوائم اللي بتطلع بالنماذج" />
      <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
        <Lists searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Lists({ searchParams }: Pick<PageProps<"/settings">, "searchParams">) {
  const query = await searchParams;
  const param = one(query.list);
  const list: SettingsList = SETTINGS_LISTS.includes(param as SettingsList) ? (param as SettingsList) : "types";
  const items = await getSettingsList(list);

  return (
    <Card>
      <div className="flex flex-col gap-5">
        <FilterChips
          label="القائمة"
          param="list"
          pathname="/settings"
          query={query}
          value={list}
          options={SETTINGS_LISTS.map((l) => ({ value: l, label: LIST_INFO[l].title }))}
        />
        {/* key: a fresh editor (nothing half-typed) when switching lists. */}
        <ListsEditor key={list} list={list} items={items} />
      </div>
    </Card>
  );
}

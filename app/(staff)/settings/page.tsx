import { Suspense } from "react";
import type { Metadata } from "next";
import { Card } from "@/components/Card";
import { FilterChips } from "@/components/FilterChips";
import { PageHeader } from "@/components/PageHeader";
import { ListsEditor } from "@/components/staff/settings/ListsEditor";
import { ReminderSettingsForm } from "@/components/staff/settings/ReminderSettings";
import { LIST_INFO } from "@/components/staff/settings/lists";
import { SETTINGS_LISTS, getReminderSettings, getSettingsList } from "@/lib/queries/settings";
import { requirePermission } from "@/lib/queries/session";
import type { SettingsList } from "@/lib/queries/types";
import { one, type Query } from "@/lib/url";

export const metadata: Metadata = { title: "الإعدادات · مكتب الوفاء" };

// Settings (BUILD.md): «التنبيه والقنوات» (6.8) and «القوائم» (4.10). Backups (10.x) join later.
// ?tab=lists, or any ?list=, opens the lists.

export default function Page({ searchParams }: PageProps<"/settings">) {
  return (
    <>
      <PageHeader title="الإعدادات" eyebrow="الإدارة" />
      <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Settings({ searchParams }: Pick<PageProps<"/settings">, "searchParams">) {
  await requirePermission("settings");
  const query = await searchParams;
  const tab = one(query.tab) === "lists" || one(query.list) ? "lists" : "reminders";

  return (
    <div className="flex flex-col gap-5">
      <FilterChips
        label="الإعدادات"
        param="tab"
        pathname="/settings"
        query={{}}
        value={tab}
        options={[
          { value: "reminders", label: "التنبيه والقنوات" },
          { value: "lists", label: "القوائم" },
        ]}
      />
      {tab === "reminders" ? <Reminders /> : <Lists query={query} />}
    </div>
  );
}

async function Reminders() {
  // key: a fresh form after saving, with what the server stored.
  const settings = await getReminderSettings();
  return <ReminderSettingsForm key={JSON.stringify(settings)} settings={settings} />;
}

async function Lists({ query }: { query: Query }) {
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
          query={{ ...query, tab: "lists" }}
          value={list}
          options={SETTINGS_LISTS.map((l) => ({ value: l, label: LIST_INFO[l].title }))}
        />
        {/* key: a fresh editor (nothing half-typed) when switching lists. */}
        <ListsEditor key={list} list={list} items={items} />
      </div>
    </Card>
  );
}

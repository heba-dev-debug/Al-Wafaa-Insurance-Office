"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { SelectField, TextField } from "@/components/Field";
import { Note } from "@/components/Note";
import { StatusTag } from "@/components/StatusTag";
import { saveListItem, setListItemActive } from "@/lib/actions/settings";
import { LIST_INFO } from "@/components/staff/settings/lists";
import type { SettingsList, SettingsListItem } from "@/lib/queries/types";

// The lists in settings (4.10): add, rename, stop and start again. Never deleted (D-16).

export function ListsEditor({ list, items }: { list: SettingsList; items: SettingsListItem[] }) {
  const info = LIST_INFO[list];
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function toggle(item: SettingsListItem) {
    setError(null);
    const res = await setListItemActive(list, item.id, !item.active);
    if (!res.ok) setError(res.error.message);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">{info.hint}</p>
      {error && (
        <Note tone="danger" role="alert">
          {error}
        </Note>
      )}

      {editing === "new" ? (
        <ItemForm list={list} onDone={() => setEditing(null)} />
      ) : (
        <div>
          <Button variant="primary" onClick={() => setEditing("new")} icon={<Plus className="size-4" aria-hidden="true" />}>
            إضافة {info.one}
          </Button>
        </div>
      )}

      {items.length === 0 && editing !== "new" ? (
        <EmptyState title={`ما في ${info.title} لسا`} text={`أول ${info.one} بينضاف من الزر فوق.`} />
      ) : (
        <ul className="divide-y divide-line rounded-card border border-line">
          {items.map((item) =>
            editing === item.id ? (
              <li key={item.id} className="p-4">
                <ItemForm list={list} item={item} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <span className={item.active ? "font-medium text-heading" : "text-muted line-through"}>{item.name}</span>
                  {info.groups && item.group && (
                    <span className="ms-2 text-sm text-muted">· {info.groups.find((g) => g.value === item.group)?.label ?? item.group}</span>
                  )}
                </div>
                {!item.active && <StatusTag tone="neutral">موقوف</StatusTag>}
                <Button variant="secondary" size="sm" onClick={() => setEditing(item.id)} icon={<Pencil className="size-4" aria-hidden="true" />}>
                  تعديل
                </Button>
                <Button variant="secondary" size="sm" onClick={() => toggle(item)}>
                  {item.active ? "إيقاف" : "تشغيل"}
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
      <p className="text-[12.5px] text-muted">الموقوف بيضل على السجلات القديمة، بس ما بينعرض للسجلات الجديدة. ما في حذف.</p>
    </div>
  );
}

function ItemForm({ list, item, onDone }: { list: SettingsList; item?: SettingsListItem; onDone: () => void }) {
  const info = LIST_INFO[list];
  const router = useRouter();
  const [name, setName] = useState(item?.name ?? "");
  const [group, setGroup] = useState(item?.group ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = "الاسم لازم ينكتب.";
    if (info.groups && !group) local.group = "اختاري النوع.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setPending(true);
    setFormError(null);
    const res = await saveListItem(list, { name, group: info.groups ? group : null }, item?.id);
    setPending(false);
    if (!res.ok) {
      if (res.error.field) setErrors({ [res.error.field]: res.error.message });
      else setFormError(res.error.message);
      return;
    }
    router.refresh();
    onDone();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
      {formError && (
        <Note tone="danger" role="alert">
          {formError}
        </Note>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="الاسم" required autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} error={errors.name} />
        {info.groups && (
          <SelectField
            label={info.groupLabel}
            required
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            placeholder="اختاري…"
            options={info.groups}
            error={errors.group}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" size="sm" pending={pending} pendingLabel="جاري الحفظ…">
          حفظ
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onDone}>
          إلغاء
        </Button>
      </div>
    </form>
  );
}

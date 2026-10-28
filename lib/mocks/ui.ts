import type { Money, Page } from "@/lib/queries/types";

// Made-up rows for /dev/ui (D-32): no real names or numbers.

export type DemoRow = {
  id: string;
  name: string;
  phone: string;
  doc: string;
  expiresOn: string;
  daysLeft: number;
  balance: Money | null;
};

const NAMES = [
  "محمد عودة", "رنا سعيد", "شركة النور للمقاولات والتعهدات العامة والتجارة", "خالد منصور", "سهى الأحمد",
  "يوسف درويش", "ليلى حمدان", "أحمد خليل", "سامي ناصر", "هدى قاسم", "عمر زيدان", "نور الهدى",
];
const DOCS = ["تأمين سيارة", "رخصة قيادة", "تأمين مبنى", "رخصة مركبة", "تأمين صحي"];

// daysLeft is counted from a fixed made-up "today", so the dates and labels agree.
const DEMO_TODAY = Date.UTC(2026, 9, 28);
const dayFrom = (days: number) => new Date(DEMO_TODAY + days * 86_400_000).toISOString().slice(0, 10);

const ROWS: DemoRow[] = Array.from({ length: 57 }, (_, i) => ({
  id: `demo-${i + 1}`,
  name: NAMES[i % NAMES.length],
  phone: `+97059${String(1000000 + i * 7919).slice(0, 7)}`,
  doc: DOCS[i % DOCS.length],
  expiresOn: dayFrom((i % 15) - 3),
  daysLeft: (i % 15) - 3,
  balance: i % 4 === 0 ? null : { amount: i === 2 ? "1234567.50" : `${(i * 137) % 5000}.${i % 2 ? "50" : "00"}`, currency: i % 9 === 0 ? "JOD" : "ILS" },
}));

export const DEMO_FILTERS = [
  { value: "all", label: "الكل" },
  { value: "expired", label: "انتهت" },
  { value: "soon", label: "قرّبت" },
  { value: "none", label: "فاضي (للتجربة)" },
] as const;

// Stands in for a server query: filters, sorts and pages on the "server" side (D-35).
export function getDemoRows({
  filter = "all",
  sort,
  dir = "asc",
  page = 1,
  pageSize = 10,
}: {
  filter?: string;
  sort?: string;
  dir?: string;
  page?: number;
  pageSize?: number;
}): Page<DemoRow> {
  let rows = ROWS;
  if (filter === "expired") rows = rows.filter((r) => r.daysLeft < 0);
  if (filter === "soon") rows = rows.filter((r) => r.daysLeft >= 0 && r.daysLeft <= 3);
  if (filter === "none") rows = [];
  if (sort === "name") rows = [...rows].sort((a, b) => a.name.localeCompare(b.name, "ar"));
  if (sort === "expires") rows = [...rows].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
  if (sort && dir === "desc") rows = [...rows].reverse();
  const safePage = Math.max(1, Math.min(page, Math.ceil(rows.length / pageSize) || 1));
  return {
    rows: rows.slice((safePage - 1) * pageSize, safePage * pageSize),
    total: rows.length,
    page: safePage,
    pageSize,
  };
}

export function countDemo(filter: string) {
  return getDemoRows({ filter, pageSize: 1000 }).total;
}

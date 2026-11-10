"use server";

import { requireStaff } from "@/lib/queries/session";
import type { SearchKind, SearchResult } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// Quick search at the top of every screen (7.1, D-34). The database searches every kind and
// returns only what the person may see (search_all, security invoker); this adds the links.

function href(kind: SearchKind, id: string, target: string, page: number | null): string {
  switch (kind) {
    case "customer":
    case "vehicle":
      return `/customers/${target}`;
    case "policy":
      return `/policies/${id}`;
    case "vehicle_license":
      return `/licenses/vehicle/${id}`;
    case "personal_license":
      return `/licenses/personal/${id}`;
    case "payment":
      return `/finance/payments/${id}`;
    case "ledger":
      return `/archive?ledger=${target}${page ? `&pg=${page}` : ""}`;
  }
}

export async function searchAll(q: string): Promise<SearchResult[]> {
  await requireStaff();
  const query = q.trim().slice(0, 100);
  if (query.length < 2) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("search_all", { p_q: query });
  if (error || !data) return [];
  return data.map((r) => ({
    kind: r.kind as SearchKind,
    id: r.id,
    title: r.title,
    subtitle: r.subtitle || null,
    href: href(r.kind as SearchKind, r.id, r.target, r.page),
  }));
}

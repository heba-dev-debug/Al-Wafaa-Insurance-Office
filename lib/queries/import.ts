import "server-only";

import { MONEY_FIELDS } from "@/lib/import";
import { requirePermission } from "@/lib/queries/session";
import type {
  ImportIssue,
  ImportJobDetail,
  ImportJobRow,
  ImportJobStatus,
  ImportResult,
  ImportRowFilter,
  ImportRowItem,
  ImportRowStatus,
  Page,
} from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// The Excel import (A, 8.2–8.6, D-31): reading. Only the import permission sees any of it (RLS).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50; // D-35
const STATUSES: ImportRowStatus[] = ["pending", "valid", "error", "duplicate", "conflict", "excluded", "imported"];

type JobRecord = {
  id: string;
  file_name: string;
  file_size: number;
  sheet: string | null;
  status: string;
  totals: unknown;
  created_at: string;
  created_by: string | null;
  archived_at: string | null;
  archive_reason: string | null;
  mapping: unknown;
  balance_date: string | null;
  sums: unknown;
  result: unknown;
};

async function staffNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const supabase = await createClient();
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const names = await Promise.all(unique.map((id) => supabase.rpc("staff_name", { p_staff: id })));
  return new Map(unique.map((id, i) => [id, names[i].data ?? ""]));
}

function toRow(j: JobRecord, names: Map<string, string>): ImportJobRow {
  const totals = (j.totals ?? {}) as { rows?: number };
  return {
    id: j.id,
    fileName: j.file_name,
    sheet: j.sheet,
    status: j.status as ImportJobStatus,
    rows: Number(totals.rows ?? 0),
    createdAt: j.created_at,
    createdBy: j.created_by ? (names.get(j.created_by) ?? null) : null,
    archived: !!j.archived_at,
  };
}

/** The last 50 imports, newest first. */
export async function getImportJobs(): Promise<ImportJobRow[]> {
  await requirePermission("import");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("import_jobs")
    .select("id, file_name, file_size, sheet, status, totals, created_at, created_by, archived_at, archive_reason, mapping, balance_date, sums, result")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`import_jobs: ${error.message}`);
  const names = await staffNames(data.map((j) => j.created_by));
  return data.map((j) => toRow(j, names));
}

/** One import with its numbers. null when it isn't there (or isn't visible). */
export async function getImportJob(id: string): Promise<ImportJobDetail | null> {
  await requirePermission("import");
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data: j, error } = await supabase
    .from("import_jobs")
    .select("id, file_name, file_size, sheet, status, totals, created_at, created_by, archived_at, archive_reason, mapping, balance_date, sums, result")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`import_jobs: ${error.message}`);
  if (!j) return null;

  const rows = () => supabase.from("import_rows").select("id", { count: "exact", head: true }).eq("job_id", id);
  const [byStatus, waitingA, waitingB, skipped, names] = await Promise.all([
    Promise.all(STATUSES.map((s) => rows().eq("status", s))),
    rows().in("status", ["error", "conflict", "pending"]).is("resolution", null),
    rows().eq("status", "duplicate").is("resolution", null),
    rows().eq("resolution", "skip").neq("status", "excluded"),
    staffNames([j.created_by]),
  ]);
  const counts: ImportJobDetail["counts"] = {};
  STATUSES.forEach((s, i) => {
    if (byStatus[i].count) counts[s] = byStatus[i].count ?? 0;
  });
  const mapping = (j.mapping ?? {}) as Record<string, string>;

  return {
    ...toRow(j, names),
    fileSize: j.file_size,
    mapping,
    balanceDate: j.balance_date,
    counts,
    waiting: (waitingA.count ?? 0) + (waitingB.count ?? 0),
    skipped: skipped.count ?? 0,
    sums: (j.sums as ImportJobDetail["sums"]) ?? null,
    result: (j.result as ImportResult | null) ?? null,
    archiveReason: j.archive_reason,
    hasMoney: Object.values(mapping).some((f) => (MONEY_FIELDS as string[]).includes(f)),
  };
}

/** One page of an import's rows, in the file's order. */
export async function getImportRows(jobId: string, filter: ImportRowFilter, page = 1): Promise<Page<ImportRowItem>> {
  await requirePermission("import");
  const p = Math.max(1, Math.floor(page));
  if (!UUID.test(jobId)) return { rows: [], total: 0, page: p, pageSize: PAGE_SIZE };
  const supabase = await createClient();

  const { data: job } = await supabase.from("import_jobs").select("mapping").eq("id", jobId).maybeSingle();
  const mapping = (job?.mapping ?? {}) as Record<string, string>;

  let q = supabase
    .from("import_rows")
    .select("id, row_no, status, resolution, issues, raw, fixes, parsed, created_ids", { count: "exact" })
    .eq("job_id", jobId);
  switch (filter) {
    case "decide":
      q = q.or("and(status.in.(error,conflict,pending),resolution.is.null),and(status.eq.duplicate,resolution.is.null)");
      break;
    case "error":
      q = q.in("status", ["error", "conflict"]);
      break;
    case "duplicate":
      q = q.eq("status", "duplicate");
      break;
    case "valid":
      q = q.eq("status", "valid");
      break;
    case "excluded":
      q = q.or("status.eq.excluded,resolution.eq.skip");
      break;
    case "imported":
      q = q.eq("status", "imported");
      break;
  }
  const from = (p - 1) * PAGE_SIZE;
  const { data, count, error } = await q.order("row_no").range(from, from + PAGE_SIZE - 1);
  if (error) throw new Error(`import_rows: ${error.message}`);

  return {
    rows: data.map((r) => {
      const raw = (r.raw ?? {}) as Record<string, unknown>;
      const fixes = (r.fixes ?? {}) as Record<string, string | null>;
      const parsed = (r.parsed ?? {}) as Record<string, unknown>;
      const values: Record<string, string> = {};
      for (const [column, field] of Object.entries(mapping)) {
        if (field === "ignore" || field === "national_id") continue;
        const v = raw[column];
        if (v !== null && v !== undefined && String(v).trim() !== "") values[field] = String(v);
      }
      for (const [field, v] of Object.entries(fixes)) {
        if (field === "national_id") continue;
        if (v === null || v === "") delete values[field];
        else values[field] = v;
      }
      const match = parsed.match as { customer_id: string; number: string; name: string; reason: string } | undefined;
      const update = parsed.update as { customer_id: string; number?: string; remaining?: string; delta?: string } | undefined;
      return {
        id: r.id,
        rowNo: r.row_no,
        status: r.status as ImportRowStatus,
        resolution: r.resolution,
        issues: (r.issues ?? []) as ImportIssue[],
        values,
        fixed: Object.keys(fixes),
        match: match ? { customerId: match.customer_id, number: match.number, name: match.name, reason: match.reason } : null,
        update: update
          ? { customerId: update.customer_id, number: update.number ?? null, remaining: update.remaining ?? null, delta: update.delta ?? null }
          : null,
        unchanged: parsed.unchanged === true,
        parsed: {
          phones: (parsed.phones as string[] | undefined) ?? [],
          expiresOn: (parsed.expires_on as string | undefined) ?? null,
          due: (parsed.due as string | null | undefined) ?? null,
          paid: (parsed.paid as string | null | undefined) ?? null,
          currency: (parsed.currency as string | undefined) ?? "ILS",
          idLast4: (parsed.id_last4 as string | undefined) ?? null,
        },
        createdIds: (r.created_ids as ImportRowItem["createdIds"]) ?? null,
      };
    }),
    total: count ?? 0,
    page: p,
    pageSize: PAGE_SIZE,
  };
}

export type WipeCounts = {
  customers: number;
  policies: number;
  licenses: number;
  receivables: number;
  payments: number;
  documents: number;
  imports: number;
};

/** What «مسح كل البيانات» would clear now (wipe_counts), or null for whoever may not wipe. */
export async function getWipeCounts(): Promise<WipeCounts | null> {
  await requirePermission("import");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("wipe_counts");
  if (error) return null;
  return data as unknown as WipeCounts;
}

/**
 * A file read but not approved yet (24/11): every staff screen says so, since nothing in it is
 * in the system until the commit. Null for anyone without the import permission (RLS).
 */
export async function getWaitingImport(): Promise<{ id: string; fileName: string; rows: number } | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("import_jobs")
    .select("id, file_name, totals")
    .in("status", ["validating", "review", "committing"])
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(1);
  const j = data?.[0];
  if (!j) return null;
  return { id: j.id, fileName: j.file_name, rows: Number((j.totals as { rows?: number } | null)?.rows ?? 0) };
}

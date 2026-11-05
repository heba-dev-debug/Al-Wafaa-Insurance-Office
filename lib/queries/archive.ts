import "server-only";

import { listDocuments, signedDocumentUrl } from "@/lib/documents";
import { createClient } from "@/lib/supabase/server";
import { requirePermission, requireStaff } from "@/lib/queries/session";
import type { DocumentItem, DocumentLink, Ledger, LedgerKind, Money, Page, PaperRefKind, PaperRefRow } from "@/lib/queries/types";

// The archive (A, 5.6, D-29): reading. Writing is in lib/actions/archive.ts.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50; // D-35

/** The ledgers, newest first; archived ones too with `all`. */
export async function getLedgers({ all = false }: { all?: boolean } = {}): Promise<Ledger[]> {
  await requirePermission("archive");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ledger_list", { p_all: all });
  if (error) throw new Error(`ledger_list: ${error.message}`);
  return data.map((l) => ({
    id: l.id,
    kind: l.kind as LedgerKind,
    number: l.number,
    label: l.label,
    startedOn: l.started_on,
    endedOn: l.ended_on,
    notes: l.notes,
    archived: l.archived_at !== null,
    refs: Number(l.refs),
    lastPage: l.last_page,
  }));
}

/**
 * Paper references by ledger, page, receipt number or customer (name or number). All the
 * filters given must match; with none, an empty page.
 */
export async function findPaperRefs(params: {
  ledgerId?: string;
  page?: number;
  receiptNo?: string;
  customer?: string;
  pageNo?: number;
}): Promise<Page<PaperRefRow>> {
  await requirePermission("archive");
  const pageNo = Math.max(1, Math.floor(params.pageNo ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("paper_ref_search", {
    p_ledger: params.ledgerId && UUID.test(params.ledgerId) ? params.ledgerId : undefined,
    p_page: params.page && params.page > 0 ? Math.floor(params.page) : undefined,
    p_receipt: params.receiptNo?.trim() || undefined,
    p_customer: params.customer?.trim().slice(0, 100) || undefined,
    p_page_no: pageNo,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`paper_ref_search: ${error.message}`);
  return {
    rows: data.map((r) => ({
      id: r.id,
      ledger: { id: r.ledger_id, kind: r.ledger_kind as LedgerKind, number: r.ledger_number, label: r.ledger_label },
      page: r.page,
      line: r.line,
      receiptNo: r.receipt_no,
      entryDate: r.entry_date,
      note: r.note,
      kind: r.kind as PaperRefKind,
      recordId: r.record_id,
      recordRef: r.record_ref,
      customer:
        r.customer_id && r.customer_name ? { id: r.customer_id, number: r.customer_number ?? "", name: r.customer_name } : null,
      amount: r.amount && r.currency ? { amount: r.amount, currency: r.currency as Money["currency"] } : null,
      reversed: r.reversed ?? false,
      photoId: r.photo_id,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page: pageNo,
    pageSize: PAGE_SIZE,
  };
}

// --- Attachments (5.7, D-30) ---

/** A record's files, newest first. Whoever may see the record sees its files (RLS). */
export async function getDocuments(link: DocumentLink): Promise<DocumentItem[]> {
  await requireStaff();
  return listDocuments(link);
}

/** A 5-minute link to open a file, or null when it's gone or not yours to see. */
export async function getDocumentUrl(documentId: string): Promise<string | null> {
  await requireStaff();
  return signedDocumentUrl(documentId);
}

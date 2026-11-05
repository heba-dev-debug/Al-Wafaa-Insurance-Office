"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import type { TablesInsert } from "@/lib/database.types";
import { BUCKET, MAX_BYTES, isLink, signedDocumentUrl, sniffMime } from "@/lib/documents";
import { requirePermission, requireStaff } from "@/lib/queries/session";
import type { DocumentLink, LedgerInput, PaperRefInput, PaperRefKind } from "@/lib/queries/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// The archive (A, 5.6, D-29): writing. RLS and the triggers check the rest (one receipt number
// per ledger: duplicate_receipt; a reference points at exactly one record).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS: LedgerInput["kind"][] = ["receipts", "policies", "other"];

const bad = (message: string, field?: string) => ({ ok: false as const, error: { code: "invalid_input" as const, message, field } });

/** «دفتر جديد»: the number on its cover, once per kind among ledgers in use. */
export async function createLedger(input: LedgerInput): Promise<ActionResult<{ id: string }>> {
  await requirePermission("archive");
  if (!KINDS.includes(input.kind)) return bad("اختاري نوع الدفتر.", "kind");
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 100000) return bad("اكتبي رقم الدفتر.", "number");
  if (input.startedOn && !DATE.test(input.startedOn)) return bad("تاريخ البداية مش مفهوم.", "startedOn");
  if (input.endedOn && !DATE.test(input.endedOn)) return bad("تاريخ النهاية مش مفهوم.", "endedOn");
  if (input.startedOn && input.endedOn && input.endedOn < input.startedOn) return bad("النهاية لازم تكون بعد البداية.", "endedOn");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ledgers")
    .insert({
      kind: input.kind,
      number: input.number,
      label: input.label?.trim().slice(0, 100) || null,
      started_on: input.startedOn || null,
      ended_on: input.endedOn || null,
      notes: input.notes?.trim().slice(0, 1000) || null,
    })
    .select("id")
    .single();
  if (error) {
    if (error.message.includes("ledgers_number_key")) return bad("في دفتر شغّال بنفس الرقم والنوع.", "number");
    if (error.code === "42501") return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تضيفي دفتر." } };
    return { ok: false, error: { code: "unknown", message: "ما انحفظ الدفتر. جرّبي كمان مرة." } };
  }
  revalidatePath("/archive");
  return { ok: true, data: { id: data.id } };
}

/** Archive a ledger that's no longer written in (D-16): the reason is required. */
export async function archiveLedger(ledgerId: string, reason: string): Promise<ActionResult<null>> {
  await requirePermission("archive");
  if (!UUID.test(ledgerId)) return { ok: false, error: { code: "not_found", message: "ما لقينا الدفتر." } };
  if (!reason.trim()) return bad("السبب لازم ينكتب.", "reason");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("archive_record", { p_table: "public.ledgers", p_id: ledgerId, p_reason: reason.trim() });
  if (error || data !== true) return { ok: false, error: { code: "not_found", message: "ما انأرشف الدفتر: ممكن يكون مؤرشف من قبل." } };
  revalidatePath("/archive");
  return { ok: true, data: null };
}

type LinkColumn = "payment_id" | "receivable_id" | "customer_id" | "policy_id" | "vehicle_license_id" | "personal_license_id";

const LINK_COLUMN: Record<PaperRefKind, LinkColumn> = {
  payment: "payment_id",
  receivable: "receivable_id",
  customer: "customer_id",
  policy: "policy_id",
  vehicle_license: "vehicle_license_id",
  personal_license: "personal_license_id",
};

/**
 * Tie a record to its line in a paper ledger (D-29). For any module: a policy (4.7), a license
 * (4.9), a customer's card. A payment's receipt is saved with the payment (recordPayment).
 */
export async function addPaperRef(input: PaperRefInput): Promise<ActionResult<{ id: string }>> {
  await requirePermission("archive");
  const column = LINK_COLUMN[input.link?.kind];
  if (!column || !UUID.test(input.link.id)) return bad("السجل المربوط مش واضح.");
  if (!UUID.test(input.ledgerId)) return bad("اختاري الدفتر.", "ledgerId");
  if (!Number.isInteger(input.page) || input.page < 1 || input.page > 10000) return bad("اكتبي رقم الصفحة.", "page");
  if (input.line !== undefined && (!Number.isInteger(input.line) || input.line < 1 || input.line > 1000)) {
    return bad("رقم السطر مش مفهوم.", "line");
  }
  if (input.entryDate && !DATE.test(input.entryDate)) return bad("التاريخ مش مفهوم.", "entryDate");
  const supabase = await createClient();
  const row: TablesInsert<"paper_refs"> = {
    ledger_id: input.ledgerId,
    page: input.page,
    line: input.line ?? null,
    receipt_no: input.receiptNo?.trim() || null,
    entry_date: input.entryDate || null,
    note: input.note?.trim().slice(0, 500) || null,
  };
  row[column] = input.link.id;
  const { data, error } = await supabase
    .from("paper_refs")
    .insert(row)
    .select("id")
    .single();
  if (error) {
    if (error.message === "duplicate_receipt") {
      return {
        ok: false,
        error: { code: "duplicate_receipt", message: "رقم السند هاد مستخدم بنفس الدفتر. تأكدي من الرقم.", field: "receiptNo" },
      };
    }
    if (error.message === "invalid_input") return bad("الدفتر مش موجود أو مؤرشف.", "ledgerId");
    if (error.code === "42501") return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية على هالسجل." } };
    return { ok: false, error: { code: "unknown", message: "ما انحفظ المرجع الورقي. جرّبي كمان مرة." } };
  }
  revalidatePath("/archive");
  return { ok: true, data: { id: data.id } };
}

// --- Attachments (5.7, D-30) ---

/**
 * Attach one file to a record. The browser shrinks photos to WebP first (FileDrop, D-30); here
 * the first bytes decide the type, the person's own database call decides whether they may,
 * then the secret key puts it in the private bucket and the row is saved as the person.
 * FormData: file, kind, id.
 */
export async function uploadDocument(form: FormData): Promise<ActionResult<{ id: string }>> {
  await requireStaff();
  const file = form.get("file");
  const link = { kind: String(form.get("kind")), id: String(form.get("id")) } as DocumentLink;
  if (!isLink(link)) return bad("السجل المربوط مش واضح.");
  if (!(file instanceof File) || file.size === 0) return bad("اختاري ملف.", "file");
  if (file.size > MAX_BYTES) return bad("الملف أكبر من 10 ميجا.", "file");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffMime(bytes);
  if (!kind) return bad("بنقبل صور (WebP، JPG، PNG) أو PDF بس.", "file");

  const supabase = await createClient();
  const { data: may } = await supabase.rpc("can_attach", { p_kind: link.kind, p_id: link.id });
  if (may !== true) return { ok: false, error: { code: "forbidden", message: "ما بتقدري ترفعي ملف على هالسجل." } };

  const path = `${link.kind}/${link.id}/${crypto.randomUUID()}.${kind.ext}`;
  const admin = createAdminClient();
  const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: kind.mime, upsert: false });
  if (uploadError) return { ok: false, error: { code: "unknown", message: "ما ارتفع الملف. جرّبي كمان مرة." } };

  const name = file.name.trim() || `ملف.${kind.ext}`;
  const { data, error } = await supabase.rpc("add_document", {
    p_kind: link.kind,
    p_id: link.id,
    p_storage_path: path,
    p_file_name: name,
    p_mime: kind.mime,
    p_size: bytes.byteLength,
  });
  if (error || !data) {
    // Nothing points at the file we just put there: take it back out.
    await admin.storage.from(BUCKET).remove([path]);
    if (error?.message === "forbidden") return { ok: false, error: { code: "forbidden", message: "ما بتقدري ترفعي ملف على هالسجل." } };
    return { ok: false, error: { code: "unknown", message: "ما انحفظ الملف. جرّبي كمان مرة." } };
  }
  revalidatePath("/", "layout");
  return { ok: true, data: { id: data } };
}

/** A 5-minute link to open a file (for a click in the browser). */
export async function openDocument(documentId: string): Promise<ActionResult<{ url: string }>> {
  await requireStaff();
  const url = await signedDocumentUrl(documentId);
  if (!url) return { ok: false, error: { code: "not_found", message: "ما لقينا الملف. ممكن انأرشف." } };
  return { ok: true, data: { url } };
}

/** "حذف" a file = archive it, with the reason (D-16, D-30). The file itself stays 90 days. */
export async function archiveDocument(documentId: string, reason: string): Promise<ActionResult<null>> {
  await requirePermission("archive");
  if (!UUID.test(documentId)) return { ok: false, error: { code: "not_found", message: "ما لقينا الملف." } };
  if (!reason.trim()) return bad("السبب لازم ينكتب.", "reason");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("archive_record", { p_table: "public.documents", p_id: documentId, p_reason: reason.trim() });
  if (error || data !== true) return { ok: false, error: { code: "not_found", message: "ما انأرشف الملف: ممكن يكون مؤرشف من قبل." } };
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { DocumentItem, DocumentLink } from "@/lib/queries/types";

// Attachments (5.7, D-30), server side. The bucket "documents" is private and has no storage
// policies, so only the secret key reaches it, and only after the person's own database call
// (RLS, can_attach) said yes. Used by lib/queries/archive.ts and lib/actions/archive.ts.

export const BUCKET = "documents";
export const LINK_KINDS: DocumentLink["kind"][] = [
  "customer",
  "policy",
  "vehicle_license",
  "personal_license",
  "receivable",
  "payment",
  "paper_ref",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_BYTES = 10 * 1024 * 1024;
const LINK_SECONDS = 5 * 60;

export const isLink = (link: DocumentLink | undefined | null): link is DocumentLink =>
  Boolean(link && LINK_KINDS.includes(link.kind) && UUID.test(link.id));

/** What the first bytes say the file is. The browser's word for it isn't trusted. */
export function sniffMime(bytes: Uint8Array): { mime: DocumentItem["mime"]; ext: string } | null {
  const at = (i: number, ...b: number[]) => b.every((x, j) => bytes[i + j] === x);
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { mime: "application/pdf", ext: "pdf" }; // %PDF-
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: "image/png", ext: "png" };
  if (at(0, 0xff, 0xd8, 0xff)) return { mime: "image/jpeg", ext: "jpg" };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { mime: "image/webp", ext: "webp" }; // RIFF....WEBP
  return null;
}

/** A record's files, newest first. Empty for what the person may not see (RLS). */
export async function listDocuments(link: DocumentLink): Promise<DocumentItem[]> {
  if (!isLink(link)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("document_list", { p_kind: link.kind, p_id: link.id });
  if (error) throw new Error(`document_list: ${error.message}`);
  return data.map((d) => ({
    id: d.id,
    fileName: d.file_name,
    mime: d.mime as DocumentItem["mime"],
    sizeBytes: d.size_bytes,
    createdAt: d.created_at,
    createdBy: d.created_by_name,
  }));
}

/**
 * A 5-minute link to open one file, or null. The person reads the row first, so RLS decides
 * (documents_select); only then does the secret key sign the link.
 */
export async function signedDocumentUrl(documentId: string): Promise<string | null> {
  if (!UUID.test(documentId)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("documents")
    .select("storage_path, file_name")
    .eq("id", documentId)
    .is("archived_at", null)
    .maybeSingle();
  if (!data) return null;
  const { data: signed } = await createAdminClient().storage.from(BUCKET).createSignedUrl(data.storage_path, LINK_SECONDS);
  return signed?.signedUrl ?? null;
}

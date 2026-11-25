"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, FileText, ImageIcon, Upload } from "lucide-react";
import { Button } from "@/components/Button";
import { ConfirmInline } from "@/components/ConfirmInline";
import { FileDrop } from "@/components/FileDrop";
import { Note } from "@/components/Note";
import { archiveDocument, openDocument, uploadDocument } from "@/lib/actions/archive";
import { formatDate } from "@/lib/format";
import { formatBytes } from "@/lib/images";
import type { DocumentItem, DocumentLink } from "@/lib/queries/types";

// A record's attachments (5.7, D-30): tiles, "إرفاق ملف", opening by a 5-minute link, and
// archiving with a reason. Photos are shrunk in the browser before they leave (FileDrop).
// For any record: <DocumentsPanel link={{ kind: "policy", id }} documents={await getDocuments(...)} />

export function DocumentsPanel({
  link,
  documents,
  canUpload,
  canArchive,
  title = "المرفقات",
  camera = true,
  previews,
}: {
  link: DocumentLink;
  documents: DocumentItem[];
  canUpload: boolean;
  canArchive: boolean;
  title?: string;
  camera?: boolean;
  /** Short-lived links to show photos whole on the page (by document id); others stay as tiles. */
  previews?: Record<string, string>;
}) {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  async function upload() {
    setPending(true);
    setError(null);
    const failed: File[] = [];
    const messages: string[] = [];
    // One at a time: each is its own request, under the 10 MB limit.
    for (const file of files) {
      const form = new FormData();
      form.set("file", file);
      form.set("kind", link.kind);
      form.set("id", link.id);
      const result = await uploadDocument(form);
      if (!result.ok) {
        failed.push(file);
        messages.push(`${file.name}: ${result.error.message}`);
      }
    }
    setPending(false);
    setFiles(failed);
    if (messages.length) setError(messages.join(" · "));
    router.refresh();
  }

  async function open(id: string) {
    setOpening(id);
    setError(null);
    // The tab opens on the click, so the browser doesn't block it; the link fills in after.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    const result = await openDocument(id);
    setOpening(null);
    if (!result.ok) {
      tab?.close();
      setError(result.error.message);
      return;
    }
    if (tab) tab.location.href = result.data.url;
    else window.location.assign(result.data.url);
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-heading">{title}</h2>

      {documents.length === 0 ? (
        <p className="text-muted">ما في ملفات مرفقة.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
          {documents.map((d) => {
            const Icon = d.mime === "application/pdf" ? FileText : ImageIcon;
            const preview = d.mime !== "application/pdf" ? previews?.[d.id] : undefined;
            return (
              <li key={d.id} className={`flex flex-col gap-3 rounded-[12px] border border-line bg-card p-3 ${preview ? "col-span-full" : ""}`}>
                {preview && (
                  // The whole photo, never cropped: as wide as it fits, its own height, at most most of the screen.
                  // eslint-disable-next-line @next/next/no-img-element -- a signed link from the private bucket
                  <img
                    src={preview}
                    alt={d.fileName}
                    className="mx-auto block h-auto max-h-[80vh] w-auto max-w-full rounded-small bg-ground object-contain"
                  />
                )}
                <div className="flex items-start gap-3">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-small bg-note-info-bg text-heading-2">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-start text-sm font-medium text-heading" title={d.fileName}>
                      {d.fileName}
                    </span>
                    <span className="block text-[12.5px] text-muted">
                      <span className="num">{formatBytes(d.sizeBytes)}</span> · {formatDate(d.createdAt)}
                      {d.createdBy && ` · ${d.createdBy}`}
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    pending={opening === d.id}
                    icon={<ExternalLink className="size-4" aria-hidden="true" />}
                    onClick={() => open(d.id)}
                  >
                    فتح
                  </Button>
                  {canArchive && (
                    <ConfirmInline
                      label="أرشفة"
                      confirmLabel="أرشفي الملف"
                      requireReason
                      reasonLabel="ليش؟"
                      warning="الملف بيختفي من هون، وبيضل محفوظ 90 يوم قبل ما ينمسح."
                      onConfirm={async (reason) => {
                        const result = await archiveDocument(d.id, reason);
                        if (!result.ok) return { ok: false, message: result.error.message };
                        router.refresh();
                        return { ok: true };
                      }}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {canUpload && (
        <div className="space-y-3">
          <FileDrop label="إرفاق ملف" files={files} onChange={setFiles} camera={camera} />
          {files.length > 0 && (
            <Button variant="primary" pending={pending} pendingLabel="جاري الرفع…" onClick={upload} icon={<Upload className="size-4" aria-hidden="true" />}>
              {files.length === 1 ? "ارفعي الملف" : `ارفعي ${files.length} ملفات`}
            </Button>
          )}
        </div>
      )}

      {error && (
        <Note tone="danger" role="alert">
          {error}
        </Note>
      )}
    </div>
  );
}

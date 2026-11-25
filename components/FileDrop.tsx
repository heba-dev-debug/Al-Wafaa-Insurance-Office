"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Camera, FileText, LoaderCircle, Upload, X } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { formatBytes, prepareFile } from "@/lib/images";

/**
 * Pick or drop photos and PDFs (receipts, policies, licenses). Photos are shrunk to WebP
 * before the form gets them (D-30). This only prepares the files; uploading is task 5.7.
 */
export function FileDrop({
  label,
  hint = "صور أو PDF. الصور بتتصغّر لحالها قبل الرفع.",
  files,
  onChange,
  multiple = true,
  camera = false,
  error,
}: {
  label: ReactNode;
  hint?: ReactNode;
  files: File[];
  onChange: (files: File[]) => void;
  multiple?: boolean;
  /** Adds a "تصوير" button that opens the phone camera. */
  camera?: boolean;
  error?: string | null;
}) {
  const id = useId();
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [working, setWorking] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  async function add(list: FileList | null) {
    if (!list || list.length === 0) return;
    setWorking(true);
    const picked = multiple ? Array.from(list) : [list[0]];
    const results = await Promise.all(picked.map(prepareFile));
    setWorking(false);
    const ok = results.flatMap((r) => (r.ok ? [r.file] : []));
    setProblems(results.flatMap((r) => (r.ok ? [] : [`${r.name}: ${r.message}`])));
    if (ok.length) onChange(multiple ? [...files, ...ok] : ok);
  }

  const shownError = error ?? (problems.length ? problems.join(" · ") : null);

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span id={`${id}-label`} className="text-[13.5px] font-medium text-text">
        {label}
      </span>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          add(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center gap-3 rounded-[12px] border border-dashed px-4 py-6 text-center transition-colors ${
          dragging ? "border-brand bg-note-info-bg" : "border-field-border bg-table-head"
        }`}
      >
        {working ? (
          <span className="flex items-center gap-2 text-muted" role="status">
            <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            جاري تجهيز الملفات…
          </span>
        ) : (
          <>
            <span className="hidden text-sm text-muted sm:block">سحب الملفات لهون، أو</span>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => pickRef.current?.click()}
                aria-describedby={`${id}-label`}
                className={buttonClass("secondary", "sm")}
              >
                <Upload className="size-4" aria-hidden="true" />
                اختيار ملف
              </button>
              {camera && (
                <button
                  type="button"
                  onClick={() => cameraRef.current?.click()}
                  aria-describedby={`${id}-label`}
                  className={buttonClass("secondary", "sm")}
                >
                  <Camera className="size-4" aria-hidden="true" />
                  تصوير
                </button>
              )}
            </div>
          </>
        )}
        <input
          ref={pickRef}
          type="file"
          accept="image/*,application/pdf"
          multiple={multiple}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
        {camera && (
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        )}
      </div>

      {shownError && (
        <span role="alert" className="text-[12.5px] font-medium text-danger">
          {shownError}
        </span>
      )}
      {hint && <span className="text-[12.5px] text-muted">{hint}</span>}

      {files.length > 0 && (
        <ul className="mt-1 flex flex-col gap-2" aria-label="الملفات المختارة">
          {files.map((file, i) => (
            <FileRow
              key={`${file.name}-${file.lastModified}-${i}`}
              file={file}
              onRemove={() => onChange(files.filter((_, j) => j !== i))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function FileRow({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => setUrl(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);

  return (
    <li className="flex items-center gap-3 rounded-control border border-line bg-card p-2 pe-1">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local preview of a picked file
        <img src={url} alt="" className="size-11 shrink-0 rounded-small bg-ground object-contain" />
      ) : (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-small bg-note-info-bg text-heading-2">
          <FileText className="size-5" aria-hidden="true" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block truncate text-start text-sm font-medium">
          {file.name}
        </span>
        <span className="num block text-start text-[12.5px] text-muted">{formatBytes(file.size)}</span>
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`إزالة ${file.name}`}
        className="flex size-11 shrink-0 items-center justify-center rounded-small text-muted hover:bg-danger-bg hover:text-danger"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}

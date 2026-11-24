"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Note } from "@/components/Note";
import { formatCount } from "@/lib/format";

// On every staff screen while an Excel file waits for approval (24/11): its customers and
// amounts aren't in the system yet, so the screens and the search look empty. Not on the
// import's own page, which says it there.

export function WaitingImportBanner({ job }: { job: { id: string; fileName: string; rows: number } }) {
  const path = usePathname();
  if (path.startsWith(`/import/${job.id}`)) return null;
  return (
    <div className="mb-6">
      <Note tone="warn" title="في ملف Excel لسا ما اعتمدتيه">
        «<span dir="auto">{job.fileName}</span>» فيه {formatCount(job.rows)} صف، بس ولا اسم ولا مبلغ منه دخل النظام لسا، عشان هيك
        البحث والأرقام فاضية.{" "}
        <Link href={`/import/${job.id}`} className="font-semibold underline">
          افتحيه واعتمديه
        </Link>
      </Note>
    </div>
  );
}

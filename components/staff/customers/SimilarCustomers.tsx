import Link from "next/link";
import { Users } from "lucide-react";
import { Button, buttonClass } from "@/components/Button";
import type { SimilarCustomer } from "@/lib/queries/types";

const REASON: Record<SimilarCustomer["reason"], string> = {
  identity: "نفس رقم الهوية",
  phone: "نفس رقم الهاتف",
  name: "اسم قريب",
};

/** "في عميل مشابه" on the side of the customer form (R-2, the approved design). */
export function SimilarCustomers({
  similar,
  onNotSame,
  mustDecide,
}: {
  similar: SimilarCustomer[];
  onNotSame: () => void;
  /** Saving was stopped because of them: the button saves anyway. */
  mustDecide: boolean;
}) {
  if (similar.length === 0) return null;
  return (
    <section
      role={mustDecide ? "alert" : "status"}
      className="flex flex-col gap-3 rounded-[12px] border border-note-warn-border bg-note-warn-bg p-4 text-note-warn-text"
    >
      <div className="flex items-center gap-2.5 font-medium">
        <Users className="size-5" strokeWidth={1.7} aria-hidden="true" />
        في عميل مشابه
      </div>
      <ul className="flex flex-col gap-3">
        {similar.map((s) => (
          <li key={s.id} className="flex flex-col gap-1.5 border-t border-note-warn-border pt-3 first:border-0 first:pt-0">
            <div>
              <b>{s.name}</b> <span className="num">({s.number})</span>
              {s.area && <span>، {s.area}</span>}
            </div>
            <div className="text-[12.5px]">
              {REASON[s.reason]}
              {s.phone && (
                <>
                  {" "}
                  · <span className="num">{s.phone}</span>
                </>
              )}
            </div>
            <Link href={`/customers/${s.id}`} target="_blank" className={`${buttonClass("secondary", "sm")} self-start`}>
              فتح ملفه
            </Link>
          </li>
        ))}
      </ul>
      <Button size="sm" variant={mustDecide ? "primary" : "secondary"} onClick={onNotSame} className="self-start">
        {mustDecide ? "مش نفس الشخص، احفظ" : "مش نفس الشخص"}
      </Button>
    </section>
  );
}

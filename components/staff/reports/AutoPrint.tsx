"use client";

import { useEffect } from "react";

/** Opens the print dialog once the page has drawn (7.6): «حفظ كـ PDF» from there. */
export function AutoPrint() {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, []);
  return (
    <button type="button" onClick={() => window.print()} className="print:hidden rounded-control border border-field-border bg-card px-4 py-2 font-medium text-heading">
      طباعة / حفظ كـ PDF
    </button>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { ArchiveView } from "@/components/staff/archive/ArchiveView";
import { findPaperRefs, getDocumentUrl, getDocuments, getLedgers } from "@/lib/queries/archive";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "الأرشيف والدفاتر · مكتب الوفاء" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Page({ searchParams }: PageProps<"/archive">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Archive searchParams={searchParams} />
    </Suspense>
  );
}

// The URL: ?ledger=<id>&pg=<ledger page>&receipt=<number>&customer=<name or number>&page=<results page>.
// ("page" is the results' paging, as in every list, so the ledger's page is "pg".)
async function Archive({ searchParams }: Pick<PageProps<"/archive">, "searchParams">) {
  const viewer = await requirePermission("archive");
  const query = await searchParams;
  const ledgerParam = one(query.ledger);
  const ledgerId = ledgerParam && UUID.test(ledgerParam) ? ledgerParam : "";
  const ledgerPage = Number(one(query.pg)) > 0 ? Math.floor(Number(one(query.pg))) : undefined;
  const receiptNo = one(query.receipt)?.trim().slice(0, 30) ?? "";
  const customer = one(query.customer)?.trim().slice(0, 100) ?? "";
  const pageNo = Number(one(query.page)) || 1;

  const searching = Boolean(ledgerId || ledgerPage || receiptNo || customer);
  const [ledgers, results] = await Promise.all([
    getLedgers(),
    searching ? findPaperRefs({ ledgerId, page: ledgerPage, receiptNo, customer, pageNo }) : null,
  ]);

  // One ledger page: its photo hangs on the page's first paper reference (D-29, D-30).
  const pageRef = ledgerId && ledgerPage ? results?.rows.find((r) => r.ledger.id === ledgerId && r.page === ledgerPage) : undefined;
  const photos = pageRef ? await getDocuments({ kind: "paper_ref", id: pageRef.id }) : [];
  const image = photos.find((d) => d.mime !== "application/pdf");
  const photoUrl = image ? await getDocumentUrl(image.id) : null;

  return (
    <ArchiveView
      page={pageRef ? { refId: pageRef.id, photos, photoUrl } : null}
      canArchive={viewer.role !== "followup"}
      ledgers={ledgers}
      results={results}
      query={query}
      filters={{ ledgerId, ledgerPage, receiptNo, customer }}
      canAdd={viewer.role !== "followup"}
    />
  );
}

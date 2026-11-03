import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StatementView } from "@/components/staff/finance/StatementView";
import { getCustomerStatement, getPaymentCustomer, getStatementTotals } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import type { PaymentMethod, StatementKindFilter } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "كشف حساب · مكتب الوفاء" };

const KINDS: StatementKindFilter[] = ["all", "payments", "receivables", "corrections"];
const METHODS: PaymentMethod[] = ["cash", "transfer", "cheque", "card"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default function Page({ params, searchParams }: PageProps<"/finance/statement/[customerId]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Statement params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Statement({
  params,
  searchParams,
}: Pick<PageProps<"/finance/statement/[customerId]">, "params" | "searchParams">) {
  await requirePermission("finance");
  const [{ customerId }, query] = await Promise.all([params, searchParams]);
  const customer = await getPaymentCustomer(customerId);
  if (!customer) notFound();

  // Anything unexpected in the URL falls back to the default instead of an error.
  const kindParam = one(query.kind);
  const kind: StatementKindFilter = KINDS.includes(kindParam as StatementKindFilter) ? (kindParam as StatementKindFilter) : "all";
  const from = DATE.test(one(query.from) ?? "") ? one(query.from)! : "";
  const to = DATE.test(one(query.to) ?? "") ? one(query.to)! : "";
  const methodParam = one(query.method);
  const method = METHODS.includes(methodParam as PaymentMethod) ? (methodParam as PaymentMethod) : "";
  const page = Number(one(query.page)) || 1;

  const [data, totals] = await Promise.all([
    getCustomerStatement(customer.id, { kind, from, to, method: method || undefined, page }),
    getStatementTotals(customer.id),
  ]);

  return <StatementView customer={customer} totals={totals} data={data} query={query} kind={kind} from={from} to={to} method={method} />;
}

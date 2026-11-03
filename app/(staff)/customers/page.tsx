import { Suspense } from "react";
import type { Metadata } from "next";
import { CustomersView } from "@/components/staff/customers/CustomersView";
import { CUSTOMER_FILTERS, CUSTOMER_SORTS, getCustomers } from "@/lib/queries/customers";
import { requirePermission } from "@/lib/queries/session";
import type { CustomerFilter, CustomerSort } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "العملاء · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/customers">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Customers searchParams={searchParams} />
    </Suspense>
  );
}

async function Customers({ searchParams }: Pick<PageProps<"/customers">, "searchParams">) {
  const viewer = await requirePermission("customers");
  const query = await searchParams;

  // Anything unexpected in the URL falls back to the default instead of an error.
  const q = one(query.q)?.trim().slice(0, 100) ?? "";
  const filterParam = one(query.filter);
  const filter: CustomerFilter = CUSTOMER_FILTERS.includes(filterParam as CustomerFilter) ? (filterParam as CustomerFilter) : "all";
  const sortParam = one(query.sort);
  const sort: CustomerSort = CUSTOMER_SORTS.includes(sortParam as CustomerSort) ? (sortParam as CustomerSort) : "number";
  const dir = one(query.dir) === "asc" ? "asc" : "desc";
  const page = Number(one(query.page)) || 1;

  const data = await getCustomers({ q, filter, sort, dir, page });

  return (
    <CustomersView
      data={data}
      query={query}
      q={q}
      filter={filter}
      sort={sort}
      dir={dir}
      canAdd={viewer.role !== "followup"}
    />
  );
}

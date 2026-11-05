import type { CashAmount, Money, PaymentMethod } from "@/lib/queries/types";

// The cashbox's amounts (5.5): the database keeps them as { method: { currency: "amount" } }.

export type DbAmounts = Record<string, Record<string, string>>;

export const METHOD_ORDER: PaymentMethod[] = ["cash", "cheque", "transfer", "card"];

/** { cash: { ILS: "1250.00" } } → [{ method: "cash", amount: { "1250.00", ILS } }], cash first. */
export function cashAmounts(value: DbAmounts | null | undefined): CashAmount[] {
  return Object.entries(value ?? {})
    .flatMap(([method, byCurrency]) =>
      Object.entries(byCurrency).map(([currency, amount]) => ({
        method: method as PaymentMethod,
        amount: { amount, currency: currency as Money["currency"] },
      })),
    )
    .sort(
      (a, b) =>
        METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method) || a.amount.currency.localeCompare(b.amount.currency),
    );
}

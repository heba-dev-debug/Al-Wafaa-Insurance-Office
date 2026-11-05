// What every server action returns (the contract, task 1.16). Copied from docs/DATABASE.md.

import type { SimilarCustomer } from "@/lib/queries/types";

export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      // message in Arabic, ready to show. similar comes with duplicate_customer (4.2).
      error: { code: ActionErrorCode; message: string; field?: string; similar?: SimilarCustomer[] };
    };

export type ActionErrorCode =
  | "not_implemented"
  | "invalid_input"
  | "invalid_phone"
  | "forbidden"
  | "not_found"
  | "duplicate_customer" // a similar customer exists and someone has to decide
  | "duplicate_receipt" // the receipt number is already used in the same book
  | "overpayment" // the payment is more than what is left
  | "currency_mismatch"
  | "future_date"
  | "already_renewed"
  | "already_reversed"
  | "already_closed" // the day's cashbox was closed already (D-39)
  | "stale" // someone changed the record at the same time; reload
  | "rate_limited"
  | "wrong_credentials"
  | "account_locked" // 5 wrong tries: locked for 15 minutes (D-26)
  | "account_disabled" // the manager switched the account off (D-25)
  | "mfa_required"
  | "unknown";

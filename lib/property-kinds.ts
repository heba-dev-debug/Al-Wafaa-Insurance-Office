import type { PropertyInput } from "@/lib/actions/assets";

// The kinds of property a policy can cover (4.5), shared by server and client components. It lives
// here, not in a "use client" file: a server component importing a plain value from one gets a
// client reference instead of the array (that broke the policy page of every property policy).
export const PROPERTY_KINDS: { value: PropertyInput["kind"]; label: string }[] = [
  { value: "house", label: "منزل" },
  { value: "apartment", label: "شقة" },
  { value: "shop", label: "محل" },
  { value: "building", label: "مبنى" },
  { value: "land", label: "أرض" },
  { value: "warehouse", label: "مخزن" },
  { value: "other", label: "غيره" },
];

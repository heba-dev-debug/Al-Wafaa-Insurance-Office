import { notFound } from "next/navigation";
import { requireEnv } from "@/lib/env";

// Lets the team see the error pages (task 0.11): /dev/throw?kind=env | boom | missing. Not in production.
export default async function Page({ searchParams }: PageProps<"/dev/throw">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { kind } = await searchParams;
  if (kind === "missing") notFound();
  if (kind === "env") requireEnv("SUPABASE_SECRET_KEY");
  throw new Error("Test error from /dev/throw");
}

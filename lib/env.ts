// Required settings from .env.local (see .env.example and docs/ACCOUNTS.md).
// Values never get logged or shown, only the names of the missing ones.

export const REQUIRED_ENV = {
  public: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
  server: ["SUPABASE_SECRET_KEY"],
} as const;

export type EnvName = (typeof REQUIRED_ENV)[keyof typeof REQUIRED_ENV][number];

/** Marks the error so the error pages can explain it instead of a generic message. */
export const MISSING_ENV_MARK = "[missing-env]";

export function getMissingEnv(names: readonly EnvName[] = [...REQUIRED_ENV.public, ...REQUIRED_ENV.server]) {
  return names.filter((name) => !process.env[name]?.trim());
}

/**
 * Read a setting, or stop with a clear message naming what is missing.
 * lib/supabase/* (task 0.6) reads its keys through this.
 */
export function requireEnv(name: EnvName): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `${MISSING_ENV_MARK} ${name} is not set. Copy .env.example to .env.local and fill it from the shared vault (docs/ACCOUNTS.md), then restart npm run dev.`,
    );
  }
  return value;
}

/** Pulls the missing name back out of an error thrown by requireEnv (only visible in development). */
export function missingEnvFrom(error: unknown): string | null {
  if (!(error instanceof Error) || !error.message.startsWith(MISSING_ENV_MARK)) return null;
  return error.message.slice(MISSING_ENV_MARK.length).trim().split(" ")[0] ?? null;
}

import { getMissingEnv } from "@/lib/env";

// Runs once when the server starts: say right away which settings are missing,
// instead of failing later on the first page that needs them (task 0.11).
export function register() {
  const missing = getMissingEnv();
  if (missing.length === 0) return;
  console.warn(
    [
      "",
      "⚠️  Missing settings in .env.local:",
      ...missing.map((name) => `   - ${name}`),
      "   Copy .env.example to .env.local and fill it from the shared vault (docs/ACCOUNTS.md).",
      "   Pages that need the database will show an error until then.",
      "",
    ].join("\n"),
  );
}

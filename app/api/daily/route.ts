import { runPush, runRates } from "@/lib/daily";

// The morning job's door (D-48, D-49). Only .github/workflows/daily.yml calls it, with the
// secret CRON_SECRET; anyone else gets 401. ?task=rates|push|all (all by default).

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const given = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 32 || !(await sameText(given, `Bearer ${secret}`))) {
    return new Response("unauthorized", { status: 401 });
  }
  const task = new URL(request.url).searchParams.get("task") ?? "all";
  const site = new URL(request.url).origin;
  const result: Record<string, unknown> = {};
  let ok = true;
  if (task === "rates" || task === "all") {
    try {
      result.rates = await runRates();
    } catch (e) {
      ok = false;
      result.rates = { error: String(e).slice(0, 300) };
    }
  }
  if (task === "push" || task === "all") {
    try {
      result.push = await runPush(site);
    } catch (e) {
      ok = false;
      result.push = { error: String(e).slice(0, 300) };
    }
  }
  return Response.json(result, { status: ok ? 200 : 500 });
}

/** Compares two strings in the same time whatever they hold, so the secret can't be guessed by timing. */
async function sameText(a: string, b: string) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

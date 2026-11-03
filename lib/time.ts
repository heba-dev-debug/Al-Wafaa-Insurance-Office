import { TZ } from "@/lib/format";

/**
 * "2026-10-20T11:05" typed in Palestine (a datetime-local box) → the moment, as ISO.
 * Works across summer time: it asks Intl for Palestine's offset at that moment (D-12).
 * Returns null for anything that isn't a date and time.
 */
export function hebronLocalToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // Guess with the offset at the wall time, then correct once with the offset at the result.
  let at = wall - offsetMs(wall);
  at = wall - offsetMs(at);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

function offsetMs(utc: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(utc));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return asUtc - Math.floor(utc / 60000) * 60000;
}

// Reading Excel in the browser (8.3, D-31): the file can be big, so it never goes through the
// server to be read. SheetJS is loaded only on this screen.

import type { WorkBook } from "xlsx";

export type SheetData = {
  headers: string[];
  /** Each data row with its row number as Excel shows it, empty cells left out. */
  rows: { rowNo: number; raw: Record<string, string> }[];
};

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function readWorkbook(buffer: ArrayBuffer, fileName: string): Promise<WorkBook> {
  const XLSX = await import("xlsx");
  if (fileName.toLowerCase().endsWith(".csv")) {
    // CSV is plain text: UTF-8, or Windows Arabic (1256) when Excel saved it the old way. Its
    // cells stay text, so "03/04/2026" doesn't become an American date here; the database reads
    // dates day first (DATA-IMPORT.md 4).
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder("windows-1256").decode(buffer);
    }
    return XLSX.read(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, { type: "string", dense: true, raw: true });
  }
  return XLSX.read(buffer, { type: "array", dense: true, cellDates: false });
}

/** A cell as text. Numbers at Excel's own 15 digits (what Excel shows), dates as Excel's day number. */
function cellText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? String(Number(v.toPrecision(15))) : null;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return v.toISOString();
  const s = String(v).trim();
  return s === "" ? null : s;
}

export async function readSheet(wb: WorkBook, name: string): Promise<SheetData> {
  const XLSX = await import("xlsx");
  const ws = wb.Sheets[name];
  if (!ws || !ws["!ref"]) return { headers: [], rows: [] };
  const start = XLSX.utils.decode_range(ws["!ref"]).s.r;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });

  // A merged cell (a ledger page number over its rows) holds its value in its first cell only:
  // every row it covers gets it.
  const col0 = XLSX.utils.decode_range(ws["!ref"]).s.c;
  for (const m of ws["!merges"] ?? []) {
    const top = grid[m.s.r - start]?.[m.s.c - col0];
    if (top === null || top === undefined) continue;
    for (let r = m.s.r; r <= m.e.r; r++) {
      const row = grid[r - start];
      if (!row) continue;
      for (let c = m.s.c - col0; c <= m.e.c - col0; c++) if (row[c] === null || row[c] === undefined) row[c] = top;
    }
  }

  // The header row: the first one with at least two filled cells (titles above it are skipped).
  const h = grid.findIndex((r) => r.filter((c) => cellText(c) !== null).length >= 2);
  if (h < 0) return { headers: [], rows: [] };
  const seen = new Map<string, number>();
  const headers = grid[h].map((c, i) => {
    const base = cellText(c) ?? `عمود ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });

  const rows: SheetData["rows"] = [];
  for (let i = h + 1; i < grid.length; i++) {
    const raw: Record<string, string> = {};
    grid[i].forEach((c, j) => {
      const t = cellText(c);
      if (t !== null && headers[j] !== undefined) raw[headers[j]] = t.slice(0, 2000);
    });
    if (Object.keys(raw).length) rows.push({ rowNo: start + i + 1, raw });
  }
  return { headers, rows };
}

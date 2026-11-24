"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Search } from "lucide-react";
import { findInWaitingImport } from "@/lib/actions/import";
import { searchAll } from "@/lib/actions/search";
import type { SearchKind, SearchResult } from "@/lib/queries/types";

// The search box at the top of every staff screen (7.1, D-34): 300 ms after the last key, the
// results in groups (customers, vehicles, policies, licenses, payments, ledgers). Arrows and
// Enter work; Escape closes. Each kind shows only what the person may see (the server decides).

const GROUPS: { kinds: SearchKind[]; label: string }[] = [
  { kinds: ["customer"], label: "العملاء" },
  { kinds: ["vehicle"], label: "المركبات" },
  { kinds: ["policy"], label: "البوالص" },
  { kinds: ["vehicle_license", "personal_license"], label: "الرخص" },
  { kinds: ["payment"], label: "الدفعات" },
  { kinds: ["ledger"], label: "الدفاتر" },
];

export function GlobalSearch() {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pending, setPending] = useState(false);
  const [searched, setSearched] = useState("");
  // Nothing found but the name is in a file not approved yet (24/11).
  const [waiting, setWaiting] = useState<{ jobId: string; count: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef("");

  useEffect(() => {
    const query = q.trim();
    // Shorter than 2 letters: nothing to search; the list is hidden (showList), old results unseen.
    if (query.length < 2) return;
    const timer = setTimeout(async () => {
      latest.current = query;
      setPending(true);
      const found = await searchAll(query);
      const inFile = found.length === 0 ? await findInWaitingImport(query) : null;
      // Only the answer to the last thing typed.
      if (latest.current !== query) return;
      setWaiting(inFile);
      setPending(false);
      setResults(found);
      setSearched(query);
      // One result: Enter opens it. Several (similar names): nothing is picked for the person;
      // they choose with the arrows or a click.
      setActive(found.length === 1 ? 0 : -1);
      setOpen(true);
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  // Close when clicking outside.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // The flat order the arrows walk through, group by group.
  const ordered = GROUPS.flatMap((g) => results.filter((r) => g.kinds.includes(r.kind)));

  function go(r: SearchResult) {
    setOpen(false);
    setQ("");
    setResults([]);
    router.push(r.href);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!open || ordered.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % ordered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a <= 0 ? ordered.length - 1 : a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0) go(ordered[active]);
    }
  }

  const showList = open && q.trim().length >= 2 && searched !== "";

  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <label className="flex min-h-[46px] items-center gap-2.5 rounded-[12px] border border-search-border bg-card px-3.5 text-muted focus-within:border-brand">
        {pending ? (
          <LoaderCircle className="size-5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <Search className="size-5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
        )}
        <span className="sr-only">بحث بكل النظام</span>
        <input
          type="search"
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="ابحث بكل النظام: اسم، هاتف، رقم لوحة، بوليصة، سند، أو دفتر وصفحة"
          className="min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-muted"
        />
      </label>

      {showList && (
        <div
          id={listId}
          role="listbox"
          aria-label="نتائج البحث"
          className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[70vh] overflow-y-auto rounded-card border border-line bg-card py-2 shadow-lg"
        >
          {ordered.length === 0 ? (
            waiting ? (
              <div className="px-4 py-3">
                <p className="text-muted">ما في نتائج لـ «{searched}» بالنظام.</p>
                <p className="mt-1 font-medium text-warn">
                  {waiting.count > 0 ? `«${searched}» موجود بملف Excel لسا ما اعتمدتيه.` : "في ملف Excel لسا ما اعتمدتيه."}{" "}
                  <a href={`/import/${waiting.jobId}`} className="underline" onClick={() => setOpen(false)}>
                    افتحيه واعتمديه
                  </a>
                </p>
              </div>
            ) : (
              <p className="px-4 py-3 text-muted">ما في نتائج لـ «{searched}». جرّبي الاسم، الهاتف، اللوحة، أو «دفتر 7 ص 32».</p>
            )
          ) : (
            GROUPS.map((g) => {
              const items = ordered.filter((r) => g.kinds.includes(r.kind));
              if (items.length === 0) return null;
              return (
                <div key={g.label} role="group" aria-label={g.label}>
                  <div className="px-4 pt-2 pb-1 text-[12.5px] font-semibold text-muted">{g.label}</div>
                  {items.map((r) => {
                    const i = ordered.indexOf(r);
                    return (
                      <div
                        key={`${r.kind}-${r.id}`}
                        id={`${listId}-${i}`}
                        role="option"
                        aria-selected={i === active}
                        onMouseEnter={() => setActive(i)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          go(r);
                        }}
                        className={`cursor-pointer px-4 py-2 ${i === active ? "bg-table-head" : ""}`}
                      >
                        <div className="font-medium text-heading">
                          <bdi>{r.title}</bdi>
                        </div>
                        {r.subtitle && (
                          <div className="text-[12.5px] text-muted">
                            <bdi>{r.subtitle}</bdi>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
          <div className="mt-1 border-t border-line-2 px-4 pt-2">
            <a
              href="/search"
              onMouseDown={(e) => {
                e.preventDefault();
                setOpen(false);
                router.push("/search");
              }}
              className="text-sm text-heading-2 underline"
            >
              البحث المتقدم: أكثر من معيار مع بعض
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

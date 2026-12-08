"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * "Pay now" / "Receive now" from O/S Payable / O/S Receivable (owner 2026-12-07): the report opens the new Payable / Receivable with
 * `?<party>=<id>&ids=<id,id,…>`; the page loads that party's outstanding documents (the same API as the picker dialog, so the
 * server still decides what can be settled) and puts the matching ones in the table. Only one vendor / customer per hand-off.
 */
export const PREFILL_IDS_KEY = "ids";
/** Same cap as a document's lines; extra ids are ignored. */
export const PREFILL_MAX_IDS = 100;
/** Pages of 50 read while looking for the ids (≤ 500 documents per party). */
export const PREFILL_MAX_PAGES = 10;

export type PartyKey = "vendorId" | "customerId";
export type Prefill = { partyId: string; ids: string[] };

const ID = /^[A-Za-z0-9-]{1,64}$/;

/** The hand-off from the URL, or null when absent / malformed. */
export function parsePrefill(params: Pick<URLSearchParams, "get"> | null, partyKey: PartyKey): Prefill | null {
  const partyId = params?.get(partyKey) ?? "";
  const raw = params?.get(PREFILL_IDS_KEY) ?? "";
  if (!ID.test(partyId) || !raw) return null;
  const ids = [...new Set(raw.split(",").filter((id) => ID.test(id)))].slice(0, PREFILL_MAX_IDS);
  return ids.length ? { partyId, ids } : null;
}

/** The link the report's button opens. */
export function prefillHref(base: string, partyKey: PartyKey, partyId: string, ids: readonly string[]): string {
  const params = new URLSearchParams({ [partyKey]: partyId, [PREFILL_IDS_KEY]: ids.slice(0, PREFILL_MAX_IDS).join(",") });
  return `${base}?${params.toString()}`;
}

/** The selected rows' single party, or null when the selection is empty or mixes parties. */
export function singleParty<T>(rows: Iterable<T>, partyOf: (row: T) => string): string | null {
  let party: string | null = null;
  for (const row of rows) {
    const current = partyOf(row);
    if (party === null) party = current;
    else if (party !== current) return null;
  }
  return party;
}

type Page<T> = { items: readonly T[]; nextCursor?: string | null };

/** Reads the party's outstanding pages until every id is found (or the pages / cap run out); order follows `ids`. */
export async function collectOutstanding<T>(ids: readonly string[], rowId: (row: T) => string, fetchPage: (cursor: string | null) => Promise<Page<T>>, maxPages = PREFILL_MAX_PAGES): Promise<{ rows: T[]; missing: number }> {
  const wanted = new Set(ids);
  const found = new Map<string, T>();
  let cursor: string | null = null;
  for (let page = 0; page < maxPages && found.size < wanted.size; page += 1) {
    const result: Page<T> = await fetchPage(cursor);
    for (const row of result.items) if (wanted.has(rowId(row))) found.set(rowId(row), row);
    cursor = result.nextCursor ?? null;
    if (!cursor) break;
  }
  const rows = ids.flatMap((id) => (found.has(id) ? [found.get(id) as T] : []));
  return { rows, missing: wanted.size - rows.length };
}

/** Toast after the hand-off. */
export function prefillToast(added: number, missing: number, documents: string): string {
  const base = `Added ${added} ${documents}${added === 1 ? "" : "s"}`;
  if (!missing) return `${base}.`;
  return `${base}. ${missing} ${missing === 1 ? "is" : "are"} no longer outstanding or waiting for approval, so ${missing === 1 ? "it was" : "they were"} not added.`;
}

export const PREFILL_FAILED = "Couldn't load the selected documents. Use the Outstanding button to add them.";

/**
 * Runs the hand-off once per URL on a new document: `apply` gets the party and the found rows (it may ask before replacing lines);
 * the query is then removed so a reload or tab switch does not add them again.
 */
export function useOutstandingPrefill<T>({
  enabled,
  partyKey,
  rowId,
  fetchPage,
  apply,
  onError,
}: {
  enabled: boolean;
  partyKey: PartyKey;
  rowId: (row: T) => string;
  fetchPage: (partyId: string, cursor: string | null) => Promise<Page<T>>;
  apply: (partyId: string, rows: T[], missing: number) => void | Promise<void>;
  onError: () => void;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const handled = useRef<string | null>(null);
  const latest = useRef({ rowId, fetchPage, apply, onError });
  useEffect(() => {
    latest.current = { rowId, fetchPage, apply, onError };
  });
  const key = params?.toString() ?? "";
  useEffect(() => {
    if (!enabled || handled.current === key) return;
    const prefill = parsePrefill(params, partyKey);
    if (!prefill) return;
    handled.current = key;
    const { rowId: idOf, fetchPage: fetcher, apply: run, onError: fail } = latest.current;
    void (async () => {
      try {
        const { rows, missing } = await collectOutstanding(prefill.ids, idOf, (cursor) => fetcher(prefill.partyId, cursor));
        await run(prefill.partyId, rows, missing);
      } catch {
        fail();
      } finally {
        if (pathname) router.replace(pathname);
      }
    })();
  }, [enabled, key, params, partyKey, pathname, router]);
}

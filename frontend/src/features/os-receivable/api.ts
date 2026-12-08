"use client";

import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { INVENTORY_QUERY_KEY } from "@/features/inventory/query-keys";
import { memoOutstandingAccess } from "@/features/memo-outstanding-vendor/api";
import { can, type PermissionMine } from "@/features/partner/access";
import { authTrpc } from "@/lib/auth-trpc";
import { inventoryRequest, type InventoryClientDeps } from "@/lib/inventory-client";
import { isCallerLicenseCode, readDomainError, retryTransient } from "@/lib/trpc-error";
import {
  BUSY_ERROR,
  LIST_ERROR,
  OS_RECEIVABLE_MENU_KEY,
  RANGE_INCOMPLETE,
  RANGE_MAX_DAYS,
  RECEIVABLE_MENU_KEY,
  RECEIVABLE_SALES_MAX,
  RECEIVABLES_STALE_MS,
  SALE_MENU_KEY,
  toQuery,
  type DueRange,
  type ListState,
} from "./model";
import { osReceivableHistorySchema, osReceivableOptionsSchema, osReceivablePageSchema, type OsReceivableHistory, type SaleHistory } from "./types";

/**
 * os-receivable FE-OR-004 / FE-OR-014 (SA revision 2 api-contract, ADR-0063 R2): the read-only O/S Receivable calls on the inventory REST
 * client (`/api/inventory/v1/os-receivable`) and their TanStack Query hooks. Status counts and totals come inside `rows`
 * (`summary`); there is no separate summary call. Keys sit under the inventory root, so a `sale` / `receivable` notification
 * (features/notifications/api.ts) invalidates this report too.
 */

const KEY = [...INVENTORY_QUERY_KEY, "os-receivable"] as const;
export const osReceivableKeys = {
  all: KEY,
  /** Options of a Due range (`{}` without one): the customer list depends on the range (rev 2). */
  options: (range: DueRange | null) => [...KEY, "options", range ?? {}] as const,
  rows: (state: ListState) => [...KEY, "rows", state] as const,
  /** The open rows' read (sorted ids); per-Sale entries below hold what it fetched for 30 s. */
  open: (saleIds: readonly string[]) => [...KEY, "receivables", "open", saleIds] as const,
  sale: (saleId: string) => [...KEY, "receivables", "sale", saleId] as const,
};

const base = "/os-receivable";

/** The raw calls (one per contract route). `deps` lets the tests use a controlled fetch. */
export function osReceivableCalls(deps: InventoryClientDeps = {}) {
  return {
    options: (range: DueRange | null, signal?: AbortSignal) => inventoryRequest(`${base}/options`, { query: range ? { dueFrom: range.dueFrom, dueTo: range.dueTo } : undefined, schema: osReceivableOptionsSchema, signal }, deps),
    rows: (state: ListState, signal?: AbortSignal) => inventoryRequest(`${base}/rows`, { query: toQuery(state), schema: osReceivablePageSchema, signal }, deps),
    receivables: (saleIds: readonly string[], signal?: AbortSignal) => {
      if (saleIds.length === 0 || saleIds.length > RECEIVABLE_SALES_MAX) throw new RangeError(`saleIds must hold 1..${RECEIVABLE_SALES_MAX} ids`);
      return inventoryRequest(`${base}/receivables`, { query: { saleIds: saleIds.join(",") }, schema: osReceivableHistorySchema, signal }, deps);
    },
  };
}

export const osReceivableApi = osReceivableCalls();

export type FetchReceivables = (saleIds: string[]) => Promise<OsReceivableHistory>;

/**
 * Receivables of the given Sales, keyed by Sale. A Sale fetched within the last 30 s (and not invalidated) is not fetched
 * again; the rest go in calls of at most 25 Sales. A Sale the server omitted (no longer listed) is cached as empty.
 */
export async function loadReceivables(client: QueryClient, ids: readonly string[], fetchReceivables: FetchReceivables, now = Date.now()): Promise<Map<string, SaleHistory>> {
  const unique = [...new Set(ids)];
  const fresh = (id: string) => {
    const state = client.getQueryState<SaleHistory>(osReceivableKeys.sale(id));
    return state?.data !== undefined && !state.isInvalidated && now - state.dataUpdatedAt < RECEIVABLES_STALE_MS;
  };
  const missing = unique.filter((id) => !fresh(id));
  for (let start = 0; start < missing.length; start += RECEIVABLE_SALES_MAX) {
    const chunk = missing.slice(start, start + RECEIVABLE_SALES_MAX);
    const { items } = await fetchReceivables(chunk);
    const bySale = new Map(items.map((entry) => [entry.saleId, { receivables: entry.receivables, truncated: entry.truncated }]));
    for (const id of chunk) client.setQueryData<SaleHistory>(osReceivableKeys.sale(id), bySale.get(id) ?? { receivables: [], truncated: false }, { updatedAt: now });
  }
  return new Map(unique.map((id) => [id, client.getQueryData<SaleHistory>(osReceivableKeys.sale(id)) ?? { receivables: [], truncated: false }]));
}

// ---- permissions (UX only; the server checks outstanding-receivable:VIEW on every call) ----

export type OsReceivableAccess = {
  view: boolean;
  print: boolean;
  excel: boolean;
  /** Sale no. is a link only with Sale VIEW, else plain text. */
  saleView: boolean;
  /** Receivable no. is a link only with Receivable VIEW, else plain text. */
  receivableView: boolean;
};

export function osReceivableAccess(mine: PermissionMine | undefined): OsReceivableAccess {
  const access = memoOutstandingAccess(mine, OS_RECEIVABLE_MENU_KEY);
  return { ...access, saleView: mine ? can(mine, SALE_MENU_KEY, "VIEW") : false, receivableView: mine ? can(mine, RECEIVABLE_MENU_KEY, "VIEW") : false };
}

export function useOsReceivableAccess(): OsReceivableAccess | undefined {
  const mine = authTrpc.permission.mine.useQuery(undefined, { staleTime: 30_000, retry: false });
  return mine.data ? osReceivableAccess(mine.data) : undefined;
}

// ---- hooks ----

const reads = { retry: retryTransient } as const;

/** Customers of the applied Due range; the previous list stays while another range loads. */
export function useOsReceivableOptions(range: DueRange | null, enabled: boolean) {
  return useQuery({
    queryKey: osReceivableKeys.options(range),
    queryFn: ({ signal }) => osReceivableApi.options(range, signal),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    enabled,
    ...reads,
  });
}

/** List page + summary: 15 s fresh, the previous page stays visible while the next one loads. */
export function useOsReceivableRows(state: ListState, enabled: boolean) {
  return useQuery({
    queryKey: osReceivableKeys.rows(state),
    queryFn: ({ signal }) => osReceivableApi.rows(state, signal),
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    enabled,
    ...reads,
  });
}

/** Receivables of the open rows: one batched call for the rows not cached in the last 30 s. */
export function useSaleReceivables(saleIds: readonly string[], fetchReceivables: FetchReceivables = (ids) => osReceivableApi.receivables(ids)) {
  const client = useQueryClient();
  const sorted = [...new Set(saleIds)].sort();
  return useQuery({
    queryKey: osReceivableKeys.open(sorted),
    queryFn: () => loadReceivables(client, sorted, fetchReceivables),
    enabled: sorted.length > 0,
    staleTime: RECEIVABLES_STALE_MS,
    gcTime: RECEIVABLES_STALE_MS,
    placeholderData: keepPreviousData,
    ...reads,
  });
}

/** Refresh: options, list, summary and open expansions again (cached receivables are invalidated, so they reload). */
export function useRefreshOsReceivable() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: osReceivableKeys.all }), [client]);
}

// ---- errors (api-contract / error-handling codes) ----

export const isPermissionDenied = (error: unknown) => readDomainError(error).domainCode === "PERMISSION_DENIED";

const RANGE_FIELD_TEXT: Readonly<Record<string, string>> = {
  required: RANGE_INCOMPLETE,
  before_from: "Due from must be on or before Due to.",
  range_too_long: `Choose a range of ${RANGE_MAX_DAYS} days or less.`,
};

/** A 422 on `dueFrom` / `dueTo` (api-contract rev 2) as the text shown under the Due range; `null` for anything else. */
export function rangeFieldError(error: unknown): string | null {
  const { domainCode, fieldErrors } = readDomainError(error);
  if (domainCode !== "VALIDATION_ERROR") return null;
  const field = fieldErrors.find((entry) => entry.path === "dueFrom" || entry.path === "dueTo");
  if (!field) return null;
  return Object.hasOwn(RANGE_FIELD_TEXT, field.code) ? RANGE_FIELD_TEXT[field.code] : "Check the due dates.";
}

/** Inline banner text of a failed read; PERMISSION_DENIED is shown as the no-access text instead. Never an id or a stack. */
export function loadErrorMessage(error: unknown): string {
  const { domainCode } = readDomainError(error);
  if (domainCode === "UNAUTHORIZED") return "Your session has ended. Sign in again.";
  if (domainCode === "AUTHORIZATION_UNAVAILABLE" || domainCode === "AUTH_UNAVAILABLE") return "Couldn't check your access right now. Try again.";
  if (isCallerLicenseCode(domainCode)) return "Your license doesn't allow this page right now.";
  if (domainCode === "VALIDATION_ERROR") return rangeFieldError(error) ?? "Some filters aren't valid. Check them and try again.";
  if (domainCode === "OS_RECEIVABLE_BUSY") return BUSY_ERROR;
  if (domainCode === "OS_RECEIVABLE_TIMEOUT") return "Took too long. Narrow the search or filters.";
  if (domainCode === "SERVICE_UNAVAILABLE" || domainCode === "NETWORK_ERROR") return `${LIST_ERROR} The inventory service can't be reached.`;
  return LIST_ERROR;
}

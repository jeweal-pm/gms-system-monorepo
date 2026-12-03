"use client";

import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { memoOutstandingAccess } from "@/features/memo-outstanding-vendor/api";
import { can, type PermissionMine } from "@/features/partner/access";
import { authTrpc } from "@/lib/auth-trpc";
import { masterTrpc } from "@/lib/master-trpc";
import { isCallerLicenseCode, readDomainError, retryTransient } from "@/lib/trpc-error";
import {
  BUSY_ERROR,
  LIST_ERROR,
  OS_PAYABLE_MENU_KEY,
  OS_PAYABLE_QUERY_KEY,
  PAYABLE_MENU_KEY,
  PAYABLE_PURCHASES_MAX,
  PAYABLES_STALE_MS,
  PURCHASE_MENU_KEY,
  toInput,
  type ListState,
  type OsPayableRowsInput,
} from "./model";
import { osPayableHistorySchema, osPayableOptionsSchema, osPayablePageSchema, type OsPayableHistory, type OsPayableOptions, type OsPayablePage, type PurchaseHistory } from "./types";

/**
 * os-payable FE-OP-004 (SA revision 1 api-contract, ADR-0064, Q-OP-23): the read-only O/S Payable reads are master tRPC
 * queries `osPayable.{options,rows,payables}` on `/api/master/trpc`, called through the typed `masterTrpc` client and cached
 * by TanStack Query under `["master","os-payable",…]` (not the tRPC-generated keys) so Refresh, the per-Purchase payables
 * cache and the `payable` / `purchase` notifications (features/notifications/api.ts, FE-OP-010) address one root. Every
 * answer is parsed with the Zod schemas of types.ts. Counts and totals arrive in `rows.summary`; there is no summary call.
 */

const KEY = OS_PAYABLE_QUERY_KEY;
export const osPayableKeys = {
  all: KEY,
  options: () => [...KEY, "options"] as const,
  rows: (state: ListState) => [...KEY, "rows", state] as const,
  /** The open rows' read (sorted ids); per-Purchase entries below hold what it fetched for 30 s. */
  open: (purchaseIds: readonly string[]) => [...KEY, "payables", "open", purchaseIds] as const,
  purchase: (purchaseId: string) => [...KEY, "payables", "purchase", purchaseId] as const,
};

/** The three procedures as the typed master client exposes them (tests pass an in-memory implementation). */
export type OsPayableTransport = {
  options: (signal?: AbortSignal) => Promise<unknown>;
  rows: (input: OsPayableRowsInput, signal?: AbortSignal) => Promise<unknown>;
  payables: (input: { purchaseIds: string[] }, signal?: AbortSignal) => Promise<unknown>;
};

export type OsPayableCalls = {
  options: (signal?: AbortSignal) => Promise<OsPayableOptions>;
  rows: (state: ListState, signal?: AbortSignal) => Promise<OsPayablePage>;
  payables: (purchaseIds: readonly string[], signal?: AbortSignal) => Promise<OsPayableHistory>;
};

/** Bounded, parsed calls over a transport: `rows` sends the strict contract input, `payables` 1..25 ids. */
export function osPayableCalls(transport: OsPayableTransport): OsPayableCalls {
  return {
    options: async (signal) => osPayableOptionsSchema.parse(await transport.options(signal)),
    rows: async (state, signal) => osPayablePageSchema.parse(await transport.rows(toInput(state), signal)),
    payables: (purchaseIds, signal) => {
      if (purchaseIds.length === 0 || purchaseIds.length > PAYABLE_PURCHASES_MAX) throw new RangeError(`purchaseIds must hold 1..${PAYABLE_PURCHASES_MAX} ids`);
      return transport.payables({ purchaseIds: [...purchaseIds] }, signal).then((body) => osPayableHistorySchema.parse(body));
    },
  };
}

/** The calls on the app's master tRPC client (batched `httpBatchLink`, cookie session). */
export function useOsPayableCalls(): OsPayableCalls {
  const utils = masterTrpc.useUtils();
  return useMemo(
    () =>
      osPayableCalls({
        options: (signal) => utils.client.osPayable.options.query(undefined, { signal }),
        rows: (input, signal) => utils.client.osPayable.rows.query(input, { signal }),
        payables: (input, signal) => utils.client.osPayable.payables.query(input, { signal }),
      }),
    [utils],
  );
}

export type FetchPayables = (purchaseIds: string[]) => Promise<OsPayableHistory>;

/**
 * Payables of the given Purchases, keyed by Purchase. A Purchase fetched within the last 30 s (and not invalidated) is not fetched
 * again; the rest go in calls of at most 25 Purchases. A Purchase the server omitted (no longer listed) is cached as empty.
 */
export async function loadPayables(client: QueryClient, ids: readonly string[], fetchPayables: FetchPayables, now = Date.now()): Promise<Map<string, PurchaseHistory>> {
  const unique = [...new Set(ids)];
  const fresh = (id: string) => {
    const state = client.getQueryState<PurchaseHistory>(osPayableKeys.purchase(id));
    return state?.data !== undefined && !state.isInvalidated && now - state.dataUpdatedAt < PAYABLES_STALE_MS;
  };
  const missing = unique.filter((id) => !fresh(id));
  for (let start = 0; start < missing.length; start += PAYABLE_PURCHASES_MAX) {
    const chunk = missing.slice(start, start + PAYABLE_PURCHASES_MAX);
    const { items } = await fetchPayables(chunk);
    const byPurchase = new Map(items.map((entry) => [entry.purchaseId, { payables: entry.payables, truncated: entry.truncated }]));
    for (const id of chunk) client.setQueryData<PurchaseHistory>(osPayableKeys.purchase(id), byPurchase.get(id) ?? { payables: [], truncated: false }, { updatedAt: now });
  }
  return new Map(unique.map((id) => [id, client.getQueryData<PurchaseHistory>(osPayableKeys.purchase(id)) ?? { payables: [], truncated: false }]));
}

// ---- permissions (UX only; the server checks outstanding-payable:VIEW on every call) ----

export type OsPayableAccess = {
  view: boolean;
  print: boolean;
  excel: boolean;
  /** Purchase no. is a link only with Purchase VIEW, else plain text. */
  purchaseView: boolean;
  /** Payable no. is a link only with Payable VIEW, else plain text. */
  payableView: boolean;
};

export function osPayableAccess(mine: PermissionMine | undefined): OsPayableAccess {
  const access = memoOutstandingAccess(mine, OS_PAYABLE_MENU_KEY);
  return { ...access, purchaseView: mine ? can(mine, PURCHASE_MENU_KEY, "VIEW") : false, payableView: mine ? can(mine, PAYABLE_MENU_KEY, "VIEW") : false };
}

export function useOsPayableAccess(): OsPayableAccess | undefined {
  const mine = authTrpc.permission.mine.useQuery(undefined, { staleTime: 30_000, retry: false });
  return mine.data ? osPayableAccess(mine.data) : undefined;
}

// ---- retry (error-handling: BUSY waits `retryAfterSeconds`; TIMEOUT is not repeated automatically) ----

/** Transient failures retry up to twice, except `OS_PAYABLE_TIMEOUT` (another 5 s statement would only load the server). */
export function retryOsPayable(failureCount: number, error: unknown): boolean {
  if (readDomainError(error).domainCode === "OS_PAYABLE_TIMEOUT") return false;
  return retryTransient(failureCount, error);
}

/** `OS_PAYABLE_BUSY` carries `details.retryAfterSeconds` (2): wait at least that long; otherwise exponential, ≤ 30 s. */
export function osPayableRetryDelay(attemptIndex: number, error: unknown): number {
  const { domainCode, details } = readDomainError(error);
  const backoff = Math.min(1_000 * 2 ** attemptIndex, 30_000);
  if (domainCode !== "OS_PAYABLE_BUSY") return backoff;
  const seconds = Number(details?.retryAfterSeconds);
  const wait = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 30) * 1_000 : 2_000;
  return Math.max(wait, backoff);
}

// ---- hooks ----

const reads = { retry: retryOsPayable, retryDelay: osPayableRetryDelay } as const;

export function useOsPayableOptions(enabled: boolean) {
  const calls = useOsPayableCalls();
  return useQuery({ queryKey: osPayableKeys.options(), queryFn: ({ signal }) => calls.options(signal), staleTime: 60_000, enabled, ...reads });
}

/** List page + summary: 15 s fresh, the previous page stays visible while the next one loads. */
export function useOsPayableRows(state: ListState, enabled: boolean) {
  const calls = useOsPayableCalls();
  return useQuery({
    queryKey: osPayableKeys.rows(state),
    queryFn: ({ signal }) => calls.rows(state, signal),
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    enabled,
    ...reads,
  });
}

/** Payables of the open rows: one batched call for the rows not cached in the last 30 s. */
export function usePurchasePayables(purchaseIds: readonly string[], fetchPayables?: FetchPayables) {
  const client = useQueryClient();
  const calls = useOsPayableCalls();
  const fetcher = fetchPayables ?? ((ids: string[]) => calls.payables(ids));
  const sorted = [...new Set(purchaseIds)].sort();
  return useQuery({
    queryKey: osPayableKeys.open(sorted),
    queryFn: () => loadPayables(client, sorted, fetcher),
    enabled: sorted.length > 0,
    staleTime: PAYABLES_STALE_MS,
    gcTime: PAYABLES_STALE_MS,
    placeholderData: keepPreviousData,
    ...reads,
  });
}

/** Refresh: options, list, summary and open expansions again (cached payables are invalidated, so they reload). */
export function useRefreshOsPayable() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: osPayableKeys.all }), [client]);
}

// ---- errors (api-contract / error-handling codes) ----

export const isPermissionDenied = (error: unknown) => readDomainError(error).domainCode === "PERMISSION_DENIED";

/** Inline banner text of a failed read; PERMISSION_DENIED is shown as the no-access text instead. Never an id or a stack. */
export function loadErrorMessage(error: unknown): string {
  const { domainCode } = readDomainError(error);
  if (domainCode === "UNAUTHORIZED" || domainCode === "UNAUTHENTICATED") return "Your session has ended. Sign in again.";
  if (domainCode === "AUTHORIZATION_UNAVAILABLE") return "Couldn't check your access right now. Try again.";
  if (isCallerLicenseCode(domainCode)) return "Your license doesn't allow this page right now.";
  if (domainCode === "VALIDATION_ERROR") return "Some filters aren't valid. Check them and try again.";
  if (domainCode === "OS_PAYABLE_BUSY") return BUSY_ERROR;
  if (domainCode === "OS_PAYABLE_TIMEOUT") return "Took too long. Narrow the search or filters.";
  return LIST_ERROR;
}

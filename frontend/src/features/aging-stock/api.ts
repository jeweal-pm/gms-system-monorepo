"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { INVENTORY_QUERY_KEY } from "@/features/inventory/query-keys";
import { memoOutstandingAccess } from "@/features/memo-outstanding-vendor/api";
import { can, type PermissionMine } from "@/features/partner/access";
import { authTrpc } from "@/lib/auth-trpc";
import { inventoryRequest, type InventoryClientDeps } from "@/lib/inventory-client";
import { isCallerLicenseCode, readDomainError, retryTransient } from "@/lib/trpc-error";
import { AGING_STOCK_MENU_KEY, LIST_ERROR, LOAD_TO_STOCK_MENU_KEY, toQuery, type ListState } from "./model";
import { agingPageSchema, optionsSchema } from "./types";

/**
 * aging-stock FE-AG-005 (SA revision 1 api-contract, ADR-0061): the read-only Aging Stock calls on the inventory REST
 * client (`/api/inventory/v1/aging-stock`) and their TanStack Query hooks. No mock data: until the service answers, the
 * page shows its loading / error state.
 */

const KEY = [...INVENTORY_QUERY_KEY, "aging-stock"] as const;
export const agingStockKeys = {
  all: KEY,
  options: () => [...KEY, "options"] as const,
  rows: (state: ListState) => [...KEY, "rows", state] as const,
};

const base = "/aging-stock";

/** The raw calls (one per contract route). `deps` lets the tests use a controlled fetch. */
export function agingStockCalls(deps: InventoryClientDeps = {}) {
  return {
    options: () => inventoryRequest(`${base}/options`, { schema: optionsSchema }, deps),
    rows: (state: ListState, signal?: AbortSignal) => inventoryRequest(`${base}/rows`, { query: toQuery(state), schema: agingPageSchema, signal }, deps),
  };
}

export const agingStockApi = agingStockCalls();

// ---- permissions (UX only; the server checks aging-stock:VIEW on every call) ----

export type AgingStockAccess = { view: boolean; print: boolean; excel: boolean; /** Load no. is a link only with Load to Stock VIEW (Q-AG-10). */ loadView: boolean };

export function agingStockAccess(mine: PermissionMine | undefined): AgingStockAccess {
  const access = memoOutstandingAccess(mine, AGING_STOCK_MENU_KEY);
  return { ...access, loadView: mine ? can(mine, LOAD_TO_STOCK_MENU_KEY, "VIEW") : false };
}

export function useAgingStockAccess(): AgingStockAccess | undefined {
  const mine = authTrpc.permission.mine.useQuery(undefined, { staleTime: 30_000, retry: false });
  return mine.data ? agingStockAccess(mine.data) : undefined;
}

// ---- hooks ----

const reads = { retry: retryTransient } as const;

export function useAgingStockOptions(enabled: boolean) {
  return useQuery({ queryKey: agingStockKeys.options(), queryFn: () => agingStockApi.options(), staleTime: 60_000, enabled, ...reads });
}

/** List page: 30 s fresh, the previous page stays visible while the next one loads. A reversed date range is not sent. */
export function useAgingStockRows(state: ListState, enabled: boolean) {
  return useQuery({
    queryKey: agingStockKeys.rows(state),
    queryFn: ({ signal }) => agingStockApi.rows(state, signal),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    enabled,
    ...reads,
  });
}

/** Refresh: drop every Aging Stock read and fetch the visible ones again. */
export function useRefreshAgingStock() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: agingStockKeys.all }), [client]);
}

// ---- errors (api-contract error codes) ----

export const isPermissionDenied = (error: unknown) => readDomainError(error).domainCode === "PERMISSION_DENIED";

/** Inline banner text of a failed read; PERMISSION_DENIED is shown as the no-access text instead. Never an id or a stack. */
export function loadErrorMessage(error: unknown): string {
  const { domainCode } = readDomainError(error);
  if (domainCode === "UNAUTHORIZED") return "Your session has ended. Sign in again.";
  if (domainCode === "AUTHORIZATION_UNAVAILABLE" || domainCode === "AUTH_UNAVAILABLE") return "Couldn't check your access right now. Try again.";
  if (isCallerLicenseCode(domainCode)) return "Your license doesn't allow this page right now.";
  if (domainCode === "VALIDATION_ERROR") return "Some filters aren't valid. Check them and try again.";
  if (domainCode === "AGING_STOCK_TIMEOUT") return "Took too long. Narrow the search or filters.";
  if (domainCode === "AGING_STOCK_BUSY") return "The report is busy right now. Try again in a moment.";
  if (domainCode === "SERVICE_UNAVAILABLE" || domainCode === "NETWORK_ERROR") return `${LIST_ERROR} The inventory service can't be reached.`;
  return LIST_ERROR;
}

"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { INVENTORY_QUERY_KEY } from "@/features/inventory/query-keys";
import { OUTSTANDING_PAGE_SIZE } from "@/features/settlement/form";
import { slipFileError, SlipUploadError, SLIP_INVALID, SLIP_UPLOAD_FAILED } from "@/features/settlement/slip";
import { DAYBOOK_PAGE_SIZE } from "@/features/trade-document/document-api";
import { inventoryRequest, inventoryUrl, isInventoryApiError, type InventoryClientDeps, type InventoryFieldError } from "@/lib/inventory-client";
import { isCallerLicenseCode, readDomainError, retryTransient } from "@/lib/trpc-error";
import { daybookCountsSchema, useInventoryDaybookCounts } from "@/features/trade-document/daybook/queries";
import { inventoryListQuery, type DaybookCountsInput, type DaybookListFields } from "@/features/trade-document/daybook/model";
import type { DaybookController } from "@/features/trade-document/daybook/use-daybook";
import { BANK_ACCOUNT_REMOVED, money, PAYMENT_MESSAGES } from "@/features/settlement/form";
import type { ReceivableFormValues } from "./form";
import {
  listPageSchema,
  nextNumberSchema,
  outstandingPageSchema,
  receivableOptionsSchema,
  receivableSchema,
  slipIdSchema,
  writeResultSchema,
  type ReceivableInput,
  type ReceivableOutstandingInput,
} from "./types";

/**
 * receivable FE-RC-003 (SA rev 1, ADR-0062): the Receivable calls on the inventory REST client
 * (`/api/inventory/v1/receivable*`), their TanStack Query hooks under `INVENTORY_QUERY_KEY`, the slip upload and the
 * error mapping of error-handling.md. Components use only this module.
 */

const KEY = [...INVENTORY_QUERY_KEY, "receivable"] as const;
export const receivableKeys = {
  all: KEY,
  options: (customerId: string | undefined) => [...KEY, "options", customerId ?? ""] as const,
  nextNumber: (docDate: string) => [...KEY, "next-number", docDate] as const,
  /** daybook-filters: the filters are part of the key, so a filter change is a new list (and never reuses a cursor). */
  list: (fields?: DaybookListFields) => [...KEY, "list", ...(fields ? [fields] : [])] as const,
  get: (id: string) => [...KEY, "get", id] as const,
  outstanding: (input: ReceivableOutstandingInput | null) => [...KEY, "outstanding", input] as const,
};

const path = (id: string) => `/receivable/${encodeURIComponent(id)}`;
const versionBody = (expectedVersion: number) => ({ expectedVersion });

/** The raw calls (one per contract route). `deps` lets the tests use a controlled fetch. */
export function receivableCalls(deps: InventoryClientDeps = {}) {
  return {
    options: (customerId?: string) => inventoryRequest("/receivable/options", { query: { customerId }, schema: receivableOptionsSchema }, deps),
    nextNumber: (docDate: string) => inventoryRequest("/receivable/next-number", { query: { docDate }, schema: nextNumberSchema }, deps),
    outstanding: (input: ReceivableOutstandingInput, cursor?: string | null) => inventoryRequest("/receivable/outstanding", { query: { ...input, cursor }, schema: outstandingPageSchema }, deps),
    list: (cursor?: string | null, fields?: DaybookListFields) =>
      inventoryRequest("/receivable", { query: { cursor, limit: DAYBOOK_PAGE_SIZE, ...inventoryListQuery(fields) }, schema: listPageSchema }, deps),
    daybookCounts: (input: DaybookCountsInput) => inventoryRequest("/receivable/daybook-counts", { query: input, schema: daybookCountsSchema }, deps),
    get: (id: string) => inventoryRequest(path(id), { schema: receivableSchema }, deps),
    create: (input: ReceivableInput) => inventoryRequest("/receivable", { method: "POST", body: input, schema: writeResultSchema }, deps),
    update: (id: string, input: ReceivableInput & { expectedVersion: number }) => inventoryRequest(path(id), { method: "PUT", body: input, schema: writeResultSchema }, deps),
    submit: (id: string, expectedVersion: number) => inventoryRequest(`${path(id)}/submit`, { method: "POST", body: versionBody(expectedVersion), schema: writeResultSchema }, deps),
    approve: (id: string, expectedVersion: number) => inventoryRequest(`${path(id)}/approve`, { method: "POST", body: versionBody(expectedVersion), schema: writeResultSchema }, deps),
    requestRevision: (id: string, expectedVersion: number, note: string) => inventoryRequest(`${path(id)}/request-revision`, { method: "POST", body: { expectedVersion, note }, schema: writeResultSchema }, deps),
    reject: (id: string, expectedVersion: number, reason: string) => inventoryRequest(`${path(id)}/reject`, { method: "POST", body: { expectedVersion, reason }, schema: writeResultSchema }, deps),
    remove: (id: string, expectedVersion: number) => inventoryRequest(`${path(id)}/delete`, { method: "POST", body: versionBody(expectedVersion), schema: writeResultSchema }, deps),
    uploadSlip: (file: File) => {
      const form = new FormData();
      form.set("file", file);
      return inventoryRequest("/receivable/slips", { method: "POST", form, schema: slipIdSchema }, deps);
    },
  };
}

export const receivableApi = receivableCalls();

// ---------- slip (FE-RC-008) ----------

export const receivableSlipUrl = (fileId: string) => inventoryUrl(`/receivable/slips/${encodeURIComponent(fileId)}`);

/** One JPEG / PNG ≤ 5 MB, multipart `file` → its id. Type / size problems are shown under the link (`inline`). */
export async function uploadReceivableSlip(file: File, calls: Pick<ReturnType<typeof receivableCalls>, "uploadSlip"> = receivableApi): Promise<string> {
  const invalid = slipFileError(file);
  if (invalid) throw new SlipUploadError(invalid, true);
  try {
    return (await calls.uploadSlip(file)).id;
  } catch (error) {
    const code = isInventoryApiError(error) ? error.code : null;
    if (code === "PHOTO_TOO_LARGE" || code === "PHOTO_TYPE_INVALID" || code === "PAYLOAD_TOO_LARGE" || code === "UNSUPPORTED_MEDIA_TYPE" || code === "BAD_REQUEST") throw new SlipUploadError(SLIP_INVALID, true);
    if (code === "RATE_LIMITED") throw new SlipUploadError("The server is busy. Wait a moment and attach the slip again.");
    if (code === "PERMISSION_DENIED") throw new SlipUploadError("You don't have permission to attach slips.");
    if (code === "UNAUTHENTICATED") throw new SlipUploadError("Your session has ended. Sign in again, then attach the slip.");
    throw new SlipUploadError(SLIP_UPLOAD_FAILED);
  }
}

// ---------- hooks ----------

/** After a write or review: every Receivable read, the Sales' outstanding, the inventory Approve views and settings. */
export function invalidateReceivable(queryClient: QueryClient) {
  return Promise.all(
    [KEY, [...INVENTORY_QUERY_KEY, "sale"], [...INVENTORY_QUERY_KEY, "approval"], [...INVENTORY_QUERY_KEY, "approval-settings"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

export function useReceivableDetail(id: string | null) {
  return useQuery({ queryKey: receivableKeys.get(id ?? ""), queryFn: () => receivableApi.get(id ?? ""), enabled: id !== null, staleTime: 30_000, retry: retryTransient });
}

export function useReceivableOptions(customerId?: string) {
  return useQuery({ queryKey: receivableKeys.options(customerId), queryFn: () => receivableApi.options(customerId), staleTime: 60_000, retry: retryTransient });
}

export function useReceivableNextNumber(docDate: string, isNew: boolean) {
  return useQuery({
    queryKey: receivableKeys.nextNumber(docDate),
    queryFn: () => receivableApi.nextNumber(docDate),
    enabled: isNew && /^\d{4}-\d{2}-\d{2}$/.test(docDate),
    staleTime: 10_000,
    retry: retryTransient,
  });
}

/** The Daybook's receivables with its filters (daybook-filters R-1). */
export function useReceivableDaybook(daybook?: DaybookController) {
  return useInfiniteQuery({
    queryKey: receivableKeys.list(daybook?.fields),
    queryFn: ({ pageParam }) => receivableApi.list(pageParam, daybook?.fields),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 15_000,
    retry: retryTransient,
    enabled: daybook?.enabled ?? true,
  });
}

/** daybook-filters R-2: `GET /receivable/daybook-counts` for the Daybook's period + party. */
export function useReceivableDaybookCounts(daybook: DaybookController) {
  return useInventoryDaybookCounts(receivableKeys.all, receivableApi.daybookCounts, daybook);
}

/** One Outstanding Receivable page on demand ("Receive now" hand-off from O/S Receivable, settlement/prefill.ts); never cached. */
export const fetchReceivableOutstanding = (input: ReceivableOutstandingInput, cursor: string | null) => receivableApi.outstanding(input, cursor);

/** Outstanding Receivable rows: only while the dialog is open (input set), 50 a page, never cached across openings. */
export function useReceivableOutstanding(input: ReceivableOutstandingInput | null) {
  return useInfiniteQuery({
    queryKey: receivableKeys.outstanding(input),
    queryFn: ({ pageParam }) => receivableApi.outstanding(input!, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: input !== null,
    staleTime: 0,
    gcTime: 0,
    retry: retryTransient,
  });
}

export { OUTSTANDING_PAGE_SIZE };

type Versioned = { id: string; expectedVersion: number };

export function useReceivableWrites() {
  const queryClient = useQueryClient();
  const writes = { retry: false, gcTime: 0 } as const;
  const create = useMutation({ mutationFn: (input: ReceivableInput) => receivableApi.create(input), ...writes });
  const update = useMutation({ mutationFn: ({ id, ...input }: ReceivableInput & Versioned) => receivableApi.update(id, input), ...writes });
  const remove = useMutation({ mutationFn: ({ id, expectedVersion }: Versioned) => receivableApi.remove(id, expectedVersion), ...writes });
  const submit = useMutation({ mutationFn: ({ id, expectedVersion }: Versioned) => receivableApi.submit(id, expectedVersion), ...writes });
  return {
    create: (input: ReceivableInput) => create.mutateAsync(input),
    update: (input: ReceivableInput & Versioned) => update.mutateAsync(input),
    remove: (input: Versioned) => remove.mutateAsync(input),
    submit: (input: Versioned) => submit.mutateAsync(input),
    invalidate: () => invalidateReceivable(queryClient),
    busy: create.isPending || update.isPending || remove.isPending || submit.isPending,
  };
}

// ---------- errors (error-handling.md) ----------

export const RECEIVABLE_NOT_FOUND = "Receivable not found.";
export const RECEIVABLE_CHANGED_MESSAGE = "This receivable was changed by someone else. Refresh to see the latest.";
export const RECEIVABLE_DELETED_MESSAGE = "This receivable was deleted.";
export const RECEIVABLE_DENIED = "You don't have permission to view receivables.";
export const INVENTORY_UNREACHABLE = "The inventory service can't be reached. Your changes are kept; try again in a moment.";

export type ReceivableSaveOutcome = {
  fieldErrors: { name: string; message: string }[];
  message: string;
  /** New outstanding (company currency) per row index from `_EXCEEDS_OUTSTANDING`. */
  outstanding?: Map<number, string>;
  deleted?: boolean;
  /** The payments do not match the Grand Total (server balance check). */
  balance?: "short" | "over";
  /** The chosen bank account is no longer available: refetch the options (company-bank-accounts). */
  bankAccount?: boolean;
};

const rowIndex = (path: string) => Number(path.split(".")[1] ?? -1);
const rowsOn = (errors: readonly InventoryFieldError[], field: string) => errors.filter((entry) => new RegExp(`^lines\\.\\d+\\.${field}$`).test(entry.path));
const docNoAt = (values: Pick<ReceivableFormValues, "lines"> | undefined, index: number) => values?.lines[index]?.docNo ?? `Row ${index + 1}`;
const things = (count: number) => `Can't save. ${count} ${count === 1 ? "thing" : "things"} to fix.`;

/** Save / Send / Delete errors → row and field errors plus one toast; entered data is always kept. */
export function mapReceivableSaveError(error: unknown, values?: Pick<ReceivableFormValues, "lines">): ReceivableSaveOutcome {
  const { domainCode } = readDomainError(error);
  // The inventory client keeps `params` (outstanding, difference) on its field errors.
  const fieldErrors: InventoryFieldError[] = isInventoryApiError(error) ? error.fieldErrors : readDomainError(error).fieldErrors;
  switch (domainCode) {
    case "RECEIVABLE_EXCEEDS_OUTSTANDING": {
      const outstanding = new Map<number, string>();
      const errors = rowsOn(fieldErrors, "receivedAmount").map((entry) => {
        const index = rowIndex(entry.path);
        const now = entry.params?.outstanding !== undefined ? String(entry.params.outstanding) : null;
        if (now !== null) outstanding.set(index, now);
        return { name: entry.path, message: now !== null ? `${docNoAt(values, index)} now has ${money(now)} outstanding.` : `Only part of ${docNoAt(values, index)} is still open.` };
      });
      return { fieldErrors: errors, outstanding, message: errors[0]?.message ?? "A sale has less outstanding now. Lower Received and save again." };
    }
    case "RECEIVABLE_REFERENCE_INVALID": {
      const rows = rowsOn(fieldErrors, "saleId");
      if (rows.length > 0) {
        const errors = rows.map((entry) => ({ name: `lines.${rowIndex(entry.path)}.receivedAmount`, message: `${docNoAt(values, rowIndex(entry.path))} can no longer be received.` }));
        return { fieldErrors: errors, message: errors[0]!.message };
      }
      const bankAccount = fieldErrors.find((entry) => /^payments\.\d+\.bankAccountId$/.test(entry.path));
      // company-bank-accounts: the chosen account was removed meanwhile; the page refetches the options.
      if (bankAccount) return { fieldErrors: [{ name: bankAccount.path, message: PAYMENT_MESSAGES.bank }], message: BANK_ACCOUNT_REMOVED, bankAccount: true };
      if (fieldErrors.some((entry) => entry.path === "customerId")) return { fieldErrors: [{ name: "customerId", message: "Choose again" }], message: "This customer can no longer be used." };
      return { fieldErrors: [], message: "Something on this receivable is no longer available." };
    }
    case "VALIDATION_ERROR": {
      const balance = fieldErrors.find((entry) => entry.path === "payments" && (entry.code === "short" || entry.code === "over"));
      if (balance) {
        const difference = String(balance.params?.difference ?? "0");
        const kind = balance.code as "short" | "over";
        return { fieldErrors: [], balance: kind, message: `Can't save. Payment methods are ${money(difference)} ${kind === "short" ? "short of" : "over"} the Grand Total.` };
      }
      const errors = fieldErrors.flatMap((entry) => {
        if (/^lines\.\d+\.receivedAmount$/.test(entry.path)) return [{ name: entry.path, message: entry.code === "too_small" ? "Amount too small for the sale currency" : "Enter the amount received." }];
        if (/^payments\.\d+\.method$/.test(entry.path)) return [{ name: entry.path, message: "Each method can be used once." }];
        // company-bank-accounts: `bankAccountId` replaces the free-text bank.
        if (/^payments\.\d+\.bankAccountId$/.test(entry.path)) return [{ name: entry.path, message: PAYMENT_MESSAGES.bank }];
        if (/^payments\.\d+\.paidAt$/.test(entry.path)) return [{ name: entry.path, message: "Enter the date and time." }];
        if (/^payments\.\d+\.note$/.test(entry.path)) return [{ name: entry.path, message: "Describe the payment." }];
        if (["docDate", "customerId", "ref", "documentNote"].includes(entry.path)) return [{ name: entry.path, message: "Check this field" }];
        return [];
      });
      return { fieldErrors: errors, message: errors.length > 0 ? things(errors.length) : "Some details couldn't be saved. Check the form and try again." };
    }
    case "RECEIVABLE_SLIP_INVALID":
      return { fieldErrors: [], message: "The slip couldn't be used. Remove it and attach it again." };
    case "RECEIVABLE_CHANGED":
      return { fieldErrors: [], message: RECEIVABLE_CHANGED_MESSAGE };
    case "RECEIVABLE_DELETED":
      return { fieldErrors: [], message: RECEIVABLE_DELETED_MESSAGE, deleted: true };
    case "RECEIVABLE_NOT_FOUND":
      return { fieldErrors: [], message: RECEIVABLE_NOT_FOUND };
    case "PERMISSION_DENIED":
      return { fieldErrors: [], message: "You don't have permission." };
    case "CSRF_INVALID":
      return { fieldErrors: [], message: "Please reload the page and try again." };
    case "MASTER_UNAVAILABLE":
    case "DB_UNAVAILABLE":
    case "RATE_LIMITED":
      return { fieldErrors: [], message: "The server is busy. Your changes are kept; try again in a moment." };
    case "SERVICE_UNAVAILABLE":
    case "NETWORK_ERROR":
      return { fieldErrors: [], message: INVENTORY_UNREACHABLE };
    case "PAYLOAD_TOO_LARGE":
      return { fieldErrors: [], message: "This receivable is too large to save. Remove some rows and try again." };
    case "UNAUTHORIZED":
      return { fieldErrors: [], message: "Your session has ended. Sign in again." };
    default:
      if (isCallerLicenseCode(domainCode)) return { fieldErrors: [], message: "Your license doesn't allow this right now. Nothing was saved." };
      return { fieldErrors: [], message: "Couldn't save. Try again." };
  }
}

export function receivableLoadError(error: unknown): string {
  const { domainCode } = readDomainError(error);
  if (domainCode === "RECEIVABLE_NOT_FOUND" || domainCode === "NOT_FOUND") return RECEIVABLE_NOT_FOUND;
  if (domainCode === "PERMISSION_DENIED") return RECEIVABLE_DENIED;
  if (isCallerLicenseCode(domainCode)) return "Your license doesn't allow opening receivables right now.";
  if (domainCode === "UNAUTHORIZED") return "Your session has ended. Sign in again.";
  if (domainCode === "SERVICE_UNAVAILABLE" || domainCode === "NETWORK_ERROR") return "The inventory service can't be reached. Try again.";
  return "Couldn't load this receivable. Try again.";
}

"use client";

import { skipToken } from "@tanstack/react-query";
import { renewAccess } from "@/lib/domain-trpc-fetch";
import { daybookCountsOptions, masterDaybookCounts } from "@/features/trade-document/daybook/queries";
import type { DaybookController } from "@/features/trade-document/daybook/use-daybook";
import { masterTrpc } from "@/lib/master-trpc";
import { isCallerLicenseCode, readDomainError, retryTransient, type ServerFieldError } from "@/lib/trpc-error";
import { retryAfterMs } from "@/features/quotation/api";
import { DAYBOOK_PAGE_SIZE } from "@/features/trade-document/document-api";
import { SlipUploadError, SLIP_INVALID, SLIP_UPLOAD_FAILED, slipFileError } from "@/features/settlement/slip";
import { BANK_ACCOUNT_REMOVED, PAYMENT_MESSAGES } from "@/features/settlement/form";
import { money, type PayableFormValues } from "./form";
import type { PayableInput, PayableOutstandingInput, PayablePage } from "./types";

export * from "./form";
export type * from "./types";

/**
 * payable data access on SA revision 2 (api-contract, ADR-0061): `payable.*` on the master tRPC router plus the slip
 * route. Components use only this module. `contract.ts` checks at compile time that the router's types still match
 * the approved contract types in `types.ts`.
 */

// ---- errors (error-handling.md) ----

export const PAYABLE_NOT_FOUND = "Payable not found.";
export const PAYABLE_CHANGED_MESSAGE = "This payable was changed by someone else. Refresh to see the latest.";
export const PAYABLE_DELETED_MESSAGE = "This payable was deleted.";
export const PAYABLE_DENIED = "You don't have permission to view payables.";

export type PayableSaveOutcome = {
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
const rowsOn = (errors: readonly ServerFieldError[], field: string) => errors.filter((entry) => new RegExp(`^lines\\.\\d+\\.${field}$`).test(entry.path));
const docNoAt = (values: Pick<PayableFormValues, "lines"> | undefined, index: number) => values?.lines[index]?.docNo ?? `Row ${index + 1}`;
const things = (count: number) => `Can't save. ${count} ${count === 1 ? "thing" : "things"} to fix.`;

/** Save / Send / Delete errors → row and field errors plus one toast; entered data is always kept. */
export function mapPayableSaveError(error: unknown, values?: Pick<PayableFormValues, "lines">): PayableSaveOutcome {
  const { domainCode, fieldErrors } = readDomainError(error);
  switch (domainCode) {
    case "PAYABLE_EXCEEDS_OUTSTANDING": {
      const rows = rowsOn(fieldErrors, "paidAmount");
      const outstanding = new Map<number, string>();
      const errors = rows.map((entry) => {
        const index = rowIndex(entry.path);
        const now = entry.params?.outstanding !== undefined ? String(entry.params.outstanding) : null;
        if (now !== null) outstanding.set(index, now);
        return { name: entry.path, message: now !== null ? `${docNoAt(values, index)} now has ${money(now)} outstanding.` : `Only part of ${docNoAt(values, index)} is still owed.` };
      });
      return { fieldErrors: errors, outstanding, message: errors[0]?.message ?? "A purchase has less outstanding now. Lower Paid and save again." };
    }
    case "PAYABLE_REFERENCE_INVALID": {
      const rows = rowsOn(fieldErrors, "purchaseId");
      if (rows.length > 0) {
        const errors = rows.map((entry) => ({ name: `lines.${rowIndex(entry.path)}.paidAmount`, message: `${docNoAt(values, rowIndex(entry.path))} can no longer be paid.` }));
        return { fieldErrors: errors, message: errors[0]!.message };
      }
      const bankAccount = fieldErrors.find((entry) => /^payments\.\d+\.bankAccountId$/.test(entry.path));
      // company-bank-accounts: the chosen account was removed meanwhile; the page refetches the options.
      if (bankAccount) return { fieldErrors: [{ name: bankAccount.path, message: PAYMENT_MESSAGES.bank }], message: BANK_ACCOUNT_REMOVED, bankAccount: true };
      if (fieldErrors.some((entry) => /^payments\.\d+\.slipFileId$/.test(entry.path))) return { fieldErrors: [], message: "The slip couldn't be used. Remove it and attach it again." };
      if (fieldErrors.some((entry) => entry.path === "vendorId")) return { fieldErrors: [{ name: "vendorId", message: "Choose again" }], message: "This vendor can no longer be used." };
      return { fieldErrors: [], message: "Something on this payable is no longer available." };
    }
    case "VALIDATION_ERROR": {
      const balance = fieldErrors.find((entry) => entry.path === "payments" && (entry.code === "short" || entry.code === "over"));
      if (balance) {
        const difference = String(balance.params?.difference ?? "0");
        const kind = balance.code as "short" | "over";
        return { fieldErrors: [], balance: kind, message: `Can't save. Payment methods are ${money(difference)} ${kind === "short" ? "short of" : "over"} the Grand Total.` };
      }
      const errors = fieldErrors.flatMap((entry) => {
        if (/^lines\.\d+\.paidAmount$/.test(entry.path)) return [{ name: entry.path, message: entry.code === "too_small" ? "Amount too small for the purchase currency" : "Enter the amount paid." }];
        if (/^payments\.\d+\.method$/.test(entry.path)) return [{ name: entry.path, message: "Each method can be used once." }];
        // company-bank-accounts: `bankAccountId` replaces the free-text bank.
        if (/^payments\.\d+\.bankAccountId$/.test(entry.path)) return [{ name: entry.path, message: PAYMENT_MESSAGES.bank }];
        if (/^payments\.\d+\.paidAt$/.test(entry.path)) return [{ name: entry.path, message: "Enter the date and time." }];
        if (/^payments\.\d+\.note$/.test(entry.path)) return [{ name: entry.path, message: "Describe the payment." }];
        if (["docDate", "vendorId", "ref", "documentNote"].includes(entry.path)) return [{ name: entry.path, message: "Check this field" }];
        return [];
      });
      return { fieldErrors: errors, message: errors.length > 0 ? things(errors.length) : "Some details couldn't be saved. Check the form and try again." };
    }
    case "PAYABLE_SLIP_INVALID":
      return { fieldErrors: [], message: "Attach a JPEG or PNG up to 5 MB." };
    case "PAYABLE_CHANGED":
      return { fieldErrors: [], message: PAYABLE_CHANGED_MESSAGE };
    case "PAYABLE_DELETED":
      return { fieldErrors: [], message: PAYABLE_DELETED_MESSAGE, deleted: true };
    case "PAYABLE_NOT_FOUND":
      return { fieldErrors: [], message: PAYABLE_NOT_FOUND };
    case "PERMISSION_DENIED":
      return { fieldErrors: [], message: "You don't have permission." };
    case "CSRF_INVALID":
      return { fieldErrors: [], message: "Please reload the page and try again." };
    case "PARTNER_UNAVAILABLE":
    case "AUTHORIZATION_UNAVAILABLE":
    case "DEPENDENCY_UNAVAILABLE":
      return { fieldErrors: [], message: "The server is busy. Your changes are kept; try again in a moment." };
    case "UNAUTHORIZED":
      return { fieldErrors: [], message: "Your session has ended. Sign in again." };
    default:
      if (isCallerLicenseCode(domainCode)) return { fieldErrors: [], message: "Your license doesn't allow this right now. Nothing was saved." };
      return { fieldErrors: [], message: "Couldn't save. Try again." };
  }
}

export function payableLoadError(error: unknown): string {
  const { domainCode } = readDomainError(error);
  if (domainCode === "PAYABLE_NOT_FOUND") return PAYABLE_NOT_FOUND;
  if (domainCode === "PERMISSION_DENIED") return PAYABLE_DENIED;
  if (isCallerLicenseCode(domainCode)) return "Your license doesn't allow opening payables right now.";
  if (domainCode === "UNAUTHORIZED") return "Your session has ended. Sign in again.";
  return "Couldn't load this payable. Try again.";
}

// ---- slip route (FE-PA-008) ----

// The slip rules are shared with Receivable (receivable FE-RC-002, `features/settlement/slip.ts`).
export { SLIP_TYPES, SLIP_MAX_BYTES, SLIP_INVALID, SLIP_UPLOAD_FAILED, SlipUploadError, slipFileError } from "@/features/settlement/slip";
export const SLIP_ROUTE = "/api/v1/payable/slips";
export const slipUrl = (fileId: string) => `${SLIP_ROUTE}/${encodeURIComponent(fileId)}`;

/** `POST /api/v1/payable/slips` (raw body, CSRF header) → `{fileId}`; renews the session once on 401, waits once on 503. */
export async function uploadSlip(file: File, send: typeof fetch = fetch): Promise<string> {
  const invalid = slipFileError(file);
  if (invalid) throw new SlipUploadError(invalid, true);
  const post = async () => {
    try {
      return await send(SLIP_ROUTE, { method: "POST", headers: { "content-type": file.type, "x-gms-csrf": "1" }, body: file, credentials: "same-origin" });
    } catch {
      throw new SlipUploadError(SLIP_UPLOAD_FAILED);
    }
  };
  let response = await post();
  if (response.status === 401 && (await renewAccess())) response = await post();
  if (response.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs(response)));
    response = await post();
  }
  if (response.status === 400 || response.status === 413 || response.status === 415) throw new SlipUploadError(SLIP_INVALID, true);
  if (response.status === 401) throw new SlipUploadError("Your session has ended. Sign in again, then attach the slip.");
  if (response.status === 403) throw new SlipUploadError("You don't have permission to attach slips.");
  if (!response.ok) throw new SlipUploadError(SLIP_UPLOAD_FAILED);
  const body = (await response.json().catch(() => ({}))) as { fileId?: unknown };
  if (typeof body.fileId !== "string") throw new SlipUploadError(SLIP_UPLOAD_FAILED);
  return body.fileId;
}

// ---- hooks ----

type MasterUtils = ReturnType<typeof masterTrpc.useUtils>;
type Versioned = { id: string; expectedVersion: number };

export const OUTSTANDING_PAGE_SIZE = 50;
const pageParam = <T,>(page: PayablePage<T>) => page.nextCursor ?? undefined;

export function usePayableDetail(id: string | null) {
  return masterTrpc.payable.get.useQuery(id === null ? skipToken : { id }, { staleTime: 30_000, retry: retryTransient });
}

export function usePayableOptions(vendorId?: string) {
  return masterTrpc.payable.options.useQuery(vendorId ? { vendorId } : {}, { staleTime: 60_000, retry: retryTransient });
}

export function usePayableNextNumber(docDate: string, isNew: boolean) {
  return masterTrpc.payable.nextNumber.useQuery(isNew && /^\d{4}-\d{2}-\d{2}$/.test(docDate) ? { docDate } : skipToken, { staleTime: 10_000, retry: retryTransient });
}

/** daybook-filters R-1: the Daybook's payables with its filters (period, vendor, statuses, sort), 50 a page. */
export function usePayableDaybook(daybook?: DaybookController) {
  return masterTrpc.payable.list.useInfiniteQuery(
    { limit: DAYBOOK_PAGE_SIZE, ...daybook?.fields },
    { getNextPageParam: pageParam, staleTime: 15_000, retry: retryTransient, enabled: daybook?.enabled ?? true },
  );
}

/** daybook-filters R-2: status counts for the Daybook's period + vendor. */
export function usePayableDaybookCounts(daybook: DaybookController) {
  return masterDaybookCounts(masterTrpc.payable).useQuery(daybook.countsInput, daybookCountsOptions);
}

/** One Outstanding Payable page on demand ("Pay now" hand-off from O/S Payable, settlement/prefill.ts); never cached. */
export function usePayableOutstandingFetcher() {
  const utils = masterTrpc.useUtils();
  return (input: PayableOutstandingInput, cursor: string | null) => utils.client.payable.outstanding.query({ ...input, ...(cursor ? { cursor } : {}) });
}

/** Outstanding Payable rows: only while the dialog is open, 50 a page, never cached across openings. */
export function usePayableOutstanding(input: PayableOutstandingInput | null) {
  return masterTrpc.payable.outstanding.useInfiniteQuery(input ?? skipToken, { getNextPageParam: pageParam, staleTime: 0, gcTime: 0, retry: retryTransient });
}

/** After a write: every `payable.*` read, the purchases' outstanding, the Approve views and setting waiting counts. */
export function invalidateAfterPayableWrite(utils: MasterUtils) {
  return Promise.all([utils.payable.invalidate(), utils.purchase.invalidate(), utils.approval.invalidate(), utils.approvalSetting.invalidate()]);
}

export function usePayableWrites() {
  const utils = masterTrpc.useUtils();
  const router = masterTrpc.payable;
  const writes = { retry: false, gcTime: 0 } as const;
  const create = router.create.useMutation(writes);
  const update = router.update.useMutation(writes);
  const remove = router.delete.useMutation(writes);
  const submit = router.submit.useMutation(writes);
  return {
    create: (input: PayableInput) => create.mutateAsync(input),
    update: (input: PayableInput & Versioned) => update.mutateAsync(input),
    remove: (input: Versioned) => remove.mutateAsync(input),
    submit: (input: Versioned) => submit.mutateAsync(input),
    invalidate: () => invalidateAfterPayableWrite(utils),
    busy: create.isPending || update.isPending || remove.isPending || submit.isPending,
  };
}

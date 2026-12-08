import { z } from "zod";
import { createDomainTrpcFetch } from "@/lib/domain-trpc-fetch";
import { ExcelCapError } from "../model/errors";
import { overCapText } from "../model/limits";

/**
 * export-print reads of `backend-api-master` (SA api-contract §1, §3, §4). They are plain tRPC GET queries sent
 * through the same domain fetch as the master client (cookie, CSRF header, one renew on 401); every answer is
 * checked with Zod. Errors carry the domain code, so messages never show raw server text.
 */

export class PrintReadError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.name = "PrintReadError";
    this.code = code;
    this.status = status;
  }
}

export type ReadDeps = { fetch?: typeof fetch; signal?: AbortSignal };

const CODE = /^[A-Z][A-Z0-9_]{1,63}$/;

export async function masterRead<S extends z.ZodType>(path: string, input: unknown, schema: S, deps: ReadDeps = {}): Promise<z.output<S>> {
  const doFetch = deps.fetch ?? createDomainTrpcFetch();
  const url = `/api/master/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`;
  const response = await doFetch(url, { method: "GET", signal: deps.signal });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const data = (body as { error?: { data?: { domainCode?: unknown; code?: unknown } } } | null)?.error?.data;
    const domain = typeof data?.domainCode === "string" && CODE.test(data.domainCode) ? data.domainCode : null;
    const trpcCode = typeof data?.code === "string" ? data.code : null;
    const code = domain ?? (trpcCode === "FORBIDDEN" ? "PERMISSION_DENIED" : trpcCode === "UNAUTHORIZED" ? "UNAUTHORIZED" : trpcCode === "NOT_FOUND" ? "NOT_FOUND" : `HTTP_${response.status}`);
    throw new PrintReadError(code, response.status);
  }
  const parsed = schema.safeParse((body as { result?: { data?: unknown } } | null)?.result?.data);
  if (!parsed.success) throw new PrintReadError("INVALID_RESPONSE", response.status);
  return parsed.data;
}

/** Error code of any read (master, inventory client, tRPC client). */
export function readCode(error: unknown): string | null {
  if (error instanceof PrintReadError) return error.code;
  const value = error as { code?: unknown; data?: { domainCode?: unknown; code?: unknown } } | null;
  if (typeof value?.data?.domainCode === "string") return value.data.domainCode;
  if (value?.data?.code === "FORBIDDEN") return "PERMISSION_DENIED";
  if (typeof value?.code === "string") return value.code;
  return null;
}

/** error-handling.md messages for a failed print read. */
export function readErrorMessage(error: unknown): string {
  if (error instanceof ExcelCapError) return overCapText(error.rows, error.cap);
  const code = readCode(error);
  if (code === "PERMISSION_DENIED" || code === "FORBIDDEN") return "You don't have permission to print this.";
  if (code === "PRINT_TOO_LARGE" || code === "EXPORT_TOO_LARGE") return "Too many rows. Narrow the filters and try again.";
  if (code === "UNAUTHORIZED" || code === "UNAUTHENTICATED") return "Your session has ended. Sign in again.";
  if (code && /_NOT_FOUND$|^NOT_FOUND$|_CHANGED$|_DELETED$/.test(code)) return "This document has changed. Close and reopen it to print the latest version.";
  return "Couldn't load the data to print.";
}

// ---- printContext.get (§1) ----

const companySchema = z.object({
  name: z.string(),
  taxId: z.string(),
  address: z.string(),
  address2: z.string(),
  roadStreet: z.string(),
  city: z.string(),
  state: z.string(),
  postcode: z.string(),
  countryCode: z.string(),
  phone: z.object({ country: z.string(), e164: z.string() }),
  email: z.string(),
  website: z.string(),
  currencyCode: z.string(),
  logoVersion: z.string().nullable(),
  bankDetails: z.string(),
  showBankDetailsOnInvoice: z.boolean(),
});

export const printContextSchema = z.object({
  company: companySchema.nullable(),
  document: z.object({ transactionKey: z.string(), name: z.string(), declaration: z.string() }).nullable(),
});
export type PrintContext = z.infer<typeof printContextSchema>;
export type CompanyContext = NonNullable<PrintContext["company"]>;

export const loadPrintContext = (target: string, deps: ReadDeps = {}) => masterRead("printContext.get", { target }, printContextSchema, deps);

/** The logo GET with `for=<target>` (SA-EP-06): allowed with `<target>:PRINT`. */
export const logoUrl = (company: CompanyContext | null | undefined, target: string) =>
  company?.logoVersion ? `/api/v1/company-profile/logo?v=${encodeURIComponent(company.logoVersion)}&for=${encodeURIComponent(target)}` : null;

let regionNames: Intl.DisplayNames | null | undefined;
function countryName(code: string): string {
  if (!code) return "";
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** Company header lines (ui-spec Document 1): address, district / city / country, Tel · email, Tax ID. */
export function companyLines(company: CompanyContext): string[] {
  const join = (parts: string[], separator: string) => parts.map((part) => part.trim()).filter(Boolean).join(separator);
  return [
    join([company.address, company.address2], " "),
    join([company.roadStreet, company.city, company.state, company.postcode, countryName(company.countryCode)], " · "),
    join([company.phone.e164 ? `Tel ${company.phone.e164}` : "", company.email, company.website], " · "),
    company.taxId ? `Tax ID ${company.taxId}` : "",
  ].filter(Boolean);
}

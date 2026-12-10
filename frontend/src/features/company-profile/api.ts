import type { inferRouterClient } from "@trpc/client";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import type { MasterRouter } from "@gem-crm/backend-api-master/src/master/router";
import type { FieldPath } from "react-hook-form";
import type { ServerFieldError } from "@/lib/trpc-error";
import { BANK_ACCOUNT_MESSAGES, normalizePlainText, type CompanyProfileFormValues } from "./schema";

/**
 * company-profile SA revision 3 contract mapping (FE-CP-009): profile ↔ form values, logo REST
 * upload, and error messages. Server data stays in TanStack Query; nothing is cached here.
 * company-bank-accounts revision 2 (FE-CBA-003, owner 2026-12-10): `profile.bankAccounts` and the
 * `bankAccounts` save input (replace-set in list order) carry a free-text `bankName`; there is no bank list.
 */

type CompanyProfileClient = inferRouterClient<MasterRouter>["companyProfile"];
export type CompanyProfile = NonNullable<Awaited<ReturnType<CompanyProfileClient["get"]["query"]>>["profile"]>;

/** Same-origin logo URL; `v` makes it immutable per logo version (gateway cache headers). */
export function logoUrl(profile: CompanyProfile | null): string | null {
  return profile?.logo ? `/api/v1/company-profile/logo?v=${profile.logo.version}` : null;
}

export function toFormValues(profile: CompanyProfile): CompanyProfileFormValues {
  const parsed = parsePhoneNumberFromString(profile.phone.e164);
  return {
    name: profile.name,
    taxId: profile.taxId,
    contactName: profile.contactName,
    phone: { country: profile.phone.country, number: parsed?.nationalNumber ?? profile.phone.e164 },
    email: profile.email,
    website: profile.website,
    address: profile.address,
    address2: profile.address2,
    roadStreet: profile.roadStreet,
    countryCode: profile.countryCode,
    state: profile.state,
    city: profile.city,
    postcode: profile.postcode,
    currencyCode: profile.currencyCode,
    // An api-master still on the previous build sends no list: treat it as none instead of crashing the page.
    bankAccounts: [...(profile.bankAccounts ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((account) => ({ id: account.id, bankName: account.bankName, accountDetails: account.accountDetails, showOnInvoice: account.showOnInvoice })),
    bankDetails: profile.bankDetails,
    showBankDetailsOnInvoice: profile.showBankDetailsOnInvoice,
  };
}

/** Form values (already validated) → `companyProfile.save` input. Phone becomes E.164 via libphonenumber-js. */
export function toSaveInput(values: CompanyProfileFormValues, expectedVersion: number | null) {
  const phone = parsePhoneNumberFromString(values.phone.number, values.phone.country as CountryCode);
  return {
    name: values.name.trim(),
    taxId: values.taxId.trim(),
    contactName: values.contactName.trim(),
    phone: { country: values.phone.country, e164: phone?.number ?? "" },
    email: values.email.trim(),
    website: values.website.trim(),
    address: values.address.trim(),
    address2: values.address2.trim(),
    roadStreet: values.roadStreet.trim(),
    countryCode: values.countryCode,
    state: values.state.trim(),
    city: values.city.trim(),
    postcode: values.postcode.trim(),
    currencyCode: values.currencyCode,
    // Replace-set (api-contract §2): list order = position; `id: null` = new; omitted saved ids are removed.
    bankAccounts: (values.bankAccounts ?? []).map((account) => ({
      id: account.id,
      bankName: account.bankName.trim(),
      accountDetails: normalizePlainText(account.accountDetails),
      showOnInvoice: account.showOnInvoice,
    })),
    bankDetails: normalizePlainText(values.bankDetails),
    showBankDetailsOnInvoice: values.showBankDetailsOnInvoice,
    expectedVersion,
  };
}

/**
 * Server field path → form field (`phone.e164` → `phone`); unknown paths return null. Bank account paths keep their
 * index: `bankAccounts.N.bankName` / `.accountDetails`; an `.id` problem (account removed meanwhile) shows on the Bank.
 */
export function formFieldFor(path: string): FieldPath<CompanyProfileFormValues> | null {
  const account = /^bankAccounts\.(\d+)\.(bankName|accountDetails|id)$/.exec(path);
  if (account) return `bankAccounts.${Number(account[1])}.${account[2] === "accountDetails" ? "accountDetails" : "bankName"}`;
  const head = path.split(".")[0];
  const fields: readonly string[] = [
    "name", "taxId", "contactName", "phone", "email", "website", "address", "address2", "roadStreet",
    "countryCode", "state", "city", "postcode", "currencyCode", "bankAccounts", "bankDetails",
  ];
  return fields.includes(head) ? (head as keyof CompanyProfileFormValues) : null;
}

/** DOM id (without the `cp-` prefix) of a form field, for focus: bank account fields are `bankAccounts-N-bank|details`. */
export function fieldDomId(field: string): string {
  const account = /^bankAccounts\.(\d+)\.(bankName|accountDetails)$/.exec(field);
  if (account) return `bankAccounts-${account[1]}-${account[2] === "bankName" ? "bank" : "details"}`;
  return field;
}

const fieldMessages: Record<string, string> = {
  unknown: "Choose a value from the list",
  too_long: "This text is too long",
};

export function fieldErrorMessage(error: ServerFieldError): string {
  if (/^bankAccounts\.\d+\./.test(error.path) || error.path === "bankAccounts") {
    if (error.code === "duplicate" && error.path.endsWith(".accountDetails")) return BANK_ACCOUNT_MESSAGES.duplicate;
    if (error.code === "required" && error.path.endsWith(".bankName")) return BANK_ACCOUNT_MESSAGES.bank;
    if (error.code === "too_long" && error.path.endsWith(".bankName")) return BANK_ACCOUNT_MESSAGES.bankTooLong;
    if (error.code === "too_long" && error.path.endsWith(".accountDetails")) return "Account details must be 1,000 characters or fewer";
    if (error.code === "too_many") return BANK_ACCOUNT_MESSAGES.tooMany;
    if (error.path.endsWith(".id")) return "This bank account was removed by someone else. Reload to see the latest.";
  }
  return fieldMessages[error.code] ?? "Check this field";
}

export class LogoUploadError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "LogoUploadError";
  }
}

/** Logo REST upload (SA-CP-04): raw file body, same-origin proxy → gateway → partner. */
export async function uploadLogo(file: File, expectedVersion: number): Promise<CompanyProfile> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/company-profile/logo?expectedVersion=${expectedVersion}`, {
      method: "PUT",
      headers: { "content-type": file.type, "x-gms-csrf": "1" },
      body: file,
      credentials: "same-origin",
    });
  } catch {
    throw new LogoUploadError("NETWORK");
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = (payload as { error?: { code?: unknown } } | null)?.error?.code;
    throw new LogoUploadError(typeof code === "string" ? code : "UNKNOWN");
  }
  return (payload as { profile: CompanyProfile }).profile;
}

export function logoErrorMessage(code: string): string {
  if (code === "PAYLOAD_TOO_LARGE") return "the image must be 10 MB or smaller";
  if (code === "UNSUPPORTED_MEDIA_TYPE") return "choose a JPEG or PNG image";
  if (code === "CONFLICT") return "someone else changed the profile; refresh and try again";
  if (code === "PERMISSION_DENIED") return "you don't have permission to change it";
  return "try again";
}

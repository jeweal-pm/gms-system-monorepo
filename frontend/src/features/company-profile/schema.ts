import { isValidPhoneNumber, type CountryCode } from "libphonenumber-js";
import { z } from "zod";
import { DEFAULT_PHONE_COUNTRY } from "@/lib/phone";
import { ACCOUNT_DETAILS_MAX, BANK_ACCOUNTS_MAX, BANK_NAME_MAX } from "./bank-accounts";

/**
 * Company Profile form (company-profile UI revision 3, SA revision 3, form-guidelines.md). Phone is
 * valid for the chosen country by libphonenumber-js (DEP-CP-02). Bank details are plain text
 * (SA-CP-13). The logo is not part of the Zod schema: it is checked when a file is picked (type and
 * the 10 MB limit) and held as a `LogoChange`.
 */

export const LOGO_MAX_BYTES = 10 * 1024 * 1024;
export const LOGO_TYPES = ["image/jpeg", "image/png"] as const;
export const BANK_DETAILS_MAX_CHARS = 5_000;

export type LogoChange = { kind: "unchanged" } | { kind: "new"; file: File; previewUrl: string } | { kind: "removed" };

/** Owner 2026-12-04: the most characters Address No.1 and Address No.2 take. */
export const ADDRESS_MAX = 50;

const required = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `Enter ${label}`)
    .max(max, `${label[0].toUpperCase()}${label.slice(1)} must be ${max} characters or fewer`);

const optional = (label: string, max: number) => z.string().trim().max(max, `${label} must be ${max} characters or fewer`);

/** Multi-line text as the server stores it (SA-CP-13): LF line breaks, no trailing whitespace. */
export function normalizePlainText(value: string): string {
  return value.replace(/\r\n?/g, "\n").trimEnd();
}

const plainText = (label: string, max: number) =>
  z.string().refine((value) => normalizePlainText(value).length <= max, `${label} must be ${max.toLocaleString("en-US")} characters or fewer`);

export const BANK_ACCOUNT_MESSAGES = {
  bank: "Enter the bank name",
  bankTooLong: `Bank must be ${BANK_NAME_MAX} characters or fewer`,
  duplicate: "This bank account is already listed.",
  tooMany: `Keep to ${BANK_ACCOUNTS_MAX} bank accounts or fewer`,
} as const;

/**
 * company-bank-accounts FE-CBA-002 (form-guidelines, SA api-contract §2; UI revision 2): one card of "Select Bank".
 * `id` is the server id, or null for a card added since the last save. The bank is typed (trimmed, 1-100); details
 * are optional.
 */
export const bankAccountSchema = z.object({
  id: z.string().nullable(),
  bankName: z.string().trim().min(1, BANK_ACCOUNT_MESSAGES.bank).max(BANK_NAME_MAX, BANK_ACCOUNT_MESSAGES.bankTooLong),
  accountDetails: plainText("Account details", ACCOUNT_DETAILS_MAX),
  showOnInvoice: z.boolean(),
});

/** ≤ 20 cards; the same bank with identical details twice → error on the later card's details (Q-CBA-06). */
export const bankAccountsSchema = z
  .array(bankAccountSchema)
  .max(BANK_ACCOUNTS_MAX, BANK_ACCOUNT_MESSAGES.tooMany)
  .superRefine((accounts, ctx) => {
    const seen = new Set<string>();
    accounts.forEach((account, index) => {
      if (!account.bankName) return;
      // Same rule as api-master revision 2: the bank name compares case-insensitively.
      const key = JSON.stringify([account.bankName.toLowerCase(), normalizePlainText(account.accountDetails)]);
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: [index, "accountDetails"], message: BANK_ACCOUNT_MESSAGES.duplicate });
      seen.add(key);
    });
  });

export const companyProfileSchema = z.object({
  name: required("the company name", 200),
  taxId: optional("Tax ID", 50),
  contactName: required("the contact person name", 200),
  phone: z
    .object({ country: z.string(), number: z.string() })
    .refine((phone) => phone.number.trim() !== "", "Enter a phone number")
    .refine((phone) => phone.number.trim() === "" || isValidPhoneNumber(phone.number, phone.country as CountryCode), "Enter a valid phone number for the selected country"),
  email: z.string().trim().min(1, "Enter an email address").max(254, "Email must be 254 characters or fewer").pipe(z.email("Enter a valid email address")),
  website: z
    .string()
    .trim()
    .max(300, "Website must be 300 characters or fewer")
    .refine((value) => value === "" || /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(value), "Enter a web address starting with http:// or https://"),
  // Owner 2026-12-04: Address No.1 / No.2 at most 50 characters (shown as "n / 50" under each field).
  address: required("the address", ADDRESS_MAX),
  address2: optional("Address No.2", ADDRESS_MAX),
  roadStreet: optional("Road/Street", 300),
  countryCode: z.string().min(1, "Choose a country"),
  state: required("the state or province", 100),
  // Optional (owner 2026-10-19): some places have no city.
  city: optional("City", 100),
  postcode: required("the postcode", 20),
  currencyCode: z.string().min(1, "Choose a currency"),
  bankAccounts: bankAccountsSchema,
  bankDetails: plainText("Terms and conditions", BANK_DETAILS_MAX_CHARS),
  showBankDetailsOnInvoice: z.boolean(),
});

export type CompanyProfileFormValues = z.input<typeof companyProfileSchema>;
export type BankAccountFormValue = CompanyProfileFormValues["bankAccounts"][number];

export const emptyBankAccount = (): BankAccountFormValue => ({ id: null, bankName: "", accountDetails: "", showOnInvoice: false });

export const emptyCompanyProfileForm: CompanyProfileFormValues = {
  name: "",
  taxId: "",
  contactName: "",
  phone: { country: DEFAULT_PHONE_COUNTRY, number: "" },
  email: "",
  website: "",
  address: "",
  address2: "",
  roadStreet: "",
  countryCode: "",
  state: "",
  city: "",
  postcode: "",
  currencyCode: "",
  bankAccounts: [],
  bankDetails: "",
  showBankDetailsOnInvoice: false,
};

/** Field order on the page; Save focuses the first invalid one (form-guidelines). */
export const COMPANY_PROFILE_FIELD_ORDER = [
  "name",
  "taxId",
  "contactName",
  "phone",
  "email",
  "website",
  "address",
  "address2",
  "roadStreet",
  "countryCode",
  "state",
  "city",
  "postcode",
  "currencyCode",
  "bankAccounts",
  "bankDetails",
] as const satisfies readonly (keyof CompanyProfileFormValues)[];

/** A bare domain typed into Website gets `https://` on blur (form-guidelines). */
export function normalizeWebsite(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/** Returns an error message for a picked logo file, or null when it is acceptable. */
export function logoFileError(file: File): string | null {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return "Choose a JPEG or PNG image";
  if (file.size > LOGO_MAX_BYTES) return "The image must be 10 MB or smaller";
  return null;
}

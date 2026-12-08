import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { prisma } from "../database/prisma-client";
import { DOCUMENT_TRANSACTION_KEYS, findTransaction, type DocumentTransactionKey } from "../document-setup/document-setup.transactions";

/**
 * export-print SA rev 1 api-contract §1 (BE-EP-002): `printContext.get({ target })`. The 30 print targets are catalog leaf keys
 * (15 transactions = Document Setup keys, 8 reports, 7 setup records). The caller needs `<target>:PRINT` (router). One primary-key
 * read of `company_profile` (id 1) and, for a transaction target, one of `document_setup` by key, in parallel (≤ 2 statements).
 * Never returned: contact name, numbering rows, versions, logo storage key. `bankDetails` is "" unless the invoice flag is on.
 */
export const PRINT_REPORT_TARGETS = [
  "purchase-outstanding", "memo-outstanding-vendor", "memo-outstanding-customer", "outstanding-payable", "outstanding-receivable",
  "stock-card", "stock-value", "aging-stock",
] as const;
export const PRINT_SETUP_TARGETS = ["customer", "vendor", "currency", "location-master", "stone-master", "user-and-permission", "company-profile"] as const;
export const PRINT_TARGETS = [...DOCUMENT_TRANSACTION_KEYS, ...PRINT_REPORT_TARGETS, ...PRINT_SETUP_TARGETS] as const;
export type PrintTarget = DocumentTransactionKey | (typeof PRINT_REPORT_TARGETS)[number] | (typeof PRINT_SETUP_TARGETS)[number];

const TARGET_SET: ReadonlySet<string> = new Set(PRINT_TARGETS);
const TRANSACTION_SET: ReadonlySet<string> = new Set(DOCUMENT_TRANSACTION_KEYS);
export const isPrintTarget = (value: unknown): value is PrintTarget => typeof value === "string" && TARGET_SET.has(value);

export const printContextInputSchema = z.object({ target: z.enum(PRINT_TARGETS as unknown as [PrintTarget, ...PrintTarget[]]) }).strict();
export type PrintContextInput = z.output<typeof printContextInputSchema>;

export type PrintContext = {
  company: null | {
    name: string; taxId: string; address: string; address2: string; roadStreet: string; city: string; state: string; postcode: string; countryCode: string;
    phone: { country: string; e164: string }; email: string; website: string; currencyCode: string; logoVersion: string | null;
    bankDetails: string; showBankDetailsOnInvoice: boolean;
  };
  document: null | { transactionKey: string; name: string; declaration: string };
};

const PROFILE_ID = 1;

@Injectable()
export class PrintContextService {
  async get(target: PrintTarget): Promise<PrintContext> {
    const transaction = TRANSACTION_SET.has(target);
    const [profile, setup] = await Promise.all([
      prisma.companyProfile.findUnique({
        where: { id: PROFILE_ID },
        select: {
          name: true, taxId: true, address: true, address2: true, roadStreet: true, city: true, state: true, postcode: true, countryCode: true,
          phoneCountry: true, phoneE164: true, email: true, website: true, currencyCode: true, logoSha256: true, bankDetails: true, showBankDetailsOnInvoice: true,
        },
      }),
      transaction ? prisma.documentSetup.findUnique({ where: { transactionKey: target }, select: { transactionKey: true, name: true, declaration: true } }) : Promise.resolve(null),
    ]);
    return {
      company: profile ? {
        name: profile.name, taxId: profile.taxId, address: profile.address, address2: profile.address2, roadStreet: profile.roadStreet,
        city: profile.city, state: profile.state, postcode: profile.postcode, countryCode: profile.countryCode.trim(),
        phone: { country: profile.phoneCountry.trim(), e164: profile.phoneE164 }, email: profile.email, website: profile.website,
        currencyCode: profile.currencyCode.trim(),
        // Same version string as the logo GET / companyProfile.get (first 16 hex of the sha-256).
        logoVersion: profile.logoSha256 ? profile.logoSha256.slice(0, 16) : null,
        bankDetails: profile.showBankDetailsOnInvoice ? profile.bankDetails : "",
        showBankDetailsOnInvoice: profile.showBankDetailsOnInvoice,
      } : null,
      // A transaction whose Document Setup row was never saved prints its fixed label and no declaration.
      document: setup ? { transactionKey: setup.transactionKey, name: setup.name, declaration: setup.declaration }
        : transaction ? { transactionKey: target, name: findTransaction(target)?.label ?? target, declaration: "" } : null,
    };
  }
}

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanyProfile } from "@/features/company-profile/api";
import { CompanyProfilePage, firstBankAccountError } from "@/features/company-profile/company-profile-page";
import { bankAccountDomId } from "@/features/company-profile/components/bank-account-card";
import { authTrpc, createAuthTrpcClient } from "@/lib/auth-trpc";
import { createMasterTrpcClient, masterTrpc } from "@/lib/master-trpc";

/**
 * IT-CBA-01 (company-bank-accounts FE-CBA-002/003): the Company Profile page through the app's providers with seeded
 * `permission.mine`, `companyProfile.get` and `companyProfile.options` caches (the revision 2 contract shapes: free-text `bankName`, no bank list).
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/setup/company-profile",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const profile: CompanyProfile = {
  name: "Silom Gems Co., Ltd.",
  taxId: "",
  contactName: "Contact",
  phone: { country: "TH", e164: "+66812345678" },
  email: "admin@example.com",
  website: "",
  address: "1 Silom Road",
  address2: "",
  roadStreet: "",
  countryCode: "TH",
  state: "Bangkok",
  city: "",
  postcode: "10500",
  currencyCode: "THB",
  bankDetails: "Pay to KBank 123",
  showBankDetailsOnInvoice: true,
  // Cast: also type-checks while api-master still declares the revision 1 `bankCode`.
  bankAccounts: [
    { id: "acc-2", position: 2, bankName: "Kasikornbank", accountDetails: "Silom Gems\nAcc. no. 052-1-23456-7", showOnInvoice: false },
    { id: "acc-1", position: 1, bankName: "Bangkok Bank", accountDetails: "Silom Gems\nAcc. no. 141-3-08765-4", showOnInvoice: true },
  ] as unknown as CompanyProfile["bankAccounts"],
  version: 3,
  logo: null,
  updatedAt: "2026-12-08T04:00:00.000Z",
  updatedBy: "user-1",
};
const OPTIONS = {
  countries: [{ code: "TH", name: "Thailand" }],
  currencies: [{ code: "THB", name: "Thai Baht", active: true }],
};

function page(permissions: string[], saved: CompanyProfile | null = profile) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(getQueryKey(authTrpc.permission.mine, undefined, "query"), { isSuperAdmin: false, permissions });
  queryClient.setQueryData(getQueryKey(masterTrpc.companyProfile.get, undefined, "query"), { profile: saved });
  queryClient.setQueryData(getQueryKey(masterTrpc.companyProfile.options, undefined, "query"), OPTIONS);
  const authProps = { client: createAuthTrpcClient(), queryClient } as ComponentProps<typeof authTrpc.Provider>;
  const masterProps = { client: createMasterTrpcClient(), queryClient } as ComponentProps<typeof masterTrpc.Provider>;
  const tree: ReactNode = createElement(CompanyProfilePage);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient }, createElement(authTrpc.Provider, authProps, createElement(masterTrpc.Provider, masterProps, tree))))
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");
}

describe("IT-CBA-01 Company Profile page with Select Bank", () => {
  it("Select Bank sits after Company Currency and before Terms and Conditions; accounts in position order", () => {
    const html = page(["company-profile:VIEW", "company-profile:EDIT"]);
    const currency = html.indexOf(">Company Currency</h2>");
    const selectBank = html.indexOf(">Select Bank</h2>");
    const bankDetails = html.indexOf(">Terms and Conditions</h2>");
    expect(currency).toBeGreaterThan(0);
    expect(selectBank).toBeGreaterThan(currency);
    expect(bankDetails).toBeGreaterThan(selectBank);
    expect(html).toContain('aria-label="2 bank accounts"');
    expect(html.indexOf(">Bangkok Bank</span>")).toBeLessThan(html.indexOf(">Kasikornbank</span>"));
    expect(html).toContain("Acc. no. 141-3-08765-4");
    expect(html).not.toContain("Company Bank Details");
  });
  it("View mode: read-only cards (no trash / Add); Terms and Conditions (revision 2) keeps the same textarea and checkbox", () => {
    const html = page(["company-profile:VIEW", "company-profile:EDIT"]);
    expect(html).not.toContain("Remove bank account");
    expect(html).not.toContain("Add another bank account");
    expect(html).toContain('id="cp-bankDetails"');
    expect(html).toContain('placeholder="Enter the terms and conditions for your documents..."');
    expect(html).toContain('<p id="company-bank-description" class="mt-1 mb-6 text-sm text-gms-text-secondary">Printed at the bottom of your documents.</p>');
    expect(html).toMatch(/<textarea id="cp-bankDetails" aria-labelledby="company-bank-title" aria-describedby="company-bank-description"/);
    expect(html).toContain(">Pay to KBank 123</textarea>");
    expect(html).toContain("Show on documents");
    expect(html).not.toContain("Need to show on invoice");
    expect(html).toMatch(/<input id="cp-bankAccounts-0-bank"[^>]*value="Bangkok Bank"/);
  });
  it("Setup (no profile yet, EDIT): empty state with 'Add bank account'", () => {
    const html = page(["company-profile:VIEW", "company-profile:EDIT"], null);
    expect(html).toContain("No bank accounts yet.");
    expect(html).toContain("Add bank account<");
  });
  it("firstBankAccountError: first card in order, Bank before Account details", () => {
    expect(firstBankAccountError(undefined)).toBeNull();
    const errors = [undefined, { accountDetails: { message: "x" } }, { bankName: { message: "y" } }] as never;
    expect(firstBankAccountError(errors)).toBe("bankAccounts.1.accountDetails");
    expect(firstBankAccountError([{ bankName: { message: "y" }, accountDetails: { message: "x" } }] as never)).toBe("bankAccounts.0.bankName");
    expect(bankAccountDomId(1, "details")).toBe("cp-bankAccounts-1-details");
  });
});

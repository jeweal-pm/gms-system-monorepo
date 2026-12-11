/**
 * company-bank-accounts FE-CBA-001 (UI revision 2, owner 2026-12-10): the shared "Select Bank" types and the one
 * summary rule used by the Company Profile cards and the Payable / Receivable Bank select. Pure; no client import.
 * Revision 2: the bank is free text (`bankName`, 1-100 characters); there is no bank list and no bank code.
 */

/** `companyProfile.get` → `profile.bankAccounts[]` (active, ordered by position). */
export type CompanyBankAccount = {
  id: string;
  position: number;
  bankName: string;
  accountDetails: string;
  /** Stored only; prints nothing in this revision (D-06, SA-CBA-09). */
  showOnInvoice: boolean;
};

/** `payable.options.bankAccounts[]` / inventory `GET /receivable/options` `bankAccounts[]`. An older server may also send `bankCode` (ignored). */
export type PaymentBankAccountOption = { id: string; bankName: string; accountDetails: string; bankCode?: string };

export const BANK_ACCOUNTS_MAX = 20;
export const ACCOUNT_DETAILS_MAX = 1_000;
export const BANK_NAME_MAX = 100;
export const NO_ACCOUNT_DETAILS = "No account details yet";

/** Non-empty, trimmed lines of the account details (CRLF or LF). */
export function accountDetailLines(details: string): string[] {
  return details
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Prototype `summary()`: with two or more lines the first (normally the account name) is left out and the rest joined
 * by " · "; one line is the summary itself; no lines → null (the card shows `NO_ACCOUNT_DETAILS`).
 */
export function bankAccountSummary(details: string): string | null {
  const lines = accountDetailLines(details);
  if (lines.length > 1) return lines.slice(1).join(" · ");
  return lines[0] ?? null;
}

/** Dropdown text on other pages: "{Bank} · {summary}", or the bank alone without details. */
export function bankAccountLabel(account: Pick<PaymentBankAccountOption, "bankName" | "accountDetails">): string {
  const summary = bankAccountSummary(account.accountDetails);
  // Do not repeat the bank when the details only name it.
  return summary && summary !== account.bankName ? `${account.bankName} · ${summary}` : account.bankName;
}

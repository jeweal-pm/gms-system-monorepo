"use client";

import { bankAccountLabel, type PaymentBankAccountOption } from "@/features/company-profile/bank-accounts";
import { cx } from "@/features/quotation/components/ui";
import { SelectPopup } from "@/components/ui/select-popup";
import { useDocText } from "@/i18n/doc-text";

/** Company Profile route (opened in a new tab so the draft is kept, Q-CBA-11). */
export const COMPANY_PROFILE_HREF = "/setup/company-profile";
export const NO_BANK_ACCOUNTS_HINT = "Add bank accounts in Company Profile.";
export const BANK_ACCOUNTS_LOAD_ERROR = "Couldn't load bank accounts.";

/** The Bank choices of a Payable / Receivable page (its `options` read, SA-CBA-06). */
export type BankAccountChoices = {
  accounts: readonly PaymentBankAccountOption[];
  status: "loading" | "error" | "ready";
  onRetry: () => void;
  /** The Company Profile link shows only with `company-profile:VIEW`. */
  canOpenCompanyProfile: boolean;
};

/**
 * CBA-05 (company-bank-accounts UI revision 1, "Payable and Receivable — Bank field"): a native select of the company
 * bank accounts in Company Profile order, labelled "{Bank} · {summary}". Under it: the full text of the chosen account,
 * "Previously entered: {text}" for a legacy / removed account (the select then starts empty), the empty-list hint with
 * the Company Profile link, the load error with Retry, and the field error. Plain text only.
 */
export function BankAccountSelect({
  id,
  name,
  value,
  legacyText,
  choices,
  error,
  disabled = false,
  inputClass,
  onChange,
}: {
  id: string;
  name: string;
  value: string;
  /** The stored bank text of this payment (snapshot or legacy free text). */
  legacyText: string;
  choices: BankAccountChoices;
  error?: string;
  disabled?: boolean;
  inputClass: string;
  onChange: (accountId: string) => void;
}) {
  const tx = useDocText();
  const { accounts, status } = choices;
  const selected = accounts.find((account) => account.id === value) ?? null;
  const empty = status === "ready" && accounts.length === 0;
  const previous = !selected && legacyText.trim() ? legacyText.trim() : null;
  const errorId = `${id}-error`;
  const detailId = `${id}-detail`;
  const describedBy = [error ? errorId : null, selected || previous || empty || status === "error" ? detailId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="block text-xs font-medium text-[#1C252E]">
      <label htmlFor={id}>
        {tx("Bank")}<span className="text-gms-danger"> *</span>
      </label>
      <select
        id={id}
        name={name}
        value={selected ? selected.id : ""}
        disabled={disabled || empty || status !== "ready"}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy}
        aria-busy={status === "loading" || undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cx(inputClass, "mt-1 truncate font-normal")}
      >
        {status === "loading" ? (
          <option value="">{tx("Loading…")}</option>
        ) : empty ? (
          <option value="">{tx("No bank accounts")}</option>
        ) : (
          <>
            <option value="" disabled>
              {tx("Select bank account")}
            </option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {bankAccountLabel(account)}
              </option>
            ))}
          </>
        )}
      </select>
      <SelectPopup />
      <div id={detailId} className="font-normal text-gms-text-secondary">
        {selected && <p className="mt-1 text-xs leading-4 break-words">{bankAccountLabel(selected)}</p>}
        {previous && <p className="mt-1 text-xs leading-4 break-words">{tx("Previously entered:")} {previous}</p>}
        {empty && (
          <p className="mt-1 text-xs leading-4">
            {choices.canOpenCompanyProfile ? (
              <>
                {tx("Add bank accounts in")}{" "}
                <a href={COMPANY_PROFILE_HREF} target="_blank" rel="noopener noreferrer" className="font-medium text-gms-primary hover:underline">
                  {tx("Company Profile")}
                </a>
                .
              </>
            ) : (
              tx(NO_BANK_ACCOUNTS_HINT)
            )}
          </p>
        )}
        {status === "error" && (
          <p className="mt-1 text-xs leading-4 text-[#DF1016]">
            {tx(BANK_ACCOUNTS_LOAD_ERROR)}{" "}
            <button type="button" onClick={choices.onRetry} className="font-medium text-[#0E5E63] underline">
              {tx("Retry")}
            </button>
          </p>
        )}
      </div>
      {error && (
        <span id={errorId} className="mt-1 block text-xs text-[#DF1016]">
          {tx(error)}
        </span>
      )}
    </div>
  );
}

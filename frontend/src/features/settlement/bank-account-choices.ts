"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { PaymentBankAccountOption } from "@/features/company-profile/bank-accounts";
import { useDocumentAccess } from "@/features/trade-document/document-api";
import type { BankAccountChoices } from "./components/bank-account-select";

type OptionsRead = {
  data?: { bankAccounts?: readonly PaymentBankAccountOption[] } | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: () => unknown;
};

/** The Bank choices of a settlement options read; `null` ids while it is not loaded (validation then leaves it to the server). */
export function bankAccountChoicesOf(options: OptionsRead, canOpenCompanyProfile: boolean): { choices: BankAccountChoices; ids: ReadonlySet<string> | null } {
  const accounts = options.data?.bankAccounts ?? [];
  const status = options.data ? "ready" : options.isError ? "error" : "loading";
  return {
    choices: { accounts, status, onRetry: () => void options.refetch(), canOpenCompanyProfile },
    ids: options.data ? new Set(accounts.map((account) => account.id)) : null,
  };
}

/**
 * company-bank-accounts FE-CBA-005/006: the Bank select data of the Payable / Receivable page from its own `options`
 * read (SA-CBA-06), the Company Profile link permission (`company-profile:VIEW`, UX only), and a stable getter of the
 * offered ids for the form resolver.
 */
export function useBankAccountChoices(options: OptionsRead) {
  const canOpenCompanyProfile = useDocumentAccess("company-profile")?.view ?? false;
  const { data, isPending, isError, refetch } = options;
  const result = useMemo(() => bankAccountChoicesOf({ data, isPending, isError, refetch }, canOpenCompanyProfile), [data, isPending, isError, refetch, canOpenCompanyProfile]);
  const idsRef = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    idsRef.current = result.ids;
  }, [result.ids]);
  const currentIds = useCallback(() => idsRef.current, []);
  return { ...result, currentIds };
}

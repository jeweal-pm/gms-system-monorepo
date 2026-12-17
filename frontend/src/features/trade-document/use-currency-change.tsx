"use client";

import { useConfirm } from "@/features/quotation/components/use-confirm";
import {
  afterDialogClose,
  currencyChangeConfirm,
  currencyChangePatch,
  type CurrencyBoundRows,
  type DocumentCurrency,
  type DocumentMoney,
  type RateBook,
} from "./document-currency";

type Line = DocumentMoney["lines"][number];

/**
 * INV-20261214-002 on vendor documents (owner 2026-12-16): after the Currency changes, rows bound to the old currency go
 * and the money left on the document is recalculated (old price × old rate ÷ new rate); Cancel puts the previous currency
 * and rate back. Nothing is asked when nothing would change. Render `dialog` once.
 */
export function useCurrencyChange<L extends Line>(form: {
  getValues: () => DocumentMoney<L>;
  setValue: (name: "currency" | "exchangeRate" | keyof DocumentMoney<L>, value: never, options: { shouldDirty: boolean }) => void;
  book: RateBook | undefined;
  bound?: CurrencyBoundRows<L>;
}) {
  const { confirm, dialog } = useConfirm();
  const set = (name: Parameters<typeof form.setValue>[0], value: unknown) => form.setValue(name, value as never, { shouldDirty: true });

  /** Call after the new currency and its rate are on the form; `previous` is what it was before. */
  const changed = (previous: DocumentCurrency, next: DocumentCurrency) => {
    if (previous.currency === next.currency) return;
    const plan = currencyChangePatch(form.getValues(), previous, next, form.book, form.bound);
    if (!plan.patch) return;
    const removal = plan.removed > 0 && form.bound ? form.bound.removal(plan.removed) : "";
    void (async () => {
      const ok = await confirm(currencyChangeConfirm(removal, plan.recalculated ? { from: previous.currency, to: next.currency } : null));
      await afterDialogClose();
      if (!ok) {
        set("currency", previous.currency);
        set("exchangeRate", previous.exchangeRate);
        return;
      }
      const { patch } = currencyChangePatch(form.getValues(), previous, next, form.book, form.bound);
      for (const [name, value] of Object.entries(patch ?? {})) set(name as keyof DocumentMoney<L>, value);
    })();
  };

  return { changed, dialog };
}

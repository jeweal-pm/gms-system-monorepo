"use client";

import { useEffect, type ReactNode } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Field, FormDateInput, FormSelect, TextInput } from "@/features/quotation/components/ui";
import { quotationCurrencyOptions, quotationExchangeRate } from "@/features/quotation/lib/currency";
import { exchangeRateLabel } from "@/features/quotation/lib/format";
import { memoReceiveLoadError, useCurrencyRates, type MemoReceiveOptions } from "../api";
import { MAX_REF, type MemoReceiveFormValues } from "../schema";
import type { DocumentMoney } from "@/features/trade-document/document-currency";
import { useCurrencyChange } from "@/features/trade-document/use-currency-change";
import { useDocText } from "@/i18n/doc-text";

/**
 * Header fields (ui-spec I-01…I-07): vendors and their addresses from `memoReceive.options` (rev 3), exchange rates
 * from Setup › Currency. Choosing a vendor picks its default address and currency (Q-MR-06).
 */
export function MemoReceiveInfoForm({ options, optionsError }: { options: MemoReceiveOptions | undefined; optionsError?: unknown }) {
  const {
    register,
    setValue,
    getValues,
    resetField,
    control,
    formState: { errors, isSubmitted },
  } = useFormContext<MemoReceiveFormValues>();
  const vendorId = useWatch({ control, name: "vendorId" }) ?? "";
  const currency = useWatch({ control, name: "currency" }) ?? "";
  const exchangeRate = useWatch({ control, name: "exchangeRate" }) ?? "";

  const rates = useCurrencyRates();
  const items = rates.data?.items ?? [];
  const baseCode = rates.data?.baseCode ?? options?.companyCurrency ?? null;

  const vendors = options?.vendors ?? [];
  const vendorOptions = vendors.map((v) => ({ value: v.id, label: `${v.code ? `${v.code} · ` : ""}${v.name}${v.active ? "" : " (inactive)"}` }));
  const addressOptions = (vendors.find((v) => v.id === vendorId)?.addresses ?? []).map((a) => ({ value: a.id, label: a.label }));

  const { changed, dialog } = useCurrencyChange({
    getValues: () => getValues() as DocumentMoney,
    setValue: (name, value, opts) => setValue(name as "currency", value, opts),
    book: rates.data ? { baseCode, items } : undefined,
  });

  // INV-20261214-002 (owner 2026-12-16): money already on the memo asks Recalculate / Cancel when the currency changes.
  // `currency` / `exchangeRate` are still this render's (the values before the change).
  const onCurrencyChange = (code: string) => {
    const previous = { currency, exchangeRate };
    const nextRate = quotationExchangeRate(items, baseCode, code);
    setValue("exchangeRate", nextRate, { shouldDirty: true });
    changed(previous, { currency: code, exchangeRate: nextRate });
  };

  const onVendorChange = (id: string) => {
    const vendor = vendors.find((v) => v.id === id);
    const addresses = vendor?.addresses ?? [];
    // INV-20261107-005: once a Save was tried, a field the vendor fills is checked again (its "Required" clears).
    setValue("addressId", (addresses.find((a) => a.isDefault) ?? addresses[0])?.id ?? "", { shouldDirty: true, shouldValidate: isSubmitted });
    if (vendor?.currency) {
      setValue("currency", vendor.currency, { shouldDirty: true, shouldValidate: isSubmitted });
      onCurrencyChange(vendor.currency);
    }
  };

  // A new document starts in the company currency, and its rate fills once the currency list arrives. INV-20261107-008: a value the page fills in by itself becomes the field's default too, so an untouched document isn't "unsaved".
  useEffect(() => {
    if (currency === "" && baseCode) resetField("currency", { defaultValue: baseCode });
  }, [currency, baseCode, resetField]);
  const initialRate = rates.data ? quotationExchangeRate(items, baseCode, currency) : "";
  useEffect(() => {
    if (exchangeRate === "" && initialRate !== "") resetField("exchangeRate", { defaultValue: initialRate });
  }, [exchangeRate, initialRate, resetField]);

  const optionsMessage = optionsError ? memoReceiveLoadError(optionsError, "vendors") : undefined;
  // FE-I18N-004 (owner 2026-12-21): Memo Receive (ใบยืมสินค้าเข้า) is translated in full.
  const tx = useDocText();

  return (
    // Columns follow the form's own width (the row panel narrows it), not the window (INV-20261102-005).
    <div className="@container px-6 py-6">
    <div className="grid grid-cols-1 gap-x-4 gap-y-5 @2xl:grid-cols-2 @4xl:grid-cols-[200px_1fr_1fr_1fr]">
      <Field label={tx("Doc Date")} required error={errors.docDate?.message}>
        <FormDateInput<MemoReceiveFormValues> name="docDate" />
      </Field>
      <LoadNote message={optionsMessage}>
        <Field label={tx("Vendor")} required error={errors.vendorId?.message}>
          <FormSelect<MemoReceiveFormValues> name="vendorId" options={vendorOptions} onValueChange={onVendorChange} />
        </Field>
      </LoadNote>
      <div className="@2xl:col-span-2">
        <Field label={tx("Address")} required error={errors.addressId?.message}>
          <FormSelect<MemoReceiveFormValues> name="addressId" options={addressOptions} disabled={!vendorId} />
        </Field>
      </div>

      <Field label={tx("Due Date")} required error={errors.dueDate?.message}>
        <FormDateInput<MemoReceiveFormValues> name="dueDate" notBefore="docDate" />
      </Field>
      <LoadNote message={rates.error ? memoReceiveLoadError(rates.error, "currencies") : undefined}>
        <Field label={tx("Currency")} required error={errors.currency?.message}>
          <FormSelect<MemoReceiveFormValues> name="currency" options={quotationCurrencyOptions(items, currency)} onValueChange={onCurrencyChange} />
        </Field>
      </LoadNote>
      <Field label={tx(exchangeRateLabel(baseCode, currency))} error={errors.exchangeRate?.message}>
        <TextInput readOnly tabIndex={-1} aria-readonly className="pointer-events-none select-none caret-transparent" placeholder="Exchange Rate" {...register("exchangeRate")} />
      </Field>
      <Field label={tx("Ref.")} error={errors.ref?.message}>
        <TextInput maxLength={MAX_REF} {...register("ref")} />
      </Field>
    </div>
    {dialog}
    </div>
  );
}

function LoadNote({ message, className, children }: { message?: string; className?: string; children: ReactNode }) {
  const tx = useDocText();
  return (
    <div className={className}>
      {children}
      {message && <p role="alert" className="mt-1 pl-4 text-xs text-[#E5484D]">{tx(message)}</p>}
    </div>
  );
}

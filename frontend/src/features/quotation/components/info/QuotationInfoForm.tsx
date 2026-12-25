"use client";

import { useEffect } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { masterTrpc } from "@/lib/master-trpc";
import { retryTransient } from "@/lib/trpc-error";
import { quotationCurrencyOptions, quotationExchangeRate } from "../../lib/currency";
import { exchangeRateLabel } from "../../lib/format";
import { useOptions } from "../../options-context";
import type { QuotationFormValues } from "../../schema";
import { Field, FormDateInput, FormSelect, TextInput } from "../ui";
import { useConfirm } from "../use-confirm";
import { afterDialogClose, convertDocumentMoney, rateOf, recalculateConfirm, type DocumentMoney } from "@/features/trade-document/document-currency";

/**
 * Header fields (ADR-0025 §1): customers and addresses from `quotation.options` (SA-QT-06); currencies and
 * the exchange rate from Setup › Currency (currency UI rev 1: Exchange Rate = the Selling Rate).
 */
export function QuotationInfoForm({ recalculatePrices = false }: { recalculatePrices?: boolean } = {}) {
  const {
    register,
    getValues,
    setValue,
    resetField,
    control,
    formState: { errors },
  } = useFormContext<QuotationFormValues>();
  const options = useOptions();
  const customerId = useWatch({ control, name: "customerId" });
  const currency = useWatch({ control, name: "currency" }) ?? "";
  const exchangeRate = useWatch({ control, name: "exchangeRate" }) ?? "";
  // Setup › Currency (currency UI rev 1): readable with quotation:VIEW.
  const currencyOptions = masterTrpc.currency.options.useQuery(undefined, { staleTime: 60_000, retry: retryTransient });
  const items = currencyOptions.data?.items ?? [];
  const baseCode = currencyOptions.data?.baseCode ?? null;
  const customers = options?.customers ?? [];
  const customerOptions = customers.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}${c.active ? "" : " (inactive)"}` }));
  const addresses = customers.find((c) => c.id === customerId)?.addresses ?? [];
  const shippingOptions = addresses.filter((a) => a.type === "SHIPPING").map((a) => ({ value: a.id, label: a.label }));
  const invoiceOptions = addresses.filter((a) => a.type === "INVOICE").map((a) => ({ value: a.id, label: a.label }));

  const { confirm, dialog } = useConfirm();
  const book = currencyOptions.data ? { baseCode, items } : undefined;

  // Exchange Rate = the currency's Selling Rate (Q-CUR-07); the base currency leaves it empty.
  // INV-20261214-002 (owner 2026-12-15): with money already on the document, Recalculate moves it to the new currency
  // (old price × old rate ÷ new rate); Cancel puts the previous currency and rate back. `currency` / `exchangeRate` here are
  // still the values before this change (this render's).
  const onCurrencyChange = (code: string) => {
    const previous = { currency, exchangeRate };
    const nextRate = quotationExchangeRate(items, baseCode, code);
    setValue("exchangeRate", nextRate, { shouldDirty: true });
    if (!recalculatePrices || !previous.currency || code === previous.currency) return;
    const from = rateOf(previous.currency, book, previous);
    const to = rateOf(code, book, { currency: code, exchangeRate: nextRate });
    if (!convertDocumentMoney(getValues() as DocumentMoney, from, to)) return;
    void (async () => {
      const ok = await confirm(recalculateConfirm(previous.currency, code));
      await afterDialogClose();
      if (!ok) {
        setValue("currency", previous.currency, { shouldDirty: true });
        setValue("exchangeRate", previous.exchangeRate, { shouldDirty: true });
        return;
      }
      const patch = convertDocumentMoney(getValues() as DocumentMoney, from, to);
      for (const [name, value] of Object.entries(patch ?? {})) setValue(name as "lines", value as never, { shouldDirty: true });
    })();
  };

  // Changing the customer picks its default addresses and currency (ADR-0025 open question 8).
  const onCustomerChange = (id: string) => {
    const customer = customers.find((c) => c.id === id);
    const pick = (type: "SHIPPING" | "INVOICE") => {
      const list = customer?.addresses.filter((a) => a.type === type) ?? [];
      return (list.find((a) => a.isDefault) ?? list[0])?.id ?? "";
    };
    setValue("shippingAddressId", pick("SHIPPING"), { shouldDirty: true });
    setValue("invoiceAddressId", pick("INVOICE"), { shouldDirty: true });
    if (customer?.currency) {
      setValue("currency", customer.currency, { shouldDirty: true });
      onCurrencyChange(customer.currency);
    }
  };

  // A new quotation starts with a currency but no rate: fill it once the currency list arrives.
  const initialRate = currencyOptions.data ? quotationExchangeRate(currencyOptions.data.items, currencyOptions.data.baseCode, currency) : "";
  useEffect(() => {
    // INV-20261107-008: a value the page fills in by itself becomes the field's default too, so an untouched document isn't "unsaved".
    if (exchangeRate === "" && initialRate !== "") resetField("exchangeRate", { defaultValue: initialRate });
  }, [exchangeRate, initialRate, resetField]);

  return (
    // Columns follow the form's own width (the row panel narrows it), not the window (INV-20261102-005).
    <div className="@container px-6 py-6">
    <div className="grid grid-cols-1 gap-x-4 gap-y-5 @2xl:grid-cols-2 @4xl:grid-cols-[200px_1fr_1fr_1fr]">
      {/* View mode lists Doc Date, Due Date first (owner design 2026-11-30). */}
      <Field label="Doc Date" required error={errors.docDate?.message} className="[.gms-view-body_&]:order-[-2]">
        <FormDateInput<QuotationFormValues> name="docDate" />
      </Field>
      <Field label="Customer" required error={errors.customerId?.message}>
        <FormSelect<QuotationFormValues> name="customerId" options={customerOptions} onValueChange={onCustomerChange} />
      </Field>
      <Field label="Shipping Address" required error={errors.shippingAddressId?.message}>
        <FormSelect<QuotationFormValues> name="shippingAddressId" options={shippingOptions} />
      </Field>
      <Field label="Invoice Address" required error={errors.invoiceAddressId?.message}>
        <FormSelect<QuotationFormValues> name="invoiceAddressId" options={invoiceOptions} />
      </Field>

      <Field label="Due Date" required error={errors.dueDate?.message} className="[.gms-view-body_&]:order-[-1]">
        <FormDateInput<QuotationFormValues> name="dueDate" notBefore="docDate" />
      </Field>
      <Field label="Currency" required error={errors.currency?.message}>
        <FormSelect<QuotationFormValues> name="currency" options={quotationCurrencyOptions(items, currency)} onValueChange={onCurrencyChange} />
      </Field>
      <Field label={exchangeRateLabel(baseCode, currency)} error={errors.exchangeRate?.message}>
        <TextInput readOnly tabIndex={-1} aria-readonly className="pointer-events-none select-none caret-transparent" placeholder="Exchange Rate" {...register("exchangeRate")} />
      </Field>
      <Field label="Ref.">
        <TextInput maxLength={100} {...register("ref")} />
      </Field>
    </div>
    {dialog}
    </div>
  );
}

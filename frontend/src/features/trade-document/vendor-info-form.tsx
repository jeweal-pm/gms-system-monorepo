"use client";

import { useEffect, useRef } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Field, FormDateInput, FormSelect, TextInput } from "@/features/quotation/components/ui";
import { quotationCurrencyOptions, quotationExchangeRate } from "@/features/quotation/lib/currency";
import { exchangeRateLabel, formatDate } from "@/features/quotation/lib/format";
import { masterTrpc } from "@/lib/master-trpc";
import { retryTransient } from "@/lib/trpc-error";
import type { CurrencyBoundRows, DocumentMoney } from "./document-currency";
import { useCurrencyChange } from "./use-currency-change";
import { useDocText } from "@/i18n/doc-text";

/** Header fields every vendor document form has (memo out return, memo return). */
export type VendorHeaderValues = { docDate: string; dueDate: string; vendorId: string; addressId: string; currency: string; exchangeRate: string; ref: string };

/** The vendor part of `*.options` (master `vendorDocumentOptions`). */
export type VendorOptions = {
  vendors: { id: string; code: string; name: string; active: boolean; currency: string | null; addresses: { id: string; label: string; isDefault: boolean }[] }[];
};

/**
 * Header of the vendor documents (memo-out-return source 01, memo-return source 01): Doc Date, Vendor, Address;
 * Due Date, Currency, Exchange Rate (read-only, Setup › Currency) and Ref. Choosing a vendor picks its default
 * address and currency; `onVendorChange` lets a document react too (memo return clears rows of another vendor).
 * INV-20261107-002: choosing the vendor that is already chosen changes nothing, and `confirmVendorChange` may ask before
 * a real change (No keeps the old vendor and everything that depends on it).
 */
export function VendorDocumentInfoForm({ options, onVendorChange: afterVendorChange, confirmVendorChange, showDueDate = true, currencyBound }: {
  options: VendorOptions | undefined;
  /** Rows a currency change removes (picked from a source in the old currency); the rest of the money is recalculated. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each document has its own line type
  currencyBound?: CurrencyBoundRows<any>;
  onVendorChange?: (vendorId: string) => void;
  confirmVendorChange?: (vendorId: string) => Promise<boolean>;
  /** Owner 2026-11-16: Memo Return has no Due Date field (it follows the Doc Date, see memo-return api). */
  showDueDate?: boolean;
}) {
  const { register, control, setValue, getValues, resetField, formState: { errors, isSubmitted } } = useFormContext<VendorHeaderValues & DocumentMoney>();
  const vendorId = useWatch({ control, name: "vendorId" });
  // The vendor the document is on; it follows loads and resets, but not a choice that is still being confirmed.
  const committedVendor = useRef(vendorId);
  const choosing = useRef(false);
  useEffect(() => {
    if (!choosing.current) committedVendor.current = vendorId;
  }, [vendorId]);
  const currency = useWatch({ control, name: "currency" }) ?? "";
  const exchangeRate = useWatch({ control, name: "exchangeRate" }) ?? "";
  const currencyOptions = masterTrpc.currency.options.useQuery(undefined, { staleTime: 60_000, retry: retryTransient });
  const items = currencyOptions.data?.items ?? [];
  const baseCode = currencyOptions.data?.baseCode ?? null;
  const vendors = options?.vendors ?? [];
  const vendorOptions = vendors.map((v) => ({ value: v.id, label: `${v.code} · ${v.name}${v.active ? "" : " (inactive)"}` }));
  const addressOptions = (vendors.find((v) => v.id === vendorId)?.addresses ?? []).map((a) => ({ value: a.id, label: a.label }));

  const tx = useDocText();
  const { changed, dialog } = useCurrencyChange({
    getValues: () => getValues(),
    setValue: (name, value, opts) => setValue(name as "currency", value, opts),
    book: currencyOptions.data ? { baseCode, items } : undefined,
    bound: currencyBound,
  });

  // Owner 2026-10-27: one Exchange Rate per currency, read-only here. INV-20261214-002 (owner 2026-12-16): money already on
  // the document asks Recalculate / Cancel. `currency` / `exchangeRate` are still this render's (the values before the change).
  const onCurrencyChange = (code: string) => {
    const previous = { currency, exchangeRate };
    const nextRate = quotationExchangeRate(items, baseCode, code);
    setValue("exchangeRate", nextRate, { shouldDirty: true });
    changed(previous, { currency: code, exchangeRate: nextRate });
  };
  const onVendorChange = async (id: string) => {
    const previous = committedVendor.current;
    if (id === previous) return;
    if (confirmVendorChange) {
      choosing.current = true;
      const ok = await confirmVendorChange(id);
      choosing.current = false;
      if (!ok) {
        setValue("vendorId", previous);
        return;
      }
    }
    committedVendor.current = id;
    const vendor = vendors.find((v) => v.id === id);
    const addresses = vendor?.addresses ?? [];
    // INV-20261107-005: once a Save was tried, a field the vendor fills is checked again (its "Required" clears).
    setValue("addressId", (addresses.find((a) => a.isDefault) ?? addresses[0])?.id ?? "", { shouldDirty: true, shouldValidate: isSubmitted });
    afterVendorChange?.(id);
    if (vendor?.currency) {
      setValue("currency", vendor.currency, { shouldDirty: true, shouldValidate: isSubmitted });
      onCurrencyChange(vendor.currency);
    }
  };

  const initialRate = currencyOptions.data ? quotationExchangeRate(items, baseCode, currency) : "";
  useEffect(() => {
    // INV-20261107-008: a value the page fills in by itself becomes the field's default too, so an untouched document isn't "unsaved".
    if (exchangeRate === "" && initialRate !== "") resetField("exchangeRate", { defaultValue: initialRate });
  }, [exchangeRate, initialRate, resetField]);

  return (
    <div className="@container flex flex-col gap-5 px-6 py-6">
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 @2xl:grid-cols-2 @4xl:grid-cols-[200px_1fr_1fr]">
        <Field label={tx("Doc Date")} required error={errors.docDate?.message}>
          <FormDateInput<VendorHeaderValues> name="docDate" />
        </Field>
        <Field label={tx("Vendor")} required error={errors.vendorId?.message}>
          <FormSelect<VendorHeaderValues> name="vendorId" options={vendorOptions} onValueChange={(id) => void onVendorChange(id)} />
        </Field>
        <Field label={tx("Address")} required error={errors.addressId?.message}>
          <FormSelect<VendorHeaderValues> name="addressId" options={addressOptions} />
        </Field>
      </div>
      <div className={`grid grid-cols-1 gap-x-4 gap-y-5 @2xl:grid-cols-2 ${showDueDate ? "@4xl:grid-cols-[200px_1fr_1fr_1fr]" : "@4xl:grid-cols-3"}`}>
        {showDueDate && (
          <Field label={tx("Due Date")} required error={errors.dueDate?.message}>
            <FormDateInput<VendorHeaderValues> name="dueDate" notBefore="docDate" />
          </Field>
        )}
        <Field label={tx("Currency")} required error={errors.currency?.message}>
          <FormSelect<VendorHeaderValues> name="currency" options={quotationCurrencyOptions(items, currency)} onValueChange={onCurrencyChange} />
        </Field>
        <Field label={tx(exchangeRateLabel(baseCode, currency))} error={errors.exchangeRate?.message}>
          <TextInput readOnly tabIndex={-1} aria-readonly className="pointer-events-none select-none caret-transparent" placeholder="Exchange Rate" {...register("exchangeRate")} />
        </Field>
        <Field label={tx("Ref.")}>
          <TextInput maxLength={100} {...register("ref")} />
        </Field>
      </div>
      {dialog}
    </div>
  );
}

/**
 * A saved vendor document in view mode (memo-return design, view): "<title>" card with Doc Date, Due Date, Vendor,
 * Address, Currency, Exchange Rate and Ref. as text.
 */
export function VendorDocumentDetails({ title, values, options, showDueDate = true }: { title: string; values: VendorHeaderValues; options: VendorOptions | undefined; showDueDate?: boolean }) {
  const vendor = options?.vendors.find((v) => v.id === values.vendorId);
  const address = vendor?.addresses.find((a) => a.id === values.addressId);
  const tx = useDocText();
  const items: [string, string][] = [
    ["Doc Date", values.docDate ? formatDate(values.docDate) : "—"],
    ...(showDueDate ? [["Due Date", values.dueDate ? formatDate(values.dueDate) : "—"] as [string, string]] : []),
    ["Vendor", vendor ? `${vendor.code} · ${vendor.name}` : "—"],
    ["Address", address?.label ?? "—"],
    ["Currency", values.currency || "—"],
    ["Exchange Rate", values.exchangeRate || "—"],
    ["Ref.", values.ref || "—"],
  ];
  return (
    <section className="mx-6 my-6 rounded-[8px] border border-[#E3E6EA]" aria-label={tx(title)}>
      <h2 className="border-b border-[#E3E6EA] px-5 py-5 text-gms-body font-semibold text-[#1C252E]">{tx(title)}</h2>
      <dl
        className={`grid grid-cols-2 gap-x-6 gap-y-4 px-5 pt-3 pb-[18px] ${
          showDueDate
            ? "md:grid-cols-[repeat(2,minmax(0,1fr))_minmax(0,2fr)_minmax(0,2fr)_repeat(3,minmax(0,1fr))]"
            : "md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,2fr)_repeat(3,minmax(0,1fr))]"
        }`}
      >
        {items.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-[#656B71]">{tx(label)}</dt>
            <dd className="mt-1 truncate text-gms-body text-[#1C252E]" title={value}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

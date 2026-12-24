"use client";

import { ChevronRight, Trash2 } from "lucide-react";
import { Controller, type Control, type FieldErrors } from "react-hook-form";
import { cx } from "@/components/ui/button";
import { LabeledCheckbox } from "@/components/ui/checkbox";
import { TextField } from "@/components/ui/outlined-field";
import { useDocText } from "@/i18n/doc-text";
import { ACCOUNT_DETAILS_MAX, BANK_NAME_MAX, bankAccountSummary, NO_ACCOUNT_DETAILS } from "../bank-accounts";
import type { BankAccountFormValue, CompanyProfileFormValues } from "../schema";
import { PlainTextField } from "./plain-text-field";

/** DOM ids of card `index` (conventions.md); the page focuses `cp-bankAccounts-N-bank|details` on errors. */
export const bankAccountDomId = (index: number, part: "bank" | "details" | "showOnInvoice" | "toggle" | "body") => `cp-bankAccounts-${index}-${part}`;

/**
 * CBA-02 (company-bank-accounts UI revision 2, owner 2026-12-10): one numbered, collapsible bank account card.
 * Header: chevron · bank name · summary · Show/Hide, the "On invoice" pill and (Edit/Setup) the trash button. Body
 * (24 px between its elements, design layout): Show on invoice, Bank (typed text, required, label above, ≤ 445 px),
 * Account details full width with a counter. No "Set as default account" (D-02). Values are plain text.
 */
export function BankAccountCard({
  index,
  value,
  control,
  errors,
  open,
  highlighted,
  readOnly,
  onToggle,
  onRemove,
}: Readonly<{
  index: number;
  value: BankAccountFormValue;
  control: Control<CompanyProfileFormValues>;
  errors: FieldErrors<BankAccountFormValue> | undefined;
  open: boolean;
  /** A card added since the last add / remove / save. */
  highlighted: boolean;
  readOnly: boolean;
  onToggle: () => void;
  onRemove: () => void;
}>) {
  const tx = useDocText();
  const number = index + 1;
  const bankName = value.bankName.trim();
  const summary = bankAccountSummary(value.accountDetails) ?? tx(NO_ACCOUNT_DETAILS);
  const bodyId = bankAccountDomId(index, "body");
  const detailsLabelId = `${bankAccountDomId(index, "details")}-label`;
  return (
    <div className="grid grid-cols-[32px_minmax(0,1fr)] items-start gap-x-2 md:grid-cols-[64px_minmax(0,1fr)]" data-bank-account={number}>
      {/* Owner 2026-12-15: the same size as the Invoice Address "#n" (address-item, 14 px semibold). */}
      <div className="pt-5 text-gms-body font-semibold text-gms-text">#{number}</div>
      <div role="group" aria-label={tx(`Bank account #${number}`)} className={cx("min-w-0 rounded-[16px] border bg-gms-surface-sunken", highlighted ? "border-gms-primary" : "border-transparent")}>
        <div className="flex min-h-16 items-center gap-2 py-2 pr-3 pl-2">
          <button
            type="button"
            id={bankAccountDomId(index, "toggle")}
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={onToggle}
            className="flex min-h-12 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[10px] px-2 py-1 text-left hover:bg-gms-upload-tile focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary md:flex-nowrap"
          >
            <ChevronRight size={18} aria-hidden className={cx("shrink-0 text-gms-text transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} />
            <span className={cx("max-w-full truncate text-[length:calc(15px+var(--gms-text-step))] leading-6 md:max-w-[40%]", bankName ? "font-medium text-gms-text" : "font-normal text-gms-text-subtle")}>{bankName || tx("New bank account")}</span>
            <span className="order-last w-full min-w-0 truncate text-sm text-gms-text-secondary md:order-none md:w-auto md:flex-1">{summary}</span>
            <span className="ml-auto text-sm font-medium text-gms-primary md:ml-0">{tx(open ? "Hide" : "Show")}</span>
          </button>
          {value.showOnInvoice && <span className="shrink-0 rounded-full bg-gms-count-badge px-2 py-0.5 text-xs font-semibold text-gms-primary-strong">{tx("On invoice")}</span>}
          {!readOnly && (
            <button
              type="button"
              aria-label={tx(`Remove bank account #${number}`)}
              onClick={onRemove}
              className="group inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] text-gms-text-muted hover:bg-gms-danger-subtle hover:text-gms-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary"
            >
              <Trash2 size={20} aria-hidden />
            </button>
          )}
        </div>
        <div id={bodyId} hidden={!open} className="px-4 pb-6 md:pr-6 md:pl-12">
          {/* Owner 2026-12-10: 24 px between the body elements (flex gap; `hidden` still wins over `flex`). */}
          <div className="flex flex-col gap-6">
            <Controller
              control={control}
              name={`bankAccounts.${index}.showOnInvoice`}
              render={({ field }) => (
                <LabeledCheckbox id={bankAccountDomId(index, "showOnInvoice")} label="Show on invoice" checked={field.value} onChange={field.onChange} readOnly={readOnly} inputRef={field.ref} />
              )}
            />
            <Controller
              control={control}
              name={`bankAccounts.${index}.bankName`}
              render={({ field }) => (
                <TextField
                  id={bankAccountDomId(index, "bank")}
                  label="Bank"
                  required
                  labelPosition="above"
                  className="w-full max-w-[445px]"
                  placeholder="e.g. Kasikornbank"
                  autoComplete="off"
                  maxLength={BANK_NAME_MAX}
                  error={errors?.bankName?.message}
                  readOnly={readOnly}
                  ref={field.ref}
                  name={field.name}
                  value={field.value}
                  onBlur={field.onBlur}
                  onChange={(event) => field.onChange(event.target.value)}
                />
              )}
            />
            <div>
              <label id={detailsLabelId} htmlFor={bankAccountDomId(index, "details")} className="mb-1.5 block pl-1 text-gms-label leading-4 font-medium text-gms-text">
                {tx("Account details")}
              </label>
              <Controller
                control={control}
                name={`bankAccounts.${index}.accountDetails`}
                render={({ field }) => (
                  <PlainTextField
                    id={bankAccountDomId(index, "details")}
                    labelledBy={detailsLabelId}
                    placeholder="Account name, account no., branch, SWIFT code..."
                    error={errors?.accountDetails?.message}
                    readOnly={readOnly}
                    ref={field.ref}
                    name={field.name}
                    value={field.value}
                    onBlur={field.onBlur}
                    onChange={(event) => field.onChange(event.target.value)}
                  />
                )}
              />
              <p aria-live="polite" className="mt-1 text-right text-xs leading-4 text-gms-text-secondary">{`${value.accountDetails.length.toLocaleString("en-US")} / ${ACCOUNT_DETAILS_MAX.toLocaleString("en-US")}`}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

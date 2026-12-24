"use client";

import { Lock, Plus, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { DateInput } from "@/components/ui/date-input";
import { useDismiss } from "@/features/memo-outstanding-vendor/components/parts";
import { cx } from "@/features/quotation/components/ui";
import { dec, toFixed, ZERO, type Dec } from "@/features/quotation/lib/decimal";
import {
  addMethod,
  applySplitAction,
  bankLine,
  effectivePayments,
  fillMethod,
  METHOD_LABELS,
  methodsHelper,
  methodsLocked,
  money,
  NOTE_MAX,
  preselectBankAccount,
  removeMethod,
  splitStatus,
  splitText,
  typeAmount,
  unusedMethods,
  type PaymentMethod,
  type PaymentRow,
  type SettlementLabels,
} from "../form";
import { BankAccountSelect, type BankAccountChoices } from "./bank-account-select";
import { MoneyInput } from "./money-input";
import { SlipAttachment } from "./slip-attachment";
import { useDocText } from "@/i18n/doc-text";

/** INV-20261204-001 P-8: the Bank Date box keeps a fixed width for "dd/mm/yyyy" + the calendar button. */
export const PAID_DATE_WRAPPER = "w-[150px] shrink-0";

/** No accounts loaded yet (pages that do not pass `bankAccounts`). */
const NO_CHOICES: BankAccountChoices = { accounts: [], status: "loading", onRetry: () => undefined, canOpenCompanyProfile: false };

const inputClass =
  "h-10 w-full rounded-gms-md border border-gms-border bg-gms-surface px-3 text-sm text-gms-text outline-none placeholder:text-gms-text-placeholder focus:border-gms-primary focus:ring-2 focus:ring-gms-primary/20 disabled:cursor-not-allowed disabled:bg-gms-field-disabled aria-[invalid=true]:border-[#DF1016] aria-[invalid=true]:bg-[#FDECEC]";

/**
 * R-01…R-06 (payable UI rev 2, shared with receivable by FE-RC-002): Grand Total, the split status (designs 13–15, 19,
 * 20), one block per method (each at most once), Add method (unused methods only), Fill, and the helper text. Domain
 * words come from `labels`; the slip upload / URL from the domain. Controlled: every change returns the new method list
 * to the page form.
 */
export function PaymentMethodsPanel({
  payments,
  grandTotal,
  currency,
  readOnly,
  failed,
  errors,
  onChange,
  onToast,
  labels,
  uploadSlip,
  slipUrl,
  bankAccounts = NO_CHOICES,
}: {
  labels: Pick<SettlementLabels, "idPrefix" | "amount" | "lockedNotice">;
  /** company-bank-accounts CBA-05: the Company Profile accounts offered by the Bank select. */
  bankAccounts?: BankAccountChoices;
  payments: readonly PaymentRow[];
  grandTotal: Dec;
  currency: string;
  readOnly: boolean;
  /** A Save failed on the balance: the split status turns red. */
  failed: boolean;
  /** Field name (`payments.N.bankAccountId` …) → message. */
  errors: ReadonlyMap<string, string>;
  onChange: (payments: PaymentRow[]) => void;
  onToast: (message: string) => void;
  uploadSlip?: (file: File) => Promise<string>;
  slipUrl?: (fileId: string) => string;
}) {
  const tx = useDocText();
  const locked = methodsLocked(grandTotal);
  const shown = effectivePayments(payments, grandTotal);
  const status = splitStatus([...payments], grandTotal);
  const visible = readOnly ? shown.filter((payment) => dec(payment.amount) > ZERO) : shown;
  return (
    <section aria-labelledby="payment-methods-title" className="flex w-full flex-col gap-4">
      <h2 id="payment-methods-title" className="flex h-9 items-center text-base font-medium text-[#1C252E]">
        {tx("Payment Methods")}
      </h2>
      <div className="flex h-20 items-center justify-between rounded-[8px] bg-[#1C252E] px-5 text-white">
        <span className="text-base font-medium">{tx("Grand Total")}</span>
        <span className="tabular-nums">
          <span data-testid="grand-total" className="text-[length:calc(32px+var(--gms-text-step))] leading-10 font-semibold">{money(toFixed(grandTotal))}</span>
          <span className="ml-2 text-base font-medium">{currency}</span>
        </span>
      </div>

      {!readOnly && locked && (
        <p className="flex items-start gap-2 rounded-gms-md border border-dashed border-[#E3E6EA] bg-[#F6F7F8] p-3 text-xs text-gms-text-secondary">
          <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" /> {tx(labels.lockedNotice)}
        </p>
      )}

      {!readOnly && status.kind !== "none" && (
        <SplitPanel
          status={status}
          payments={[...payments]}
          amountWord={labels.amount}
          failed={failed}
          onAction={(kind) => onChange(applySplitAction(payments, kind, grandTotal))}
        />
      )}

      <fieldset disabled={readOnly || locked} className="flex flex-col gap-3">
        <legend className="sr-only">{tx("Payment methods")}</legend>
        {visible.map((payment, index) => (
          <MethodBlock
            key={payment.method}
            payment={payment}
            index={payments.findIndex((entry) => entry.method === payment.method)}
            readOnly={readOnly}
            locked={locked}
            currency={currency}
            canRemove={payments.length > 1}
            showFill={payments.length > 1}
            errors={errors}
            onAmount={(amount) => onChange(typeAmount(payments, payment.method, amount))}
            onField={(patch) => onChange(payments.map((entry) => (entry.method === payment.method ? { ...entry, ...patch } : entry)))}
            onFill={() => onChange(fillMethod(payments, payment.method, grandTotal))}
            onRemove={() => onChange(removeMethod(payments, payment.method))}
            onToast={onToast}
            idPrefix={labels.idPrefix}
            uploadSlip={uploadSlip}
            slipUrl={slipUrl}
            first={index === 0}
            bankAccounts={bankAccounts}
          />
        ))}
      </fieldset>

      {!readOnly && !locked && (
        <AddMethod
          unused={unusedMethods(payments)}
          onAdd={(method) =>
            onChange(
              preselectBankAccount(
                addMethod(payments, method, grandTotal),
                bankAccounts.accounts.map((account) => account.id),
              ),
            )
          }
        />
      )}
      {!readOnly && <p className="text-xs text-gms-text-secondary">{tx(methodsHelper([...payments]))}</p>}
    </section>
  );
}

function SplitPanel({
  status,
  payments,
  amountWord,
  failed,
  onAction,
}: {
  status: Exclude<ReturnType<typeof splitStatus>, { kind: "none" }>;
  payments: PaymentRow[];
  amountWord: string;
  failed: boolean;
  onAction: (kind: "add" | "use-grand-total") => void;
}) {
  const tx = useDocText();
  const text = splitText(status, payments, amountWord);
  return (
    <div
      role="status"
      data-tone={failed ? "error" : "warning"}
      data-kind={status.kind}
      className={cx("rounded-gms-md border p-3 text-xs", failed ? "border-[#DF1016] bg-[#FDECEC] text-[#DF1016]" : "border-[#F5A524] bg-[#FFF8E6] text-[#B76E00]")}
    >
      <div className="mb-2 h-1 rounded bg-[#EEF0F2]" aria-hidden>
        <div className={cx("h-1 rounded", failed ? "bg-[#DF1016]" : "bg-[#F5A524]")} style={{ width: `${Math.round(status.ratio * 100)}%` }} />
      </div>
      <p>
        <strong>{text.lead}</strong> {tx(text.body.trim())}
      </p>
      {text.action && (
        <button type="button" onClick={() => onAction(text.action!.kind)} className="mt-1 block text-xs font-medium text-[#0E5E63] hover:underline">
          {tx(text.action.label)}
        </button>
      )}
      <p className="mt-1 text-gms-text-secondary">{tx(text.hint)}</p>
    </div>
  );
}

/** INV-20261204-001 P-3: the menu closes on Esc (focus back on the button) and on a click outside, as other menus do. */
function AddMethod({ unused, onAdd }: { unused: PaymentMethod[]; onAdd: (method: PaymentMethod) => void }) {
  const tx = useDocText();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLUListElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open && unused.length > 0, menuRef, triggerRef, close);
  if (unused.length === 0) return null;
  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#EDEDED] px-4 text-sm font-medium text-[#1C252E] hover:bg-[#F6F7F8]"
      >
        <Plus aria-hidden className="size-4" /> {tx("Add method")}
      </button>
      {open && (
        <ul ref={menuRef} role="menu" className="absolute z-20 mt-1 w-64 rounded-gms-md border border-gms-border bg-white py-1 shadow-lg">
          {unused.map((method) => (
            <li key={method} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onAdd(method);
                }}
                className="w-full px-3 py-2 text-left text-sm hover:bg-[#F6F7F8]"
              >
                {tx(METHOD_LABELS[method])}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  const tx = useDocText();
  return message ? (
    <span id={id} className="mt-1 block text-xs text-[#DF1016]">
      {tx(message)}
    </span>
  ) : null;
}

function MethodBlock({
  payment,
  index,
  readOnly,
  locked,
  currency,
  canRemove,
  showFill,
  errors,
  onAmount,
  onField,
  onFill,
  onRemove,
  onToast,
  idPrefix,
  uploadSlip,
  slipUrl,
  first,
  bankAccounts,
}: {
  bankAccounts: BankAccountChoices;
  payment: PaymentRow;
  index: number;
  readOnly: boolean;
  locked: boolean;
  currency: string;
  canRemove: boolean;
  showFill: boolean;
  errors: ReadonlyMap<string, string>;
  onAmount: (amount: string) => void;
  onField: (patch: Partial<PaymentRow>) => void;
  onFill: () => void;
  onRemove: () => void;
  onToast: (message: string) => void;
  idPrefix: string;
  uploadSlip?: (file: File) => Promise<string>;
  slipUrl?: (fileId: string) => string;
  first: boolean;
}) {
  const tx = useDocText();
  const label = tx(METHOD_LABELS[payment.method]);
  const name = (field: string) => `payments.${index}.${field}`;
  const error = (field: string) => errors.get(name(field));
  const id = (field: string) => `${idPrefix}-${payment.method}-${field}`;
  if (readOnly) {
    return (
      <div className="rounded-gms-md border border-gms-border p-3 text-sm">
        <div className="flex items-center justify-between font-medium">
          <span>{label}</span>
          <span className="tabular-nums">
            {money(payment.amount)} {currency}
          </span>
        </div>
        {payment.method === "BANK_TRANSFER" && <p className="mt-1 text-xs text-gms-text-secondary">{bankLine(payment)}</p>}
        {(payment.method === "CARD" || payment.method === "OTHER") && payment.note.trim() && <p className="mt-1 text-xs text-gms-text-secondary">{payment.note}</p>}
        {payment.method === "BANK_TRANSFER" && payment.slip && (
          <div className="mt-2">
            <SlipAttachment slip={payment.slip} readOnly onChange={() => undefined} onToast={onToast} slipUrl={slipUrl} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={cx("rounded-gms-md border border-gms-border p-3", locked && "opacity-60")} data-method={payment.method}>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-[#1C252E]">{label}</span>
        {canRemove && (
          <button type="button" aria-label={`${tx("Remove")} ${label}`} onClick={onRemove} className="text-gms-text-muted hover:text-[#1C252E]">
            <X aria-hidden className="size-4" />
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <MoneyInput
          aria-label={`${label} ${tx("amount")}`}
          name={name("amount")}
          value={payment.amount}
          suffix={currency}
          onValueChange={onAmount}
          data-first-method={first || undefined}
        />
        {showFill && (
          <button type="button" onClick={onFill} className="shrink-0 text-xs font-medium text-[#0E5E63] hover:underline">
            {tx("Fill")}
          </button>
        )}
      </div>
      {payment.method === "BANK_TRANSFER" && (
        <div className="mt-3 flex flex-col gap-3">
          <BankAccountSelect
            id={id("bankAccount")}
            name={name("bankAccountId")}
            value={payment.bankAccountId}
            legacyText={payment.bankName}
            choices={bankAccounts}
            error={error("bankAccountId")}
            disabled={locked}
            inputClass={inputClass}
            onChange={(bankAccountId) => onField({ bankAccountId })}
          />
          <div className="text-xs font-medium text-[#1C252E]">
            <span>
              {tx("Date & Time")}<span className="text-gms-danger"> *</span>
            </span>
            <div className="mt-1 flex gap-2">
              <DateInput
                aria-label={tx("Payment date")}
                name={name("paidAt")}
                value={payment.paidDate}
                onChange={(date) => onField({ paidDate: date })}
                aria-invalid={Boolean(error("paidAt")) || undefined}
                // P-8: room for the whole dd/mm/yyyy (the time box used to squeeze it to "04/12/202").
                wrapperClassName={PAID_DATE_WRAPPER}
                className={cx(inputClass, "font-normal")}
              />
              <input
                type="time"
                aria-label={tx("Payment time")}
                value={payment.paidTime}
                onChange={(event) => onField({ paidTime: event.target.value })}
                aria-invalid={Boolean(error("paidAt")) || undefined}
                className={cx(inputClass, "min-w-0 flex-1 font-normal")}
              />
            </div>
            <FieldError id={id("paid-at-error")} message={error("paidAt")} />
          </div>
          <SlipAttachment slip={payment.slip} readOnly={false} onChange={(slip) => onField({ slip })} onToast={onToast} upload={uploadSlip} slipUrl={slipUrl} />
        </div>
      )}
      {(payment.method === "CARD" || payment.method === "OTHER") && (
        <label className="mt-3 block text-xs font-medium text-[#1C252E]">
          {tx(payment.method === "CARD" ? "Note" : "Describe")}
          {payment.method === "OTHER" && <span className="text-gms-danger"> *</span>}
          <input
            name={name("note")}
            value={payment.note}
            maxLength={NOTE_MAX}
            placeholder={tx(payment.method === "CARD" ? "Card type, last 4 digits, approval code" : "e.g. offset with deposit DP2610003")}
            aria-invalid={Boolean(error("note")) || undefined}
            aria-describedby={error("note") ? id("note-error") : undefined}
            onChange={(event) => onField({ note: event.target.value })}
            className={cx(inputClass, "mt-1 font-normal")}
          />
          <FieldError id={id("note-error")} message={error("note")} />
        </label>
      )}
    </div>
  );
}

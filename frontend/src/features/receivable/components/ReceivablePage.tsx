"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm, useFormContext, useWatch, type FieldErrors, type Resolver } from "react-hook-form";
import { ScanIcon } from "@/components/ui/scan-icon";
import { useTabDirty, useTabDocument, useTabReplace } from "@/features/home/tabs/tab-host";
import { QuotationHeader } from "@/features/quotation/components/header/QuotationHeader";
import { DocumentNote } from "@/features/quotation/components/note/DocumentNote";
import { Button, cx, Field, FormDateInput, IconButton, ReadonlyBox, SelectMenu, TextInput, Toast } from "@/features/quotation/components/ui";
import { DISCARD_CHANGES_CONFIRM, deleteDocumentConfirm, useConfirm } from "@/features/quotation/components/use-confirm";
import { toFixed } from "@/features/quotation/lib/decimal";
import { OutstandingDocumentsDialog } from "@/features/settlement/components/outstanding-documents-dialog";
import { PaymentMethodsPanel } from "@/features/settlement/components/payment-methods-panel";
import { SettlementTable } from "@/features/settlement/components/settlement-table";
import { DEFAULT_FILTERS, emptyPayment, invalidToast, preselectBankAccount, outstandingQuery, REF_MAX, SETTLEMENT_MAX_LINES, SETTLEMENT_NOTE_MAX, type OutstandingFilters, type PaymentRow } from "@/features/settlement/form";
import { useBankAccountChoices } from "@/features/settlement/bank-account-choices";
import { focusField, paymentErrorMap, PICKER_BUTTON_DISABLED, pickerTitle, rowErrorMap, withDaybookReview } from "@/features/settlement/page-helpers";
import { useApprovalSetting, useDocumentFlow } from "@/features/trade-document/approval-flow";

import { showStoredCopy, useDocumentToast } from "@/features/trade-document/refusal";
import { DaybookIcon } from "@/components/ui/rail-icons";
import { DAYBOOK } from "@/features/trade-document/daybook/model";
import { RailPanelSlot } from "@/features/trade-document/daybook/rail-layout";
import { useDaybook } from "@/features/trade-document/daybook/use-daybook";

import {
  clearNotice,
  daybookLoadError,
  daybookState,
  deletedInfo,
  DocumentDaybook,
  DocumentDeletedBanner,
  handOverNotice,
  peekNotice,
  useDocumentAccess,
  type DeletedInfo,
} from "@/features/trade-document/document-api";
import { useDocumentExport } from "@/features/export-print/components/document-export";
import { settlementSource } from "@/features/export-print/targets/stock-sources";
import { savedMessage, type DocFlow } from "@/features/trade-document/flow-status";
import { ViewDetails } from "@/features/trade-document/view-details";
import { useDocText } from "@/i18n/doc-text";
import {
  mapReceivableSaveError,
  RECEIVABLE_DENIED,
  RECEIVABLE_NOT_FOUND,
  receivableLoadError,
  receivableSlipUrl,
  uploadReceivableSlip,
  useReceivableDaybook,
  useReceivableDaybookCounts,
  useReceivableDetail,
  useReceivableNextNumber,
  useReceivableOptions,
  fetchReceivableOutstanding,
  useReceivableOutstanding,
  useReceivableWrites,
} from "../api";
import { PREFILL_FAILED, prefillToast, useOutstandingPrefill } from "@/features/settlement/prefill";
import {
  addedToast,
  CHOOSE_CUSTOMER_FIRST,
  customerChangeConfirm,
  emptyReceivable,
  fromReceivable,
  grandTotalOf,
  outstandingToRow,
  RECEIVABLE_HREF,
  RECEIVABLE_LABELS,
  receivableHref,
  receivableSchemaFor,
  receivedToast,
  saleDocumentHref,
  toReceivableInput,
  toSettlementRow,
  validateReceivable,
  type ReceivableFormValues,
  type ReceivableRow,
} from "../form";
import type { Receivable, ReceivableOptions, ReceivableOutstandingInput, ReceivableOutstandingRow } from "../types";
import { DocumentFormSkeleton } from "@/components/ui/page-skeleton";

/**
 * receivable UI rev 1 on SA rev 1 (ADR-0062, FE-RC-004…008): one receipt run from one customer in the company currency.
 * Same composition as the Payable page (trade-document header, ADR-0050 `useDocumentFlow`, details card, deleted banner,
 * note, confirm, toast, daybook) around the shared settlement table, Outstanding dialog and Payment Methods rail
 * (`features/settlement/**`) with the Receivable labels and the inventory REST adapter.
 */

const message = "p-10 text-gms-body text-gms-text-secondary";

export type ReceivableAccess = { view: boolean; add: boolean; edit: boolean; delete: boolean };

/** ADR-0050 `Flow` of a receivable (never "used"; no Restore). */
export const receivableFlow = (detail: Receivable): DocFlow => ({
  status: detail.flow.status,
  autoApproved: detail.flow.autoApproved,
  revisionCount: detail.flow.revisionCount,
  canEdit: detail.flow.canEdit,
  canDelete: detail.flow.canDelete,
  canSubmit: detail.flow.canSubmit,
  usedBy: null,
  review: detail.flow.review,
});

/** `/account/receivable` — a new receivable. */
export function ReceivablePage() {
  const tx = useDocText();
  const access = useDocumentAccess("receivable");
  if (!access) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{tx(RECEIVABLE_DENIED)}</p>;
  return <ReceivableForm access={access} />;
}

/** `/account/receivable/[id]` — a saved receivable; it remounts on every new server version. */
export function EditReceivablePage({ id }: { id: string }) {
  const access = useDocumentAccess("receivable");
  const detail = useReceivableDetail(access?.view ? id : null);
  const tx = useDocText();
  if (!access || (access.view && detail.isPending)) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{tx(RECEIVABLE_DENIED)}</p>;
  if (detail.isError || !detail.data) return <p className={message}>{tx(detail.error ? receivableLoadError(detail.error) : RECEIVABLE_NOT_FOUND)}</p>;
  const data = detail.data;
  return (
    <ReceivableForm
      key={`${id}:${data.version}`}
      access={access}
      initial={fromReceivable(data)}
      customerName={data.customer.name}
      deleted={deletedInfo({ deletedAt: data.deletedAt, deletedBy: data.deletedBy })}
      flow={receivableFlow(data)}
    />
  );
}

const saleIdOf = (row: ReceivableOutstandingRow) => row.saleId;

export function ReceivableForm({
  access,
  initial,
  customerName: savedCustomerName,
  deleted: initialDeleted = null,
  flow = null,
}: {
  access: ReceivableAccess;
  initial?: ReceivableFormValues;
  customerName?: string;
  deleted?: DeletedInfo | null;
  flow?: DocFlow | null;
}) {
  const replaceTab = useTabReplace();
  const tx = useDocText();
  const saved = initial;
  const [mode, setMode] = useState<"view" | "edit">(initial ? "view" : "edit");
  // INV-20261204-002 E-2: a refused write (status, approval off, deleted …) stays on screen until it is closed.
  const { toast, setToast, refuse } = useDocumentToast(() => peekNotice(initial?.id));
  const [balanceFailed, setBalanceFailed] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [daybookOpen, setDaybookOpen] = useState(false);
  const pickerButton = useRef<HTMLSpanElement>(null);
  const focusPicker = () => pickerButton.current?.querySelector("button")?.focus();
  const { confirm, dialog } = useConfirm();

  const options = useReceivableOptions(saved?.customerId);
  // company-bank-accounts FE-CBA-004: the Bank choices; Save requires an offered account.
  const bankChoices = useBankAccountChoices(options);
  const form = useForm<ReceivableFormValues>({ resolver: zodResolver(receivableSchemaFor(bankChoices.currentIds) as never) as unknown as Resolver<ReceivableFormValues>, defaultValues: initial ?? emptyReceivable() });
  const { control, reset, resetField, getValues, getFieldState, setValue, handleSubmit, formState, setError, clearErrors } = form;
  const values = useWatch({ control }) as ReceivableFormValues;
  const lines = useMemo(() => values.lines ?? [], [values.lines]);
  const payments = useMemo(() => values.payments ?? [], [values.payments]);
  const grandTotal = useMemo(() => grandTotalOf(lines), [lines]);

  const isDeleted = Boolean(initialDeleted && saved?.id);
  const readOnly = mode === "view" || isDeleted;
  const next = useReceivableNextNumber(values.docDate ?? "", !saved?.docNo);
  const writes = useReceivableWrites();
  const companyCurrency = values.currency || options.data?.companyCurrency || "";
  const docNo = saved?.docNo ?? next.data?.docNo ?? "—";
  const status = saved?.docNo ? ((flow?.status ?? saved.status) as Parameters<typeof QuotationHeader>[0]["status"]) : undefined;
  // export-print FE-EP-006: Print / Excel of the saved document (T4 settlement rows).
  const exporter = useDocumentExport({
    target: "receivable",
    saved: Boolean(saved?.docNo),
    editing: !readOnly,
    deleted: isDeleted,
    source: () =>
      settlementSource(
        "receivable",
        { docNo: saved?.docNo, status: status ?? null, docDate: values.docDate, ref: values.ref, note: values.documentNote, currency: companyCurrency, partyName: options.data?.customers.find((party) => party.id === values.customerId)?.name ?? savedCustomerName ?? null },
        lines.map((row) => ({ ...row, amount: row.receivedAmount })),
        toFixed(grandTotal),
      ),
  });

  const reload = async (text: string) => {
    if (saved?.id) handOverNotice(saved.id, text);
    showStored();
    await writes.invalidate();
  };
  /** INV-20261204-002 E-2: read-only on the stored copy; the same server version does not remount the page. */
  const showStored = () =>
    showStoredCopy(saved, { reset }, () => {
      setBalanceFailed(false);
      setMode("view");
    });
  const approvalFlow = useDocumentFlow({
    type: "receivable",
    saved,
    flow,
    deleted: isDeleted,
    access,
    editing: !readOnly,
    dirty: formState.isDirty,
    busy: writes.busy,
    submit: writes.submit,
    confirm,
    toast: refuse,
    reload,
    onError: (error) => showError(error),
  });
  useTabDocument(saved?.docNo);
  useTabDirty(formState.isDirty && !readOnly);

  // A new receivable is always in the company currency (read-only), set once the options arrive.
  useEffect(() => {
    const currency = options.data?.companyCurrency;
    if (!saved && currency && getValues("currency") === "") resetField("currency", { defaultValue: currency });
  }, [saved, options.data?.companyCurrency, getValues, resetField]);
  useEffect(() => clearNotice(initial?.id), [initial?.id]);
  // Q-CBA-09: a new document's untouched Bank method takes the only company account (not a user change: no dirty).
  const bankAccountIds = bankChoices.choices.accounts.map((account) => account.id).join(" ");
  useEffect(() => {
    if (saved || !bankAccountIds || getFieldState("payments").isDirty) return;
    const current = getValues("payments");
    const next = preselectBankAccount(current, bankAccountIds.split(" "));
    if (next.some((payment, index) => payment.bankAccountId !== current[index]?.bankAccountId)) resetField("payments", { defaultValue: next });
  }, [saved, bankAccountIds, getFieldState, getValues, resetField]);
  const freshPayments = () => preselectBankAccount([emptyPayment("BANK_TRANSFER")], bankChoices.choices.accounts.map((account) => account.id));

  const setLines = (next: ReceivableRow[]) => setValue("lines", next, { shouldDirty: true, shouldValidate: formState.isSubmitted });
  const setPayments = (next: PaymentRow[]) => {
    setValue("payments", next, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    if (balanceFailed) setBalanceFailed(false);
  };

  function showError(error: unknown) {
    const outcome = mapReceivableSaveError(error, getValues());
    if (outcome.outstanding && outcome.outstanding.size > 0) {
      setValue(
        "lines",
        getValues("lines").map((row, index) => (outcome.outstanding!.has(index) ? { ...row, outstanding: outcome.outstanding!.get(index)! } : row)),
        { shouldDirty: true },
      );
    }
    for (const field of outcome.fieldErrors) setError(field.name as never, { type: "server", message: field.message });
    // A payment problem closes the Daybook so the Payment Methods column shows.
    if (outcome.balance || outcome.fieldErrors.some((field) => field.name.startsWith("payments"))) setDaybookOpen(false);
    if (outcome.balance) setBalanceFailed(true);
    if (outcome.bankAccount) void options.refetch();
    if (outcome.deleted) refuse(outcome.message);
    else setToast(outcome.message);
    requestAnimationFrame(() => focusField(outcome.fieldErrors[0]?.name));
    if (outcome.deleted && saved?.id) {
      handOverNotice(saved.id, outcome.message);
      showStored();
      void writes.invalidate();
    }
  }
  const onWriteError = async (error: unknown, action: "save" | "delete") => {
    if (!(await approvalFlow.handleError(error, action))) showError(error);
  };

  const customerLabel = (id: string) => options.data?.customers.find((customer) => customer.id === id)?.name ?? savedCustomerName ?? "";

  const onSave = handleSubmit(
    async (submitted) => {
      setBalanceFailed(false);
      const input = toReceivableInput(submitted);
      const grand = (result: { grandTotal?: string }) => result.grandTotal ?? toFixed(grandTotalOf(submitted.lines));
      try {
        if (saved?.id && saved.version) {
          const result = await writes.update({ ...input, id: saved.id, expectedVersion: saved.version });
          const text = result.status === "APPROVED" ? receivedToast(saved.docNo ?? "", grand(result), companyCurrency, customerLabel(submitted.customerId)) : savedMessage(saved.docNo, result);
          setToast(text);
          handOverNotice(saved.id, text);
          await writes.invalidate();
        } else {
          const result = await writes.create(input);
          const text = result.status === "APPROVED" ? receivedToast(result.docNo ?? "", grand(result), companyCurrency, customerLabel(submitted.customerId)) : savedMessage(result.docNo, result);
          handOverNotice(result.id, text);
          await writes.invalidate();
          replaceTab(receivableHref(result.id));
        }
      } catch (error) {
        await onWriteError(error, "save");
      }
    },
    () => {
      const result = validateReceivable(getValues(), bankChoices.ids);
      setBalanceFailed(Boolean(result.balance));
      setToast(invalidToast(result));
      const first = result.issues[0]?.name ?? (result.balance ? "payments" : undefined);
      if (result.balance || result.issues.some((issue) => issue.name.startsWith("payments"))) setDaybookOpen(false);
      requestAnimationFrame(() => focusField(first));
    },
  );

  const onCancel = async () => {
    if (formState.isDirty && !(await confirm(DISCARD_CHANGES_CONFIRM))) return;
    reset(saved ?? emptyReceivable(companyCurrency));
    setBalanceFailed(false);
    setMode(saved ? "view" : "edit");
  };

  const onDelete = async () => {
    if (!saved?.id || !saved.version || !(await confirm(deleteDocumentConfirm(saved.docNo)))) return;
    try {
      await writes.remove({ id: saved.id, expectedVersion: saved.version });
      await writes.invalidate();
      replaceTab(RECEIVABLE_HREF);
    } catch (error) {
      await onWriteError(error, "delete");
    }
  };

  const onCustomer = async (customerId: string) => {
    if (customerId === getValues("customerId")) return;
    if (getValues("lines").length > 0 && !(await confirm(customerChangeConfirm))) return;
    setValue("customerId", customerId, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    if (getValues("lines").length > 0) {
      setValue("lines", [], { shouldDirty: true });
      setValue("payments", freshPayments(), { shouldDirty: true });
    }
  };

  const onPicked = (rows: ReceivableOutstandingRow[]) => {
    const room = Math.max(0, SETTLEMENT_MAX_LINES - getValues("lines").length);
    const added = rows.slice(0, room).map(outstandingToRow);
    setLines([...getValues("lines"), ...added]);
    setPickerOpen(false);
    setToast(addedToast(added.length));
    focusPicker();
  };

  const customerId = values.customerId;
  const receivableId = saved?.id ?? null;
  const toOutstandingInput = useMemo(() => outstandingInputFor(customerId, receivableId), [customerId, receivableId]);
  // "Receive now" from O/S Receivable (owner 2026-12-07): a new receivable opened with ?customerId=…&ids=… gets those sales.
  useOutstandingPrefill<ReceivableOutstandingRow>({
    enabled: !saved,
    partyKey: "customerId",
    rowId: (row) => row.saleId,
    fetchPage: (partyId, cursor) => fetchReceivableOutstanding(outstandingInputFor(partyId, null)(DEFAULT_FILTERS)!, cursor),
    apply: async (partyId, rows, missing) => {
      if (getValues("lines").length > 0 && !(await confirm(customerChangeConfirm))) return;
      if (partyId !== getValues("customerId")) {
        setValue("customerId", partyId, { shouldDirty: true });
        setValue("payments", freshPayments(), { shouldDirty: true });
      }
      const added = rows.slice(0, SETTLEMENT_MAX_LINES).map(outstandingToRow);
      setLines(added);
      setToast(prefillToast(added.length, missing, "sale"));
    },
    onError: () => setToast(PREFILL_FAILED),
  });

  const excluded = useMemo(() => new Set(lines.map((row) => row.saleId)), [lines]);
  const rowErrors = rowErrorMap(formState.errors.lines, lines.length, "receivedAmount");
  const paymentErrors = paymentErrorMap(formState.errors.payments);
  const customerOptions = (options.data?.customers ?? []).map((customer) => ({ value: customer.id, label: `${customer.code} · ${customer.name}` }));
  if (saved?.customerId && savedCustomerName && !customerOptions.some((option) => option.value === saved.customerId)) customerOptions.unshift({ value: saved.customerId, label: savedCustomerName });

  return (
    <FormProvider {...form}>
      <div className="relative min-h-full bg-gms-page pb-6">
        {isDeleted && initialDeleted && <DocumentDeletedBanner info={initialDeleted} canRestore={false} busy={writes.busy} onRestore={() => undefined} />}
        <QuotationHeader
          exportActions={exporter.exportActions}
          noLabel="Receivable No.:"
          newHref={RECEIVABLE_HREF}
          docNo={docNo}
          isPreview={!saved?.docNo}
          status={status}
          statusLabels={approvalFlow.statusLabels}
          statusNote={approvalFlow.statusNote}
          hideEditDelete={approvalFlow.hideEditDelete}
          extraActions={approvalFlow.sendButton}
          mode={isDeleted ? "view" : mode}
          saving={writes.busy}
          canSave={!isDeleted && (saved ? access.edit : access.add)}
          canCreate={access.add}
          canEdit={approvalFlow.canEdit}
          canDelete={approvalFlow.canDelete}
          canDuplicate={false}
          actions={{
            onCancel: () => void onCancel(),
            onSave: () => void onSave(),
            onEdit: () => setMode("edit"),
            onDelete: () => void onDelete(),
            onDuplicate: () => undefined,
            onRefresh: () => void writes.invalidate().then(() => setToast("Refreshed")),
          }}
        />

        <fieldset disabled={readOnly} className="mx-6 rounded-gms-md bg-gms-surface">
          <ViewDetails view={readOnly} title="Receivable Details" inset>
            <ReceivableHeaderFields options={options.data} customerOptions={customerOptions} currency={companyCurrency} errors={formState.errors} onCustomer={(id) => void onCustomer(id)} />
          </ViewDetails>
        </fieldset>

        {/* Owner 2026-12-16 (as Payable, design "Item workspace"): 24 px card padding; the table, then the Payment Methods column
            behind a divider inside that padding. The Daybook icon ends the Receivable heading row, in line with its other icons. */}
        <div className="relative mx-6 mt-4 flex gap-6 rounded-gms-md bg-gms-surface p-6">
          <div className="min-w-0 flex-1">
            <div className="mb-4 flex flex-wrap items-center gap-4">
              <h2 className="text-base font-medium text-[#1C252E]">{tx("Receivable")}</h2>
              <span className="-ml-2 text-xs text-gms-text-secondary">
                {tx(`${lines.length} ${lines.length === 1 ? "document" : "documents"}`)}
              </span>
              {!readOnly && (
                <>
                  <span ref={pickerButton} className="inline-flex" title={tx(pickerTitle(Boolean(values.customerId), "Pick this customer's sales still open", CHOOSE_CUSTOMER_FIRST))}>
                    <Button
                      variant="dark"
                      size="sm"
                      className={PICKER_BUTTON_DISABLED}
                      title={tx(pickerTitle(Boolean(values.customerId), "Pick this customer's sales still open", CHOOSE_CUSTOMER_FIRST))}
                      disabled={!values.customerId || lines.length >= SETTLEMENT_MAX_LINES}
                      onClick={() => setPickerOpen(true)}
                    >
                      {tx("Outstanding Receivable")}
                    </Button>
                  </span>
                  <IconButton label={tx("Scan to add")} className="bg-[#F6F7F8]">
                    <ScanIcon />
                  </IconButton>
                </>
              )}
              {formState.errors.lines?.message && <span className="text-sm text-[#E5484D]">{tx(String(formState.errors.lines.message))}</span>}
              <IconButton
                label={tx("Daybook")}
                data-rail="daybook"
                data-tip-side="left"
                aria-pressed={daybookOpen}
                onClick={() => setDaybookOpen((open) => !open)}
                className={cx("ml-auto", daybookOpen && "bg-[#E6F1F1] text-[#0E5E63]")}
              >
                <DaybookIcon className="size-4" />
              </IconButton>
            </div>
            <SettlementTable
              labels={RECEIVABLE_LABELS}
              documentHref={saleDocumentHref}
              rows={lines.map(toSettlementRow)}
              companyCurrency={companyCurrency}
              readOnly={readOnly}
              errors={rowErrors}
              onAmountChange={(index, value) => {
                setValue(`lines.${index}.receivedAmount`, value, { shouldDirty: true, shouldValidate: formState.isSubmitted });
                clearErrors(`lines.${index}.receivedAmount`);
              }}
              onRemarkChange={(index, value) => setValue(`lines.${index}.remark`, value, { shouldDirty: true })}
              onRemove={(index) => setLines(getValues("lines").filter((_, at) => at !== index))}
            />
            <fieldset disabled={readOnly} className="mt-6">
              {readOnly ? (
                <div>
                  <h2 className="mb-2 text-sm font-medium text-[#1C252E]">{tx("Document Note")}</h2>
                  <p className="text-sm whitespace-pre-line text-[#1C252E]">{values.documentNote?.trim() || "–"}</p>
                </div>
              ) : (
                <DocumentNote max={SETTLEMENT_NOTE_MAX} hint="" placeholder="e.g. Received for the October sales." />
              )}
            </fieldset>
          </div>
          {/* Owner 2026-12-16: the Daybook covers the Payment Methods column, so it is exactly as tall; the column stays laid out
              (hidden, inert) underneath. */}
          <div data-payment-area="" className="relative w-[401px] shrink-0">
            <aside
              data-payment-column=""
              inert={daybookOpen}
              aria-hidden={daybookOpen || undefined}
              className={cx("h-full border-l border-[#E3E6EA] pl-6", daybookOpen && "invisible")}
            >
              <PaymentMethodsPanel
                labels={RECEIVABLE_LABELS}
                payments={payments}
                grandTotal={grandTotal}
                currency={companyCurrency}
                readOnly={readOnly}
                failed={balanceFailed}
                errors={paymentErrors}
                onChange={setPayments}
                onToast={setToast}
                bankAccounts={bankChoices.choices}
                uploadSlip={uploadReceivableSlip}
                slipUrl={receivableSlipUrl}
              />
            </aside>
            {daybookOpen && (
              <RailPanelSlot fill onClose={() => setDaybookOpen(false)} partySource={options.data}>
                <ReceivableDaybook />
              </RailPanelSlot>
            )}
          </div>
        </div>
      </div>
      {pickerOpen && values.customerId && (
        <OutstandingDocumentsDialog
          labels={RECEIVABLE_LABELS}
          rowId={saleIdOf}
          toInput={toOutstandingInput}
          useRows={useReceivableOutstanding}
          excluded={excluded}
          companyCurrency={companyCurrency}
          onCancel={() => {
            setPickerOpen(false);
            focusPicker();
          }}
          onConfirm={onPicked}
        />
      )}
      {dialog}
      {exporter.element}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </FormProvider>
  );
}

/** The `GET /receivable/outstanding` input of the dialog's filters; `receivableId` on edit adds back its own amounts. */
export const outstandingInputFor =
  (customerId: string, receivableId: string | null) =>
  (filters: OutstandingFilters): ReceivableOutstandingInput | null => {
    const shared = outstandingQuery(filters);
    return shared ? { customerId, ...shared, ...(receivableId ? { receivableId } : {}) } : null;
  };

/** I-01…I-04: Doc Date, Customer, Currency (read-only company currency), Ref. */
function ReceivableHeaderFields({
  options,
  customerOptions,
  currency,
  errors,
  onCustomer,
}: {
  options: ReceivableOptions | undefined;
  customerOptions: { value: string; label: string }[];
  currency: string;
  errors: FieldErrors<ReceivableFormValues>;
  onCustomer: (id: string) => void;
}) {
  const { control, register } = useFormContext<ReceivableFormValues>();
  const customerId = useWatch({ control, name: "customerId" });
  const tx = useDocText();
  return (
    <div className="@container px-6 py-6" data-options={options ? "loaded" : "loading"}>
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 @2xl:grid-cols-2 @5xl:grid-cols-4">
        <Field label={tx("Doc Date")} required error={errors.docDate?.message}>
          <FormDateInput<ReceivableFormValues> name="docDate" />
        </Field>
        <Field label={tx("Customer")} required error={errors.customerId?.message}>
          <SelectMenu value={customerId ?? ""} onChange={onCustomer} options={customerOptions} placeholder="Select customer..." invalid={Boolean(errors.customerId)} />
        </Field>
        <Field label={tx("Currency")} required>
          <ReadonlyBox value={currency} />
        </Field>
        <Field label={tx("Ref.")}>
          <TextInput maxLength={REF_MAX} {...register("ref")} />
        </Field>
      </div>
    </div>
  );
}

/** The right-rail Daybook: saved receivables with the Daybook filters (daybook-filters). */
function ReceivableDaybook() {
  const { requireApproval } = useApprovalSetting("receivable");
  const filters = useDaybook(DAYBOOK.receivable, requireApproval);
  const daybook = useReceivableDaybook(filters);
  const counts = useReceivableDaybookCounts(filters);
  return (
    <DocumentDaybook
      daybook={filters}
      counts={counts}
      requireApproval={requireApproval}
      plural="receivables"
      href={receivableHref}
      state={daybookState(withDaybookReview(daybook), (error) => daybookLoadError(error, "receivables"), (item) => item.customerName)}
    />
  );
}

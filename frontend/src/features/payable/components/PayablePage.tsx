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
import { toFixed } from "@/features/quotation/lib/decimal";
import { savedMessage, type DocFlow } from "@/features/trade-document/flow-status";
import { useDocText } from "@/i18n/doc-text";
import { ViewDetails } from "@/features/trade-document/view-details";
import { useBankAccountChoices } from "@/features/settlement/bank-account-choices";
import { focusField, paymentErrorMap, PICKER_BUTTON_DISABLED, pickerTitle, rowErrorMap, withDaybookReview } from "@/features/settlement/page-helpers";
import {
  CHOOSE_VENDOR_FIRST,
  emptyPayable,
  emptyPayment,
  preselectBankAccount,
  fromPayable,
  grandTotalOf,
  invalidToast,
  mapPayableSaveError,
  outstandingToRow,
  addedToast,
  PAYABLE_DENIED,
  PAYABLE_HREF,
  PAYABLE_MAX_LINES,
  PAYABLE_NOT_FOUND,
  PAYABLE_NOTE_MAX,
  payableHref,
  payableLoadError,
  payableSchemaFor,
  paidToast,
  REF_MAX,
  toPayableInput,
  uploadSlip,
  usePayableDaybook,
  usePayableDaybookCounts,
  usePayableDetail,
  usePayableNextNumber,
  usePayableOptions,
  usePayableOutstandingFetcher,
  usePayableWrites,
  validatePayable,
  vendorChangeConfirm,
  type PayableFormValues,
  type PayableOptions,
  type PayableOutstandingRow,
  type PayableRow,
  type PaymentRow,
} from "../api";
import { DEFAULT_FILTERS, OutstandingPayableDialog, outstandingInput } from "./outstanding-payable-dialog";
import { PREFILL_FAILED, prefillToast, useOutstandingPrefill } from "@/features/settlement/prefill";
import { PayableTable } from "./payable-table";
import { PaymentMethodsPanel } from "./payment-methods-panel";
import { DocumentFormSkeleton } from "@/components/ui/page-skeleton";

/**
 * payable UI rev 2 on SA rev 2 (ADR-0061, FE-PA-003/006/007): one payment run to one vendor in the company currency.
 * The page reuses the trade-document pieces (header, ADR-0050 `useDocumentFlow`, details card, deleted banner, note,
 * confirm, toast, daybook) around its own purchase table and Payment Methods rail; `DocumentForm` is item-line based,
 * so it is composed rather than extended.
 */

const message = "p-10 text-gms-body text-gms-text-secondary";

export type PayableAccess = { view: boolean; add: boolean; edit: boolean; delete: boolean };

/** `/account/payable` — a new payable. */
export function PayablePage() {
  const tx = useDocText();
  const access = useDocumentAccess("payable");
  if (!access) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{tx(PAYABLE_DENIED)}</p>;
  return <PayableForm access={access} />;
}

/** `/account/payable/[id]` — a saved payable; it remounts on every new server version. */
export function EditPayablePage({ id }: { id: string }) {
  const access = useDocumentAccess("payable");
  const detail = usePayableDetail(access?.view ? id : null);
  const tx = useDocText();
  if (!access || (access.view && detail.isPending)) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{tx(PAYABLE_DENIED)}</p>;
  if (detail.isError || !detail.data) return <p className={message}>{tx(detail.error ? payableLoadError(detail.error) : PAYABLE_NOT_FOUND)}</p>;
  const data = detail.data;
  return (
    <PayableForm
      key={`${id}:${data.version}`}
      access={access}
      initial={fromPayable(data)}
      vendorName={data.vendor.name}
      deleted={deletedInfo(data)}
      flow={data.flow as unknown as DocFlow}
    />
  );
}

export function PayableForm({
  access,
  initial,
  vendorName: savedVendorName,
  deleted: initialDeleted = null,
  flow = null,
}: {
  access: PayableAccess;
  initial?: PayableFormValues;
  vendorName?: string;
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
  // Owner 2026-12-16 (design): Payment Methods is a column beside the table, full card height like the docked row editor,
  // with the Daybook icon docked in front of it. Opening the Daybook swaps the column for the Daybook panel.
  const [daybookOpen, setDaybookOpen] = useState(false);
  const pickerButton = useRef<HTMLSpanElement>(null);
  const focusPicker = () => pickerButton.current?.querySelector("button")?.focus();
  const { confirm, dialog } = useConfirm();

  const options = usePayableOptions(saved?.vendorId);
  // company-bank-accounts FE-CBA-004: the Bank choices; Save requires an offered account.
  const bankChoices = useBankAccountChoices(options);
  const form = useForm<PayableFormValues>({ resolver: zodResolver(payableSchemaFor(bankChoices.currentIds) as never) as unknown as Resolver<PayableFormValues>, defaultValues: initial ?? emptyPayable() });
  const { control, reset, resetField, getValues, getFieldState, setValue, handleSubmit, formState, setError, clearErrors } = form;
  const values = useWatch({ control }) as PayableFormValues;
  const lines = useMemo(() => values.lines ?? [], [values.lines]);
  const payments = useMemo(() => values.payments ?? [], [values.payments]);
  const grandTotal = useMemo(() => grandTotalOf(lines), [lines]);

  const isDeleted = Boolean(initialDeleted && saved?.id);
  const readOnly = mode === "view" || isDeleted;
  const next = usePayableNextNumber(values.docDate ?? "", !saved?.docNo);
  const writes = usePayableWrites();
  const companyCurrency = values.currency || options.data?.companyCurrency || "";
  const docNo = saved?.docNo ?? next.data?.docNo ?? "—";
  const status = saved?.docNo ? ((flow?.status ?? saved.status) as Parameters<typeof QuotationHeader>[0]["status"]) : undefined;
  // export-print FE-EP-006: Print / Excel of the saved document (T4 settlement rows).
  const exporter = useDocumentExport({
    target: "payable",
    saved: Boolean(saved?.docNo),
    editing: !readOnly,
    deleted: isDeleted,
    source: () =>
      settlementSource(
        "payable",
        { docNo: saved?.docNo, status: status ?? null, docDate: values.docDate, ref: values.ref, note: values.documentNote, currency: companyCurrency, partyName: options.data?.vendors.find((party) => party.id === values.vendorId)?.name ?? savedVendorName ?? null },
        lines.map((row) => ({ ...row, amount: row.paidAmount })),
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
    type: "payable",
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

  // A new payable is always in the company currency (read-only), set once the options arrive.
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

  const setLines = (next: PayableRow[]) => setValue("lines", next, { shouldDirty: true, shouldValidate: formState.isSubmitted });
  const setPayments = (next: PaymentRow[]) => {
    setValue("payments", next, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    if (balanceFailed) setBalanceFailed(false);
  };

  function showError(error: unknown) {
    const outcome = mapPayableSaveError(error, getValues());
    if (outcome.outstanding && outcome.outstanding.size > 0) {
      setValue(
        "lines",
        getValues("lines").map((row, index) => (outcome.outstanding!.has(index) ? { ...row, outstanding: outcome.outstanding!.get(index)! } : row)),
        { shouldDirty: true },
      );
    }
    for (const field of outcome.fieldErrors) setError(field.name as never, { type: "server", message: field.message });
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

  const vendorLabel = (id: string) => options.data?.vendors.find((vendor) => vendor.id === id)?.name ?? savedVendorName ?? "";

  const onSave = handleSubmit(
    async (submitted) => {
      setBalanceFailed(false);
      const input = toPayableInput(submitted);
      try {
        if (saved?.id && saved.version) {
          const result = await writes.update({ ...input, id: saved.id, expectedVersion: saved.version });
          const text = result.status === "APPROVED" ? paidToast(saved.docNo ?? "", result.grandTotal, companyCurrency, vendorLabel(submitted.vendorId)) : savedMessage(saved.docNo, result);
          setToast(text);
          handOverNotice(saved.id, text);
          await writes.invalidate();
        } else {
          const result = await writes.create(input);
          const text = result.status === "APPROVED" ? paidToast(result.docNo ?? "", result.grandTotal, companyCurrency, vendorLabel(submitted.vendorId)) : savedMessage(result.docNo, result);
          handOverNotice(result.id, text);
          await writes.invalidate();
          replaceTab(payableHref(result.id));
        }
      } catch (error) {
        await onWriteError(error, "save");
      }
    },
    () => {
      const result = validatePayable(getValues(), bankChoices.ids);
      setBalanceFailed(Boolean(result.balance));
      setToast(invalidToast(result));
      const first = result.issues[0]?.name ?? (result.balance ? "payments" : undefined);
      // A payment problem opens the Payment Methods window first, so the field can take focus.
      if (result.balance || result.issues.some((issue) => issue.name.startsWith("payments"))) setDaybookOpen(false);
      requestAnimationFrame(() => focusField(first));
    },
  );

  const onCancel = async () => {
    if (formState.isDirty && !(await confirm(DISCARD_CHANGES_CONFIRM))) return;
    reset(saved ?? emptyPayable(companyCurrency));
    setBalanceFailed(false);
    setMode(saved ? "view" : "edit");
  };

  const onDelete = async () => {
    if (!saved?.id || !saved.version || !(await confirm(deleteDocumentConfirm(saved.docNo)))) return;
    try {
      await writes.remove({ id: saved.id, expectedVersion: saved.version });
      await writes.invalidate();
      replaceTab(PAYABLE_HREF);
    } catch (error) {
      await onWriteError(error, "delete");
    }
  };

  const onVendor = async (vendorId: string) => {
    if (vendorId === getValues("vendorId")) return;
    if (getValues("lines").length > 0 && !(await confirm(vendorChangeConfirm))) return;
    setValue("vendorId", vendorId, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    if (getValues("lines").length > 0) {
      setValue("lines", [], { shouldDirty: true });
      setValue("payments", freshPayments(), { shouldDirty: true });
    }
  };

  const onPicked = (rows: PayableOutstandingRow[]) => {
    const room = Math.max(0, PAYABLE_MAX_LINES - getValues("lines").length);
    const added = rows.slice(0, room).map(outstandingToRow);
    setLines([...getValues("lines"), ...added]);
    setPickerOpen(false);
    setToast(addedToast(added.length));
    focusPicker();
  };

  // "Pay now" from O/S Payable (owner 2026-12-07): a new payable opened with ?vendorId=…&ids=… gets those purchases.
  const fetchOutstanding = usePayableOutstandingFetcher();
  useOutstandingPrefill<PayableOutstandingRow>({
    enabled: !saved,
    partyKey: "vendorId",
    rowId: (row) => row.purchaseId,
    fetchPage: (vendorId, cursor) => fetchOutstanding(outstandingInput(vendorId, DEFAULT_FILTERS, null)!, cursor),
    apply: async (vendorId, rows, missing) => {
      if (getValues("lines").length > 0 && !(await confirm(vendorChangeConfirm))) return;
      if (vendorId !== getValues("vendorId")) {
        setValue("vendorId", vendorId, { shouldDirty: true });
        setValue("payments", freshPayments(), { shouldDirty: true });
      }
      const added = rows.slice(0, PAYABLE_MAX_LINES).map(outstandingToRow);
      setLines(added);
      setToast(prefillToast(added.length, missing, "purchase"));
    },
    onError: () => setToast(PREFILL_FAILED),
  });

  const excluded = useMemo(() => new Set(lines.map((row) => row.purchaseId)), [lines]);
  const rowErrors = rowErrorMap(formState.errors.lines, lines.length, "paidAmount");
  const paymentErrors = paymentErrorMap(formState.errors.payments);
  const vendorOptions = (options.data?.vendors ?? []).map((vendor) => ({ value: vendor.id, label: `${vendor.code} · ${vendor.name}` }));
  if (saved?.vendorId && savedVendorName && !vendorOptions.some((option) => option.value === saved.vendorId)) vendorOptions.unshift({ value: saved.vendorId, label: savedVendorName });

  return (
    <FormProvider {...form}>
      <div className="relative min-h-full bg-gms-page pb-6">
        {isDeleted && initialDeleted && <DocumentDeletedBanner info={initialDeleted} canRestore={false} busy={writes.busy} onRestore={() => undefined} />}
        <QuotationHeader
          exportActions={exporter.exportActions}
          noLabel="Payable No.:"
          newHref={PAYABLE_HREF}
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
          <ViewDetails view={readOnly} title="Payable Details" inset>
            <PayableHeaderFields options={options.data} vendorOptions={vendorOptions} currency={companyCurrency} errors={formState.errors} onVendor={(id) => void onVendor(id)} />
          </ViewDetails>
        </fieldset>

        {/* Owner 2026-12-16 (design "Item workspace"): 24 px card padding; the table, then the Payment Methods column behind a
            divider inside that padding. The Daybook icon ends the Payable heading row, in line with its other icons. */}
        <div className="relative mx-6 mt-4 flex gap-6 rounded-gms-md bg-gms-surface p-6">
          <div className="min-w-0 flex-1">
            <div className="mb-4 flex flex-wrap items-center gap-4">
              <h2 className="text-base font-medium text-[#1C252E]">{tx("Payable")}</h2>
              <span className="-ml-2 text-xs text-gms-text-secondary">
                {tx(`${lines.length} ${lines.length === 1 ? "document" : "documents"}`)}
              </span>
              {!readOnly && (
                <>
                  <span ref={pickerButton} className="inline-flex" title={tx(pickerTitle(Boolean(values.vendorId), "Pick this vendor's purchases still owed", CHOOSE_VENDOR_FIRST))}>
                    <Button
                      variant="dark"
                      size="sm"
                      className={PICKER_BUTTON_DISABLED}
                      title={tx(pickerTitle(Boolean(values.vendorId), "Pick this vendor's purchases still owed", CHOOSE_VENDOR_FIRST))}
                      disabled={!values.vendorId || lines.length >= PAYABLE_MAX_LINES}
                      onClick={() => setPickerOpen(true)}
                    >
                      {tx("Outstanding Payable")}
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
            <PayableTable
              rows={lines}
              companyCurrency={companyCurrency}
              readOnly={readOnly}
              errors={rowErrors}
              onPaidChange={(index, value) => {
                setValue(`lines.${index}.paidAmount`, value, { shouldDirty: true, shouldValidate: formState.isSubmitted });
                clearErrors(`lines.${index}.paidAmount`);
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
                <DocumentNote max={PAYABLE_NOTE_MAX} hint="" placeholder="e.g. Paid for the October purchases." />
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
                payments={payments}
                grandTotal={grandTotal}
                currency={companyCurrency}
                readOnly={readOnly}
                failed={balanceFailed}
                errors={paymentErrors}
                onChange={setPayments}
                onToast={setToast}
                bankAccounts={bankChoices.choices}
                uploadSlip={uploadSlip}
              />
            </aside>
            {daybookOpen && (
              <RailPanelSlot fill onClose={() => setDaybookOpen(false)} partySource={options.data}>
                <PayableDaybook />
              </RailPanelSlot>
            )}
          </div>
        </div>
      </div>
      {pickerOpen && values.vendorId && (
        <OutstandingPayableDialog
          vendorId={values.vendorId}
          payableId={saved?.id ?? null}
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

/** I-01…I-04: Doc Date, Vendor, Currency (read-only company currency), Ref. */
function PayableHeaderFields({
  options,
  vendorOptions,
  currency,
  errors,
  onVendor,
}: {
  options: PayableOptions | undefined;
  vendorOptions: { value: string; label: string }[];
  currency: string;
  errors: FieldErrors<PayableFormValues>;
  onVendor: (id: string) => void;
}) {
  const { control, register } = useFormContext<PayableFormValues>();
  const vendorId = useWatch({ control, name: "vendorId" });
  const tx = useDocText();
  return (
    <div className="@container px-6 py-6" data-options={options ? "loaded" : "loading"}>
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 @2xl:grid-cols-2 @5xl:grid-cols-4">
        <Field label={tx("Doc Date")} required error={errors.docDate?.message}>
          <FormDateInput<PayableFormValues> name="docDate" />
        </Field>
        <Field label={tx("Vendor")} required error={errors.vendorId?.message}>
          <SelectMenu value={vendorId ?? ""} onChange={onVendor} options={vendorOptions} placeholder="Select vendor..." invalid={Boolean(errors.vendorId)} />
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

/** The right-rail Daybook: saved payables with the Daybook filters (daybook-filters). */
function PayableDaybook() {
  const { requireApproval } = useApprovalSetting("payable");
  const filters = useDaybook(DAYBOOK.payable, requireApproval);
  const daybook = usePayableDaybook(filters);
  const counts = usePayableDaybookCounts(filters);
  return (
    <DocumentDaybook
      daybook={filters}
      counts={counts}
      requireApproval={requireApproval}
      plural="payables"
      href={payableHref}
      state={daybookState(payableDaybookList(daybook), (error) => daybookLoadError(error, "payables"), (item) => item.vendorName)}
    />
  );
}

/** `payable.list` rows carry `reviewAction` / `reviewNote`; the shared daybook reads `review`. */
export function payableDaybookList(list: ReturnType<typeof usePayableDaybook>) {
  return withDaybookReview(list);
}

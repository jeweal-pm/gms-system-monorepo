"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { DISCARD_CHANGES_CONFIRM, deleteDocumentConfirm, restoreDocumentConfirm, removeRowsConfirm, useConfirm } from "@/features/quotation/components/use-confirm";
import { useEffect, useMemo, useState } from "react";
import { useApprovalSetting, useDocumentFlow } from "@/features/trade-document/approval-flow";
import { DAYBOOK } from "@/features/trade-document/daybook/model";
import { RailPanelSlot } from "@/features/trade-document/daybook/rail-layout";
import { useDaybook } from "@/features/trade-document/daybook/use-daybook";
import { flowOf, savedMessage, type DocFlow } from "@/features/trade-document/flow-status";
import {
  daybookLoadError,
  daybookState,
  deletedInfo,
  DocumentDaybook,
  DocumentDeletedBanner,
  clearNotice,
  handOverNotice,
  peekNotice,
  type DeletedInfo,
} from "@/features/trade-document/document-api";
import { useTabDirty, useTabDocument, useTabReplace } from "@/features/home/tabs/tab-host";
import { FormProvider, useFieldArray, useForm, useWatch } from "react-hook-form";
import { ScanIcon } from "@/components/ui/scan-icon";
import { QuotationHeader } from "@/features/quotation/components/header/QuotationHeader";
import { ItemEditorDock, ItemEditorPanel } from "@/features/quotation/components/items/ItemEditorPanel";
import { ItemPhotoBox } from "@/features/quotation/components/items/ItemPhotoBox";
import { ItemTable, type RowAction } from "@/features/quotation/components/items/ItemTable";
import { DocumentNote } from "@/features/quotation/components/note/DocumentNote";
import { RailButtons, RailPanelView, type RailPanel } from "@/features/quotation/components/rail/RightRail";
import { SummaryValue } from "@/features/quotation/components/summary/SummaryValue";
import { IconButton, Toast } from "@/features/quotation/components/ui";
import { DocumentKindContext } from "@/features/quotation/document-kind";
import { calculateTotals } from "@/features/quotation/lib/calculate";
import { emptyLine, newKey, refillCountAfterRemove, refillsRowOnRemove } from "@/features/quotation/lib/defaults";
import { LinePhotoContext, type LinePhotoTarget } from "@/features/quotation/options-context";
import { isFilledLine, type QuotationLine } from "@/features/quotation/schema";
import { invalidSaveMessage, lineErrorMessages, type LineErrors } from "@/features/trade-document/document-form";
import {
  fromMemoReceive,
  mapMemoReceiveError,
  memoReceiveLoadError,
  memoReceiveRestoreError,
  memoReceivePhotoUrl,
  removeLegacyStore,
  savedLineIds,
  stoneChoices,
  toMemoReceiveInput,
  uploadMemoReceivePhoto,
  useMemoReceiveDaybook,
  useMemoReceiveDaybookCounts,
  useMemoReceiveOptions,
  useMemoReceiveWrites,
  useNextMemoReceiveNo,
  type MemoReceiveAccess,
  type MemoReceiveDetail,
} from "../api";
import { emptyMemoReceive, MEMO_RECEIVE_KIND } from "../defaults";
import { MAX_MEMO_LINES, memoReceiveSchema, type MemoReceiveFormValues } from "../schema";
import { MemoReceiveInfoForm } from "./MemoReceiveInfoForm";
import { ViewDetails } from "@/features/trade-document/view-details";
import { useDocumentExport } from "@/features/export-print/components/document-export";
import { partyRefOf, tradeSource } from "@/features/export-print/targets/document-sources";
import { ITEM_SECTION_HEAD, ITEM_SECTION_TITLE } from "@/features/trade-document/table-row";
import { ItemSelectionBar } from "@/features/trade-document/item-selection-bar";
import { useDocText } from "@/i18n/doc-text";

export const MEMO_RECEIVE_HREF = "/memo/memo-receive";
const APPROVAL_TYPE = "memo-receive";
export const memoReceiveHref = (id: string) => `${MEMO_RECEIVE_HREF}/${id}`;

/** ADR-0050 status badges (Draft, Pending Approval, Revise, Approved, Rejected). */
export { FLOW_STATUS_LABELS as STATUS_LABELS } from "@/features/trade-document/flow-status";

/** Row photos (rev 4, SA revision 2): the row panel uploads to and reads from the Memo Receive photo route. */
export const MEMO_RECEIVE_PHOTOS: LinePhotoTarget = { upload: uploadMemoReceivePhoto, url: memoReceivePhotoUrl };


/** One Memo Receive document (ADR-0033/0034): Quotation's layout and components, Memo Receive's data. */
export function MemoReceiveForm({ initial, deleted: initialDeleted = null, flow: initialFlow = null, access }: { initial?: MemoReceiveFormValues; deleted?: DeletedInfo | null; flow?: DocFlow | null; access: MemoReceiveAccess }) {
  const replaceTab = useTabReplace();
  const [saved, setSaved] = useState<MemoReceiveFormValues | undefined>(initial);
  // transaction-soft-delete D10: a deleted memo receive is read-only with the banner.
  const [deleted, setDeleted] = useState<DeletedInfo | null>(initialDeleted);
  const [mode, setMode] = useState<"view" | "edit">(initial ? "view" : "edit");
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [railPanel, setRailPanel] = useState<RailPanel>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  // A message handed over from a create (the new document opens on its own page).
  const [toast, setToast] = useState<string | null>(() => peekNotice(initial?.id));
  // FE-AS-010: the saved document's `Flow` (status, Edit / Delete / Send to approve flags), refreshed on every reload.
  const [flow, setFlow] = useState<DocFlow | null>(initialFlow);
  const { confirm, dialog: confirmDialog } = useConfirm();
  // FE-I18N-004: shown text in the chosen language (state, toasts and tests keep the English).
  const tx = useDocText();

  const form = useForm<MemoReceiveFormValues>({ resolver: zodResolver(memoReceiveSchema), defaultValues: initial ?? emptyMemoReceive() });
  const { control, reset, trigger, getValues, handleSubmit, formState, setError } = form;
  const lineArray = useFieldArray({ control, name: "lines", keyName: "_rhfId" });
  const values = useWatch({ control }) as MemoReceiveFormValues;
  const lines = useMemo(() => values.lines ?? [], [values.lines]);
  const totals = useMemo(() => calculateTotals(values), [values]);

  const isDeleted = Boolean(deleted && saved?.id);
  const readOnly = mode === "view" || isDeleted;
  // INV-20261107-005: after a failed Save, "Add at least one item" is checked again as soon as a row is filled.
  const filledCount = lines.filter(isFilledLine).length;
  useEffect(() => {
    if (formState.isSubmitted && filledCount > 0) void trigger("lines");
  }, [filledCount, formState.isSubmitted, trigger]);
  const status = (flow?.status ?? saved?.status) as MemoReceiveFormValues["status"];
  const options = useMemoReceiveOptions(saved?.vendorId);
  // export-print FE-EP-006: Print / Excel of the saved document as shown (view mode only).
  const exporter = useDocumentExport({
    target: "memo-receive",
    saved: Boolean(saved?.docNo),
    editing: !readOnly,
    deleted: isDeleted,
    source: () => tradeSource("memo-receive", { ...values, docNo: saved?.docNo }, totals, { status: status ?? null, options: options.data, party: partyRefOf("memo-receive", values.vendorId, values) }),
  });
  const next = useNextMemoReceiveNo(values.docDate ?? "", !saved?.id);
  const writes = useMemoReceiveWrites();
  const docNo = saved?.docNo ?? next.data?.docNo ?? "—";
  const kind = useMemo(() => ({ ...MEMO_RECEIVE_KIND, stone: stoneChoices(options.data) }), [options.data]);
  // app-shell-tabs T-03 / Q-TAB-03: the tab shows the document number and a dot while edits are unsaved.
  useTabDocument(saved?.docNo);
  useTabDirty(formState.isDirty && !readOnly);

  // Rev 3: the mock store is gone; drop what it left in this browser.
  useEffect(() => removeLegacyStore(), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Shows the server's latest copy, read-only. */
  const show = (detail: MemoReceiveDetail) => {
    const latest = fromMemoReceive(detail);
    setSaved(latest);
    setDeleted(deletedInfo(detail));
    setFlow(flowOf(detail));
    reset(latest);
    setMode("view");
    setEditorOpen(false);
    setCheckedKeys(new Set());
  };

  const reloadSaved = async () => {
    if (!saved?.id) return;
    try {
      show(await writes.reload(saved.id));
    } catch (error) {
      setToast(memoReceiveLoadError(error));
    }
  };

  useEffect(() => clearNotice(initial?.id), [initial?.id]);

  async function showError(error: unknown) {
    const outcome = mapMemoReceiveError(error);
    for (const field of outcome.fieldErrors) setError(field.name as never, { type: "server", message: field.message });
    setToast(outcome.message);
    if (outcome.gone) {
      await writes.invalidate();
      replaceTab(MEMO_RECEIVE_HREF);
    } else if (outcome.reload) {
      await reloadSaved();
      setToast(outcome.message);
    }
  }

  // FE-AS-010 (ADR-0050): Save / Send to approve / Edit / Delete follow the approval setting and `Flow`.
  const approvalFlow = useDocumentFlow({
    type: APPROVAL_TYPE,
    saved,
    flow,
    deleted: isDeleted,
    access,
    editing: !readOnly,
    dirty: formState.isDirty,
    busy: writes.busy,
    submit: writes.submit,
    confirm,
    toast: setToast,
    reload: async (message) => {
      await reloadSaved();
      setToast(message);
    },
    onError: (error) => void showError(error),
  });

  /** ADR-0050 codes first (in use, status, approval off), then the page's own mapping. */
  const onWriteError = async (error: unknown, action: "save" | "delete") => {
    if (!(await approvalFlow.handleError(error, action))) await showError(error);
  };

  /* ---------- document actions ---------- */

  const onSave = handleSubmit(
    async (input) => {
      try {
        if (saved?.id && saved.version) {
          const result = await writes.update({ ...toMemoReceiveInput(input, savedLineIds(saved)), id: saved.id, expectedVersion: saved.version });
          show(await writes.reload(saved.id));
          setToast(savedMessage(saved.docNo, result));
        } else {
          const created = await writes.create(toMemoReceiveInput(input));
          handOverNotice(created.id, savedMessage(created.docNo, created));
          await writes.invalidate();
          replaceTab(memoReceiveHref(created.id));
        }
      } catch (error) {
        await onWriteError(error, "save");
      }
    },
    (errors) => setToast(invalidSaveMessage(lineErrorMessages(errors.lines as unknown as LineErrors, lines.length))),
  );

  const onCancel = async () => {
    if (formState.isDirty && !(await confirm(DISCARD_CHANGES_CONFIRM))) return;
    reset(saved ?? emptyMemoReceive());
    setMode(saved ? "view" : "edit");
    setEditorOpen(false);
    setCheckedKeys(new Set());
  };

  const onDelete = async () => {
    if (!saved?.id || !saved.version || !(await confirm(deleteDocumentConfirm(saved.docNo)))) return;
    try {
      await writes.remove({ id: saved.id, expectedVersion: saved.version });
      await writes.invalidate();
      replaceTab(MEMO_RECEIVE_HREF);
    } catch (error) {
      await onWriteError(error, "delete");
    }
  };

  /** FE-SD-002: a deleted memo receive back to its status; the reloaded copy is editable again. */
  const onRestore = async () => {
    if (!saved?.id || !saved.version || !(await confirm(restoreDocumentConfirm(saved.docNo, approvalFlow.restoreLabel)))) return;
    try {
      await writes.restore({ id: saved.id, expectedVersion: saved.version });
      show(await writes.reload(saved.id));
      setToast(`Restored ${saved.docNo ?? ""}`.trim());
    } catch (error) {
      const outcome = memoReceiveRestoreError(error);
      if (outcome.refetch) await reloadSaved();
      setToast(outcome.message);
    }
  };

  const onRefresh = async () => {
    if (!readOnly && formState.isDirty && !(await confirm(DISCARD_CHANGES_CONFIRM))) return;
    await reloadSaved();
    setToast("Refreshed");
  };

  // A copy is a new document: the server gives its rows new Stock IDs when it is saved (ui-spec H-03); its rows keep
  // their photos, as a Quotation copy does (rev 4).
  const onDuplicate = () => {
    const current = getValues();
    setSaved(undefined);
    setDeleted(null);
    reset({ ...current, id: undefined, docNo: undefined, status: undefined, version: undefined, lines: current.lines.map((l) => ({ ...l, key: newKey(), stockId: "" })) });
    setMode("edit");
    setToast("Duplicated as a new memo receive");
  };

  /* ---------- line actions ---------- */

  const openRow = (index: number) => {
    setSelectedIndex(index);
    setEditorOpen(true);
    setRailPanel(null);
  };

  const addRow = () => {
    if (lines.length >= MAX_MEMO_LINES) {
      setToast(`Up to ${MAX_MEMO_LINES} rows`);
      return lines.length - 1;
    }
    lineArray.append(emptyLine());
    return lineArray.fields.length;
  };

  const removeRow = async (index: number) => {
    // Owner 2026-12-24: a row with details asks first; the last row is never removed (it is cleared instead).
    const target = lines[index] as QuotationLine | undefined;
    if (target && isFilledLine(target) && !(await confirm(removeRowsConfirm([index + 1])))) return;
    // Owner 2026-12-15: the rows below move up. Owner 2026-12-24: no blank row is added back, except when the last
    // row is removed (it becomes a blank row: the table keeps one row, MIN_ROWS).
    const refill = refillsRowOnRemove(lines.length);
    const remaining = refill ? lines.length : lines.length - 1;
    lineArray.remove(index);
    if (refill) lineArray.append(emptyLine());
    if (selectedIndex === null) return;
    if (remaining <= 0) {
      setSelectedIndex(null);
      setEditorOpen(false);
    } else if (selectedIndex === index) {
      setSelectedIndex(Math.min(index, remaining - 1));
    } else if (selectedIndex > index) {
      setSelectedIndex(selectedIndex - 1);
    }
  };

  const onRowAction = (index: number, action: RowAction) => {
    if (action === "edit") openRow(index);
    if (action === "remove") removeRow(index);
    if (action === "clear") lineArray.update(index, emptyLine());
    if (action === "duplicate" && lines.length < MAX_MEMO_LINES) {
      lineArray.insert(index + 1, { ...getValues(`lines.${index}`), key: newKey(), stockId: "", photos: [] });
    }
  };

  const removeChecked = async () => {
    const indexes = lines.flatMap((l, i) => (checkedKeys.has(l.key) ? [i] : []));
    if (indexes.some((i) => isFilledLine(lines[i] as QuotationLine)) && !(await confirm(removeRowsConfirm(indexes.map((i) => i + 1))))) return;
    // Owner 2026-12-16: same rule as the row ✕ – the rows below move up and the table keeps at least MIN_ROWS rows.
    const refill = refillCountAfterRemove(lines.length, indexes.length);
    lineArray.remove(indexes);
    for (let i = 0; i < refill; i++) lineArray.append(emptyLine());
    setCheckedKeys(new Set());
    setSelectedIndex(null);
    setEditorOpen(false);
  };

  const editorIndex = editorOpen && selectedIndex !== null && selectedIndex < lines.length ? selectedIndex : null;

  return (
    <DocumentKindContext.Provider value={kind}>
      <LinePhotoContext.Provider value={MEMO_RECEIVE_PHOTOS}>
        <FormProvider {...form}>
          <div className="relative flex h-full bg-gms-page">
            <div className="min-w-0 flex-1 overflow-y-auto">
              {isDeleted && deleted && <DocumentDeletedBanner info={deleted} canRestore={access.delete} busy={writes.busy} onRestore={() => void onRestore()} />}
              <QuotationHeader
                exportActions={exporter.exportActions}
                noLabel="Memo Receive No.:"
                newHref={MEMO_RECEIVE_HREF}
                statusLabels={approvalFlow.statusLabels}
                statusNote={approvalFlow.statusNote}
                docNo={docNo}
                isPreview={!saved?.docNo}
                status={status}
                mode={isDeleted ? "view" : mode}
                saving={writes.busy}
                canSave={!isDeleted && (saved?.id ? access.edit : access.add)}
                canCreate={access.add}
                canEdit={approvalFlow.canEdit}
                canDelete={approvalFlow.canDelete}
                hideEditDelete={approvalFlow.hideEditDelete}
                extraActions={approvalFlow.sendButton}
                actions={{
                  onCancel: () => void onCancel(),
                  onSave: () => void onSave(),
                  onEdit: () => setMode("edit"),
                  onDelete: () => void onDelete(),
                  onDuplicate,
                  onRefresh: () => void onRefresh(),
                }}
              />

              <fieldset disabled={readOnly} className="mx-6 rounded-gms-md bg-gms-surface">
                <ViewDetails view={readOnly} title="Memo Receive Details" inset>
                  <MemoReceiveInfoForm options={options.data} optionsError={options.error} />
                </ViewDetails>
              </fieldset>


              <div className="relative mx-6 rounded-gms-md bg-gms-surface mt-4 mb-6 flex gap-4 px-6 pt-4 pb-6">
                <div className="min-w-0 flex-1">
                  <div className={ITEM_SECTION_HEAD}>
                    <h2 className={ITEM_SECTION_TITLE}>{tx("Item")}</h2>
                    <span className="-ml-2 text-xs text-[#6B7480]">{tx(`${lines.length} rows`)}</span>
                    <IconButton label={tx("Scan to add")} disabled={readOnly} className="bg-[#F6F7F8]">
                      <ScanIcon />
                    </IconButton>
                    {!readOnly && (
                      <ItemSelectionBar
                        count={checkedKeys.size}
                        total={lines.length}
                        onSelectAll={() => setCheckedKeys(new Set(lines.map((row) => row.key)))}
                        onClear={() => setCheckedKeys(new Set())}
                        onRemove={() => removeChecked()}
                      />
                    )}
                    {formState.errors.lines?.message && <span className="text-sm text-[#E5484D]">{tx(formState.errors.lines.message)}</span>}
                  </div>

                  <div className="flex items-start gap-4">
                    <ItemPhotoBox index={selectedIndex} />
                    <fieldset disabled={readOnly} className="min-w-0 flex-1">
                      <ItemTable
                        lines={lines}
                        currency={values.currency ?? ""}
                        totals={totals}
                        selectedIndex={selectedIndex}
                        checkedKeys={checkedKeys}
                        readOnly={readOnly}
                        onSelectRow={openRow}
                        onToggleCheck={(key) =>
                          setCheckedKeys((prev) => {
                            const nextKeys = new Set(prev);
                            if (nextKeys.has(key)) nextKeys.delete(key);
                            else nextKeys.add(key);
                            return nextKeys;
                          })
                        }
                        onToggleAll={(checked) => setCheckedKeys(checked ? new Set(lines.map((l) => l.key)) : new Set())}
                        onRowAction={onRowAction}
                        onAddRow={addRow}
                        rowErrors={formState.isSubmitted ? lineErrorMessages(formState.errors.lines as unknown as LineErrors, lines.length) : undefined}
                      />
                    </fieldset>
                  </div>

                  <fieldset disabled={readOnly} className="mt-6 flex flex-wrap gap-x-20 gap-y-10 pb-6">
                    <DocumentNote />
                    <div className="ml-auto min-w-0 flex-[0_1_440px]">
                      <h2 className="mb-2 text-lg font-medium text-[#1C252E]">{tx("Summary Value")}</h2>
                      <SummaryValue totals={totals} currency={values.currency ?? ""} />
                    </div>
                  </fieldset>
                </div>

                {railPanel && editorIndex === null && (
                  <RailPanelSlot disabled={readOnly && railPanel === "summary"} onClose={() => setRailPanel(null)} partySource={options.data}>
                    <RailPanelView panel={railPanel} totals={totals} currency={values.currency ?? ""} onClose={() => setRailPanel(null)} daybook={<MemoDaybook />} />
                  </RailPanelSlot>
                )}
                {/* Owner 2026-12-11 (design): the Daybook / Summary icons stay in their column while the row editor is open, between the
            table and the editor; an icon closes the editor and opens its panel. */}
            <RailButtons
              active={editorIndex === null ? railPanel : null}
              docked={editorIndex !== null}
              onChange={(panel) => {
                setEditorOpen(false);
                setRailPanel(panel);
              }}
            />
                {editorIndex !== null && (
                  <ItemEditorDock>
                    <ItemEditorPanel
                      index={editorIndex}
                      total={lines.length}
                      readOnly={readOnly}
                      onPrev={() => setSelectedIndex(Math.max(0, editorIndex - 1))}
                      onNext={() => setSelectedIndex(Math.min(lines.length - 1, editorIndex + 1))}
                      onNextRow={() => setSelectedIndex(editorIndex < lines.length - 1 ? editorIndex + 1 : addRow())}
                      onRemove={() => removeRow(editorIndex)}
                      onClose={() => setEditorOpen(false)}
                    />
                  </ItemEditorDock>
                )}
              </div>
            </div>

          </div>
          {confirmDialog}
          {exporter.element}
          {toast && <Toast message={toast} onClose={() => setToast(null)} />}
        </FormProvider>
      </LinePhotoContext.Provider>
    </DocumentKindContext.Provider>
  );
}


/** Saved memo receives with the Daybook filters (daybook-filters); ADR-0050 dots. */
function MemoDaybook() {
  const { requireApproval } = useApprovalSetting("memo-receive");
  const daybook = useDaybook(DAYBOOK.memoReceive, requireApproval);
  const list = useMemoReceiveDaybook(daybook);
  const counts = useMemoReceiveDaybookCounts(daybook);
  return (
    <DocumentDaybook
      plural="memo receives"
      requireApproval={requireApproval}
      daybook={daybook}
      counts={counts}
      href={memoReceiveHref}
      emptyText="No results found."
      state={daybookState(list, (error) => daybookLoadError(error, "memo receives"), (item) => String(item.vendorName ?? ""))}
    />
  );
}

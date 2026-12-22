"use client";

import { Inbox, Info, LoaderCircle } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cx, focusRing } from "@/components/ui/button";
import { TriStateCheckbox } from "@/components/ui/checkbox";
import { SortIcon } from "@/components/ui/sort-icon";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import type { ApproveMenu, AvailableMenu } from "../menus";
import {
  ariaSort,
  canRevise,
  detailSubLine,
  DASH,
  documentsText,
  isPaymentMenu,
  headerCheckState,
  RESUBMITTED_TEXT,
  REVISE_LIMIT_REASON,
  shortDate,
  submittedTime,
  submitterText,
  type ApprovalRow,
  type SortKey,
  type SortState,
} from "../model";
import { LOCKED_COLUMN_EDGE } from "@/features/trade-document/table-row";
import { useDocText } from "@/i18n/doc-text";

/** C-AP-06 column set (source 02 widths as min-widths; Detail takes the rest). */
const COLUMNS: { key: string; label: string; sort?: SortKey; className: string; align?: "right" }[] = [
  { key: "select", label: "", className: "w-12" },
  { key: "index", label: "#", className: "w-10" },
  { key: "document", label: "Document", sort: "document", className: "min-w-[124px]" },
  { key: "detail", label: "Detail", sort: "detail", className: "min-w-[200px] w-full" },
  { key: "qty", label: "Qty", sort: "qty", className: "min-w-[120px]", align: "right" },
  { key: "value", label: "Value", sort: "value", className: "min-w-[200px]", align: "right" },
  // Owner 2026-12-17: Submitted / Action hold the width they take with rows, so switching to a module with no rows (or
  // while it loads) leaves the header where it was.
  { key: "submitted", label: "Submitted", sort: "submitted", className: "min-w-[150px]" },
  { key: "status", label: "Status", className: "min-w-[130px]" },
  { key: "action", label: "Action", className: `min-w-[328px] sticky right-0 ${LOCKED_COLUMN_EDGE}` },
];

const th = "h-[55px] border-b-2 border-gms-border bg-gms-page px-3 text-left text-gms-body font-semibold whitespace-nowrap text-gms-text";

/**
 * `idle` (an empty menu, design source 01): the header still shows the select box and sort arrows, but greyed and
 * inert — there is nothing to select or sort.
 */
export function TableHead({ sort, onSort, selectAll, idle }: { sort?: SortState; onSort?: (key: SortKey) => void; selectAll?: ReactNode; idle?: boolean }) {
  // FE-I18N-004: column titles in the chosen language.
  const tx = useDocText();
  return (
    <thead className="sticky top-0 z-10">
      <tr>
        {COLUMNS.map((column) => {
          const sortable = Boolean(column.sort && sort && onSort);
          return (
            <th
              key={column.key}
              scope="col"
              aria-sort={sortable && column.sort && sort ? ariaSort(sort, column.sort) : undefined}
              className={cx(th, column.className, column.align === "right" && "text-right")}
            >
              {column.key === "select" ? (
                idle ? (
                  <span aria-hidden data-idle-check className="block size-[22px] rounded-gms-sm border border-gms-border bg-gms-surface" />
                ) : (
                  selectAll
                )
              ) : idle && column.sort ? (
                <span className={cx("inline-flex items-center gap-1.5", column.align === "right" && "flex-row-reverse")}>
                  {tx(column.label)}
                  <SortIcon />
                </span>
              ) : sortable && column.sort ? (
                <button
                  type="button"
                  onClick={() => column.sort && onSort?.(column.sort)}
                  className={cx("inline-flex items-center gap-1.5 rounded-gms-sm", column.align === "right" && "flex-row-reverse", focusRing)}
                >
                  {tx(column.label)}
                  <SortIcon direction={sort?.key === column.sort ? sort.dir : undefined} />
                </button>
              ) : (
                tx(column.label)
              )}
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

/**
 * C-AP-13 disabled state: #F8F8F8 / #A9A9A9, no border, 14 px info icon (#DF1016) at the top right; `aria-disabled`
 * keeps it focusable so the tooltip is reachable by keyboard (FE-AP-007).
 * Owner 2026-12-17: on hover the reason shows in the site's one tooltip bubble (`title` → lib/quick-tooltip: fixed on
 * the page, above every row), so it no longer sinks under the next row's locked Action cell. The in-cell bubble stays
 * for keyboard focus only, and its cell is lifted above the rows below while focused (ApprovalTable row cell).
 */
export function UnavailableAction({ label, reason: english }: { label: string; reason: string }) {
  const tipId = useId();
  const reason = useDocText()(english);
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-disabled="true"
        aria-describedby={tipId}
        title={reason}
        onClick={(event) => event.preventDefault()}
        className={cx("peer inline-flex h-9 min-w-[95px] cursor-not-allowed items-center justify-center rounded-gms-md bg-gms-field-disabled px-4 text-gms-body font-medium text-gms-checkbox-readonly", focusRing)}
      >
        {label}
      </button>
      <Info aria-hidden size={14} className="pointer-events-none absolute -top-1.5 -right-1.5 rounded-full bg-gms-surface text-gms-danger" />
      <span
        id={tipId}
        role="tooltip"
        className="pointer-events-none absolute right-0 top-full z-30 mt-1 hidden whitespace-nowrap rounded-gms-sm bg-gms-text px-2 py-1 text-gms-label text-gms-on-primary peer-focus-visible:block"
      >
        {reason}
      </span>
    </span>
  );
}

export type RowError = { message: string; link: boolean };

const actionBase = "inline-flex h-9 min-w-[95px] items-center justify-center gap-2 rounded-gms-md px-4 text-gms-body font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";
const actionClass = {
  reject: cx(actionBase, "border border-gms-danger bg-gms-surface text-gms-danger hover:bg-gms-danger-subtle", focusRing),
  revise: cx(actionBase, "border border-gms-warning-text bg-gms-surface text-gms-warning-text hover:bg-gms-warning-subtle", focusRing),
  approve: cx(actionBase, "bg-gms-primary text-gms-on-primary hover:bg-gms-primary-strong", focusRing),
};

/**
 * C-AP-13 (FE-AP-010 / FE-AS-013): Reject… (outline red), Revise… (outline amber; disabled with the info tooltip once the
 * document was sent back, ADR-0050), Approve (filled). Shared by the table rows and the preview modal footer.
 */
export function ReviewActions({ docNo, revisionCount, disabled, busy, approveIndex, describedBy, onReject, onRevise, onApprove }: {
  docNo: string;
  revisionCount: number;
  disabled: boolean;
  busy: boolean;
  /** The table row index (`data-approve-index`, focus after a row leaves); omitted in the modal. */
  approveIndex?: number;
  describedBy?: string;
  onReject: () => void;
  onRevise: () => void;
  onApprove: () => void;
}) {
  const tx = useDocText();
  return (
    <div className="flex items-center gap-[9px]">
      <button type="button" aria-haspopup="dialog" aria-label={tx(`Reject ${docNo}…`)} disabled={disabled} onClick={onReject} className={actionClass.reject}>
        {tx("Reject…")}
      </button>
      {canRevise({ revisionCount }) ? (
        <button type="button" aria-haspopup="dialog" aria-label={tx(`Revise ${docNo}…`)} disabled={disabled} onClick={onRevise} className={actionClass.revise}>
          {tx("Revise…")}
        </button>
      ) : (
        <UnavailableAction label={tx("Revise…")} reason={REVISE_LIMIT_REASON} />
      )}
      <button
        type="button"
        data-approve-index={approveIndex}
        aria-label={tx(`Approve ${docNo}`)}
        disabled={disabled}
        aria-busy={busy || undefined}
        aria-describedby={describedBy}
        onClick={onApprove}
        className={actionClass.approve}
      >
        {busy && <LoaderCircle aria-hidden size={16} className="animate-spin" />}
        {tx("Approve")}
      </button>
    </div>
  );
}

type TableProps = {
  menu: AvailableMenu;
  rows: readonly ApprovalRow[];
  sort: SortState;
  onSort: (key: SortKey) => void;
  selected: ReadonlySet<string>;
  onToggleRow: (id: string) => void;
  onToggleAll: () => void;
  /** Rows whose get/approve is running (spinner, actions off). */
  busyIds: ReadonlySet<string>;
  /** Every row's actions are off (bulk approve running). */
  locked: boolean;
  errors: ReadonlyMap<string, RowError>;
  onApprove: (row: ApprovalRow, index: number) => void;
  onReject: (row: ApprovalRow, index: number) => void;
  onRevise: (row: ApprovalRow, index: number) => void;
  /** Rev 2 (FE-AP-013, Q-AP-19): the document number opens the preview modal; it no longer navigates. */
  onOpen: (row: ApprovalRow) => void;
};

/** C-AP-06: semantic table of the loaded pending rows (FE-AP-004…007). */
/** A click on a control inside the row (or its label) belongs to that control, not to the row. */
export function isRowControl(target: EventTarget | null): boolean {
  return typeof Element !== "undefined" && target instanceof Element && target.closest("button, a, input, select, textarea, label, [role=checkbox], [role=button]") !== null;
}

export function ApprovalTable({ menu, rows, sort, onSort, selected, onToggleRow, onToggleAll, busyIds, locked, errors, onApprove, onReject, onRevise, onOpen }: TableProps) {
  const format = useNumberFormat();
  // FE-I18N-004: app text in the chosen language; names, numbers and stones are shown as saved.
  const tx = useDocText();
  return (
    <table className="w-full border-separate border-spacing-0 text-gms-body text-gms-text">
      <TableHead sort={sort} onSort={onSort} selectAll={<TriStateCheckbox label="Select all" state={headerCheckState(rows, selected)} onToggle={onToggleAll} />} />
      <tbody>
        {rows.map((row, index) => {
          const busy = busyIds.has(row.id);
          const error = errors.get(row.id);
          const errorId = `approve-error-${row.id}`;
          const td = "border-b border-gms-border px-3 py-2 align-middle";
          return (
            <tr
              key={row.id}
              data-row-id={row.id}
              // Owner 2026-12-19: rows hover / tick like the other tables (.gms-tint); a click anywhere on the row ticks it,
              // except on its own controls (document link, checkbox, action buttons) or while text is being selected.
              className={cx("gms-tint h-14 cursor-pointer bg-gms-surface", selected.has(row.id) && "gms-tint-on")}
              onClick={(event) => {
                if (isRowControl(event.target)) return;
                if (typeof window !== "undefined" && window.getSelection()?.toString()) return;
                onToggleRow(row.id);
              }}
            >
              <td className={td}>
                <TriStateCheckbox label={`Select ${row.docNo}`} state={selected.has(row.id) ? "checked" : "unchecked"} onToggle={() => onToggleRow(row.id)} />
              </td>
              <td className={cx(td, "tabular-nums")}>{index + 1}</td>
              <td className={td}>
                <button type="button" data-preview-id={row.id} aria-haspopup="dialog" onClick={() => onOpen(row)} className={cx("rounded-gms-sm font-medium text-gms-text underline", focusRing)}>
                  {row.docNo}
                </button>
                <span className="block text-gms-label text-gms-text-secondary">{shortDate(row.docDate)}</span>
              </td>
              <td className={td}>
                <span className="block">{row.partyName}</span>
                <span className="block text-gms-label text-gms-text-secondary">{detailSubLine(menu, row).split(" · ").map(tx).join(" · ")}</span>
              </td>
              <td className={cx(td, "text-right tabular-nums")}>
                {isPaymentMenu(menu) ? (
                  tx(documentsText(row.lineCount))
                ) : (
                  <>
                    {`${row.totalPcs} pcs`}
                    <span className="block text-gms-label text-gms-text-secondary">{`${format.weight(row.totalWeightCt)} cts`}</span>
                  </>
                )}
              </td>
              <td className={cx(td, "text-right whitespace-nowrap tabular-nums")}>
                {row.grandTotal === "" ? DASH : `${format.money(row.grandTotal)} ${row.currency}`}
              </td>
              <td className={td}>
                <span className="block whitespace-nowrap">{submitterText(row)}</span>
                <span className="block text-gms-label whitespace-nowrap text-gms-text-secondary">{submittedTime(row.submittedAt)}</span>
                {row.revisionCount >= 1 && <span className="block text-gms-label whitespace-nowrap text-gms-warning-text">{tx(RESUBMITTED_TEXT)}</span>}
              </td>
              <td className={td}>
                <span className="inline-flex h-6 min-w-[60px] items-center justify-center rounded-gms-sm bg-gms-warning-subtle px-2 text-gms-label font-medium text-gms-warning-text">{tx("Pending")}</span>
              </td>
              <td className={cx(td, "sticky right-0 bg-gms-surface focus-within:z-[3]", LOCKED_COLUMN_EDGE)}>
                <ReviewActions
                  docNo={row.docNo}
                  revisionCount={row.revisionCount}
                  disabled={busy || locked}
                  busy={busy}
                  approveIndex={index}
                  describedBy={error ? errorId : undefined}
                  onReject={() => onReject(row, index)}
                  onRevise={() => onRevise(row, index)}
                  onApprove={() => onApprove(row, index)}
                />
                {error && (
                  <p id={errorId} className="mt-1 max-w-[320px] text-gms-label text-gms-danger">
                    {tx(error.message)}
                    {error.link && (
                      <>
                        {" "}
                        <button type="button" aria-haspopup="dialog" onClick={() => onOpen(row)} className={cx("underline", focusRing)}>
                          {tx(`Open ${row.docNo}`)}
                        </button>
                      </>
                    )}
                  </p>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** First-page loading: header + 5 skeleton rows of 56 px. */
export function SkeletonRows() {
  return (
    <table className="w-full border-separate border-spacing-0" aria-busy="true">
      <TableHead />
      <tbody>
        {Array.from({ length: 5 }, (_, index) => (
          <tr key={index} className="h-14">
            {COLUMNS.map((column) => (
              <td key={column.key} className="border-b border-gms-border px-3">
                <span className="block h-3 animate-pulse rounded-gms-sm bg-gms-surface-sunken" />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** C-AP-14: tray icon, title and text (source 01), with an optional action. */
export function ApprovalEmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  const tx = useDocText();
  return (
    <div role="status" className="flex flex-col items-center gap-2 px-4 pt-[100px] pb-16 text-center">
      <Inbox aria-hidden size={48} strokeWidth={1.25} className="text-gms-text-placeholder" />
      <p className="text-gms-heading font-semibold text-gms-text">{tx(title)}</p>
      <p className="text-gms-body text-gms-text-secondary">{tx(text)}</p>
      {action}
    </div>
  );
}

/** Design source 01 (owner 2026-12-14): an empty menu keeps the table header above its message. */
export function HeadedEmpty({ toolbar, children }: { toolbar?: ReactNode; children: ReactNode }) {
  return (
    <div data-headed-empty>
      {toolbar}
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0">
          <TableHead idle />
        </table>
      </div>
      {children}
    </div>
  );
}

/** Not-available inventory menus (FE-AP-008): provisional header + "Not available yet"; no API call. */
export function ProvisionalTable({ menu, toolbar, title, text }: { menu: ApproveMenu; toolbar?: ReactNode; title: string; text: string }) {
  const tx = useDocText();
  return (
    <div aria-label={tx(`${menu.label} approvals`)}>
      <HeadedEmpty toolbar={toolbar}>
        <ApprovalEmptyState title={title} text={text} />
      </HeadedEmpty>
    </div>
  );
}

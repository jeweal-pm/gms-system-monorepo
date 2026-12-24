"use client";

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, ActionDivider, DuplicateIcon, EXCEL_BUTTON_CLASS, ExcelIcon, PrintIcon, RefreshIcon } from "@/components/ui/document-actions";
import { ScanIcon } from "@/components/ui/scan-icon";
import type { ReactNode } from "react";
import type { QuotationStatus } from "../../schema";
import { Button, cx, IconButton } from "../ui";
import { useDocText } from "@/i18n/doc-text";

/**
 * export-print FE-EP-006 / FE-EP-010 (ui-spec S-08/S-09): Print opens the Export / Print dialog, Excel downloads the
 * document. Without a handler the button is disabled; `disabledReason` is its tooltip (e.g. "Save the document before
 * printing", "You don't have permission to print").
 */
export type HeaderExportAction = { onClick?: () => void; disabledReason?: string | null; busy?: boolean };
export type HeaderExport = { print?: HeaderExportAction; excel?: HeaderExportAction };

export type HeaderActions = {
  onCancel: () => void;
  onSave: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onRefresh: () => void;
};

/** No approval step (owner 2026-10-27): a saved quotation shows no status badge; only rejected/cancelled rows do. */
export type StatusLabels = Partial<Record<QuotationStatus, { label: string; tone: string }>>;

const STATUS_LABEL: StatusLabels = {
  REJECTED: { label: "Rejected", tone: "bg-[#FDECEC] text-[#B42318]" },
  CANCELLED: { label: "Cancelled", tone: "bg-[#EEF0F2] text-[#6B7480] line-through" },
};

const NOTE_TONE = { warning: "text-[#B45309]", danger: "text-[#B42318]", muted: "text-[#6B7480]" } as const;
/**
 * Owner 2026-11-10 (design "Status: ● Draft"): every transaction header shows its status beside the number. A new,
 * unsaved document is a Draft. The page's `statusLabels` may rename a status; the dot color is per status.
 */
const DEFAULT_STATUS_TEXT: Record<QuotationStatus, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending Approval",
  APPROVED: "Approved",
  REVISION_REQUESTED: "Revise",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};
const STATUS_DOT: Record<QuotationStatus, string> = {
  DRAFT: "bg-[#ADB1B4]",
  PENDING_APPROVAL: "bg-[#FFAB00]",
  APPROVED: "bg-[#22C55E]",
  REVISION_REQUESTED: "bg-[#FFAB00]",
  REJECTED: "bg-[#DF1016]",
  CANCELLED: "bg-[#6B7480]",
};

export function statusChipText(status: QuotationStatus | undefined, labels: StatusLabels): { label: string; dot: string } {
  const shown = status ?? "DRAFT";
  return { label: labels[shown]?.label ?? DEFAULT_STATUS_TEXT[shown], dot: STATUS_DOT[shown] };
}

export function StatusChip({ status, labels }: { status: QuotationStatus | undefined; labels: StatusLabels }) {
  const chip = statusChipText(status, labels);
  const tx = useDocText();
  return (
    <span data-status={status ?? "DRAFT"} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#F2F3F4] px-3 text-sm text-[#1C252E]">
      {tx("Status:")}
      <span aria-hidden className={cx("size-2.5 rounded-full", chip.dot)} />
      {tx(chip.label)}
    </span>
  );
}

export function QuotationHeader({
  docNo,
  isPreview,
  status,
  statusReason,
  mode,
  saving,
  canSave,
  canCreate,
  canEdit,
  canDelete,
  actions,
  noLabel = "Quotation No.:",
  newHref = "/pre-sale/quotation",
  statusLabels = STATUS_LABEL,
  extraActions,
  hideEditDelete = false,
  hideDelete = false,
  statusNote,
  canDuplicate = true,
  exportActions,
}: {
  docNo: string;
  isPreview: boolean;
  /** Undefined for a new, unsaved quotation. */
  status?: QuotationStatus;
  statusReason?: string;
  mode: "view" | "edit";
  saving: boolean;
  canSave: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  actions: HeaderActions;
  /** Label above the number, Create New target, and status badges (memo documents reuse this header). */
  noLabel?: string;
  newHref?: string;
  statusLabels?: StatusLabels;
  /** Extra buttons after Delete (Memo Receive's Approve, rev 3). Quotation passes none. */
  extraActions?: ReactNode;
  /** Hides Edit and Delete (a read-only Approved Memo Receive, rev 3). Quotation keeps both. */
  hideEditDelete?: boolean;
  /** Hides only Delete (a Quotation past approval can't be deleted, transaction-soft-delete OQ-1). */
  hideDelete?: boolean;
  /** approval-setup FE-AS-010: the Revise / Reject reason or why the document is read-only, under the badge. */
  statusNote?: { text: string; tone: "warning" | "danger" | "muted" } | null;
  /** false keeps Duplicate disabled (Load to Stock: rows are bound to PU remaining quantities, Q-LS-17). */
  canDuplicate?: boolean;
  /** export-print: Print / Excel of the saved document (FE-EP-006/010). */
  exportActions?: HeaderExport;
}) {
  const editing = mode === "edit";
  // FE-I18N-004: the shared action bar of every document page.
  const tx = useDocText();
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5 pb-2">
      <div>
        <p className="text-xs text-[#6B7480]">{tx(noLabel)}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          {/* Owner 2026-11-10: the transaction number is 24 px, #1C252E, on every transaction page. */}
          <h1 className="text-[length:calc(24px+var(--gms-text-step))] leading-8 font-semibold text-[#1C252E]">{docNo}</h1>
          {/* TODO: scan barcode / เปิดเอกสารจากเลข */}
          <IconButton label={tx("Scan")} className="bg-[#F6F7F8]">
            <ScanIcon />
          </IconButton>
          <StatusChip status={status} labels={statusLabels} />
        </div>
        {statusNote && (
          <p className={cx("mt-1 max-w-xl text-xs break-words", NOTE_TONE[statusNote.tone])}>{tx(statusNote.text)}</p>
        )}
        {!statusNote && statusReason && (status === "REJECTED" || status === "CANCELLED") && (
          <p className="mt-1 max-w-xl text-xs break-words text-[#B42318]">{tx(`Reason: ${statusReason}`)}</p>
        )}
      </div>

      <div className="flex flex-col items-end gap-3">
        {/* Owner design 2026-12-12: Print · Excel | Duplicate · Refresh (components/ui/document-actions). */}
        <div className={ACTION_ROW_CLASS}>
          <ExportButton label={tx("Print")} action={exportActions?.print} icon={<PrintIcon />} className={ACTION_BUTTON_CLASS} />
          <ExportButton label={tx("Export Excel")} action={exportActions?.excel} icon={<ExcelIcon />} className={EXCEL_BUTTON_CLASS} />
          <ActionDivider />
          <IconButton label={tx("Duplicate")} disabled={isPreview || !canCreate || !canDuplicate} onClick={actions.onDuplicate} className={ACTION_BUTTON_CLASS}>
            <DuplicateIcon />
          </IconButton>
          <IconButton label={tx("Refresh")} disabled={isPreview || saving} onClick={actions.onRefresh} className={ACTION_BUTTON_CLASS}>
            <RefreshIcon />
          </IconButton>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* QA 2026-11-30 (TC-05): disabled while the document is being edited (Figma: grey, no border). */}
          {canCreate &&
            (editing ? (
              <span aria-disabled="true" className="inline-flex h-9 cursor-not-allowed items-center gap-2 rounded-lg bg-[#F8F8F8] px-4 text-sm font-medium text-[#A2A39E]">
                <Plus className="size-4" /> {tx("Create New")}
              </span>
            ) : (
              <Link href={newHref} className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#EDEDED] px-4 text-sm font-medium text-[#1C252E] hover:bg-[#F6F7F8]">
                <Plus className="size-4" /> {tx("Create New")}
              </Link>
            ))}
          <Button onClick={actions.onCancel} disabled={!editing || saving} className="min-w-24">
            {tx("Cancel")}
          </Button>
          <Button variant="primary" onClick={actions.onSave} disabled={!editing || saving || !canSave} className="min-w-24">
            {tx(saving ? "Saving…" : "Save")}
          </Button>
          {!hideEditDelete && (
            <>
              <Button variant="primary" onClick={actions.onEdit} disabled={editing || !canEdit} className="min-w-24">
                <Pencil className="size-4" /> {tx("Edit")}
              </Button>
              {!hideDelete && (
                <Button variant="danger" onClick={actions.onDelete} disabled={editing || !canDelete || saving} className="min-w-24">
                  <Trash2 className="size-4" /> {tx("Delete")}
                </Button>
              )}
            </>
          )}
          {extraActions}
        </div>
      </div>
    </div>
  );
}

/** A header export icon: enabled with a handler and no reason; the reason is the tooltip of a disabled one. */
export function ExportButton({ label, action, icon, className }: { label: string; action?: HeaderExportAction; icon: ReactNode; className?: string }) {
  const enabled = Boolean(action?.onClick) && !action?.disabledReason && !action?.busy;
  const tx = useDocText();
  return (
    <span title={action?.disabledReason ? tx(action.disabledReason) : undefined}>
      <IconButton label={label} disabled={!enabled} aria-busy={action?.busy || undefined} onClick={enabled ? action?.onClick : undefined} className={className}>
        {action?.busy ? <Loader2 className="size-4 animate-spin" /> : icon}
      </IconButton>
    </span>
  );
}

"use client";

import type { Ref } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, ActionDivider, DuplicateIcon, EXCEL_BUTTON_CLASS, ExcelIcon, PrintIcon, RefreshIcon } from "@/components/ui/document-actions";
import { Button, IconButton, cx } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";

export type PageMode = "create" | "view" | "edit";

type PageHeaderProps = {
  formId: string;
  mode: PageMode;
  /** Number of saved users in the list ("User List N"); undefined while loading. */
  total: number | undefined;
  saving: boolean;
  deleting: boolean;
  /** A saved user is open and its details are loaded (Print / Duplicate / Edit). */
  savedLoaded: boolean;
  /** Delete is unavailable for a Super Admin or the signed-in user. */
  deleteBlockedReason: string | null;
  refreshing: boolean;
  onPrint: () => void;
  /** export-print FE-EP-011: Excel of the user list (EXCEL grant). */
  canExcel?: boolean;
  onExcel?: () => void;
  excelBusy?: boolean;
  onDuplicate: () => void;
  onRefresh: () => void;
  onCreateUser: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onDelete: () => void;
  deleteButtonRef?: Ref<HTMLButtonElement>;
  /** `user-and-permission` actions (delegated-admin.md DA-01); a missing one only disables its button. */
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canPrint: boolean;
};

/**
 * C-03 / C-04 / C-05, UI revision 2 (rev2-02/03, ADR-0020 §4).
 * View mode: Create User / Edit / Delete enabled, Cancel / Save faded.
 * Create or edit mode: Cancel / Save enabled, Create User / Edit / Delete faded.
 */
export function PageHeader({
  formId,
  mode,
  total,
  saving,
  deleting,
  savedLoaded,
  deleteBlockedReason,
  refreshing,
  onPrint,
  canExcel = false,
  onExcel,
  excelBusy = false,
  onDuplicate,
  onRefresh,
  onCreateUser,
  onCancel,
  onEdit,
  onDelete,
  deleteButtonRef,
  canAdd,
  canEdit,
  canDelete,
  canPrint,
}: PageHeaderProps) {
  // VIEW-only users land on a disabled Add page: "create" without ADD is not an editing state.
  const editing = mode === "edit" || (mode === "create" && canAdd);
  const busy = saving || deleting;
  const tx = useDocText();
  return (
    <div className="mb-4 space-y-3 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h1 className="text-gms-title font-medium text-gms-text-heading">{tx("Add User and Permission")}</h1>
          <span className="text-gms-body text-gms-text-secondary">{tx(total === undefined ? "User List" : `User List ${total}`)}</span>
        </div>
        {/* Owner design 2026-12-12: Print · Excel | Duplicate · Refresh (components/ui/document-actions). */}
        <div className={ACTION_ROW_CLASS}>
          <IconButton label="Print saved user" onClick={onPrint} disabled={!canPrint || !savedLoaded || mode !== "view"} className={ACTION_BUTTON_CLASS}>
            <PrintIcon />
          </IconButton>
          <IconButton
            label="Export to Excel"
            onClick={onExcel}
            disabled={excelBusy}
            aria-busy={excelBusy || undefined}
            unavailableReason={!onExcel ? "Excel export isn't available here" : !canExcel ? "You don't have permission to export to Excel" : undefined}
            className={EXCEL_BUTTON_CLASS}
          >
            <ExcelIcon />
          </IconButton>
          <ActionDivider />
          <IconButton label="Duplicate user" onClick={onDuplicate} disabled={!canAdd || !savedLoaded || busy} className={ACTION_BUTTON_CLASS}>
            <DuplicateIcon />
          </IconButton>
          <IconButton label="Refresh" onClick={onRefresh} aria-busy={refreshing || undefined} disabled={busy} className={ACTION_BUTTON_CLASS}>
            <RefreshIcon className={cx(refreshing && "animate-spin")} />
          </IconButton>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <Button icon={<Plus size={18} aria-hidden />} onClick={onCreateUser} disabled={!canAdd || editing || busy} className="h-[38px] min-w-[132px]">
          Create User
        </Button>
        <Button onClick={onCancel} disabled={!editing || saving} className="h-[38px] min-w-[100px]">
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          loading={saving}
          loadingLabel="Saving..."
          disabled={!editing || deleting}
          className="h-[38px] min-w-[100px]"
        >
          Save
        </Button>
        <Button
          variant="primary"
          icon={<Pencil size={16} aria-hidden />}
          onClick={onEdit}
          disabled={!canEdit || editing || !savedLoaded || busy}
          className="h-[38px] min-w-[100px]"
        >
          Edit
        </Button>
        <Button
          ref={deleteButtonRef}
          variant="danger"
          icon={<Trash2 size={16} aria-hidden />}
          onClick={onDelete}
          disabled={!canDelete || editing || !savedLoaded || busy || deleteBlockedReason !== null}
          title={!editing && deleteBlockedReason ? deleteBlockedReason : undefined}
          className="h-[38px] min-w-[100px]"
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

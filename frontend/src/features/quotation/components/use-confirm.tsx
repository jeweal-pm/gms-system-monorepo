"use client";

import { useCallback, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useDocText } from "@/i18n/doc-text";

/** `confirmVariant`: "primary" for a safe action (Send to approve); default danger. */
export type ConfirmRequest = { title: string; body: string; cancelLabel: string; confirmLabel: string; confirmVariant?: "danger" | "primary" };

/** Owner 2026-12-24: a row with details asks before ⊖ (or Remove on the ticked rows) deletes it; blank rows go without asking. */
export function removeRowsConfirm(rowNumbers: readonly number[]): ConfirmRequest {
  return {
    title: rowNumbers.length === 1 ? `Remove row ${rowNumbers[0]}?` : `Remove ${rowNumbers.length} rows?`,
    body: "The row and its details are removed from this document.",
    cancelLabel: "Cancel",
    confirmLabel: "Remove",
    confirmVariant: "danger",
  };
}

export const DISCARD_CHANGES_CONFIRM: ConfirmRequest = {
  title: "Discard unsaved changes?",
  body: "Your changes to this document haven't been saved.",
  cancelLabel: "Keep editing",
  confirmLabel: "Discard",
};

export function deleteDocumentConfirm(docNo: string | undefined): ConfirmRequest {
  return {
    title: docNo ? `Delete ${docNo}?` : "Delete this document?",
    body: "The document will be permanently deleted. This can't be undone.",
    cancelLabel: "Keep document",
    confirmLabel: "Delete",
  };
}

/** FE-SD-002: Restore of a deleted document; `statusLabel` is the status it goes back to (unchanged by the delete). */
export function restoreDocumentConfirm(docNo: string | undefined, statusLabel: string): ConfirmRequest {
  return {
    title: docNo ? `Restore ${docNo}?` : "Restore this document?",
    body: `It goes back to ${statusLabel} and can be edited again.`,
    cancelLabel: "Cancel",
    confirmLabel: "Restore",
  };
}

/**
 * Transaction pages ask through the app's ConfirmDialog instead of `window.confirm` (owner 2026-11-04):
 * `await confirm(request)` is true only when the person picks the confirm button; render `dialog` once.
 */
export function useConfirm() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const resolveRef = useRef<((ok: boolean) => void) | null>(null);
  // FE-I18N-004: requests stay English (pages and tests build them); the dialog shows them in the chosen language.
  const tx = useDocText();

  const confirm = useCallback(
    (next: ConfirmRequest) =>
      new Promise<boolean>((resolve) => {
        resolveRef.current?.(false);
        resolveRef.current = resolve;
        setRequest(next);
      }),
    [],
  );

  const settle = (ok: boolean) => {
    resolveRef.current?.(ok);
    resolveRef.current = null;
    setRequest(null);
  };

  const dialog = (
    <ConfirmDialog
      open={request !== null}
      title={tx(request?.title ?? "")}
      body={tx(request?.body ?? "")}
      cancelLabel={tx(request?.cancelLabel ?? "Cancel")}
      confirmLabel={tx(request?.confirmLabel ?? "OK")}
      pendingLabel=""
      pending={false}
      confirmVariant={request?.confirmVariant}
      onCancel={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );

  return { confirm, dialog };
}

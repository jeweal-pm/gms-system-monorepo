"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useDocText } from "@/i18n/doc-text";
import { Button } from "./button";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  /** Plain text, or rich content such as a bold first sentence (approval-setup FE-AS-006). */
  body: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** `danger` (default, destructive) or `primary` (a safe action such as "Go to Approve"). */
  confirmVariant?: "danger" | "primary";
};

/**
 * C-19: native modal <dialog> (showModal handles the focus trap and inert
 * background). Focus starts on the safe action, Esc maps to cancel except
 * while pending, and focus returns to the trigger on close.
 */
export function ConfirmDialog({ open, title, body, cancelLabel, confirmLabel, pendingLabel, pending, error, onCancel, onConfirm, confirmVariant = "danger" }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // FE-I18N-004: callers pass English (or already translated) text; it is shown in the chosen language.
  const tx = useDocText();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      cancelRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      className="gms-modal-in m-auto w-[min(640px,calc(var(--app-vw)-32px))] rounded-gms-xl bg-gms-surface p-0 text-gms-text shadow-gms-overlay backdrop:bg-black/30"
    >
      <h2 id={titleId} className="border-b border-gms-divider-dialog px-5 py-4 text-gms-heading font-bold">{tx(title)}</h2>
      <div className="border-b border-gms-divider-dialog px-5 py-4">
        <div id={bodyId} className="text-gms-body">{typeof body === "string" ? tx(body) : body}</div>
        {error && <p role="alert" className="mt-3 text-gms-body text-gms-danger">{tx(error)}</p>}
      </div>
      <div className="flex justify-end gap-3 px-5 py-3.5">
        <Button ref={cancelRef} variant="secondary" disabled={pending} onClick={onCancel} className="disabled:opacity-100">
          {tx(cancelLabel)}
        </Button>
        <Button variant={confirmVariant} loading={pending} loadingLabel={tx(pendingLabel)} onClick={onConfirm} className="min-w-[118px]">
          {tx(confirmLabel)}
        </Button>
      </div>
    </dialog>
  );
}

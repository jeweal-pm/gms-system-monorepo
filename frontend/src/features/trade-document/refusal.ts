"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * INV-20261204-002 E-2: what a document page does when the server refuses a write and the page goes read-only (in use,
 * status changed, approval switched off, deleted elsewhere):
 * - the refusal message stays on screen until it is dismissed (an ordinary notice still closes after 3 s);
 * - the page shows the stored copy again, never the unsaved edit. A new server version remounts the page anyway, but a
 *   refusal that leaves the version unchanged (409 `<CODE>_IN_USE`) would otherwise keep the edited values on screen.
 * Shared by the trade-document form (Sale, Purchase and the other document pages), Load to Stock, Payable and Receivable.
 */

export const TOAST_MS = 3000;

export type DocumentToast = { message: string; sticky: boolean } | null;

/** An ordinary notice ("Saved …", "Refreshed"): closes by itself. */
export const noticeToast = (message: string | null | undefined): DocumentToast => (message ? { message, sticky: false } : null);

/** A refused write: stays until the user closes it. */
export const refusalToast = (message: string): DocumentToast => ({ message, sticky: true });

/** Whether the toast closes by itself after `TOAST_MS`. */
export const autoHides = (toast: DocumentToast): boolean => Boolean(toast && !toast.sticky);

/** The page's toast: `setToast` for notices, `refuse` for refused writes; `initial` is read once (a handed-over notice). */
export function useDocumentToast(initial: () => string | null) {
  const [state, setState] = useState<DocumentToast>(() => noticeToast(initial()));
  useEffect(() => {
    if (!autoHides(state)) return undefined;
    const timer = setTimeout(() => setState(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const setToast = useCallback((message: string | null) => setState(noticeToast(message)), []);
  const refuse = useCallback((message: string) => setState(refusalToast(message)), []);
  return { toast: state?.message ?? null, setToast, refuse };
}

/**
 * Puts the stored copy back in the form (when there is one) and switches the page to view mode. `toView` also closes
 * the page's row panel / selection as its Cancel does.
 */
export function showStoredCopy<V>(saved: V | undefined, form: { reset: (values: V) => void }, toView: () => void): void {
  if (saved !== undefined) form.reset(saved);
  toView();
}

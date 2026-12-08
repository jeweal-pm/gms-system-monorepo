"use client";

import type { ReactNode } from "react";
import { useDocumentAccess } from "@/features/trade-document/document-api";
import type { HeaderExport } from "@/features/quotation/components/header/QuotationHeader";
import type { ExportJob } from "../model/job";
import { buildDocument, documentTarget, DOCUMENT_TYPES, paymentDisabledReason, type DocumentSource, type DocumentTargetId } from "../targets/documents";
import { useExportPrint } from "./use-export-print";

/**
 * FE-EP-006 / FE-EP-010 (ui-spec S-08, S-09, Q-EP-10/17): Print and Excel of one saved transaction document. Print
 * needs `<leaf>:PRINT`, Excel `<leaf>:EXCEL`; both need a saved document in view mode that is not deleted.
 */

export const SAVE_FIRST = "Save the document before printing";
export const DELETED_TEXT = "A deleted document can't be printed";
export const NO_PRINT = "You don't have permission to print";
export const NO_EXCEL = "You don't have permission to export to Excel";

export function documentJob(source: DocumentSource): ExportJob<DocumentSource> {
  const target = documentTarget(source.target);
  return {
    target,
    heading: `Export / Print · ${DOCUMENT_TYPES[source.target].title} ${source.docNo}`,
    includeDisabled: (context) => {
      const reason = target.include.some((option) => option.key === "payment") ? paymentDisabledReason(context) : null;
      const disabled: Record<string, string> = {};
      if (reason) disabled.payment = reason;
      return disabled;
    },
    load: async () => ({ data: source }),
    compose: (data, input) => buildDocument(data, input),
    fileName: source.docNo || source.target,
  };
}

/** Why the document can't be printed now (S-09), or null. */
export function documentBlock(state: { saved: boolean; editing: boolean; deleted: boolean }): string | null {
  if (state.deleted) return DELETED_TEXT;
  if (!state.saved || state.editing) return SAVE_FIRST;
  return null;
}

export function useDocumentExport(options: {
  target: DocumentTargetId;
  saved: boolean;
  editing: boolean;
  deleted: boolean;
  /** Read when the button is clicked (the loaded document as shown). */
  source: () => DocumentSource;
}): { exportActions: HeaderExport; element: ReactNode } {
  const access = useDocumentAccess(options.target);
  const host = useExportPrint();
  const block = documentBlock(options);
  return {
    exportActions: {
      print: { onClick: () => host.openPrint(documentJob(options.source()) as ExportJob), disabledReason: access && !access.print ? NO_PRINT : block },
      excel: { onClick: () => void host.exportExcel(documentJob(options.source()) as ExportJob), disabledReason: access && !access.excel ? NO_EXCEL : block, busy: host.excelBusy },
    },
    element: host.element,
  };
}

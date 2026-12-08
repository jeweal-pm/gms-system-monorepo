"use client";

import type { ReactNode } from "react";
import type { ExportJob } from "../model/job";
import { listJob, recordJob, type ListPage, type RecordSection, type SetupTargetId } from "../targets/setup";
import { useExportPrint } from "./use-export-print";

/**
 * FE-EP-011: Print of a saved setup record (V3 record layout) and Excel of the setup list that matches the search.
 * The page gives the record's sections (as shown) and its list read (keyset pages).
 */
export function useSetupExport<T extends object>(options: {
  id: SetupTargetId;
  /** "Setup › Customer". */
  context: string;
  /** The saved record's title and sections, or null when none is loaded. */
  record: () => { title: string; sections: readonly RecordSection[] } | null;
  list?: { title: string; fetchPage: (cursor: string | null, limit: number, signal: AbortSignal) => Promise<ListPage<T>> };
}): { print: () => void; excel?: () => void; excelBusy: boolean; element: ReactNode } {
  const host = useExportPrint();
  const { list } = options;
  return {
    print: () => {
      const record = options.record();
      if (record) host.openPrint(recordJob(options.id, options.context, record.title, record.sections) as ExportJob);
    },
    excel: list ? () => void host.exportExcel(listJob(options.id, list.title, list.fetchPage) as ExportJob) : undefined,
    excelBusy: host.excelBusy,
    element: host.element,
  };
}

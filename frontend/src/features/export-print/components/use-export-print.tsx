"use client";

import { X } from "lucide-react";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { authClient } from "@/lib/auth-client";
import { readCode, readErrorMessage } from "../data/reads";
import { sheetRowCount, toSheet } from "../excel/sheet";
import { sheetToBlob } from "../excel/write";
import type { Places } from "../model/format";
import { plural } from "../model/format";
import { defaultRowScope, type ExportJob, type RowScope } from "../model/job";
import { ExcelCapError } from "../model/errors";
import { EXCEL_ROWS_MAX, overCapText } from "../model/limits";
import { browserStorage, effectiveInclude, loadSettings } from "../model/settings";
import { downloadBlob, safeFileName } from "../pdf/print";
import { ExportPrintDialog, type DialogResult } from "./export-print-dialog";

/**
 * The page side of export-print: `openPrint(job)` shows the dialog (S-01), `exportExcel(job)` downloads the .xlsx
 * directly (S-11, Q-EP-02) with the remembered COLUMNS. `element` renders the dialog and the result toast.
 */

type Notice = { message: string; action?: { label: string; onClick: () => void } };

/** Excel rows: the job's Excel scope, else selected rows when offered, else all that match (S-11). */
export function excelScopeOf(job: ExportJob): RowScope | null {
  if (!job.rows) return null;
  if (job.excelScope) return job.excelScope;
  const selected = job.rows.options.find((option) => option.value === "selected" && !option.disabledReason);
  return selected ? "selected" : (job.rows.options.find((option) => option.value === "all")?.value ?? defaultRowScope(job.rows.options, job.rows.initial));
}

/** Builds the Excel blob for a job (no DOM); throws on a load or cap problem. */
export async function buildExcel<D>(job: ExportJob<D>, input: { userId: string | null; userName: string; places: Places; signal: AbortSignal; now?: Date }) {
  const settings = loadSettings(browserStorage, input.userId, job.target);
  const loaded = await job.load(excelScopeOf(job as ExportJob), input.signal, "excel");
  const doc = job.compose(loaded.data, { settings, include: effectiveInclude(settings), places: input.places, context: null, user: input.userName, now: input.now ?? new Date() });
  const rows = sheetRowCount(doc);
  if (rows > EXCEL_ROWS_MAX) throw new ExcelCapError(rows);
  return { blob: await sheetToBlob(toSheet(doc)), rows };
}

export { ExcelCapError };

export function excelErrorMessage(error: unknown): string {
  if (error instanceof ExcelCapError) return overCapText(error.rows, error.cap);
  const code = readCode(error);
  if (code === "PERMISSION_DENIED" || code === "FORBIDDEN") return "You don't have permission to export this.";
  if (code === "EXPORT_TOO_LARGE") return overCapText(EXCEL_ROWS_MAX + 1, EXCEL_ROWS_MAX);
  if (code) return readErrorMessage(error) === "Couldn't load the data to print." ? "Couldn't create the Excel file. Try again." : readErrorMessage(error);
  return "Couldn't create the Excel file. Try again.";
}

export function NoticeBar({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  return (
    <div role="status" className="fixed top-16 right-6 z-[70] flex items-center gap-4 rounded-lg bg-[#1C2B33] px-5 py-3 text-sm font-medium text-white shadow-lg">
      {notice.message}
      {notice.action && (
        <button type="button" onClick={notice.action.onClick} className="font-semibold text-[#9FE3E7] underline">
          {notice.action.label}
        </button>
      )}
      <button type="button" aria-label="Dismiss" onClick={onClose}>
        <X className="size-4" />
      </button>
    </div>
  );
}

export type ExportPrintHost = {
  openPrint: (job: ExportJob) => void;
  exportExcel: (job: ExportJob) => Promise<void>;
  excelBusy: boolean;
  element: ReactNode;
};

export function useExportPrint(): ExportPrintHost {
  const session = authClient.useSession();
  const user = session.data?.user as { id?: string; name?: string | null; username?: string | null } | undefined;
  const userId = user?.id ?? null;
  const userName = user?.name || user?.username || "";
  const nf = useNumberFormat();
  const places: Places = { weightPlaces: nf.weightPlaces, pricePlaces: nf.pricePlaces };
  const [job, setJob] = useState<ExportJob | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [excelBusy, setExcelBusy] = useState(false);
  const running = useRef(false);

  const openPrint = useCallback((next: ExportJob) => setJob(next), []);

  const exportExcel = async (next: ExportJob) => {
    if (running.current) return;
    running.current = true;
    setExcelBusy(true);
    try {
      const { blob, rows } = await buildExcel(next, { userId, userName, places, signal: new AbortController().signal });
      downloadBlob(blob, safeFileName(next.fileName, "xlsx"));
      setNotice({ message: `Exported ${plural(rows, "row")}` });
    } catch (error) {
      setNotice({ message: excelErrorMessage(error) });
    } finally {
      running.current = false;
      setExcelBusy(false);
    }
  };

  const onClose = (result: DialogResult) => {
    setJob(null);
    if (!result) return;
    if (result.outcome === "blocked") {
      const name = safeFileName(result.fileName, "pdf");
      setNotice({ message: "Your browser blocked the print window.", action: { label: "Download PDF", onClick: () => downloadBlob(result.blob, name) } });
    } else if (result.notes.length) setNotice({ message: result.notes[0]! });
  };

  return {
    openPrint,
    exportExcel,
    excelBusy,
    element: (
      <>
        {job && <ExportPrintDialog job={job} userId={userId} userName={userName} places={places} onClose={onClose} />}
        {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      </>
    ),
  };
}

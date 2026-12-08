import type { PrintContext } from "../data/reads";
import type { PrintDoc } from "./doc";
import { dataRowCount, paperLabel } from "./doc";
import { plural } from "./format";
import type { Places } from "./format";
import { PDF_PHOTOS_MAX, PDF_ROWS_MAX } from "./limits";
import type { ExportSettings, TargetDef } from "./settings";

/**
 * What a page hands to the Export / Print dialog and the Excel button (conventions "Targets"): the target, the
 * heading, the ROWS choices (V2), how to load the data for a scope and how to compose the view-model.
 */

export type RowScope = "selected" | "page" | "all";
export type Purpose = "pdf" | "excel";

export type RowOption = {
  value: RowScope;
  title: string;
  description: string;
  /** Rows the choice would print (for the cap); null = unknown. */
  count: number | null;
  disabledReason?: string | null;
};

export type ComposeInput = {
  settings: ExportSettings;
  include: ReadonlySet<string>;
  places: Places;
  context: PrintContext | null;
  user: string;
  now: Date;
};

export type Loaded<D> = { data: D; notes?: readonly string[] };

export type ExportJob<D = unknown> = {
  target: TargetDef;
  /** "Export / Print · Quotation QT2610001". */
  heading: string;
  rows?: { options: readonly RowOption[]; initial: RowScope };
  /** INCLUDE options that are off now, with the reason shown as their description. */
  includeDisabled?: (context: PrintContext | null) => Readonly<Record<string, string>>;
  /** `purpose`: the PDF (cap 1,000 rows) or the Excel file (cap 5,000 rows). */
  load: (scope: RowScope | null, signal: AbortSignal, purpose: Purpose) => Promise<Loaded<D>>;
  /** Excel rows (S-11): selected rows when there are any, else all that match; default the ROWS default. */
  excelScope?: RowScope;
  compose: (data: D, input: ComposeInput) => PrintDoc;
  /** File name without extension (ASCII-safe later). */
  fileName: string;
  /** Footer noun pair: "{n} memos · {m} stone lines"; default "{n} items". */
  summary?: (doc: PrintDoc) => string;
};

export function defaultRowScope(options: readonly RowOption[], initial: RowScope): RowScope {
  const usable = (value: RowScope) => options.some((option) => option.value === value && !option.disabledReason);
  if (usable(initial)) return initial;
  return options.find((option) => !option.disabledReason)?.value ?? initial;
}

/** Footer summary (ui-spec Modal anatomy): "{n} items · {c} columns · {p} page(s) · A4 portrait" / V3 "Prints as shown · …". */
export function footerSummary(job: Pick<ExportJob, "target" | "summary">, doc: PrintDoc, pages: number | null): string {
  const pagesPart = pages === null ? "… pages" : plural(pages, "page");
  const paper = paperLabel(doc.paper, doc.orientation);
  if (job.target.variant === "fixed") return `Prints as shown · ${paper} · ${pagesPart}`;
  const lead = job.summary ? job.summary(doc) : plural(dataRowCount(doc), doc.kind === "document" ? "item" : "row");
  return `${lead} · ${plural(doc.columns.length, "column")} · ${pagesPart} · ${paper}`;
}

/** Why the primary button is off (S-07, S-10), or null. */
export function primaryBlock(doc: PrintDoc | null, settings: ExportSettings, target: TargetDef): string | null {
  if (target.columns.length > 0 && settings.columns.length === 0) return "Choose at least one column";
  if (!doc) return null;
  const rows = dataRowCount(doc);
  if (rows === 0) return "Nothing to print";
  if (rows > PDF_ROWS_MAX) return `Too many rows (${rows.toLocaleString("en-US")}). Narrow the filters to ${PDF_ROWS_MAX.toLocaleString("en-US")} or fewer.`;
  return null;
}

/** Photos in the file beyond the cap print as placeholders (S-10). */
export const photoNote = (photos: number) =>
  photos > PDF_PHOTOS_MAX ? `Only the first ${PDF_PHOTOS_MAX} photos are printed.` : null;

/** Radio / segmented arrow keys: the next index, wrapping (ui-spec Keyboard). */
export function arrowIndex(index: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** Focus trap: where Tab / Shift+Tab goes from `index` among `count` focusables (null = let the browser move). */
export function trapIndex(index: number, count: number, back: boolean): number | null {
  if (count === 0) return null;
  if (back && index <= 0) return count - 1;
  if (!back && index >= count - 1) return 0;
  return null;
}

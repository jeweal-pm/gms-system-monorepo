"use client";

import { Check, Loader2 } from "lucide-react";
import { useEffect, useId, useMemo, useReducer, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { docTextOf } from "@/i18n/doc-text";
import { loadPrintContext, readErrorMessage, type PrintContext } from "../data/reads";
import { dataRowCount, imageUrls, paperLabel, type PrintDoc } from "../model/doc";
import type { Places } from "../model/format";
import { arrowIndex, defaultRowScope, footerSummary, primaryBlock, trapIndex, type ExportJob, type Loaded, type RowScope } from "../model/job";
import { COUNT_DEBOUNCE_MS } from "../model/limits";
import { localizeDoc, printTranslator, type Translate } from "../model/print-text";
import { browserStorage, columnCounter, effectiveInclude, loadSettings, saveSettings, settingsReducer, type ExportSettings, type Orientation, type Paper, type SettingsAction } from "../model/settings";
import { buildPdf } from "../pdf/build";
import { loadPdfEngine, type PdfEngine } from "../pdf/engine";
import { failedCount, loadImages } from "../pdf/images";
import { printPdf, type PrintOutcome } from "../pdf/print";
import { PreviewPage } from "./preview";

/**
 * FE-EP-003 Export / Print dialog (ui-spec "Modal anatomy", "States", "Keyboard and accessibility"; V1 / V2 / V3).
 * Settings change the preview at once; pages are counted by a debounced pdfmake run; the primary button builds the
 * PDF with the real images and prints it through a hidden iframe.
 */

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");
const PRIMARY = "#0E5E63";

export type DialogResult = { outcome: PrintOutcome; blob: Blob; fileName: string; notes: readonly string[] } | null;

type DataState<D> = { status: "loading" } | { status: "ready"; loaded: Loaded<D> } | { status: "error"; message: string };

export function SegmentedRadio<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = arrowIndex(index, event.key, options.length);
    if (next === null) return;
    event.preventDefault();
    onChange(options[next]!.value);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 rounded-lg border border-[#E3E6EA] p-0.5">
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cx("h-8 rounded-md text-sm", checked ? "bg-[#E6F1F1] font-semibold text-[#1C252E]" : "bg-white text-[#6B7480]")}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function Box({ checked, disabled }: { checked: boolean; disabled?: boolean }) {
  return (
    <span aria-hidden className={cx("inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border", checked ? "border-[#0E5E63] bg-[#0E5E63] text-white" : "border-[#C4CDD5] bg-white", disabled && "opacity-50")}>
      {checked && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}

function Section({ title, children, counter, describedBy }: { title: string; children: ReactNode; counter?: string; describedBy?: string }) {
  return (
    <fieldset className="mb-6 min-w-0" aria-describedby={describedBy}>
      <legend className="mb-2 flex w-full items-center justify-between text-xs font-semibold tracking-wide text-[#1C252E] uppercase">
        <span>{title}</span>
        {counter && <span className="font-medium text-[#0E5E63] normal-case">{counter}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

const same: Translate = (text) => text;

/**
 * Owner 2026-12-23: the shown-language translators of a print — `tx` the plain `doc` message lookup, `tr` the label
 * translator on top of it (" · " parts, "Label: value"). English: both return the text as given.
 */
export function usePrintText(): { thai: boolean; tx: Translate; tr: Translate } {
  const thai = useLocale() === "th";
  const doc = useTranslations("doc");
  const nav = useTranslations("nav");
  return useMemo(() => {
    const tx = thai ? docTextOf((key, values) => doc(key, values), (key) => nav(key)) : same;
    return { thai, tx, tr: thai ? printTranslator(tx) : same };
  }, [thai, doc, nav]);
}

export function SettingsColumn<D>({ job, settings, dispatch, scope, onScope, disabledInclude, tr = same }: {
  job: ExportJob<D>;
  settings: ExportSettings;
  dispatch: (action: SettingsAction) => void;
  scope: RowScope | null;
  onScope: (scope: RowScope) => void;
  disabledInclude: Readonly<Record<string, string>>;
  tr?: Translate;
}) {
  const noColumnsId = useId();
  const { target } = job;
  const on = new Set(settings.columns);
  const include = new Set(settings.include);
  const noColumns = target.columns.length > 0 && settings.columns.length === 0;
  return (
    <div className="w-full shrink-0 overflow-y-auto border-[#E3E6EA] p-6 lg:w-[360px] lg:border-r">
      {target.columns.length > 0 && (
        <Section title={tr("Columns")} counter={tr(columnCounter(target, settings))} describedBy={noColumns ? noColumnsId : undefined}>
          <div className="grid grid-cols-2 gap-x-3 rounded-lg border border-[#E3E6EA] bg-[#F6F7F8] p-3">
            {target.columns.map((column) => (
              <label key={column.key} className={cx("flex h-7 items-center gap-2 text-sm text-[#1C252E]", column.locked ? "cursor-not-allowed" : "cursor-pointer")}>
                <input type="checkbox" className="sr-only" checked={on.has(column.key)} disabled={column.locked} onChange={() => dispatch({ type: "column", key: column.key })} />
                <Box checked={on.has(column.key)} disabled={column.locked} />
                <span className="truncate">{column.group && column.name ? `${tr(column.group)} ${tr(column.name)}` : tr(column.label)}</span>
              </label>
            ))}
          </div>
          <div className="mt-2 flex gap-4 text-sm text-[#0E5E63]">
            <button type="button" onClick={() => dispatch({ type: "selectAll" })} className="hover:underline">
              {tr("Select all")}
            </button>
            <button type="button" onClick={() => dispatch({ type: "reset" })} className="hover:underline">
              {tr("Reset")}
            </button>
          </div>
          {noColumns && (
            <p id={noColumnsId} role="alert" className="mt-1 text-xs text-[#E5484D]">
              {tr("Choose at least one column")}
            </p>
          )}
        </Section>
      )}

      {job.rows && scope && (
        <Section title={tr("Rows")}>
          <div role="radiogroup" aria-label={tr("Rows")} className="space-y-2">
            {job.rows.options.map((option) => (
              <label key={option.value} className={cx("flex gap-2", option.disabledReason ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
                <input type="radio" name="export-rows" className="mt-1 accent-[#0E5E63]" checked={scope === option.value} disabled={Boolean(option.disabledReason)} onChange={() => onScope(option.value)} />
                <span>
                  <span className="block text-sm text-[#1C252E]">{tr(option.title)}</span>
                  <span className="block text-sm text-[#6B7480]">{tr(option.disabledReason ?? option.description)}</span>
                </span>
              </label>
            ))}
          </div>
        </Section>
      )}

      {target.include.length > 0 && (
        <Section title={tr("Include")}>
          <div className="space-y-2">
            {target.include.map((option) => {
              const reason = disabledInclude[option.key];
              const checked = !reason && include.has(option.key);
              return (
                <label key={option.key} className={cx("flex gap-2", reason ? "cursor-not-allowed" : "cursor-pointer")}>
                  <input type="checkbox" className="sr-only" checked={checked} disabled={Boolean(reason)} onChange={() => dispatch({ type: "include", key: option.key })} />
                  <Box checked={checked} disabled={Boolean(reason)} />
                  <span>
                    <span className={cx("block text-sm", reason ? "text-[#A9B1B9]" : "text-[#1C252E]")}>{tr(option.label)}</span>
                    <span className="block text-sm text-[#6B7480]">{tr(reason ?? option.description)}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </Section>
      )}

      <Section title={tr("Paper")}>
        <div className="space-y-2">
          <SegmentedRadio<Paper> label={tr("Paper size")} value={settings.paper} options={[{ value: "A4", label: "A4" }, { value: "LETTER", label: tr("Letter") }]} onChange={(paper) => dispatch({ type: "paper", paper })} />
          <SegmentedRadio<Orientation>
            label={tr("Orientation")}
            value={settings.orientation}
            options={[{ value: "portrait", label: tr("Portrait") }, { value: "landscape", label: tr("Landscape") }]}
            onChange={(orientation) => dispatch({ type: "orientation", orientation })}
          />
        </div>
      </Section>
    </div>
  );
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), [tabindex="0"]';

export type ExportPrintDialogProps<D> = {
  job: ExportJob<D>;
  userId: string | null;
  userName: string;
  places: Places;
  onClose: (result: DialogResult) => void;
  /** Tests / stories: skip the loaders. */
  engine?: () => Promise<PdfEngine>;
  now?: () => Date;
};

export function ExportPrintDialog<D>({ job, userId, userName, places, onClose, engine = loadPdfEngine, now = () => new Date() }: ExportPrintDialogProps<D>) {
  const { target } = job;
  const titleId = useId();
  const summaryId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const [settings, dispatch] = useReducer((state: ExportSettings, action: SettingsAction) => settingsReducer(target, state, action), null, () => loadSettings(browserStorage, userId, target));
  const [scope, setScope] = useState<RowScope | null>(() => (job.rows ? defaultRowScope(job.rows.options, job.rows.initial) : null));
  // The answer of the latest load, tagged with its request key; another key reads as loading.
  const [answer, setAnswer] = useState<{ key: string; state: DataState<D> } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pdf, setPdf] = useState<{ engine: PdfEngine } | { error: string } | null>(null);
  // Pages counted for a view-model; a newer one reads as counting ("…").
  const [counted, setCounted] = useState<{ doc: PrintDoc; pages: number } | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [printedAt] = useState(now);
  const { thai, tx, tr } = usePrintText();

  const context = useQuery({ queryKey: ["export-print", "context", target.id], queryFn: ({ signal }) => loadPrintContext(target.id, { signal }), staleTime: 5 * 60_000, retry: false });
  const printContext: PrintContext | null = context.data ?? null;
  const disabledInclude = useMemo(() => job.includeDisabled?.(printContext) ?? {}, [job, printContext]);

  useEffect(() => saveSettings(browserStorage, userId, target, settings), [userId, target, settings]);

  useEffect(() => {
    let live = true;
    engine().then(
      (loaded) => live && setPdf({ engine: loaded }),
      () => live && setPdf({ error: "Couldn't load the PDF tools. Check your connection and try again." }),
    );
    return () => {
      live = false;
    };
  }, [engine, attempt]);

  const requestKey = `${scope ?? ""}|${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    job.load(scope, controller.signal, "pdf").then(
      (loaded) => !controller.signal.aborted && setAnswer({ key: requestKey, state: { status: "ready", loaded } }),
      (error: unknown) => !controller.signal.aborted && setAnswer({ key: requestKey, state: { status: "error", message: readErrorMessage(error) } }),
    );
    return () => controller.abort();
  }, [job, scope, requestKey]);
  const data: DataState<D> = answer && answer.key === requestKey ? answer.state : { status: "loading" };

  const composed = useMemo<PrintDoc | null>(() => {
    if (data.status !== "ready") return null;
    try {
      return job.compose(data.loaded.data, { settings, include: effectiveInclude(settings, disabledInclude), places, context: printContext, user: userName, now: printedAt });
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `data` is derived from `answer` + `requestKey`.
  }, [answer, requestKey, job, settings, disabledInclude, places, printContext, userName, printedAt]);
  // Owner 2026-12-23: the preview and the PDF print in the shown language (the composed view-model stays English).
  const doc = useMemo(() => (composed ? localizeDoc(composed, tx, thai) : null), [composed, tx, thai]);

  const engineReady = pdf && "engine" in pdf ? pdf.engine : null;
  useEffect(() => {
    if (!doc || !engineReady || dataRowCount(doc) === 0) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      buildPdf(engineReady, doc, null).then(
        (built) => live && setCounted({ doc, pages: built.pages }),
        () => undefined,
      );
    }, COUNT_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [doc, engineReady]);

  // Focus: first settings control (V1/V2) or the primary button (V3); back to the opener on close.
  useEffect(() => {
    const opener = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
    const first = dialog.current?.querySelector<HTMLElement>(target.variant === "fixed" ? "[data-primary]" : FOCUSABLE);
    first?.focus();
    return () => opener?.focus?.();
  }, [target.variant]);

  const cancel = () => {
    abort.current?.abort();
    onClose(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
      return;
    }
    if (event.key !== "Tab" || !dialog.current) return;
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const next = trapIndex(items.indexOf(document.activeElement as HTMLElement), items.length, event.shiftKey);
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus();
    }
  };

  const pages = counted && counted.doc === doc ? counted.pages : null;
  const loadFailed = pdf && "error" in pdf ? pdf.error : data.status === "error" ? data.message : null;
  const blockedText = loadFailed ?? primaryBlock(composed, settings, target);
  const blocked = blockedText ? tr(blockedText) : null;
  const ready = Boolean(doc && engineReady) && !blocked && !building;
  const notes = [...(data.status === "ready" ? (data.loaded.notes ?? []) : []), ...(imageNote ? [imageNote] : [])].map(tr);

  const print = async () => {
    if (!doc || !engineReady || !ready) return;
    const controller = new AbortController();
    abort.current = controller;
    setBuilding(true);
    setBuildError(null);
    try {
      const logo = doc.kind === "document" ? doc.company?.logo ?? null : null;
      const images = await loadImages(imageUrls(doc), { logo, signal: controller.signal });
      const failed = failedCount(images, logo);
      if (failed) setImageNote(`${failed} photo${failed === 1 ? "" : "s"} couldn't be loaded`);
      const built = await buildPdf(engineReady, doc, images, controller.signal);
      if (controller.signal.aborted) return;
      const blob = new Blob([built.bytes as BlobPart], { type: "application/pdf" });
      const outcome = await printPdf(blob);
      onClose({ outcome, blob, fileName: job.fileName, notes: data.status === "ready" ? (data.loaded.notes ?? []) : [] });
    } catch (error) {
      if (controller.signal.aborted || (error as { name?: string } | null)?.name === "AbortError") return;
      console.error("export-print: PDF build failed");
      setBuildError("Couldn't create the PDF.");
    } finally {
      if (abort.current === controller) abort.current = null;
      setBuilding(false);
    }
  };

  const paper = tr(paperLabel(settings.paper, settings.orientation));
  const fixed = target.variant === "fixed";
  const summary = composed ? tr(footerSummary(job, composed, pages)) : "";
  const pagesWord = tr(pages === 1 ? "page" : "pages");

  const content = (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(28,37,46,0.35)] lg:p-8">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className={cx(
          // Owner 2026-12-18: one size for every Export / Print dialog — the "prints as shown" ones (Daybook report, setup
          // records) used to open narrower (900 px) than the rest.
          "flex h-full w-full flex-col overflow-hidden bg-white lg:h-[calc(var(--app-vh)-88px)] lg:w-[min(1480px,calc(var(--app-vw)-64px))] lg:rounded-xl lg:shadow-xl",
        )}
      >
        <header className="flex h-[70px] shrink-0 items-center border-b border-[#E3E6EA] px-6">
          <h2 id={titleId} className="truncate text-base font-semibold text-[#1C252E]">
            {tr(job.heading)}
          </h2>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          {!fixed && <SettingsColumn job={job} settings={settings} dispatch={dispatch} scope={scope} onScope={setScope} disabledInclude={disabledInclude} tr={tr} />}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E3E6EA] bg-[#F8F9FA] px-6 py-3 text-sm">
              <p>
                <span className="text-[#6B7480]">{tr("Preview")} · </span>
                <span className="font-medium text-[#0E5E63]">PDF · {paper}</span>
              </p>
              <p aria-live="polite" aria-busy={pages === null || undefined} className="text-[#6B7480]">
                {doc ? (
                  fixed ? (
                    <>
                      <b className="font-medium text-[#1C252E]">{dataRowCount(doc).toLocaleString("en-US")}</b> {doc.kind === "report" ? doc.noun : tr("lines")} ·{" "}
                      <b className="font-medium text-[#1C252E]">{pages ?? "…"}</b> {pagesWord}
                    </>
                  ) : (
                    <>
                      {tr("1 sample row · the PDF has")} <b className="font-medium text-[#1C252E]">{dataRowCount(doc).toLocaleString("en-US")}</b> {tr("rows on")}{" "}
                      <b className="font-medium text-[#1C252E]">{pages ?? "…"}</b> {pagesWord}
                    </>
                  )
                ) : null}
                {notes.map((note) => (
                  <span key={note} className="ml-2 text-[#B45309]">
                    {note}
                  </span>
                ))}
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-[#F6F7F8] p-6">
              {loadFailed || buildError ? (
                <div role="alert" className="flex flex-col items-center gap-3 py-16 text-sm text-[#1C252E]">
                  <p>{tr(buildError ?? loadFailed ?? "")}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setBuildError(null);
                      setPdf(null);
                      setAttempt((value) => value + 1);
                    }}
                    className="h-9 rounded-lg border border-[#E3E6EA] bg-white px-4 text-sm hover:bg-[#F6F7F8]"
                  >
                    {tr("Try again")}
                  </button>
                </div>
              ) : doc ? (
                <PreviewPage doc={doc} pages={pages ?? 1} label={`${tr(`Preview of page 1 of ${pages ?? "…"}`)}, ${paper}`} />
              ) : (
                <p aria-busy="true" className="py-16 text-center text-sm text-[#6B7480]">
                  {tr("Preparing preview…")}
                </p>
              )}
            </div>
          </div>
        </div>

        <footer className="flex min-h-[72px] shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#E3E6EA] px-6 py-3">
          <p id={summaryId} aria-live="polite" className="text-sm text-[#6B7480]">
            {blocked && !loadFailed ? blocked : summary}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={cancel} className="h-9 rounded-lg border border-[#E3E6EA] px-4 text-sm font-medium text-[#1C252E] hover:bg-[#F6F7F8]">
              {tr("Cancel")}
            </button>
            <button
              type="button"
              data-primary
              onClick={() => void print()}
              disabled={!ready}
              aria-busy={building || undefined}
              aria-describedby={blocked ? summaryId : undefined}
              style={{ backgroundColor: PRIMARY }}
              className="inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {building && <Loader2 aria-hidden className="size-4 animate-spin" />}
              {tr(building ? "Preparing PDF…" : "Print / Save as PDF")}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
  // Owner 2026-12-11: opened from the sticky Daybook panel (its own stacking context) the page's table headers showed
  // through; on document.body the dialog is above everything. Server render (tests) returns it in place.
  return typeof document === "undefined" ? content : createPortal(content, document.body);
}

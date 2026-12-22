"use client";

import { ChevronDown, ChevronUp, GripVertical, Lock, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { lineGross } from "../../lib/calculate";
import { dec, div, mul, toFixed, ZERO } from "../../lib/decimal";
import { CER_TYPES, toOptions, type Option } from "../../lib/options";
import { ATTRIBUTE_KEYS, rebuildStoneCode } from "../../lib/stone-code";
import { DiscountPair } from "../DiscountPair";
import { useCountBump } from "./photo-motion";
import { DEFAULT_PRICE_TITLE, useDocumentKind } from "../../document-kind";
import { useLineOptions, useRefreshLineOptions } from "../../options-context";
import { isFilledLine, MAX_LINE_PHOTOS, type QuotationFormValues } from "../../schema";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { LinePhotosField } from "./LinePhotosField";
import { AutocompleteInput, Button, cx, ViewModeProvider, Field, FormSelect, IconButton, NumberInput, ReadonlyBox, TextInput } from "../ui";
import { pageZoom, viewportHeight } from "@/lib/viewport";
import { useDocText } from "@/i18n/doc-text";

const PRICE_UNITS = [
  { value: "PER_CT", label: "per cts" },
  { value: "PER_PCS", label: "per pcs" },
];

/**
 * Purchase rev 3: the value a stock row's Pcs / Weight snaps back to when the field is left, or null when the typed
 * value is already within min…cap (an empty field counts as 0). Rows without a minimum never snap.
 */
export function stockQuantityBound(text: string, minText: string | undefined, capText: string | undefined): string | null {
  if (!minText) return null;
  const value = dec(text);
  if (value < dec(minText)) return minText;
  if (capText && value > dec(capText)) return capText;
  return null;
}

/**
 * Owner design 2026-11-13: while a row is edited, the editor docks at the top right of the Item card (flush with the
 * card's top and right edges, cancelling its 24 px padding), so the document header and the info form above keep their
 * full width; the table, Document Note and Summary Value beside it narrow instead. It sticks to the top of the page
 * scroller and always reaches the bottom of the window, so its Remove row / Close / Next row bar stays in view: the
 * height follows the dock's top as the page scrolls (CSS alone can't), starting from the visible-area height.
 */
export function ItemEditorDock({ children }: Readonly<{ children: ReactNode }>) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const dock = ref.current;
    if (!dock) return undefined;
    let scroller: HTMLElement | null = dock.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    let frame = 0;
    const card = dock.parentElement;
    const fit = () => {
      frame = 0;
      // From where the dock shows (its top, or the scroller's top once it sticks) down to the window's bottom, but never
      // past the Item card: a taller dock would push the sticky box up under the breadcrumb row at the end of the page.
      // In the page's CSS pixels (0.8 zoom at 1024–1279 px, lib/viewport).
      const zoom = pageZoom();
      const top = Math.max(dock.getBoundingClientRect().top, scroller?.getBoundingClientRect().top ?? 0) / zoom;
      const bottom = Math.min(viewportHeight(zoom), (card?.getBoundingClientRect().bottom ?? window.innerHeight) / zoom);
      const next = Math.max(DOCK_MIN_HEIGHT, Math.round(bottom - top));
      setHeight((current) => (current === next ? current : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    const target: HTMLElement | Window = scroller ?? window;
    target.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      target.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const width = useEditorWidth();

  return (
    <div
      ref={ref}
      data-item-editor-dock
      style={{ ...(height === null ? {} : { height }), ["--item-editor-width" as string]: `${width.value}px` }}
      // Owner design 2026-12-11: 24 px of the white card between the docked rail icons and the editor's border (the 16 px
      // flex gap + ml-2); a margin, so the resize grip stays on the editor's border. No grey strip.
      className="sticky top-0 z-[3] -mt-4 -mb-6 -mr-6 ml-2 h-[calc(var(--app-vh)-84px)] shrink-0 self-start"
    >
      <EditorResizeHandle width={width} />
      {children}
    </div>
  );
}

/** The dock never gets shorter than its header, one field group and the action bar. */
const DOCK_MIN_HEIGHT = 320;

/**
 * Owner 2026-11-16: the row editor can be dragged narrower (never wider than its designed 460 px) to give the table
 * more room; the width is remembered in this browser. 340 px still fits the two field columns.
 */
export const EDITOR_WIDTH_DEFAULT = 460;
export const EDITOR_WIDTH_MIN = 340;
export const EDITOR_WIDTH_MAX = EDITOR_WIDTH_DEFAULT;
const EDITOR_WIDTH_KEY = "gms.itemEditor.width";
const EDITOR_WIDTH_STEP = 20;

/** Between the minimum and the designed width (the maximum). */
export function clampEditorWidth(width: number): number {
  if (!Number.isFinite(width)) return EDITOR_WIDTH_DEFAULT;
  return Math.round(Math.min(EDITOR_WIDTH_MAX, Math.max(EDITOR_WIDTH_MIN, width)));
}

type EditorWidth = { value: number; set: (width: number) => void; save: () => void };

function useEditorWidth(): EditorWidth {
  const [value, setValue] = useState(EDITOR_WIDTH_DEFAULT);
  const latest = useRef(value);
  useLayoutEffect(() => {
    // The server render and the first client render use the default; the remembered width follows at once.
    let stored = Number.NaN;
    try {
      stored = Number(window.localStorage.getItem(EDITOR_WIDTH_KEY));
    } catch {
      // Private mode or blocked storage: the default width.
    }
    if (stored) {
      latest.current = clampEditorWidth(stored);
      setValue(latest.current);
    }
  }, []);
  const set = (width: number) => {
    latest.current = clampEditorWidth(width);
    setValue(latest.current);
  };
  const save = () => {
    try {
      window.localStorage.setItem(EDITOR_WIDTH_KEY, String(latest.current));
    } catch {
      // Not remembered; the width still applies until the page reloads.
    }
  };
  return { value, set, save };
}

/**
 * The left edge of the editor: a grip in the middle of a thin line. Drag it (mouse, pen or touch) right to narrow the
 * editor and back left up to its designed width; double-click restores that width. The cursor shows the way it can
 * still go. Keyboard: → narrower, ← wider, End narrowest, Home widest (a focusable separator, WAI-ARIA window splitter).
 */
function EditorResizeHandle({ width }: Readonly<{ width: EditorWidth }>) {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const tx = useDocText();

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width.value };
    setDragging(true);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // The editor sits on the right: dragging its left edge to the left makes it wider.
    width.set(drag.current.startWidth + (drag.current.startX - event.clientX));
  };
  const end = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    width.save();
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const next =
      event.key === "ArrowRight" ? width.value - EDITOR_WIDTH_STEP
      : event.key === "ArrowLeft" ? width.value + EDITOR_WIDTH_STEP
      : event.key === "End" ? EDITOR_WIDTH_MIN
      : event.key === "Home" ? EDITOR_WIDTH_MAX
      : null;
    if (next === null) return;
    event.preventDefault();
    width.set(next);
    width.save();
  };

  // At the designed width it can only narrow (→), at the narrowest only widen back (←).
  const cursor = width.value >= EDITOR_WIDTH_MAX ? "cursor-e-resize" : width.value <= EDITOR_WIDTH_MIN ? "cursor-w-resize" : "cursor-ew-resize";

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={tx("Resize the item editor")}
      aria-valuemin={EDITOR_WIDTH_MIN}
      aria-valuemax={EDITOR_WIDTH_MAX}
      aria-valuenow={width.value}
      tabIndex={0}
      title={tx("Drag right to narrow · double-click to reset")}
      data-editor-resize
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => {
        width.set(EDITOR_WIDTH_DEFAULT);
        width.save();
      }}
      onKeyDown={onKeyDown}
      data-dragging={dragging || undefined}
      className={`group/resize absolute inset-y-0 left-0 z-20 flex w-4 -translate-x-1/2 touch-none items-center justify-center outline-none ${dragging ? "cursor-ew-resize" : cursor}`}
    >
      {/* The line: the editor's own 1 px border, drawn 2 px in the primary colour while hovered, focused or dragged. */}
      <span
        aria-hidden
        className={`absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors duration-150 ${
          dragging ? "bg-gms-primary" : "bg-transparent group-hover/resize:bg-gms-primary/70 group-focus-visible/resize:bg-gms-primary"
        }`}
      />
      {/* The grip: a small pill with dots centred on the border line (half each side, owner 2026-11-16), visible without hovering. */}
      <span
        aria-hidden
        data-editor-grip
        className={`relative flex h-10 w-3.5 items-center justify-center rounded-full border bg-gms-surface shadow-sm transition-colors duration-150 ${
          dragging
            ? "border-gms-primary text-gms-primary"
            : "border-[#E3E6EA] text-[#919EAB] group-hover/resize:border-gms-primary group-hover/resize:text-gms-primary group-focus-visible/resize:border-gms-primary group-focus-visible/resize:text-gms-primary"
        }`}
      >
        <GripVertical className="size-3" strokeWidth={2} />
      </span>
    </div>
  );
}

/**
 * The row editor's frame (owner design 2026-11-13): "Row n of m" with previous / next / close, the row title, the
 * scrolling field area and the Remove row / Close / Next row bar. Shared by the Quotation-family editor and Load to Stock.
 */
export function ItemEditorShell({
  index,
  total,
  readOnly,
  title,
  nextRowDisabled = readOnly && index >= total - 1,
  onPrev,
  onNext,
  onNextRow,
  onRemove,
  onClose,
  children,
}: {
  index: number;
  total: number;
  readOnly: boolean;
  title: ReactNode;
  nextRowDisabled?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onNextRow: () => void;
  onRemove: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  // FE-I18N-004: the row panel's frame and buttons, shared by every document page.
  const tx = useDocText();
  return (
    <aside className="flex h-full w-[var(--item-editor-width,460px)] shrink-0 flex-col overflow-hidden rounded-r-gms-md border-l border-[#E3E6EA] bg-white shadow-[-8px_0_16px_-8px_rgb(16_40_40/0.18)]">
      <header className="border-b border-[#E3E6EA] px-5 pt-4 pb-5">
        <div className="flex items-center justify-between">
          <span className="text-xs text-[#6B7480]">
            {tx(`Row ${index + 1} of ${total}`)}
          </span>
          <div className="flex items-center gap-1">
            <IconButton label={tx("Previous row")} onClick={onPrev} disabled={index === 0}>
              <ChevronUp className="size-4" />
            </IconButton>
            <IconButton label={tx("Next row")} onClick={onNext} disabled={index >= total - 1}>
              <ChevronDown className="size-4" />
            </IconButton>
            <IconButton label={tx("Close")} onClick={onClose} className="rounded-full bg-[#F6F7F8]">
              <X className="size-4" />
            </IconButton>
          </div>
        </div>
        <h2 className="mt-2 flex items-center gap-2 text-lg font-medium text-[#1C252E]">{title}</h2>
      </header>

      {/* View mode (owner design 2026-11-30): fields read as label / value text (globals.css .gms-view-panel). */}
      <fieldset disabled={readOnly} className={cx("min-h-0 flex-1 overflow-y-auto px-5 pt-6 pb-5", readOnly && "gms-view-panel")}>
        <ViewModeProvider value={readOnly}>{children}</ViewModeProvider>
      </fieldset>

      {/* Owner 2026-11-30: labels never break; a narrow panel wraps the buttons to a second line instead. */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E6EA] px-5 py-4 [&_button]:whitespace-nowrap [&_button]:px-4">
        {!readOnly && (
          <Button variant="danger-outline" onClick={onRemove}>
            {tx("Remove row")}
          </Button>
        )}
        <div className="ml-auto flex gap-2">
          <Button onClick={onClose}>{tx("Close")}</Button>
          <Button variant="primary" onClick={onNextRow} disabled={nextRowDisabled}>
            {tx("Next row")}
          </Button>
        </div>
      </footer>
    </aside>
  );
}

export function ItemEditorPanel({
  index,
  total,
  readOnly,
  onPrev,
  onNext,
  onNextRow,
  onRemove,
  onClose,
}: {
  index: number;
  total: number;
  readOnly: boolean;
  onPrev: () => void;
  onNext: () => void;
  onNextRow: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { register, setValue, control, formState } = useFormContext<QuotationFormValues>();
  const line = useWatch({ control, name: `lines.${index}` });
  const currency = useWatch({ control, name: "currency" });
  const lineErrors = formState.errors.lines?.[index];
  const kind = useDocumentKind();
  const lineStone = useLineOptions()?.stone;
  const stone = kind.stone ?? lineStone;
  const refreshOptions = useRefreshLineOptions();
  // decimal-setup FE-DEC-105: typing is capped at min(places, storage scale); display places come from the setting.
  const nf = useNumberFormat();
  const tx = useDocText();
  if (!line) return null;

  const fromStock = line.source === "STOCK";
  const locked = readOnly || fromStock;
  // memo-out rev 2: a From Stock row takes part or all of its item, up to the pending it was picked with.
  const stockQuantity = fromStock && Boolean(kind.stockQuantity);
  const stockPending = line as typeof line & { ownStockId?: string; lotKey?: string; stockPendingPcs?: string; stockPendingWeightCt?: string; stockMinPcs?: string; stockMinWeightCt?: string };
  // Purchase rev 3 (Q-PU-29): a row whose minimum equals its cap is bought whole, so its quantity is fixed; Price stays editable.
  const fixedQuantity = stockQuantity && Boolean(stockPending.stockMinPcs)
    && stockPending.stockMinPcs === stockPending.stockPendingPcs && stockPending.stockMinWeightCt === stockPending.stockPendingWeightCt;
  const quantityReadOnly = readOnly || (fromStock && !stockQuantity) || fixedQuantity;
  const fillWeight = (pcsText: string) => {
    const pendingPcs = dec(stockPending.stockPendingPcs);
    if (!stockQuantity || pendingPcs <= ZERO || pcsText === "") return;
    // All of it → exactly the pending weight; part of it → the typed weight decimals (Decimal Setup), never above the pending weight.
    const full = dec(stockPending.stockPendingWeightCt);
    const pcs = dec(pcsText);
    const weight = div(mul(full, pcs), pendingPcs);
    set("weightCt", pcs === pendingPcs ? toFixed(full, 3) : toFixed(weight > full ? full : weight, nf.weightInputDecimals));
  };
  // Purchase rev 3 (owner 2026-11-06): a row with a minimum (the Sold part) snaps back into min…cap when the field is
  // left, so Pcs and Weight never stay below what is already sold; typing in between keeps the red row error.
  const clampQuantity = (key: "pcs" | "weightCt", text: string) => {
    const minText = key === "pcs" ? stockPending.stockMinPcs : stockPending.stockMinWeightCt;
    const capText = key === "pcs" ? stockPending.stockPendingPcs : stockPending.stockPendingWeightCt;
    if (!stockQuantity || !minText || quantityReadOnly) return;
    const bound = stockQuantityBound(text, minText, capText);
    if (bound === null) return;
    setValue(`lines.${index}.${key}` as never, (key === "pcs" ? toFixed(dec(bound), 0) : toFixed(dec(bound), 3)) as never, { shouldDirty: true, shouldValidate: true });
    if (key === "pcs") fillWeight(bound);
  };
  const name = <K extends keyof typeof line>(key: K) => `lines.${index}.${key}` as const;

  const set = (key: keyof typeof line, value: unknown) => setValue(`lines.${index}.${key}` as never, value as never, { shouldDirty: true });
  const masterByCode = (code: string) => stone?.codes.find((x) => x.code.toUpperCase() === code.trim().toUpperCase());

  // Choosing a master Stone Code fills the stone attributes (text snapshot, SA-QT-07).
  const applyMasterCode = (code: NonNullable<typeof stone>["codes"][number]) => {
    set("stoneCodeId", code.id);
    set("stoneCode", code.code);
    set("stonePartOrder", code.partOrder);
    for (const key of ATTRIBUTE_KEYS) set(key, code[key]);
  };

  // Owner 2026-10-27 / 2026-11-02: the Stone Code is an autocomplete: type it or pick a master code. A master
  // code that matches is linked, anything else stays a document-only code (the stone master is never changed).
  const onStoneCodeTyped = (text: string) => {
    const match = masterByCode(text);
    if (match) return applyMasterCode(match);
    set("stoneCode", text);
    set("stoneCodeId", "");
  };

  // Owner 2026-10-27: changing a part rebuilds the Stone Code from the parts' codes, in the chosen master
  // code's part order (default order otherwise); it links to a master code only when one matches.
  const onPartChange = (key: (typeof ATTRIBUTE_KEYS)[number], value: string) => {
    if (!kind.stoneCode) return;
    const lists = { stone: stone?.stones, shape: stone?.shapes, size: stone?.sizes, color: stone?.colors, clarity: stone?.clarities, cutting: stone?.cuttings, quality: stone?.qualities };
    const names = { ...pick(line, ATTRIBUTE_KEYS), [key]: value };
    const { code: built, complete } = rebuildStoneCode(names, lists, line.stonePartOrder);
    if (!built) return;
    // Link to a master code only when every chosen part was found (a skipped part could match another code).
    const match = complete ? masterByCode(built) : undefined;
    set("stoneCode", built);
    set("stoneCodeId", match?.id ?? "");
  };

  /** Active choices, plus the saved value so an old/inactive one still shows. */
  const withCurrent = (options: Option[], current: string) =>
    current && !options.some((option) => option.value === current) ? [{ value: current, label: current }, ...options] : options;

  const select = (key: (typeof ATTRIBUTE_KEYS)[number], items: readonly { name: string }[] | undefined) => (
    <FormSelect<QuotationFormValues>
      compact
      disabled={locked}
      name={name(key)}
      options={withCurrent(toOptions((items ?? []).map((item) => item.name)), String(line[key] ?? ""))}
      onValueChange={(value) => onPartChange(key, value)}
      onOpen={refreshOptions}
    />
  );

  return (
    <ItemEditorShell
      index={index}
      total={total}
      readOnly={readOnly}
      title={
        <>
          {!isFilledLine(line) ? tx("New item") : kind.stockId === "lot" ? line.stoneCode || line.lot || tx("Item") : kind.stoneCode ? line.stoneCode || line.stockId || tx("Item") : line.stockId ? `Stock ID ${line.stockId}` : tx("Item")}
          {fromStock && (
            <span className="inline-flex items-center gap-1 rounded bg-[#EEF0F2] px-2 py-0.5 text-xs font-normal text-[#6B7480]">
              <Lock className="size-3" /> {tx(kind.sourceTag?.(line) ?? "From stock")}
            </span>
          )}
        </>
      }
      onPrev={onPrev}
      onNext={onNext}
      onNextRow={onNextRow}
      onRemove={onRemove}
      onClose={onClose}
    >
      {/*
        Owner 2026-11-16 bug: PCS / Weight / Sale Price / Note are register()ed (uncontrolled). Moving to another row
        reused the same <input>s under the other row's names, and react-hook-form doesn't rewrite a DOM input it had
        already registered, so they kept the previous row's numbers (the form values, and so Save, were right).
        Keyed by the row, every input is created fresh with its row's value; the scroll box above keeps its position.
      */}
      <div key={line?.key ?? index} data-editor-row={index} className="space-y-1">
      <EditorSection title={tx("Info")}>
        {/* Quotation: Stock ID / Location come from From Stock only. Memo Receive (rev 3, owner 2026-10-29): the
            server assigns the Stock ID (YY####) on save, and there is no Location field. */}
        {kind.stockId === "auto" ? (
          <div>
            <Field label="Stock ID">
              <ReadonlyBox compact value={line.stockId} placeholder="Auto" />
            </Field>
            {!line.stockId && <p className="mt-1 pl-3 text-xs text-[#6B7480]">{tx("Assigned when you save")}</p>}
          </div>
        ) : kind.stockId === "lot" ? null : kind.stockId === "from-stock" ? (
          <Field label="Stock ID">
            <ReadonlyBox compact value={line.stockId} placeholder={kind.stockIdEmpty ?? "From stock only"} />
          </Field>
        ) : null}
        <Field label="Lot">
          <TextInput compact readOnly={locked} placeholder="e.g. L-2609-001" maxLength={30} {...register(name("lot"))} />
        </Field>
        {kind.location && (
          <Field label={tx("Location")}>
            {kind.locations === "text" ? (
              <TextInput compact readOnly={locked} placeholder="e.g. Safe A" maxLength={40} {...register(name("locationId"))} />
            ) : kind.locations ? (
              <FormSelect<QuotationFormValues> compact disabled={locked} name={name("locationId")} options={withCurrent(kind.locations, line.locationId)} />
            ) : (
              <ReadonlyBox compact value={line.locationId} placeholder="From stock only" />
            )}
          </Field>
        )}
      </EditorSection>

      <EditorSection title={tx("Stone")}>
        {kind.stoneCode && <Field label={tx("Stone Code")} className="col-span-2">
          <AutocompleteInput
            compact
            readOnly={locked}
            maxLength={60}
            placeholder="Choose or type a stone code"
            value={line.stoneCode}
            options={toOptions((stone?.codes ?? []).map((code) => code.code))}
            onChange={(text) => onStoneCodeTyped(text.toUpperCase())}
            onOpen={refreshOptions}
          />
        </Field>}
        <Field label={tx("Stone")}>{select("stone", stone?.stones)}</Field>
        <Field label={tx("Shape")}>{select("shape", stone?.shapes)}</Field>
        <Field label={tx("Size")}>{select("size", stone?.sizes)}</Field>
      </EditorSection>

      <EditorSection title={tx("Stone Quality")}>
        <Field label={tx("Color")}>{select("color", stone?.colors)}</Field>
        <Field label={tx("Clarity")}>{select("clarity", stone?.clarities)}</Field>
        <Field label={tx("Cutting")}>{select("cutting", stone?.cuttings)}</Field>
        <Field label={tx("Quality")}>{select("quality", stone?.qualities)}</Field>
      </EditorSection>

      <EditorSection title={tx("Certificate")}>
        <Field label={tx("Cer Type")}>
          <FormSelect<QuotationFormValues> compact disabled={locked} name={name("cerType")} options={withCurrent(CER_TYPES, line.cerType)} />
        </Field>
        <Field label={tx("Cer No.")}>
          <TextInput compact readOnly={locked} maxLength={60} {...register(name("cerNo"))} />
        </Field>
      </EditorSection>

      {/* ราคาแก้ได้แม้มาจาก stock; จำนวน/น้ำหนักล็อกตาม stock */}
      <EditorSection title={tx("Quantity & Price")}>
        <Field label="PCS" error={stockQuantity ? lineErrors?.pcs?.message : undefined}>
          <NumberInput
            compact
            decimals={0}
            placeholder="0"
            readOnly={quantityReadOnly}
            {...register(name("pcs"), {
              onChange: (event: { target: { value: string } }) => fillWeight(event.target.value),
              onBlur: (event: { target: { value: string } }) => clampQuantity("pcs", event.target.value),
            })}
          />
        </Field>
        <Field label={tx("Weight (cts)")} error={stockQuantity ? lineErrors?.weightCt?.message : undefined}>
          <NumberInput compact decimals={nf.weightInputDecimals} placeholder="0.00" readOnly={quantityReadOnly} {...register(name("weightCt"), { onBlur: (event: { target: { value: string } }) => clampQuantity("weightCt", event.target.value) })} />
        </Field>
        {stockQuantity && (
          <p className="col-span-full -mt-2 text-xs text-[#6B7480]">
            {kind.stockNote?.(line) ?? (stockPending.lotKey && kind.stockId === "lot" ? `Max ${stockPending.stockPendingPcs || "0"} pcs / ${nf.weight(stockPending.stockPendingWeightCt || "0")} ct${line.lot ? ` in lot ${line.lot}` : " in this lot"}` : `${stockPending.ownStockId ? "Available" : "Pending"} ${stockPending.stockPendingPcs || "0"} pcs / ${nf.weight(stockPending.stockPendingWeightCt || "0")} ct`)}
          </p>
        )}
        <Field label={tx("Price Unit")}>
          <FormSelect<QuotationFormValues> compact disabled={readOnly || stockQuantity} name={name("priceUnit")} options={PRICE_UNITS.map((unit) => ({ ...unit, label: tx(unit.label) }))} />
        </Field>
        <Field label={tx(kind.priceTitle ?? DEFAULT_PRICE_TITLE)} error={stockQuantity ? lineErrors?.unitPrice?.message : undefined}>
          <NumberInput compact decimals={nf.priceInputDecimals} placeholder="0.00" suffix={currency || undefined} {...register(name("unitPrice"))} />
        </Field>
        {/* Owner 2026-10-27: typing either one fills the other; the Amount shows in the table, not here. */}
        <DiscountPair
          compact
          type={line.discountType}
          value={line.discountValue}
          base={lineGross(line)}
          currency={currency}
          disabled={readOnly || (fromStock && Boolean(kind.lockStockDiscount))}
          percentError={lineErrors?.discountValue?.message}
          onChange={(type, value) => {
            set("discountType", type);
            set("discountValue", value);
          }}
        />
      </EditorSection>

      <EditorSection title={<PhotoCountTitle count={line.photos.length} row={index} />}>
        <div className="col-span-2">
          <LinePhotosField index={index} readOnly={readOnly} />
        </div>
      </EditorSection>

      <EditorSection title={tx(kind.itemNote.section)}>
        <Field label={tx("Note")} className="col-span-2">
          <TextInput compact maxLength={kind.itemNote.max} placeholder={kind.itemNote.placeholder} {...register(name("itemNote"))} />
        </Field>
      </EditorSection>
      </div>
    </ItemEditorShell>
  );
}

function pick<T, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Pick<T, K>;
}

/** One titled group of the row editor: a two-column field grid under a divider. */
export function EditorSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  // Owner design 2026-12-12: 13.33 between sections at 1280 (× 2/3) = 20 here.
  return (
    <div className="border-b border-[#EEF0F2] py-2.5 first:pt-0 last:border-b-0">
      <h3 className="mb-4 text-sm font-medium text-[#1C252E]">{title}</h3>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5">{children}</div>
    </div>
  );
}

/** "Photos n / 5"; the number bumps when a photo is added or removed (PhotoGrid sample, owner 2026-11-10). */
function PhotoCountTitle({ count, row }: { count: number; row: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useCountBump(ref, count, row);
  const tx = useDocText();
  return (
    <>
      {tx("Photos")}{" "}
      <span ref={ref} className="inline-block tabular-nums">
        {count} / {MAX_LINE_PHOTOS}
      </span>
    </>
  );
}

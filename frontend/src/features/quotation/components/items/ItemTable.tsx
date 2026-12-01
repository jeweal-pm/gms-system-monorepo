"use client";

import { ChevronsUpDown, CircleMinus, Ellipsis, MessageSquare, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { lineAmount, lineDiscount, type QuotationTotals } from "../../lib/calculate";
import { dec, ZERO } from "../../lib/decimal";
import { formatMoney, formatMoneyText, formatWeight } from "../../lib/format";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { visibleRowsHeight } from "../../lib/table-scroll";
import { DEFAULT_PRICE_TITLE, useDocumentKind } from "../../document-kind";
import { isFilledLine, type QuotationLine } from "../../schema";
import { Badge, Button, cx } from "../ui";
import { headCase, rowState, TABLE_HEAD, TABLE_ROW, useStickyEnd } from "@/features/trade-document/table-row";

type Column = { title: string; sub?: string; align?: "right"; className?: string };

/** `stockId`: true = Stock ID column text, false = none (Purchase Order), "lot" = the Lot replaces the Stock ID (lot-based-stock round 1). */
export const itemColumns = (stoneCode: boolean, location = true, stockId: boolean | "lot" = true, priceTitle = DEFAULT_PRICE_TITLE): Column[] => [
  stockId === "lot" ? { title: "Lot", sub: "Stone Code", className: "w-[200px]" } : stoneCode ? { title: "Stone Code", sub: stockId ? "Stock ID · Lot" : "Lot", className: "w-[200px]" } : { title: "Stock ID", sub: "Lot", className: "w-[200px]" },
  ...(location ? [{ title: "Location", className: "w-[96px]" }] : []),
  { title: "Stone", sub: "Shape · Size", className: "w-[150px]" },
  { title: "Color · Clarity", sub: "Cutting · Quality", className: "w-[150px]" },
  { title: "Cer Type", sub: "Cer No.", className: "w-[140px]" },
  { title: "Pcs", align: "right", className: "w-[64px]" },
  { title: "Weight (ct)", align: "right", className: "w-[100px]" },
  { title: priceTitle, sub: "Unit", align: "right", className: "w-[130px]" },
  { title: "Amount", align: "right", className: "gms-end2 w-[120px] bg-[#E9EDED]" },
];

export type RowAction = "edit" | "duplicate" | "clear" | "remove";

export function ItemTable({
  lines,
  currency,
  totals,
  selectedIndex,
  checkedKeys,
  readOnly,
  onSelectRow,
  onToggleCheck,
  onToggleAll,
  onRowAction,
  onAddRow,
  emptyRowText,
  rowErrors,
}: {
  lines: QuotationLine[];
  currency: string;
  totals: QuotationTotals;
  selectedIndex: number | null;
  checkedKeys: Set<string>;
  readOnly: boolean;
  onSelectRow: (index: number) => void;
  onToggleCheck: (key: string) => void;
  onToggleAll: (checked: boolean) => void;
  onRowAction: (index: number, action: RowAction) => void;
  onAddRow: () => void;
  /** Placeholder of an empty row (memo out return fills rows From Memo Out). */
  emptyRowText?: string;
  /** The first problem of each row after a failed Save, shown under it (INV-20261102-003). */
  rowErrors?: readonly (string | undefined)[];
}) {
  const kind = useDocumentKind();
  const nf = useNumberFormat();
  const COLUMNS = itemColumns(kind.stoneCode, kind.location, kind.stockId === "lot" ? "lot" : kind.stockId !== "none", kind.priceTitle);
  const allChecked = lines.length > 0 && lines.every((l) => checkedKeys.has(l.key));
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  useStickyEnd(tableRef);

  // Fixed at 5 rows, the rest scroll (owner 2026-10-23). Re-measured whenever a row changes size.
  useEffect(() => {
    const box = scrollRef.current;
    const table = box?.querySelector("table");
    if (!box || !table) return;
    const fit = () => fitVisibleRows(box);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(table);
    return () => observer.disconnect();
  }, []);

  // Show a row added with "Add row", which lands below the visible five.
  const scrollToNewRow = useRef(false);
  useLayoutEffect(() => {
    if (!scrollToNewRow.current) return;
    scrollToNewRow.current = false;
    const box = scrollRef.current;
    if (!box) return;
    fitVisibleRows(box); // before the ResizeObserver runs, so the sixth row can already scroll
    box.scrollTo({ top: box.scrollHeight });
  }, [lines.length]);

  const addRow = () => {
    scrollToNewRow.current = true;
    onAddRow();
  };

  return (
    <div className="min-w-0 flex-1">
      <div ref={scrollRef} className="overflow-auto rounded-lg">
        <table ref={tableRef} className="w-full min-w-[1180px] border-collapse text-sm text-[#1C252E]">
          <thead className={cx("sticky top-0 z-10 text-left", TABLE_HEAD)}>
            <tr>
              {/* Owner design 2026-11-30 (View Only): no checkbox / remove columns while viewing. */}
              {!readOnly && (
                <>
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all rows"
                      className="size-5 accent-[#0E5E63]"
                      checked={allChecked}
                      onChange={(e) => onToggleAll(e.target.checked)}
                    />
                  </th>
                  <th className="w-9" />
                </>
              )}
              <th className="w-8 px-2 text-center font-normal text-[#6B7480]">#</th>
              {COLUMNS.map((c) => (
                <th key={c.title} className={cx("whitespace-nowrap px-3 py-3 font-medium", c.className, c.align === "right" && "text-right")}>
                  <span className={cx("inline-flex items-center gap-1.5", c.align === "right" && "flex-row-reverse")}>
                    <span className="leading-tight">
                      <span className="block">{headCase(c.title)}</span>
                      {c.sub && <span className="block text-[11px] font-normal text-[#6B7480]">{headCase(c.sub)}</span>}
                    </span>
                    {/* TODO: sorting */}
                    <ChevronsUpDown className="size-3 text-[#95A0A9]" />
                  </span>
                </th>
              ))}
              <th className="gms-end w-14 bg-[#E9EDED] px-3 font-medium">More</th>
            </tr>
          </thead>
            {lines.map((line, index) => {
              const filled = isFilledLine(line);
              const selected = index === selectedIndex;
              const rowError = rowErrors?.[index];
              const checked = checkedKeys.has(line.key);
              return (
                <tbody key={line.key}>
                <tr
                  onClick={() => onSelectRow(index)}
                  aria-invalid={rowError ? true : undefined}
                  className={cx("cursor-pointer", TABLE_ROW)}
                  {...rowState({ active: selected, checked, error: Boolean(rowError) })}
                >
                  {!readOnly && (
                    <>
                      <td className="px-3 py-4" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select row ${index + 1}`}
                          className="size-5 accent-[#0E5E63]"
                          checked={checked}
                          onChange={() => onToggleCheck(line.key)}
                        />
                      </td>
                      <td className="py-4">
                        <button
                          type="button"
                          aria-label={`Remove row ${index + 1}`}
                          className="text-[#E5484D]"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRowAction(index, "remove");
                          }}
                        >
                          <CircleMinus className="size-5" />
                        </button>
                      </td>
                    </>
                  )}
                  <td className="px-2 py-4 text-center text-[#6B7480]">{index + 1}</td>

                  {filled ? (
                    <FilledCells line={line} currency={currency} stoneCode={kind.stoneCode} location={kind.location} lotView={kind.stockId === "lot"} />
                  ) : (
                    <>
                      <td colSpan={COLUMNS.length - 1} className="px-3 py-4 text-[#A9B1B9]">
                        {emptyRowText ?? kind.emptyRowText}
                      </td>
                      <td className="gms-end2" />
                    </>
                  )}

                  <td className="gms-end px-3 py-3" onClick={(e) => e.stopPropagation()}>
                    <RowMenu disabled={readOnly} filled={filled} canDuplicate={!(kind.stockQuantity && line.source === "STOCK")} onAction={(a) => onRowAction(index, a)} />
                  </td>
                </tr>
                {rowError && (
                  <tr onClick={() => onSelectRow(index)} className="cursor-pointer border-b border-[#EEF0F2] bg-white">
                    <td colSpan={COLUMNS.length + (readOnly ? 2 : 4)} className="px-3 pb-2 shadow-[inset_3px_0_0_#D9535C] text-xs text-[#E5484D]" role="alert">
                      {`Row ${index + 1}: ${rowError}`}
                    </td>
                  </tr>
                )}
                </tbody>
              );
            })}
          <tfoot className="sticky bottom-0 z-10">
            {/* QA 2026-11-30 (TC-31, Figma): 40 px, #F9F9F9, 14 / 600; Weight and Amount totals only, no unit. */}
            <tr className="h-10 bg-[#F9F9F9] font-semibold">
              <td colSpan={readOnly ? 1 : 3} />
              <td className="px-3">Totals</td>
              <td colSpan={kind.location ? 4 : 3} />
              <td />
              <td className="px-3 text-right">{formatWeight(totals.totalWeight, nf.weightPlaces)}</td>
              <td />
              <td className="gms-end2 bg-[#F9F9F9] px-3 text-right">{formatMoney(totals.subtotal, nf.pricePlaces)}</td>
              <td className="gms-end bg-[#F9F9F9]" />
            </tr>
          </tfoot>
        </table>
      </div>
      {!readOnly && !kind.pickOnly && (
        // QA 2026-11-30 (TC-33, Figma): 32 px, #F3F3F3 with a #EDEDED border, 12 / 400.
        <Button size="sm" className="mt-3 gap-1 bg-[#F3F3F3] px-2.5 text-xs font-normal" onClick={addRow}>
          <Plus className="size-3.5" /> Add row
        </Button>
      )}
    </div>
  );
}

function fitVisibleRows(box: HTMLDivElement) {
  const table = box.querySelector("table");
  if (!table) return;
  const height = visibleRowsHeight(
    table.tHead?.offsetHeight ?? 0,
    Array.from(table.tBodies).flatMap((body) => Array.from(body.rows, (row) => row.offsetHeight)),
    table.tFoot?.offsetHeight ?? 0,
    box.offsetHeight - box.clientHeight,
  );
  box.style.maxHeight = height === null ? "" : `${height}px`;
}

function FilledCells({ line, currency, stoneCode, location, lotView }: { line: QuotationLine; currency: string; stoneCode: boolean; location: boolean; lotView: boolean }) {
  const nf = useNumberFormat();
  return (
    <>
      <td className="px-3 py-4">
        {lotView ? (
          // lot-based-stock (UI notes § Lot cell): the Lot chip, then the Stone Code; "—" without a lot. No Stock ID.
          <div className="flex flex-wrap items-center gap-x-2">
            {line.lot ? <Badge variant="lot">{line.lot}</Badge> : <span className="text-[#A9B1B9]">—</span>}
            <span className="mt-1 basis-full text-xs text-[#6B7480]">{line.stoneCode || "—"}</span>
            {/* Display tag under the lot (Purchase: "Sold", "In stock", "from PO No."); empty on every other lot document. */}
            {line.stockId && <span className="basis-full text-xs text-[#6B7480]">{line.stockId}</span>}
          </div>
        ) : stoneCode ? (
          <>
            <div className="font-medium">{line.stoneCode || "—"}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B7480]">
              {line.stockId && <span>{line.stockId}</span>}
              {line.lot && <Badge variant="lot">{line.lot}</Badge>}
            </div>
          </>
        ) : (
          // Memo Receive (owner 2026-10-28): the running Stock ID leads; it is assigned on save.
          <>
            <div className={cx("font-medium", !line.stockId && "text-[#A9B1B9]")}>{line.stockId || "Auto"}</div>
            {line.lot && (
              <div className="mt-1">
                <Badge variant="lot">{line.lot}</Badge>
              </div>
            )}
          </>
        )}
        {line.itemNote && (
          // Cells stay on one line (owner 2026-11-30); a long note is cut at 320 px, the full text on hover.
          <div title={line.itemNote} className="mt-1 flex max-w-[320px] items-center gap-1.5 text-xs text-[#6B7480]">
            <MessageSquare className="size-3 shrink-0" /> <span className="truncate">{line.itemNote}</span>
          </div>
        )}
      </td>
      {location && <td className="px-3 py-4">{line.locationId}</td>}
      <td className="px-3 py-4">
        <div className="font-medium">{line.stone}</div>
        <div className="mt-1 text-xs text-[#6B7480]">{[line.shape, line.size].filter(Boolean).join(" · ")}</div>
      </td>
      <td className="px-3 py-4">
        <div>{[line.color, line.clarity].filter(Boolean).join(" · ")}</div>
        <div className="mt-1 text-xs text-[#6B7480]">{[line.cutting, line.quality].filter(Boolean).join(" · ")}</div>
      </td>
      <td className="px-3 py-4">
        {line.cerType && <Badge>{line.cerType}</Badge>}
        <div className="mt-1 text-xs text-[#6B7480]">{line.cerNo}</div>
      </td>
      <td className="px-3 py-4 text-right">{line.pcs || "0"}</td>
      <td className="px-3 py-4 text-right">{formatWeight(dec(line.weightCt), nf.weightPlaces)} cts</td>
      <td className="px-3 py-4 text-right">
        <div>
          {formatMoneyText(line.unitPrice, nf.pricePlaces)} {currency}
        </div>
        <div className="mt-1 text-xs text-[#6B7480]">{line.priceUnit === "PER_CT" ? "per cts" : "per pcs"}</div>
      </td>
      {/* Owner 2026-10-27: amounts carry the currency code; a line discount shows under the amount.
          Owner 2026-11-13: the line amount is medium (500). */}
      <td className="gms-end2 px-3 py-4 text-right">
        <div data-line-amount className="font-medium">
          {formatMoney(lineAmount(line), nf.pricePlaces)} {currency}
        </div>
        {lineDiscount(line) > ZERO && <div className="mt-1 text-xs text-[#E5484D]">Disc −{formatMoney(lineDiscount(line), nf.pricePlaces)}</div>}
      </td>
    </>
  );
}

function RowMenu({ disabled, filled, canDuplicate, onAction }: { disabled: boolean; filled: boolean; canDuplicate: boolean; onAction: (a: RowAction) => void }) {
  const [open, setOpen] = useState(false);
  const items: { action: RowAction; label: string; danger?: boolean; hidden?: boolean }[] = [
    { action: "edit", label: "Edit" },
    { action: "duplicate", label: "Duplicate", hidden: !filled || !canDuplicate },
    { action: "clear", label: "Clear row", hidden: !filled },
    { action: "remove", label: "Remove row", danger: true },
  ];
  return (
    <div className="relative">
      <button
        type="button"
        aria-label="More"
        className="rounded p-1 hover:bg-[#EEF0F2]"
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      >
        <Ellipsis className="size-5" />
      </button>
      {open && (
        <ul className="absolute right-0 z-20 mt-1 w-36 overflow-hidden rounded-lg border border-[#E3E6EA] bg-white py-1 text-sm shadow-lg">
          {items
            .filter((i) => !i.hidden && (!disabled || i.action === "edit"))
            .map((i) => (
              <li key={i.action}>
                <button
                  type="button"
                  className={cx("w-full px-3 py-2 text-left hover:bg-[#F6F7F8]", i.danger && "text-[#E5484D]")}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setOpen(false);
                    onAction(i.action);
                  }}
                >
                  {disabled && i.action === "edit" ? "View" : i.label}
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

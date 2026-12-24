"use client";

import { CircleMinus, Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import { useFormContext, type FieldError } from "react-hook-form";
import type { ItemTable } from "@/features/quotation/components/items/ItemTable";
import { Badge, Button, cx } from "@/features/quotation/components/ui";
import { lineAmount } from "@/features/quotation/lib/calculate";
import { add, dec, div, mul, toFixed, ZERO } from "@/features/quotation/lib/decimal";
import { formatMoney, formatMoneyText, formatWeight } from "@/features/quotation/lib/format";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { sanitizeQuantity } from "@/features/quotation/lib/number";
import { visibleRowsHeight } from "@/features/quotation/lib/table-scroll";
import { isFilledLine, type QuotationLine } from "@/features/quotation/schema";
import { COLUMN_TONE, headCase, rowState, TABLE_HEAD, TABLE_ROW } from "@/features/trade-document/table-row";
import { useFrozenColumns } from "@/features/trade-document/use-frozen-columns";
import { SortIcon } from "@/components/ui/sort-icon";
import { usePickerSort, type PickerSortProps, type PickerSortValue } from "@/features/trade-document/picker-ui";

/** Same props as the Quotation item table, so the shared document form can use either. */
export type ReturnItemTableProps = Parameters<typeof ItemTable>[0];

/** A row that came from memo stock: pcs / weightCt are the Return quantity, ≤ the Outstanding one. */
export type ReturnLine = QuotationLine & { outstandingPcs: string; outstandingWeightCt: string };

export type ReturnTableOptions = {
  /** Checkbox, remove button and "Selected" bulk remove (memo return design); memo out return has none. */
  rowControls: boolean;
  /** "+ Add row" under the table (memo return design). */
  addRow: boolean;
  /** Typing Return Pcs fills Return Weight in proportion to the Outstanding one (memo return design: 7 of 10 pcs, 3.20 ct → 2.24). */
  autoWeight: boolean;
  /** A saved document in view mode leads with "Stone Code · Stock ID · Lot" (memo return design, view). */
  viewStoneCode: boolean;
  /** lot-based-stock (owner Q3, Memo Return): the Lot replaces the Stock ID in the first column. */
  lotView?: boolean;
};
 
type Column = { title: string; sub?: string; className: string; /** Owner 2026-12-24: the value the column sorts by. */ sort: (line: ReturnLine) => PickerSortValue };

const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" ");
const num = (value: string | null | undefined) => (value === null || value === undefined || value.trim() === "" ? null : Number(value));

const REST: Column[] = [
  { title: "Location", className: "w-[120px]", sort: (line) => line.locationId },
  { title: "Stone", sub: "Shape · Size", className: "w-[140px]", sort: (line) => joined(line.stone, line.shape, line.size) },
  { title: "Color · Clarity", sub: "Cutting · Quality", className: "w-[150px]", sort: (line) => joined(line.color, line.clarity, line.cutting, line.quality) },
  { title: "Cer Type", sub: "Cer No.", className: "w-[120px]", sort: (line) => joined(line.cerType, line.cerNo) },
];
const MEMO_PRICE = "Memo price";
const ariaSort = (sort: PickerSortProps) => (sort.direction === "asc" ? "ascending" : sort.direction === "desc" ? "descending" : "none");

/** A sortable header label: the title, the small sub-label and the sort glyph (owner 2026-12-24). */
function SortLabel({ title, sub, sort, right }: { title: string; sub?: string; sort: PickerSortProps; right?: boolean }) {
  return (
    <button type="button" aria-label={`Sort by ${headCase(title)}`} onClick={sort.onSort} className={cx("inline-flex cursor-pointer items-center gap-1.5 rounded font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary", right && "flex-row-reverse text-right")}>
      <span className="leading-tight">
        <span className="block whitespace-nowrap">{headCase(title)}</span>
        {sub && <span className="block text-[length:calc(11px+var(--gms-text-step))] font-normal text-[#6B7480]">{headCase(sub)}</span>}
      </span>
      <SortIcon direction={sort.direction} className="shrink-0" />
    </button>
  );
}
const QTY = "w-[108px] px-3 text-right";
const DIVIDER = "border-l border-[#E3E6EA]";

/**
 * Return item table shared by memo out return (UI rev 3) and memo return (memo-return UI rev 1): item columns,
 * Outstanding and Return (Pcs, Weight), Memo PRICE and Amount. Rows come from memo stock; only the Return Pcs /
 * Weight are keyed in (owner 2026-10-28: "สามารถแก้ไขได้แค่ column return"). Five rows show; the rest scroll.
 */
export function returnItemTable(options: ReturnTableOptions) {
  return function ReturnItemTable({ lines, currency, totals, selectedIndex, checkedKeys, readOnly, emptyRowText, onSelectRow, onToggleCheck, onToggleAll, onRowAction, onAddRow }: ReturnItemTableProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const tableRef = useRef<HTMLTableElement>(null);
    const nf = useNumberFormat();
    const returnLines = lines as ReturnLine[];
    const filledLines = returnLines.filter(isFilledLine);
    useFrozenColumns(tableRef, filledLines.length === 0);
    const outstandingPcs = add(ZERO, ...filledLines.map((line) => dec(line.outstandingPcs)));
    const outstandingWeight = add(ZERO, ...filledLines.map((line) => dec(line.outstandingWeightCt)));
    const controls = options.rowControls && !readOnly;
    const stoneCodeFirst = options.viewStoneCode && readOnly;
    const lotView = options.lotView === true;
    const first: Column = lotView
      ? { title: "Lot", sub: "Stone Code", className: "w-[200px]", sort: (line) => joined(line.lot, line.stoneCode) }
      : stoneCodeFirst
        ? { title: "Stone Code", sub: "Stock ID · Lot", className: "w-[200px]", sort: (line) => joined(line.stoneCode, line.stockId, line.lot) }
        : { title: "Stock ID", sub: "Lot", className: "w-[180px]", sort: (line) => joined(line.stockId, line.lot) };
    const left = [first, ...REST];
    // Owner 2026-12-24: the headers sort the rows on screen only; the # column and the saved order stay the document's.
    const accessors = Object.fromEntries([...left.map((column) => [column.title, column.sort] as const), [MEMO_PRICE, (line: ReturnLine) => num(line.unitPrice)] as const].map(([key, read]) => [key, (entry: { line: ReturnLine }) => (isFilledLine(entry.line) ? read(entry.line) : null)]));
    const { rows: entries, sortProps } = usePickerSort(returnLines.map((line, index) => ({ line, index })), accessors);
    const allChecked = returnLines.length > 0 && returnLines.every((line) => checkedKeys.has(line.key));
    const lead = controls ? 3 : 1;

    // Fixed at 5 rows, the rest scroll (same rule as the Quotation table).
    useEffect(() => {
      const box = scrollRef.current;
      const table = box?.querySelector("table");
      if (!box || !table) return;
      const fit = () => {
        const height = visibleRowsHeight(
          table.tHead?.offsetHeight ?? 0,
          Array.from(table.tBodies[0]?.rows ?? [], (row) => row.offsetHeight),
          table.tFoot?.offsetHeight ?? 0,
          box.offsetHeight - box.clientHeight,
        );
        box.style.maxHeight = height === null ? "" : `${height}px`;
      };
      fit();
      const observer = new ResizeObserver(fit);
      observer.observe(table);
      return () => observer.disconnect();
    }, []);

    return (
      <div className="min-w-0 flex-1">
        <div ref={scrollRef} className="overflow-auto rounded-lg">
          <table ref={tableRef} className="w-full min-w-[1400px] border-collapse text-sm text-[#1C252E]">
            <thead className={cx("sticky top-0 z-10 text-left", TABLE_HEAD)}>
              <tr>
                {controls && (
                  <>
                    <th rowSpan={2} className="w-10 px-3">
                      <input type="checkbox" aria-label="Select all rows" className="size-5 accent-[#0E5E63]" checked={allChecked} onChange={(e) => onToggleAll(e.target.checked)} />
                    </th>
                    <th rowSpan={2} className="w-9" />
                  </>
                )}
                <th rowSpan={2} className="w-10 px-3 text-center font-normal text-[#6B7480]">#</th>
                {left.map((c) => (
                  <th key={c.title} rowSpan={2} aria-sort={ariaSort(sortProps(c.title))} className={cx("whitespace-nowrap px-3 py-3 font-medium", c.className)}>
                    <SortLabel title={c.title} sub={c.sub} sort={sortProps(c.title)} />
                  </th>
                ))}
                <th colSpan={2} className={cx("border-b border-[#E3E6EA] px-3 py-3 text-center font-medium", DIVIDER)}>Outstanding</th>
                <th colSpan={2} className={cx("border-b border-[#E3E6EA] px-3 py-3 text-center font-medium", DIVIDER, COLUMN_TONE.teal.head)}>Return</th>
                <th rowSpan={2} aria-sort={ariaSort(sortProps(MEMO_PRICE))} className={cx("w-[130px] px-3 py-3 text-right font-medium", DIVIDER)}>
                  <SortLabel title={MEMO_PRICE} sub="Unit" sort={sortProps(MEMO_PRICE)} right />
                </th>
                <th rowSpan={2} className="gms-end gms-end-solo w-[130px] bg-[#E9EDED] px-3 py-3 text-right font-medium">Amount</th>
              </tr>
              <tr>
                <th className={cx("py-2.5 font-medium", QTY, DIVIDER, COLUMN_TONE.neutral.sub)}>Pcs</th>
                <th className={cx("py-2.5 font-medium", QTY, COLUMN_TONE.neutral.sub)}>Weight</th>
                <th className={cx("py-2.5 font-medium", QTY, DIVIDER, COLUMN_TONE.teal.sub)}>Pcs</th>
                <th className={cx("py-2.5 font-medium", QTY, COLUMN_TONE.teal.sub)}>Weight</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(({ line, index }) => {
                const filled = isFilledLine(line);
                const editable = filled && !readOnly;
                return (
                  <tr
                    key={line.key}
                    onClick={() => onSelectRow(index)}
                    className={cx("cursor-pointer", TABLE_ROW)}
                    {...rowState({ active: index === selectedIndex, checked: checkedKeys.has(line.key) })}
                  >
                    {controls && (
                      <>
                        <td className="px-3 py-4" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" aria-label={`Select row ${index + 1}`} className="size-5 accent-[#0E5E63]" checked={checkedKeys.has(line.key)} onChange={() => onToggleCheck(line.key)} />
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
                    <td className="px-3 py-4 text-center text-[#6B7480]">{index + 1}</td>
                    {filled ? (
                      <FilledCells line={line} stoneCodeFirst={stoneCodeFirst} lotView={lotView} />
                    ) : (
                      <td colSpan={left.length} className="px-3 py-4 text-[#A9B1B9]">
                        {emptyRowText}
                      </td>
                    )}
                    <td className={cx("py-4", QTY, DIVIDER)}>{filled ? line.outstandingPcs || "0" : ""}</td>
                    <td className={cx("py-4", QTY)}>{filled ? formatWeight(dec(line.outstandingWeightCt), nf.weightPlaces) : ""}</td>
                    <td className={cx(editable ? "py-2" : "py-4", QTY, DIVIDER, COLUMN_TONE.teal.body)} onClick={(e) => editable && e.stopPropagation()}>
                      {editable ? <ReturnInput index={index} field="pcs" label={`Return pcs, row ${index + 1}`} line={line} autoWeight={options.autoWeight} /> : filled ? line.pcs || "0" : ""}
                    </td>
                    <td className={cx(editable ? "py-2" : "py-4", QTY, COLUMN_TONE.teal.body)} onClick={(e) => editable && e.stopPropagation()}>
                      {editable ? <ReturnInput index={index} field="weightCt" label={`Return weight, row ${index + 1}`} line={line} autoWeight={false} /> : filled ? formatWeight(dec(line.weightCt), nf.weightPlaces) : ""}
                    </td>
                    <td className={cx("px-3 py-4 text-right", DIVIDER)}>
                      {filled && (
                        <>
                          {formatMoneyText(line.unitPrice, nf.pricePlaces)} {currency}
                          <div className="mt-1 text-xs text-[#6B7480]">{line.priceUnit === "PER_PCS" ? "per pcs" : "per cts"}</div>
                        </>
                      )}
                    </td>
                    {/* Owner 2026-11-13: the line amount is medium (500), as in the item table. */}
                    <td data-line-amount className="gms-end gms-end-solo px-3 py-4 text-right font-medium">{filled ? formatMoney(lineAmount(line), nf.pricePlaces) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 z-10">
              {/* As the Quotation Totals (QA 2026-11-30 TC-31): 40 px, #F9F9F9, 600; no unit. */}
              <tr className="h-10 bg-[#F9F9F9] font-semibold">
                <td colSpan={lead + 1} className="px-3">Totals</td>
                <td colSpan={left.length - 1} />
                <td className={cx(QTY, DIVIDER)}>{toFixed(outstandingPcs, 0)}</td>
                <td className={QTY}>{formatWeight(outstandingWeight, nf.weightPlaces)}</td>
                <td className={cx(QTY, DIVIDER)}>{toFixed(totals.totalPcs, 0)}</td>
                <td className={QTY}>{formatWeight(totals.totalWeight, nf.weightPlaces)}</td>
                <td className={DIVIDER} />
                <td className="gms-end gms-end-solo bg-[#F9F9F9] px-3 text-right">{formatMoney(totals.subtotal, nf.pricePlaces)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {options.addRow && !readOnly && (
          <Button size="sm" className="mt-3 gap-1 bg-[#F3F3F3] px-2.5 text-xs font-normal" onClick={onAddRow}>
            <Plus className="size-3.5" /> Add row
          </Button>
        )}
      </div>
    );
  };
}

/**
 * Return cell limits (server): pcs a whole number ≤ 999,999; weight 5 whole digits + 3 decimals. The weight decimals
 * follow Decimal Setup, capped at the stored 3 (decimal-setup FE-DEC-105).
 */
export function returnCellLimits(field: "pcs" | "weightCt", weightInputDecimals: number): { whole: number; decimals: number; placeholder: string } {
  return field === "pcs" ? { whole: 6, decimals: 0, placeholder: "0" } : { whole: 5, decimals: Math.min(Math.max(weightInputDecimals, 0), 3), placeholder: "0.00" };
}

/**
 * Return Pcs / Weight of one row — the only editable cells (≤ Outstanding, checked by the form schema). Numbers only,
 * empty with a "0" placeholder (owner 2026-10-29); the row is checked as you type. With `autoWeight`, a new pcs
 * value also fills the weight in proportion: Outstanding weight × pcs ÷ Outstanding pcs.
 */
function ReturnInput({ index, field, label, line, autoWeight }: { index: number; field: "pcs" | "weightCt"; label: string; line: ReturnLine; autoWeight: boolean }) {
  const { register, setValue, trigger, clearErrors, getValues, formState } = useFormContext();
  const nf = useNumberFormat();
  const limits = returnCellLimits(field, nf.weightInputDecimals);
  const error = (formState.errors.lines as unknown as Record<string, FieldError | undefined>[] | undefined)?.[index]?.[field] as FieldError | undefined;
  const rowFields = [`lines.${index}.pcs`, `lines.${index}.weightCt`];
  const registered = register(`lines.${index}.${field}`, {
    onChange: autoWeight
      ? (event: { target: { value: string } }) => {
          const outstanding = dec(line.outstandingPcs);
          if (outstanding <= ZERO) return;
          // An emptied pcs empties the weight too (back to its placeholder).
          if (event.target.value === "") return setValue(`lines.${index}.weightCt`, "", { shouldDirty: true });
          // All of it → exactly the Outstanding weight; part of it → the weight places (2 by default, as the design shows: 7 of 10 pcs,
          // 3.20 ct → 2.24), never above the Outstanding weight. The weight stays editable.
          const pcs = dec(event.target.value);
          const full = dec(line.outstandingWeightCt);
          const weight = div(mul(full, pcs), outstanding);
          setValue(`lines.${index}.weightCt`, pcs === outstanding ? line.outstandingWeightCt : toFixed(weight > full ? full : weight, nf.weightInputDecimals), { shouldDirty: true });
        }
      : undefined,
  });
  return (
    <>
    <input
      {...registered}
      onChange={(event) => {
        event.target.value = sanitizeQuantity(event.target.value, limits.whole, limits.decimals);
        void registered.onChange(event).then(() => {
          // "More than outstanding" shows as you type; an empty row is reported on Save ("Enter the return quantity").
          const empty = rowFields.every((name) => !getValues(name));
          if (empty && !formState.isSubmitted) clearErrors(rowFields);
          else void trigger(rowFields);
        });
      }}
      aria-label={label}
      aria-invalid={error ? true : undefined}
      title={error?.message}
      placeholder={limits.placeholder}
      autoComplete="off"
      inputMode={limits.decimals === 0 ? "numeric" : "decimal"}
      className={cx("h-9 w-full rounded-md border bg-white px-2 text-right outline-none placeholder:text-gms-text-placeholder focus:border-[#0E5E63]", error ? "border-[#E5484D]" : "border-[#DFE3E8]")}
    />
    {/* INV-20261102-003: the reason shows under the cell, not only as a red border. */}
    {error?.message && <p className="mt-1 text-left text-xs leading-tight text-[#E5484D]">{error.message}</p>}
    </>
  );
}

function FilledCells({ line, stoneCodeFirst, lotView }: { line: QuotationLine; stoneCodeFirst: boolean; lotView: boolean }) {
  return (
    <>
      <td className="px-3 py-4">
        {lotView ? (
          <div className="flex flex-wrap items-center gap-2">
            {line.lot ? <Badge variant="lot">{line.lot}</Badge> : <span className="text-[#A9B1B9]">—</span>}
            <span className="mt-1 basis-full text-xs text-[#6B7480]">{line.stoneCode || "—"}</span>
          </div>
        ) : stoneCodeFirst ? (
          <>
            <div className="font-medium">{line.stoneCode || "—"}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B7480]">
              {line.stockId && <span>{line.stockId}</span>}
              {line.lot && <Badge variant="lot">{line.lot}</Badge>}
            </div>
          </>
        ) : (
          <>
            <div className="font-medium">{line.stockId || line.stoneCode || "—"}</div>
            {line.lot && <div className="mt-1 text-xs text-[#6B7480]">{line.lot}</div>}
          </>
        )}
      </td>
      <td className="px-3 py-4">{line.locationId}</td>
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
    </>
  );
}

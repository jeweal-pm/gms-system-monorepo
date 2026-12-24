"use client";

import { ChevronsUpDown, CircleMinus, MessageSquare } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { cx, NumberInput, TextInput } from "@/features/quotation/components/ui";
import { diff, nextStoneSort, sanitize, sortByStoneCode, type AdjustmentLine, type StoneSort } from "../form";
import { COLUMN_TONE, rowState, TABLE_HEAD, TABLE_ROW } from "@/features/trade-document/table-row";
import { useDocText } from "@/i18n/doc-text";

export const EMPTY_ROW_TEXT = "Empty row · click to pick from stock";
export type PhysicalField = "physicalPcs" | "physicalWeightCt" | "physicalPrice" | "remark";

/** Row backgrounds (owner image 03, same as the transfer grid): default white, hover light grey, selected light teal. */

/** Group colors (owner images 01–03): strong header, lighter sub-header, light body. */
export const GROUP_TONE = { stock: COLUMN_TONE.neutral, physical: COLUMN_TONE.red, diff: COLUMN_TONE.blue } as const;
const GROUPS = ["stock", "physical", "diff"] as const;
const GROUP_LABEL = { stock: "Stock", physical: "Physical", diff: "Diff" } as const;
const SUBS = ["Pcs", "Cts", "Price"] as const;
const COLUMNS = 14;
const cellInput = "h-10 rounded-lg border-[#E3E6EA] bg-white px-3 text-sm";

export type AdjustmentTableProps = {
  lines: readonly AdjustmentLine[];
  editable: boolean;
  selected: ReadonlySet<string>;
  rowErrors?: Readonly<Record<string, string>>;
  onSelect: (key: string, checked: boolean) => void;
  onSelectAll: (checked: boolean) => void;
  onChange: (key: string, field: PhysicalField, value: string) => void;
  onRemove: (key: string) => void;
  onPick: () => void;
};

/**
 * Stock Adjustment grid (owner images 01–03, transfer-grid look): checkbox, ⊖, #, Stone Code (sortable), Stock /
 * Physical / Diff groups with Pcs / Cts / Price each (owner 2026-11-24: Price in all three) and REMARK. At least five
 * rows; empty rows open From Stock.
 */
export function AdjustmentTable({ lines, editable, selected, rowErrors = {}, onSelect, onSelectAll, onChange, onRemove, onPick }: AdjustmentTableProps) {
  const nf = useNumberFormat();
  const tx = useDocText();
  const [sort, setSort] = useState<StoneSort>(null);
  const numberOf = new Map(lines.map((line, index) => [line.key, index + 1]));
  const view = sortByStoneCode(lines, sort);
  const empties = Math.max(0, 5 - lines.length);
  const allChecked = lines.length > 0 && lines.every((line) => selected.has(line.key));

  return (
    <div className="overflow-x-auto rounded-lg">
      <table className="w-full min-w-[1400px] border-collapse text-sm text-[#1C252E]" aria-label={tx("Adjustment rows")}>
        <thead className={cx("text-left", TABLE_HEAD)}>
          <tr>
            <th rowSpan={2} scope="col" className="w-10 px-3 py-3">
              <input type="checkbox" aria-label={tx("Select all adjustment rows")} className="size-5 accent-[#0E5E63]" checked={allChecked} disabled={!editable || lines.length === 0} onChange={() => onSelectAll(!allChecked)} />
            </th>
            <th rowSpan={2} scope="col" className="w-8 px-1 py-3"><span className="sr-only">{tx("Remove")}</span></th>
            <th rowSpan={2} scope="col" className="w-8 px-2 py-3 font-normal text-[#6B7480]">#</th>
            <th rowSpan={2} scope="col" aria-sort={sort === "asc" ? "ascending" : sort === "desc" ? "descending" : "none"} className="min-w-[300px] px-3 py-3 font-medium">
              <button type="button" onClick={() => setSort(nextStoneSort)} className="inline-flex items-center gap-2 text-left">
                <span className="leading-tight">
                  <span className="block">{tx("Stone code")}</span>
                  <span className="block text-[length:calc(11px+var(--gms-text-step))] font-normal text-[#6B7480]">{tx("Stock ID · lot")}</span>
                </span>
                <ChevronsUpDown aria-hidden className={cx("size-3", sort ? "text-[#1C252E]" : "text-[#95A0A9]")} />
              </button>
            </th>
            {GROUPS.map((group) => (
              <th key={group} colSpan={3} scope="colgroup" className={cx("px-3 py-4 text-center font-medium", GROUP_TONE[group].head)}>
                {tx(GROUP_LABEL[group])}
              </th>
            ))}
            <th rowSpan={2} scope="col" className="min-w-[220px] px-2 py-3 font-medium">{tx("Remark")}</th>
          </tr>
          <tr>
            {GROUPS.flatMap((group) =>
              SUBS.map((label) => (
                <th key={`${group}-${label}`} scope="col" className={cx("px-2 py-3 text-right font-medium", GROUP_TONE[group].sub, label === "Price" ? "w-[130px]" : "w-[90px]")}>
                  {tx(label)}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {view.map((line) => (
            <AdjustmentRow
              key={line.key}
              line={line}
              number={numberOf.get(line.key) ?? 0}
              checked={selected.has(line.key)}
              error={rowErrors[line.key]}
              editable={editable}
              nf={nf}
              onSelect={onSelect}
              onChange={onChange}
              onRemove={onRemove}
            />
          ))}
          {Array.from({ length: empties }, (_, offset) => {
            const number = lines.length + offset + 1;
            return (
              <tr key={`empty-${number}`} className={TABLE_ROW} data-empty-row="">
                <td className="px-3 py-4">
                  <input type="checkbox" aria-label={tx(`Select empty row ${number}`)} className="size-5 accent-[#0E5E63]" disabled checked={false} readOnly />
                </td>
                <td className="px-1 py-3.5">
                  <span aria-hidden className="text-[#E74C50]"><CircleMinus className="size-5" /></span>
                </td>
                <td className="px-2 py-4 text-[#6B7480]">{number}</td>
                <td colSpan={COLUMNS - 3} className="p-0">
                  {editable ? (
                    <button type="button" onClick={onPick} className="block h-10 w-full px-3 text-left text-sm text-[#95A0A9]">
                      {tx(EMPTY_ROW_TEXT)}
                    </button>
                  ) : (
                    <span className="block h-10" />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const diffTone = (value: string | null) =>
  value === null || /^-?0(\.0+)?$/.test(value) ? "text-[#6B7480]" : value.startsWith("-") ? "text-[#E5484D]" : "text-[#15803D]";

function AdjustmentRow({
  line,
  number,
  checked,
  error,
  editable,
  nf,
  onSelect,
  onChange,
  onRemove,
}: {
  line: AdjustmentLine;
  number: number;
  checked: boolean;
  error: string | undefined;
  editable: boolean;
  nf: ReturnType<typeof useNumberFormat>;
} & Pick<AdjustmentTableProps, "onSelect" | "onChange" | "onRemove">) {
  const tx = useDocText();
  const dPcs = diff(line.physicalPcs, line.stockPcs, 0);
  const dCts = diff(line.physicalWeightCt, line.stockWeightCt, 3);
  const dPrice = diff(line.physicalPrice, line.stockPrice, 2);
  const unit = line.priceUnit === "PER_PCS" ? "pcs" : "ct";
  const details = [line.attrs.stone, line.attrs.shape, line.attrs.size, line.attrs.location].filter(Boolean).join(" · ");
  const edit = (field: PhysicalField, decimals: number) => (event: ChangeEvent<HTMLInputElement>) =>
    onChange(line.key, field, field === "remark" ? event.target.value.slice(0, 250) : sanitize(event.target.value, decimals));
  const stock = cx("px-3 py-4 text-right tabular-nums", GROUP_TONE.stock.body);
  const physical = cx("px-1.5 py-3", GROUP_TONE.physical.body);
  const diffCell = (value: string | null, text: string) => <td className={cx("px-3 py-4 text-right tabular-nums", GROUP_TONE.diff.body, diffTone(value))}>{value === null ? "–" : text}</td>;

  return (
    <>
      <tr className={TABLE_ROW} {...rowState({ checked, error: Boolean(error) })} aria-selected={checked} data-row-key={line.key}>
        <td className="px-3 py-4">
          <input type="checkbox" aria-label={tx(`Select ${line.stockId}`)} className="size-5 accent-[#0E5E63]" checked={checked} disabled={!editable} onChange={(event) => onSelect(line.key, event.target.checked)} />
        </td>
        <td className="px-1 py-3.5">
          <button type="button" aria-label={tx(`Remove ${line.stockId}`)} disabled={!editable} onClick={() => onRemove(line.key)} className="text-[#E74C50] disabled:text-[#F3A5A7]">
            <CircleMinus className="size-5" />
          </button>
        </td>
        <td className="px-2 py-4 text-[#6B7480]">{number}</td>
        <td className="px-3 py-4">
          <div className="font-medium">{line.attrs.stoneCode || line.stockId}</div>
          <div className="mt-1 text-xs text-[#6B7480]">{[line.attrs.lot, line.refDocNo].filter(Boolean).join(" · ") || line.stockId}</div>
          {details && (
            <div className="mt-1 flex items-center gap-1.5 text-xs text-[#6B7480]">
              <MessageSquare aria-hidden className="size-3.5 shrink-0" />
              <span>{details}</span>
            </div>
          )}
        </td>
        <td className={stock}>{line.stockPcs}</td>
        <td className={stock}>{nf.weight(line.stockWeightCt)} cts</td>
        <td className={stock}>
          {nf.unitPrice(line.stockPrice)}
          <div className="mt-1 text-xs text-[#6B7480]">{tx(`per ${unit}`)}</div>
        </td>
        <td className={physical}>
          <NumberInput compact decimals={0} aria-label={`${line.stockId} Physical Pcs`} placeholder="0" value={line.physicalPcs} readOnly={!editable} onChange={edit("physicalPcs", 0)} className={cellInput} />
        </td>
        <td className={physical}>
          <NumberInput compact decimals={3} aria-label={`${line.stockId} Physical Cts`} placeholder="0" value={line.physicalWeightCt} readOnly={!editable} onChange={edit("physicalWeightCt", 3)} className={cellInput} />
        </td>
        <td className={physical}>
          <NumberInput compact decimals={2} aria-label={`${line.stockId} Physical Price`} placeholder="0" value={line.physicalPrice} readOnly={!editable} onChange={edit("physicalPrice", 2)} className={cellInput} />
        </td>
        {diffCell(dPcs, dPcs ?? "")}
        {diffCell(dCts, dCts === null ? "" : nf.weight(dCts))}
        {diffCell(dPrice, dPrice === null ? "" : nf.unitPrice(dPrice))}
        <td className="px-2 py-3">
          <TextInput compact aria-label={`${line.stockId} ${tx("Remark")}`} maxLength={250} autoComplete="off" placeholder={tx("Remark")} value={line.remark} readOnly={!editable} onChange={edit("remark", 0)} className={cellInput} />
        </td>
      </tr>
      {error && (
        <tr className="bg-white">
          <td colSpan={COLUMNS} className="px-12 pb-2 shadow-[inset_3px_0_0_#D9535C] text-xs text-[#E5484D]" role="alert">
            {tx(`Row ${number}: ${error}`)}
          </td>
        </tr>
      )}
    </>
  );
}

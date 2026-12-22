"use client";

import { ChevronDown, ChevronRight, MessageSquare } from "lucide-react";
import Link from "next/link";
import { Fragment, type CSSProperties } from "react";
import { cx, focusRing } from "@/components/ui/button";
import { SortIcon } from "@/components/ui/sort-icon";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import {
  bucketLabel,
  BUCKET_SORT,
  formatDate,
  formatUnitPrice,
  formatMoney,
  formatPcs,
  formatWeight,
  isShown,
  shownBuckets,
  itemSpecParts,
  unitCaption,
  type Bucket,
  type SortDir,
  type SortKey,
  type VendorItem,
  type VendorListRow,
  type ViewPrefs,
} from "../model";
import { ResizeHandle, stickyOffsets, useColumnWidths, type TableColumn } from "./column-resize";
import { useReportSpec } from "./report-context";
import { useDocText } from "@/i18n/doc-text";
import { DueLabel } from "./parts";
import { COLUMN_TONE, REPORT_TABLE_FRAME, REPORT_TABLE_SCROLL, rowState, TABLE_ROW } from "@/features/trade-document/table-row";
import { useStickyGroups } from "@/features/trade-document/use-sticky-groups";
import { useHeadBand } from "@/features/trade-document/use-head-band";

export type TableEntry = { row: VendorListRow; items: readonly VendorItem[] | undefined };

type TableProps = {
  entries: readonly TableEntry[];
  prefs: ViewPrefs;
  sort: { key: SortKey; dir: SortDir };
  onSort: (key: SortKey) => void;
  isOpen: (id: string) => boolean;
  onToggleOpen: (id: string) => void;
  /** Items of an open document are still loading / failed. */
  itemsLoading: boolean;
  itemsError: boolean;
  onRetryItems: () => void;
  selected: ReadonlySet<string>;
  onToggleItem: (item: VendorItem) => void;
};

// Frozen left part (expand · Doc · Due · Vendor); the bucket groups scroll sideways on narrow screens.
// Their left offsets follow the column widths (`stickyOffsets`).
// z-index keeps the frozen cells above the cells scrolling under them (owner 2026-12-01: headers showed through).
// Owner 2026-12-17: the last frozen column carries the locked-column edge (gms-lock-start: line + shadow to the right).
const frozen = ["sticky", "sticky", "sticky", "sticky gms-lock-start"];
const sticky = frozen.map((c) => `${c} z-[1]`);
/** Frozen header cells sit above the frozen body cells and the scrolling header cells. */
// Header lines are drawn by globals.css (`.gms-head` shadows) so they stay with the sticky header (owner 2026-12-14).
const stickyTh = frozen.map((c) => cx(c, "z-[3]"));
/** Header cells (design 2026-10-31): 14 px semibold labels, grey 12 px sub-labels; each cell sets its own alignment. */
const headCell = "overflow-hidden px-3 py-3 text-gms-body font-semibold text-gms-text";
/**
 * Owner table guide (2026-12-03, as the transaction tables): header #E9EDED (neutral 30 %), the Pcs / Weight sub-header
 * #F2F4F4 (18 %), white 56 px rows; hover / active (open document) / ticked tints come from `.gms-row` + rowState.
 * Frozen header cells carry the same colour so nothing shows through.
 */
// Owner 2026-12-03: both header rows #F2F4F4; every table line #E9EDED.
const headBg = COLUMN_TONE.neutral.sub;
const subHeadBg = COLUMN_TONE.neutral.sub;
const ROW = TABLE_ROW.replace("border-[#EEF0F2]", "border-[#E9EDED]");
const numCell = "overflow-hidden px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-ellipsis";

/** Column order of the table; the keys name the widths kept by `useColumnWidths`. */
export function tableColumns(buckets: readonly Bucket[], showPrice: boolean): TableColumn[] {
  return [
    { key: "expand", kind: "expand" },
    { key: "docNo", kind: "docNo" },
    { key: "dueDate", kind: "dueDate" },
    { key: "vendor", kind: "vendor" },
    ...buckets.flatMap((bucket): TableColumn[] => [
      { key: `${bucket}.pcs`, kind: "pcs" },
      { key: `${bucket}.weight`, kind: "weight" },
    ]),
    ...(showPrice ? [{ key: "price", kind: "price" } satisfies TableColumn] : []),
  ];
}

function SortButton({ label, sortKey, sort, onSort, sub, align = "left" }: { label: string; sortKey: SortKey; sort: TableProps["sort"]; onSort: (key: SortKey) => void; sub?: string; align?: "left" | "right" }) {
  const active = sort.key === sortKey;
  const tx = useDocText();
  return (
    <button type="button" onClick={() => onSort(sortKey)} className={cx("inline-flex items-center gap-1 rounded", align === "right" ? "text-right" : "text-left", focusRing)} aria-label={tx(`Sort by ${label}`)}>
      <span>
        <span className="block">{tx(label)}</span>
        {sub && <span className="block text-gms-label font-normal text-gms-text-secondary">{tx(sub)}</span>}
      </span>
      <SortIcon direction={active ? sort.dir : undefined} className="ml-0.5 shrink-0" />
    </button>
  );
}

const ariaSort = (sort: TableProps["sort"], key: SortKey) => (sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined);

/** Guide 2026-12-03: data text keeps the normal colour; document rows are medium weight. */
function BucketCells({ value, buckets, doc = false }: { value: Pick<VendorListRow, Bucket>; buckets: readonly Bucket[]; doc?: boolean }) {
  const nf = useNumberFormat();
  return (
    <>
      {buckets.map((bucket) => {
        const tone = doc ? "font-medium" : undefined;
        return (
          <Fragment key={bucket}>
            <td className={cx(numCell, "border-l border-[#E9EDED]", tone)}>{formatPcs(value[bucket].pcs)}</td>
            <td className={cx(numCell, tone)}>{formatWeight(value[bucket].weightCt, nf.weightPlaces)}</td>
          </Fragment>
        );
      })}
    </>
  );
}

function ItemRow({ item, prefs, buckets, showPrice, checked, onToggle, left }: { item: VendorItem; prefs: ViewPrefs; buckets: readonly Bucket[]; showPrice: boolean; checked: boolean; onToggle: () => void; left: readonly CSSProperties[] }) {
  const nf = useNumberFormat();
  const tx = useDocText();
  const spec = itemSpecParts(item, { colorClarity: isShown(prefs, "colorClarity"), cerType: isShown(prefs, "cerType") });
  const stockLot = [item.stockId, item.lot].filter(Boolean).join(" · ");
  return (
    <tr className={ROW} {...rowState({ checked })}>
      {/* Owner 2026-12-14: an item sits under its document — the expand column stays empty and the checkbox starts under the
          Doc Number, so sub rows read as indented (Figma Purchase Outstanding). */}
      <td style={left[0]} className={cx(sticky[0], "bg-inherit px-2 py-2.5")} />
      <th scope="row" colSpan={3} style={left[1]} className={cx(sticky[1], "gms-lock-start overflow-hidden bg-inherit py-2.5 pr-3 pl-1 text-left align-middle font-normal break-words")}>
        <div className="flex items-center gap-3">
          <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center" data-item-check>
            <input
              type="checkbox"
              aria-label={tx(`Select ${item.stockId || item.stone || "item"}`)}
              checked={checked}
              onChange={onToggle}
              className={cx("h-5 w-5 cursor-pointer appearance-none rounded-gms-sm border", checked ? "border-gms-primary bg-gms-primary" : "border-gms-border bg-gms-surface", focusRing)}
            />
          </span>
          <div className="min-w-0">
            {isShown(prefs, "stone") && <p className="text-gms-body font-semibold">{item.stone || "-"}</p>}
            <p className="text-gms-label text-gms-text-secondary">
              {[spec.shapeSize, spec.grading].filter(Boolean).join(" · ")}
              {spec.cert && <span className="ml-1.5 font-medium text-gms-text">{spec.cert}</span>}
            </p>
            {(isShown(prefs, "stockLot") || isShown(prefs, "location")) && (
              <p className="text-gms-label text-gms-text-secondary">
                {isShown(prefs, "stockLot") && stockLot}
                {isShown(prefs, "stockLot") && isShown(prefs, "location") && stockLot && " · "}
                {isShown(prefs, "location") && `${tx("Location")} ${item.location}`}
              </p>
            )}
            {isShown(prefs, "remark") && item.itemNote.trim() && (
              <p className="mt-0.5 flex items-center gap-1 text-gms-label text-gms-text-secondary">
                <MessageSquare size={12} aria-hidden />
                {item.itemNote}
              </p>
            )}
          </div>
        </div>
      </th>
      <BucketCells value={item} buckets={buckets} />
      {showPrice && (
        <td className={cx(numCell, "border-l border-[#E9EDED]")}>
          <span className="block font-medium">{`${formatUnitPrice(item.netUnitPrice, nf.pricePlaces)} ${item.currency}`}</span>
          <span className="block text-gms-label text-gms-text-secondary">{tx(unitCaption(item.priceUnit))}</span>
        </td>
      )}
    </tr>
  );
}

/** Skeleton for the first load: 5 rows (ui-spec States). */
export function TableSkeleton() {
  const tx = useDocText();
  return (
    <div className="space-y-2" aria-busy="true" aria-label={tx("Loading documents")}>
      {[0, 1, 2, 3, 4].map((index) => <div key={index} className="h-11 animate-pulse rounded-gms-md bg-gms-surface-sunken" />)}
    </div>
  );
}

/**
 * Document rows with their item rows (subtasks). Header: Doc Number / Doc Date, Due Date / Overdue, Vendor Name, then
 * the shown Memo · Return · Sold · Reserve · Outstanding groups (Pcs, Weight) and PRICE / UNIT, as in D 01 / D 04.
 */
export function OutstandingTable({ entries, prefs, sort, onSort, isOpen, onToggleOpen, itemsLoading, itemsError, onRetryItems, selected, onToggleItem }: TableProps) {
  const nf = useNumberFormat();
  const tx = useDocText();
  const spec = useReportSpec();
  const buckets = shownBuckets(prefs, spec);
  const showPrice = isShown(prefs, "price");
  const columns = tableColumns(buckets, showPrice);
  const columnCount = columns.length;
  const { boxRef, widths, resize, reset } = useColumnWidths(columns);
  useHeadBand(boxRef);
  useStickyGroups(boxRef);
  const left: CSSProperties[] = stickyOffsets(columns, widths, 4).map((offset) => ({ left: offset }));
  const tableWidth = columns.reduce((sum, column) => sum + widths[column.key], 0);
  const handle = (key: string, label: string) => <ResizeHandle label={tx(label)} width={widths[key]} onResize={(width) => resize(key, width)} onReset={() => reset(key)} />;
  return (
    <div className={cx(REPORT_TABLE_FRAME, "border-[#E9EDED]")}>
    <div ref={boxRef} className={REPORT_TABLE_SCROLL}>
      <table className="table-fixed border-collapse text-gms-body" style={{ width: tableWidth }}>
        <caption className="sr-only">{tx(spec.tableCaption)}</caption>
        <colgroup>
          {columns.map((column) => <col key={column.key} style={{ width: widths[column.key] }} />)}
        </colgroup>
        <thead className={cx("gms-head sticky top-0 z-[4]", headBg)}>
          <tr>
            <th rowSpan={2} style={left[0]} className={cx(stickyTh[0], headBg)}><span className="sr-only">{tx("Expand")}</span></th>
            <th rowSpan={2} scope="col" aria-sort={ariaSort(sort, "docNo")} style={left[1]} className={cx(stickyTh[1], headCell, headBg, "text-left")}>
              <SortButton label="Doc Number" sub="Doc Date" sortKey="docNo" sort={sort} onSort={onSort} />
              {handle("docNo", "Doc Number")}
            </th>
            <th rowSpan={2} scope="col" aria-sort={ariaSort(sort, "dueDate")} style={left[2]} className={cx(stickyTh[2], headCell, headBg, "text-left")}>
              <SortButton label="Due Date" sub="Overdue" sortKey="dueDate" sort={sort} onSort={onSort} />
              {handle("dueDate", "Due Date")}
            </th>
            <th rowSpan={2} scope="col" aria-sort={ariaSort(sort, "vendorName")} style={left[3]} className={cx(stickyTh[3], headCell, headBg, "text-left")}>
              <SortButton label={`${spec.party} Name`} sortKey="vendorName" sort={sort} onSort={onSort} />
              {handle("vendor", `${spec.party} Name`)}
            </th>
            {buckets.map((bucket) => (
              <th key={bucket} colSpan={2} scope="colgroup" aria-sort={ariaSort(sort, BUCKET_SORT[bucket])} className={cx("relative", headCell, headBg, "gms-th-start text-center")}>
                <SortButton label={bucketLabel(spec, bucket)} sortKey={BUCKET_SORT[bucket]} sort={sort} onSort={onSort} />
              </th>
            ))}
            {showPrice && (
              <th rowSpan={2} scope="col" aria-sort={ariaSort(sort, "openValue")} className={cx("relative", headCell, headBg, "gms-th-start text-right")}>
                <SortButton label="Price" sub="Unit" sortKey="openValue" sort={sort} onSort={onSort} align="right" />
                {handle("price", "Price")}
              </th>
            )}
          </tr>
          <tr>
            {buckets.map((bucket) => (
              <Fragment key={bucket}>
                <th scope="col" className={cx("relative gms-th-start px-3 py-2 text-right text-gms-body font-medium text-gms-text", subHeadBg)}>
                  Pcs
                  {handle(`${bucket}.pcs`, `${tx(bucketLabel(spec, bucket))} Pcs`)}
                </th>
                <th scope="col" className={cx("relative px-3 py-2 text-right text-gms-body font-medium text-gms-text", subHeadBg)}>
                  {tx("Weight")}
                  {handle(`${bucket}.weight`, `${tx(bucketLabel(spec, bucket))} ${tx("Weight")}`)}
                </th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map(({ row, items }) => {
            const open = isOpen(row.memoReceiveId);
            return (
              <Fragment key={row.memoReceiveId}>
                <tr className={ROW} {...rowState({ active: open })} data-group-head="" data-group-open={open ? "" : undefined}>
                  <td style={left[0]} className={cx(sticky[0], "bg-inherit px-1.5 py-2.5")}>
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-label={tx(`View items in ${row.docNo}`)}
                      title={tx("View items in this document")}
                      onClick={() => onToggleOpen(row.memoReceiveId)}
                      className={cx("inline-flex h-7 w-7 items-center justify-center rounded-gms-sm hover:bg-gms-surface-sunken", focusRing)}
                    >
                      {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
                    </button>
                  </td>
                  <th scope="row" style={left[1]} className={cx(sticky[1], "overflow-hidden bg-inherit px-3 py-2.5 text-left font-normal")}>
                    <Link href={spec.docHref(row.memoReceiveId)} className={cx("block truncate font-semibold text-gms-primary hover:underline", focusRing)}>{row.docNo}</Link>
                    <span className="block text-gms-label text-gms-text-secondary">{formatDate(row.docDate)}</span>
                  </th>
                  <td style={left[2]} className={cx(sticky[2], "overflow-hidden bg-inherit px-3 py-2.5")}>
                    <span className="block">{formatDate(row.dueDate)}</span>
                    <DueLabel dueInDays={row.dueInDays} />
                  </td>
                  <td style={left[3]} className={cx(sticky[3], "overflow-hidden bg-inherit px-3 py-2.5")}>
                    <span className="block truncate" title={row.vendor.name}>{row.vendor.name}</span>
                  </td>
                  <BucketCells value={row} buckets={buckets} doc />
                  {showPrice && (
                    <td className={cx(numCell, "border-l border-[#E9EDED]")}>
                      <span className="block font-semibold">{`${formatMoney(row.openValue, nf.pricePlaces)} ${row.currency}`}</span>
                      <span className="block text-gms-label text-gms-text-secondary">{tx(spec.openValueCaption)}</span>
                    </td>
                  )}
                </tr>
                {open && items === undefined && (
                  <tr className="border-t border-[#E9EDED] bg-gms-surface-muted">
                    <td colSpan={columnCount} className="px-12 py-2.5 text-gms-label text-gms-text-secondary">
                      {itemsError && !itemsLoading ? (
                        <span role="alert">
                          {`${tx("Couldn't load the items.")} `}
                          <button type="button" onClick={onRetryItems} className={cx("font-medium text-gms-primary underline", focusRing)}>{tx("Try again")}</button>
                        </span>
                      ) : (
                        <span aria-busy="true">{tx("Loading items…")}</span>
                      )}
                    </td>
                  </tr>
                )}
                {open && items?.length === 0 && (
                  <tr className="border-t border-[#E9EDED] bg-gms-surface-muted">
                    <td colSpan={columnCount} className="px-12 py-2.5 text-gms-label text-gms-text-secondary">{tx("No outstanding items in this document.")}</td>
                  </tr>
                )}
                {open && items?.map((item) => (
                  <ItemRow key={item.id} item={item} prefs={prefs} buckets={buckets} showPrice={showPrice} checked={selected.has(item.id)} onToggle={() => onToggleItem(item)} left={left} />
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
    </div>
  );
}

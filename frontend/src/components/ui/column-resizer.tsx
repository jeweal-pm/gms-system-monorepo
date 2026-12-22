"use client";

import { useTranslations } from "next-intl";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cx, focusRing } from "./button";

/**
 * Column resizer for an auto-layout report table (owner 2026-12-14: every outstanding report can resize its columns,
 * like Memo Outstanding). Put it inside a `relative` header cell. The first drag freezes every header cell of that row
 * at its current width and switches the table to a fixed layout, so only the dragged column changes; the table grows or
 * shrinks with it. Arrow keys resize by 16 px; double click puts the whole table back to its automatic widths.
 * Widths live in the DOM only, so a reload or remount (e.g. other columns shown) starts from the defaults again.
 */
export const MIN_RESIZE_WIDTH = 56;

/**
 * Owner 2026-12-18: works for two-row headers too (Stock Movement / Aging Stock: a "Balance" group over Pcs / Weight …).
 * The first drag measures every visual column from the header cells that cover exactly one column (a tall rowSpan cell
 * or a group's sub cell), writes those widths into a generated <colgroup> and fixes the layout, so only the dragged
 * column changes; group headers follow the columns under them.
 */
type Frozen = { cells: HTMLTableCellElement[]; wanted: number[]; observer?: ResizeObserver };
const frozen = new WeakMap<HTMLTableElement, Frozen>();

const colsOf = (table: HTMLTableElement) => [...(table.querySelector(":scope > colgroup[data-resize-cols]")?.children ?? [])] as HTMLElement[];

/**
 * Owner 2026-12-18: the table never ends short of its card. Narrowed columns used to leave a blank white strip with no
 * header colour on the right; now the last column takes up whatever room is left (like a spreadsheet's last column),
 * while every other column keeps exactly the width it was dragged to. Re-applied when the card changes width.
 */
function apply(table: HTMLTableElement) {
  const state = frozen.get(table);
  if (!state) return;
  const cols = colsOf(table);
  const total = state.wanted.reduce((sum, width) => sum + width, 0);
  const room = table.parentElement?.clientWidth ?? 0;
  const slack = Math.max(0, room - total);
  state.wanted.forEach((width, index) => {
    const col = cols[index];
    if (col) col.style.width = `${width + (index === state.wanted.length - 1 ? slack : 0)}px`;
  });
  table.style.width = `${total + slack}px`;
}

function freeze(table: HTMLTableElement) {
  if (table.dataset.resized !== undefined && frozen.has(table)) return;
  const zoom = (cell: Element) => (cell as HTMLElement).currentCSSZoom || 1;
  const cells = [...table.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr > th")]
    .filter((cell) => cell.colSpan === 1)
    .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  const wanted = cells.map((cell) => cell.getBoundingClientRect().width / zoom(cell));
  const colgroup = document.createElement("colgroup");
  colgroup.dataset.resizeCols = "";
  for (let i = 0; i < wanted.length; i += 1) colgroup.append(document.createElement("col"));
  table.querySelector(":scope > colgroup[data-resize-cols]")?.remove();
  table.insertBefore(colgroup, table.tHead ?? table.firstChild);
  const state: Frozen = { cells, wanted };
  if (typeof ResizeObserver !== "undefined" && table.parentElement) {
    state.observer = new ResizeObserver(() => apply(table));
    state.observer.observe(table.parentElement);
  }
  frozen.set(table, state);
  table.style.minWidth = "0";
  table.style.tableLayout = "fixed";
  table.dataset.resized = "";
  apply(table);
}

const indexOf = (table: HTMLTableElement, cell: HTMLTableCellElement) => frozen.get(table)?.cells.indexOf(cell) ?? -1;

/** The width the column shows now (the last column includes the room it fills). */
function widthOf(table: HTMLTableElement, cell: HTMLTableCellElement) {
  const index = indexOf(table, cell);
  return index < 0 ? 0 : parseFloat(colsOf(table)[index]?.style.width ?? "") || 0;
}

function setWidth(table: HTMLTableElement, cell: HTMLTableCellElement, width: number) {
  const state = frozen.get(table);
  const index = indexOf(table, cell);
  if (!state || index < 0) return;
  state.wanted[index] = Math.max(MIN_RESIZE_WIDTH, Math.round(width));
  apply(table);
}

function reset(table: HTMLTableElement) {
  frozen.get(table)?.observer?.disconnect();
  frozen.delete(table);
  table.querySelector(":scope > colgroup[data-resize-cols]")?.remove();
  table.style.width = "";
  table.style.minWidth = "";
  table.style.tableLayout = "";
  delete table.dataset.resized;
}

function parts(element: HTMLElement) {
  const cell = element.closest("th");
  const row = cell?.parentElement;
  const table = element.closest("table");
  return cell && row instanceof HTMLTableRowElement && table ? { cell, row, table } : null;
}

export function ColumnResizer({ label }: { label: string }) {
  const t = useTranslations("columnResizer");
  const start = useRef<{ x: number; width: number; zoom: number } | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
    const found = parts(event.currentTarget);
    if (!found) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    freeze(found.table);
    start.current = { x: event.clientX, width: widthOf(found.table, found.cell), zoom: found.cell.currentCSSZoom || 1 };
  };
  const onPointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    const found = parts(event.currentTarget);
    if (!start.current || !found) return;
    setWidth(found.table, found.cell, start.current.width + (event.clientX - start.current.x) / start.current.zoom);
  };
  const stop = () => {
    start.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const found = parts(event.currentTarget);
    if (!found) return;
    event.preventDefault();
    freeze(found.table);
    setWidth(found.table, found.cell, widthOf(found.table, found.cell) + (event.key === "ArrowRight" ? 16 : -16));
  };
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={t("resize", { label })}
      tabIndex={0}
      title={t("hint")}
      data-column-resizer=""
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={(event) => {
        const found = parts(event.currentTarget);
        if (found) reset(found.table);
      }}
      onKeyDown={onKeyDown}
      onClick={(event) => event.stopPropagation()}
      className={cx("absolute top-0 right-0 z-10 h-full w-2 cursor-col-resize touch-none select-none after:absolute after:inset-y-1 after:right-0 after:w-px hover:after:bg-gms-primary", focusRing)}
    />
  );
}

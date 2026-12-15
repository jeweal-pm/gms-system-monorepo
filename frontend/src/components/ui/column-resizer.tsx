"use client";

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

function freeze(table: HTMLTableElement, row: HTMLTableRowElement) {
  if (table.dataset.resized !== undefined) return;
  const cells = [...row.cells];
  const widths = cells.map((cell) => cell.getBoundingClientRect().width / (cell.currentCSSZoom || 1));
  cells.forEach((cell, index) => {
    cell.style.width = `${widths[index]}px`;
  });
  table.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`;
  table.style.minWidth = "0";
  table.style.tableLayout = "fixed";
  table.dataset.resized = "";
}

function setWidth(table: HTMLTableElement, cell: HTMLTableCellElement, width: number) {
  const next = Math.max(MIN_RESIZE_WIDTH, Math.round(width));
  const current = parseFloat(cell.style.width) || next;
  cell.style.width = `${next}px`;
  table.style.width = `${(parseFloat(table.style.width) || 0) + next - current}px`;
}

function reset(table: HTMLTableElement) {
  for (const cell of table.querySelectorAll<HTMLTableCellElement>("thead th")) cell.style.width = "";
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
  const start = useRef<{ x: number; width: number; zoom: number } | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
    const found = parts(event.currentTarget);
    if (!found) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    freeze(found.table, found.row);
    start.current = { x: event.clientX, width: parseFloat(found.cell.style.width), zoom: found.cell.currentCSSZoom || 1 };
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
    freeze(found.table, found.row);
    setWidth(found.table, found.cell, parseFloat(found.cell.style.width) + (event.key === "ArrowRight" ? 16 : -16));
  };
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      tabIndex={0}
      title="Drag to resize · double click to reset"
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

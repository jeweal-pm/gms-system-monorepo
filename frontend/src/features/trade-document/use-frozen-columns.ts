import { useLayoutEffect, type RefObject } from "react";

/**
 * Owner 2026-12-15: removing every row (Select all → remove) must not move the columns. While the table has data
 * (`empty` false) this remembers each header cell's width; once it is empty (no rows, or only blank placeholder rows —
 * document item tables keep five) it fixes the header cells (and the table) at those
 * widths, so the empty table keeps the exact columns it had. Rows coming back release the lock (normal auto layout).
 * A table that starts empty has nothing remembered and keeps its normal layout.
 */
export function useFrozenColumns(ref: RefObject<HTMLTableElement | null>, empty: boolean) {
  useLayoutEffect(() => {
    const table = ref.current;
    const head = table?.tHead?.rows[0];
    if (!table || !head) return;
    const cells = Array.from(head.cells);
    if (!empty) {
      if (table.dataset.frozen !== undefined) {
        delete table.dataset.frozen;
        table.style.tableLayout = "";
        table.style.width = "";
        for (const cell of cells) cell.style.width = "";
      }
      // Measured after any release above, i.e. the real widths of the filled table.
      const widths = cells.map((cell) => cell.getBoundingClientRect().width / ((cell as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1));
      table.dataset.columnWidths = widths.map((width) => width.toFixed(2)).join(",");
      return;
    }
    const remembered = table.dataset.columnWidths?.split(",").map(Number);
    if (!remembered || remembered.length !== cells.length || table.dataset.frozen !== undefined) return;
    table.dataset.frozen = "";
    table.style.tableLayout = "fixed";
    table.style.width = `${remembered.reduce((sum, width) => sum + width, 0)}px`;
    cells.forEach((cell, index) => {
      cell.style.width = `${remembered[index]}px`;
    });
  });
}

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-18: Stock Card / Stock Value tables scroll inside a fixed-height box like the other reports. */
describe("stock report tables keep the pager on screen", () => {
  for (const file of [
    "src/features/stock-card/components/stock-card-table.tsx",
    "src/features/stock-value/components/stock-value-table.tsx",
    "src/features/stock-card/components/stock-card-transactions-table.tsx",
    "src/features/stock-value/components/stock-value-transactions-table.tsx",
    "src/features/aging-stock/components/aging-stock-table.tsx",
  ]) {
    it(file, () => {
      const source = readFileSync(file, "utf8");
      expect(source).toContain('<div className={cx(REPORT_TABLE_FRAME, "border-gms-border")}>');
      expect(source).toContain("<div ref={band} className={REPORT_TABLE_SCROLL}>");
      expect(source).toContain("useHeadBand(band);");
    });
  }
});

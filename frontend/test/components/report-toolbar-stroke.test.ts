import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-18: the report / outstanding toolbar icons (Customize view, Print, Refresh) draw a 1 px line. */
describe("report toolbar icon stroke", () => {
  const thin = "size={18} strokeWidth={1} absoluteStrokeWidth";
  it("the shared report toolbar (Memo / Purchase Outstanding) uses 1 px for all three", () => {
    const bar = readFileSync("src/features/memo-outstanding-vendor/components/filter-bar.tsx", "utf8");
    for (const icon of ["Columns3", "RotateCw", "Printer"]) expect(bar).toContain(`<${icon} ${thin}`);
  });
  it("the stock report toolbar (Stock Card / Value, Aging, O/S Payable / Receivable) uses 1 px", () => {
    const parts = readFileSync("src/features/stock-card/components/parts.tsx", "utf8");
    for (const icon of ["Columns3", "RotateCw"]) expect(parts).toContain(`<${icon} ${thin}`);
    expect(parts).toContain("<PrintExcel");
  });
});

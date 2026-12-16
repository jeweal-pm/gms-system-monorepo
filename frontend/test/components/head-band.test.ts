import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { REPORT_TABLE_SCROLL } from "@/features/trade-document/table-row";

/** Owner 2026-12-14: no white notch beside a report table's header where the hidden scrollbar keeps its gutter. */
describe("report table header band", () => {
  it("the report scroll box paints a header-coloured band fixed to the box, sized by useHeadBand", () => {
    expect(REPORT_TABLE_SCROLL).toContain("gms-head-band");
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("background-size: 100% var(--gms-head-h, 0px), 100% var(--gms-foot-h, 0px);");
    expect(css).toContain("background-attachment: scroll;");
    const hook = readFileSync("src/features/trade-document/use-head-band.ts", "utf8");
    expect(hook).toContain('box.style.setProperty("--gms-head-h", `${head.offsetHeight + box.clientTop}px`);');
    expect(hook).toContain('box.style.setProperty("--gms-foot-h", `${foot.offsetHeight + below}px`);');
    expect(css).toContain("background-origin: border-box;");
    expect(css).toContain(".gms-foot > tr > :is(td, th) { box-shadow: inset 0 1px 0 var(--color-gms-border); }");
    expect(hook).toContain("new ResizeObserver(apply)");
  });

  it("every report table using the scroll box measures its header", () => {
    for (const file of [
      "src/features/os-payable/components/os-payable-table.tsx",
      "src/features/os-receivable/components/os-receivable-table.tsx",
      "src/features/aging-stock/components/aging-stock-table.tsx",
      "src/features/memo-outstanding-vendor/components/outstanding-table.tsx",
    ]) {
      expect(readFileSync(file, "utf8"), file).toMatch(/useHeadBand\((band|boxRef)\);/);
    }
  });

  it("O/S Payable / Receivable keep their Total row stuck to the bottom", () => {
    for (const file of ["src/features/os-payable/components/os-payable-table.tsx", "src/features/os-receivable/components/os-receivable-table.tsx"]) {
      expect(readFileSync(file, "utf8"), file).toContain('<tfoot className="gms-foot sticky bottom-0 z-[2]">');
    }
  });
});

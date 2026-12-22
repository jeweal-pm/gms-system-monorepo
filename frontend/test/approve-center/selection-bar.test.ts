import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-17: Approve's selection bar matches the pickers' modals ("n selected · Select all (n)", ✕ to clear). */
describe("Approve selection bar", () => {
  const source = readFileSync("src/features/approve-center/components/ApproveCenterPage.tsx", "utf8");
  it("uses the shared ItemSelectionBar with Approve selected as its action", () => {
    expect(source).toContain('import { ItemSelectionBar } from "@/features/trade-document/item-selection-bar";');
    expect(source).toMatch(/<ItemSelectionBar\s+inline\s+count=\{selectedRows\.length\}\s+total=\{rows\.length\}/);
    expect(source).toContain("onSelectAll={() => setSelected(new Set(rows.map((row) => row.id)))}");
    expect(source).toContain("onClear={() => setSelected(new Set())}");
    expect(source.indexOf("actions={", source.indexOf("<ItemSelectionBar"))).toBeLessThan(source.indexOf("Approve selected", source.indexOf("<ItemSelectionBar")));
  });
  it("drops the old Clear button", () => {
    expect(source).not.toContain("<Button onClick={() => setSelected(new Set())}>Clear</Button>");
  });
});

/** Owner 2026-12-17: switching modules keeps the header still; the Revise tooltip no longer sinks under the next row. */
describe("Approve header and tooltip", () => {
  const table = readFileSync("src/features/approve-center/components/ApprovalTable.tsx", "utf8");
  it("Submitted / Action keep their with-data widths when a module has no rows", () => {
    expect(table).toContain('className: "min-w-[150px]" }');
    expect(table).toContain("min-w-[328px] sticky right-0");
  });
  it("hover shows the reason in the site tooltip bubble; the focused cell rises above the rows below", () => {
    expect(table).toContain("title={reason}");
    expect(table).toContain("peer-focus-visible:block");
    expect(table).toContain('"sticky right-0 bg-gms-surface focus-within:z-[3]"');
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isRowControl } from "@/features/approve-center/components/ApprovalTable";

/** Owner 2026-12-19: Approve rows hover like other tables and a click anywhere on a row ticks it. */
describe("approve table rows", () => {
  const source = readFileSync("src/features/approve-center/components/ApprovalTable.tsx", "utf8");

  it("rows take the shared hover / ticked tint and are clickable", () => {
    expect(source).toContain('className={cx("gms-tint h-14 cursor-pointer bg-gms-surface", selected.has(row.id) && "gms-tint-on")}');
    expect(source).toContain("onToggleRow(row.id);");
    expect(source).toContain("if (isRowControl(event.target)) return;");
    expect(source).toContain("window.getSelection()?.toString()");
  });

  it("clicks on non-elements are not controls", () => {
    expect(isRowControl(null)).toBe(false);
    expect(isRowControl({} as EventTarget)).toBe(false);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-14: New location / Pcs / Weight stay locked to the right while the transfer table scrolls sideways. */
describe("UT-STL-LOCK transfer table locked columns", () => {
  const src = readFileSync("src/features/stock-transfer-location/components/transfer-table.tsx", "utf8");
  it("the three columns are sticky at right offsets that add up (Weight 150, Pcs 110, New location 260)", () => {
    expect(src).toContain('location: cx("sticky right-[260px] z-[1] w-[260px] min-w-[260px] max-w-[260px]", LOCK_EDGE)');
    expect(src).toContain('pcs: "sticky right-[150px] z-[1] w-[110px] min-w-[110px] max-w-[110px]"');
    expect(src).toContain('weight: "sticky right-0 z-[1] w-[150px] min-w-[150px] max-w-[150px]"');
  });
  it("header, rows and empty rows all use them, with an opaque background and a shadow edge", () => {
    expect(src).toContain('TEAL_HEAD, LOCK.location, "z-[2]"');
    expect(src).toContain('TEAL_HEAD, LOCK.weight, "z-[2]"');
    expect(src).toContain('<td className={cx("bg-inherit px-6 py-3", LOCK.location)}>');
    expect(src).toContain('<td colSpan={3} className={cx("bg-inherit", LOCK.all)} />');
    // Owner 2026-12-16: the shared locked-column edge (inset 1px #EDEDED, -6px 0 12px -2px rgba(16,40,40,.14)).
    expect(src).toContain("const LOCK_EDGE = LOCKED_COLUMN_EDGE;");
  });
});

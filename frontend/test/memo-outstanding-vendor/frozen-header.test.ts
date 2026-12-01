import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-01: the frozen left header cells stayed put while the bucket headers scrolled through them. */
describe("UT-MOV-FROZEN frozen header cells", () => {
  const src = readFileSync("src/features/memo-outstanding-vendor/components/outstanding-table.tsx", "utf8");
  it("frozen header cells are sticky above everything; the shared head class no longer sets position", () => {
    expect(src).toContain('const headCell = "overflow-hidden px-3');
    expect(src).toContain("const stickyTh = frozen.map((c) => `${c} z-[3]`);");
    expect(src).toContain("const sticky = frozen.map((c) => `${c} z-[1]`);");
    expect(src.match(/cx\(stickyTh\[\d\]/g)).toHaveLength(4);
  });
});

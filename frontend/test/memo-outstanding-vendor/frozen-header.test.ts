import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-01: the frozen left header cells stayed put while the bucket headers scrolled through them. */
describe("UT-MOV-FROZEN frozen header cells", () => {
  const src = readFileSync("src/features/memo-outstanding-vendor/components/outstanding-table.tsx", "utf8");
  it("frozen header cells are sticky above everything; the shared head class no longer sets position", () => {
    expect(src).toContain('const headCell = "overflow-hidden px-3');
    // Owner 2026-12-17: the last frozen column (header, document rows and the item rows' spanning cell) carries the
    // locked-column edge — a line plus a shadow to the right, hidden while the table sits at its start.
    expect(src).toContain('const frozen = ["sticky", "sticky", "sticky", "sticky gms-lock-start"];');
    expect(src).toContain('const stickyTh = frozen.map((c) => cx(c, "z-[3]"));');
    expect(src).toContain('<th scope="row" colSpan={3} style={left[1]} className={cx(sticky[1], "gms-lock-start overflow-hidden');
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(".gms-lock-start::after {");
    expect(css).toContain("--gms-lock-start-shadow: inset -1px 0 0 #EDEDED, 6px 0 12px -2px rgba(16, 40, 40, 0.14);");
    expect(css).toContain("animation: gms-lock-start linear both;");
    expect(css).toContain(".gms-end2, .gms-end-solo, .gms-lock-edge, .gms-lock-start { overflow: visible; }");
    expect(src).toContain("const sticky = frozen.map((c) => `${c} z-[1]`);");
    expect(src.match(/cx\(stickyTh\[\d\]/g)).toHaveLength(4);
  });
});

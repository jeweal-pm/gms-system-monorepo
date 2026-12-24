import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLUMN_TONE, rowState, TABLE_HEAD, TABLE_ROW } from "@/features/trade-document/table-row";

/** UT-TBL-01 (owner table guide 2026-11-27): transaction table rows, states and column groups. */
describe("transaction table guide", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n"); // a Windows checkout (core.autocrlf) has CRLF

  it("rows are 56px with 8px padding, centred; the header is #E9EDED and 56px", () => {
    expect(TABLE_HEAD).toContain("bg-[#E9EDED]");
    expect(TABLE_ROW).toContain("gms-row");
    expect(css).toMatch(/\.gms-row > td \{ height: 56px; padding-top: 8px; padding-bottom: 8px; vertical-align: middle;/);
    expect(css).toContain(".gms-head > tr:only-child > th { height: 56px; }");
  });

  it("hover, checkbox active and active tints; only error has a left line (red)", () => {
    expect(css).toContain(".gms-row:hover { --gms-row-tint: rgb(19 146 137 / 0.04); }");
    expect(css).toContain(".gms-row[data-checked] { --gms-row-tint: rgb(19 146 137 / 0.11); }");
    expect(css).not.toContain("[data-active] > td:first-child"); // owner 2026-11-30: no accent line on the active row
    expect(css).toContain(".gms-row[data-error] > td:first-child { box-shadow: inset 3px 0 0 #D9535C; }");
    // Active is declared after hover and checkbox active, so it wins; error after active replaces its line.
  });

  it("rowState sets only the states that apply", () => {
    expect(rowState({ active: true })).toEqual({ "data-active": "", "data-checked": undefined, "data-error": undefined });
    expect(rowState({ checked: true, error: true })).toEqual({ "data-active": undefined, "data-checked": "", "data-error": "" });
  });

  it("column groups use the guide's 30 / 18 / 8% colours", () => {
    expect(COLUMN_TONE.neutral).toEqual({ head: "bg-[#E9EDED]", sub: "bg-[#F2F4F4]", body: "bg-[#FFFFFF]" });
    expect(COLUMN_TONE.red).toEqual({ head: "bg-[#F4CBCE]", sub: "bg-[#F8E0E2]", body: "bg-[#FCF1F2]" });
    expect(COLUMN_TONE.blue).toEqual({ head: "bg-[#C5D7F4]", sub: "bg-[#DCE7F8]", body: "bg-[#F0F4FC]" });
    expect(COLUMN_TONE.teal).toEqual({ head: "bg-[#B7CDCF]", sub: "bg-[#D4E1E2]", body: "bg-[#ECF2F2]" });
  });
});

/** UT-TBL-02 (owner 2026-11-30): opening the side panel narrows the table; headers stay on one line (the table scrolls). */
describe("item table headers never wrap", () => {
  it("each column header is whitespace-nowrap", () => {
    for (const file of ["src/features/quotation/components/items/ItemTable.tsx", "src/features/trade-document/return-item-table.tsx"]) {
      expect(readFileSync(file, "utf8")).toContain('"whitespace-nowrap px-3 py-3 font-medium"');
    }
  });
});

/** UT-TBL-03 (owner 2026-11-30): Amount and More stay pinned on the right while the table scrolls sideways. */
describe("pinned Amount / More columns", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n"); // a Windows checkout (core.autocrlf) has CRLF
  it("the pinned group's left edge carries the locked-column shadow in body and header (owner 2026-12-16)", () => {
    const edge = "inset 1px 0 0 #EDEDED, -6px 0 12px -2px rgba(16, 40, 40, 0.14)";
    expect(css).toContain(`.gms-end2, .gms-end-solo, .gms-lock-edge { --gms-lock-shadow: ${edge}; }`);
    // Drawn on a ::before: Chrome paints no box-shadow on cells of a border-collapse table (owner 2026-12-17).
    expect(css).toContain(".gms-end2::before, .gms-end-solo::before, .gms-lock-edge::before {\n    content: \"\"; position: absolute; inset: -12px 0; pointer-events: none; box-shadow: var(--gms-lock-shadow);\n    clip-path: inset(12px 0 12px -24px);");
    // Owner 2026-12-18: no vertical bleed into the next row (grey bands across Amount only).
    expect(css).toContain("clip-path: inset(12px -24px 12px 0);");
    expect(css).not.toContain("--gms-th-start: var(--gms-lock-shadow)");
  });

  it("the locked edge disappears once the table is scrolled fully right (owner 2026-12-17)", () => {
    expect(css).toContain("@supports (animation-timeline: scroll())");
    expect(css).toContain("animation: gms-lock-edge steps(1, end) both;");
    expect(css).toContain("animation-timeline: scroll(nearest inline);");
    expect(css).toMatch(/@keyframes gms-lock-edge \{\n  from \{ --gms-lock-shadow: inset 1px 0 0 #EDEDED[^}]*\}\n  to \{ --gms-lock-shadow: 0 0 #0000; \}/);
  });

  it("gms-end sticks at the right edge, gms-end2 (Amount) just left of the measured More width", () => {
    expect(css).toContain(".gms-end, .gms-end2 { position: sticky; z-index: 2; background-color: #fff; }");
    expect(css).toContain(".gms-end { right: 0; }");
    expect(css).toContain("right: var(--gms-end-w, 56px)");
  });

  it("every transaction table marks its Amount / More header, body and totals cells", () => {
    for (const file of ["src/features/quotation/components/items/ItemTable.tsx", "src/features/load-to-stock/components/load-table.tsx", "src/features/merge-split/components/result-table.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source.match(/gms-end2/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
      expect(source.match(/"gms-end[ "]/g)?.length ?? 0).toBeGreaterThanOrEqual(3); // header, body and totals
      expect(source).toContain("useStickyEnd(tableRef)");
    }
    expect(readFileSync("src/features/trade-document/return-item-table.tsx", "utf8").match(/gms-end gms-end-solo/g)).toHaveLength(3);
  });
});

describe("UT-TBL-NOWRAP (owner 2026-11-30): one line per cell, tables scroll sideways", () => {
  it("guide tables, picker modals and stock card / value tables keep text on one line", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (f: string) => readFileSync(f, "utf8");
    expect(read("src/app/globals.css")).toContain(".gms-head th, .gms-row > td { white-space: nowrap; }");
    expect(read("src/features/trade-document/picker-ui.tsx")).toContain("border-collapse whitespace-nowrap");
    for (const f of ["stock-card/components/stock-card-table.tsx", "stock-card/components/stock-card-transactions-table.tsx", "stock-value/components/stock-value-table.tsx", "stock-value/components/stock-value-transactions-table.tsx"])
      expect(read(`src/features/${f}`)).toMatch(/border-collapse whitespace-nowrap/);
    expect(read("src/features/quotation/components/items/ItemTable.tsx")).toContain('max-w-[320px]');
  });
});

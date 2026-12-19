import { readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  PickerChip,
  PickerDialog,
  PickerFooter,
  PickerGroupSubTh,
  PickerGroupTh,
  PickerLot,
  PickerNote,
  PickerTh,
  pickerGroupHover,
  pickerPurpleTicked,
  pickerGroupTone,
  pickerRowClass,
} from "@/features/trade-document/picker-ui";

/**
 * UT-PK-01..06 (owner 2026-11-20, designs 135–148 on the table design system 136): the shared look of the item pickers
 * (Quotation / Sale / Memo Out From Stock, Memo Return, Memo Outstanding, Purchase Memo Stock and Purchase Order, Load
 * to Stock From Purchase, Sale From Reserve).
 */

const html = (element: ReactElement) => renderToStaticMarkup(element);
const inRow = (cell: ReactElement) => html(createElement("table", null, createElement("thead", null, createElement("tr", null, cell))));

describe("UT-PK-01 row states (design 136 §1)", () => {
  it("default white with the #F6FAFA hover; ticked #E5F3F2 without hover", () => {
    // Owner 2026-12-18: a teal layer (.gms-tint, globals.css) over every cell — hover 4 %, ticked (.gms-tint-on) 11 %.
    expect(pickerRowClass(false)).toBe("gms-tint cursor-pointer border-b border-gms-border bg-white");
    expect(pickerRowClass(true)).toBe("gms-tint cursor-pointer border-b border-gms-border bg-white gms-tint-on");
  });
});

describe("UT-PK-02 header cell", () => {
  it("two lines with the sort glyph; sentence case, no capitals (owner 2026-11-30, QA TC-26)", () => {
    const upper = inRow(createElement(PickerTh, { title: "STONE", sub: "Shape · Size", upper: true }));
    expect(upper).toContain('<span class="block text-sm">Stone</span>');
    expect(upper).toContain('<span class="mt-0.5 block text-xs font-normal text-gms-text-muted">Shape · size</span>');
    // Owner 2026-12-07: the shared SortIcon (both chevrons grey until the column is sorted).
    expect(upper).toContain('<svg width="6" height="9" viewBox="0 0 6 9"');
    const plain = inRow(createElement(PickerTh, { title: "PO No.", sub: "Doc Date", plainSub: true }));
    expect(plain).toContain('<span class="block text-sm">PO no.</span>');
    expect(plain).toContain('<span class="mt-0.5 block text-xs font-normal text-gms-text-muted">Doc date</span>');
  });

  it("right-aligned numbers put the glyph before the label; rowSpan passes through", () => {
    const right = inRow(createElement(PickerTh, { title: "Amount", right: true, rowSpan: 2 }));
    expect(right).toContain('rowSpan="2"');
    expect(right).toContain("text-right");
    expect(right).toContain("flex-row-reverse");
  });
});

describe("UT-PK-03 column groups (design 136 §2)", () => {
  it("tones map to the 30 / 18 / 8 % tokens", () => {
    expect(pickerGroupTone.orange).toEqual({ head: "bg-gms-group-orange-head", sub: "bg-gms-group-orange-sub", cell: "bg-gms-group-orange-cell" });
    expect(pickerGroupTone.green.head).toBe("bg-gms-group-green-head");
    expect(pickerGroupTone.red.cell).toBe("bg-gms-group-red-cell");
  });

  it("group title spans its sub-columns (sentence case); sub-headers are right-aligned with the 18 % tint", () => {
    const head = inRow(createElement(PickerGroupTh, { title: "Pending", span: 2, tone: "orange" }));
    expect(head).toContain('scope="colgroup" colSpan="2"');
    expect(head).toContain('font-medium bg-gms-group-orange-head">Pending</th>');
    const sub = inRow(createElement(PickerGroupSubTh, { title: "Pcs", tone: "green" }));
    expect(sub).toContain('text-right text-sm font-medium bg-gms-group-green-sub">Pcs</th>');
  });
});

describe("UT-SC-10 purple BALANCE group (stock-card FE-SC-001)", () => {
  it("the purple tone maps to the 30 / 18 / 8 % tokens and existing tones are unchanged", () => {
    expect(pickerGroupTone.purple).toEqual({ head: "bg-gms-group-purple-head", sub: "bg-gms-group-purple-sub", cell: "bg-gms-group-purple-cell" });
    expect(Object.keys(pickerGroupTone).sort()).toEqual(["blue", "green", "orange", "purple", "red"]);
    // stock-value FE-SV-001 (UT-SV-12): the blue "Current value" tone.
    expect(pickerGroupTone.blue).toEqual({ head: "bg-gms-group-blue-head", sub: "bg-gms-group-blue-sub", cell: "bg-gms-group-blue-cell" });
    expect(inRow(createElement(PickerGroupTh, { title: "Current value", span: 2, tone: "blue" }))).toContain("bg-gms-group-blue-head");
    expect(pickerGroupTone.orange).toEqual({ head: "bg-gms-group-orange-head", sub: "bg-gms-group-orange-sub", cell: "bg-gms-group-orange-cell" });
    expect(inRow(createElement(PickerGroupTh, { title: "Balance", span: 2, tone: "purple" }))).toContain('font-medium bg-gms-group-purple-head">Balance</th>');
    expect(inRow(createElement(PickerGroupSubTh, { title: "Cts", tone: "purple" }))).toContain('bg-gms-group-purple-sub">Cts</th>');
  });

  it("hover tints exist for the IN / OUT / BALANCE cells only and need the row to carry group/row; the row class itself is unchanged", () => {
    expect(pickerGroupHover).toEqual({});
    expect(pickerPurpleTicked).toBe("bg-gms-group-purple-cell");
    expect(pickerGroupHover.red).toBeUndefined();
    expect(pickerRowClass(false)).not.toContain("group/row");
  });
});

describe("UT-PK-04 chips and note", () => {
  it("lot is the yellow chip (AA warning tokens); Cer Type the light chip", () => {
    expect(html(createElement(PickerLot, null, "L-2608-003"))).toContain("bg-gms-warning-subtle");
    expect(html(createElement(PickerLot, null, "L-2608-003"))).toContain("text-gms-warning-text\">L-2608-003</span>");
    expect(html(createElement(PickerChip, null, "GIA"))).toContain('bg-[#EEF0F2]');
  });

  it("note shows the speech icon and text; nothing without text", () => {
    expect(html(createElement(PickerNote, { text: "Unheated" }))).toMatch(/lucide-message-square[^]*Unheated/);
    expect(html(createElement(PickerNote, { text: "" }))).toBe("");
    expect(html(createElement(PickerNote, { text: null }))).toBe("");
  });
});

describe("UT-PK-05 footer", () => {
  it("OK is disabled and grey until something is ticked; then primary with the count", () => {
    const none = html(createElement(PickerFooter, { count: 0, onCancel: vi.fn(), onOk: vi.fn() }));
    expect(none).toMatch(/<button[^>]*disabled=""[^>]*>OK<\/button>/);
    expect(none).toContain("disabled:bg-gms-surface-sunken");
    expect(none).not.toContain("selected");
    const two = html(createElement(PickerFooter, { count: 2, onCancel: vi.fn(), onOk: vi.fn() }));
    expect(two).not.toMatch(/disabled=""[^>]*>OK/);
    expect(two).toContain("bg-[#006A70]");
    expect(two).toContain(">2 selected</span>");
    expect(two.indexOf(">Cancel<")).toBeLessThan(two.indexOf(">OK<"));
  });
});

describe("UT-PK-06 dialog shell", () => {
  it("modal dialog labelled by its title with ✕; 1632 × 1000 within the viewport", () => {
    const markup = html(createElement(PickerDialog, { titleId: "t1", title: "Memo Outstanding", onClose: vi.fn() }, createElement("p", null, "body")));
    expect(markup).toContain('role="dialog" aria-modal="true" aria-labelledby="t1"');
    expect(markup).toContain('<h2 id="t1" class="text-lg font-medium text-[#1C252E]">Memo Outstanding</h2>');
    expect(markup).toContain('aria-label="Close"');
    expect(markup).toContain("h-[min(1000px,calc(var(--app-vh)_-_48px))] w-[min(1632px,calc(var(--app-vw)_-_48px))]");
    expect(markup).toContain("<p>body</p>");
  });
});

describe("UT-MODAL-ANIM (owner 2026-11-30): modals animate in", () => {
  it("picker, mode dialogs, merge and confirm dialogs use the open animation; reduced motion turns it off", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (f: string) => readFileSync(f, "utf8");
    const css = read("src/app/globals.css");
    expect(css).toContain(".gms-modal-in { animation: gms-modal-in 240ms");
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.gms-scrim-in, \.gms-modal-in/);
    expect(read("src/features/trade-document/picker-ui.tsx")).toContain("gms-scrim-in fixed inset-0");
    for (const f of ["src/features/trade-document/picker-ui.tsx", "src/features/load-to-stock/components/load-mode-dialog.tsx", "src/features/merge-split/components/mode-dialog.tsx", "src/features/purchase/components/merge-dialog.tsx", "src/components/ui/confirm-dialog.tsx"])
      expect(read(f)).toContain("gms-modal-in");
  });
});

describe("row tint layer (owner table guide 2026-12-18)", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  it("hover is a 4 % teal layer, ticked/open 11 %, laid over every cell's own colour", () => {
    expect(css).toContain(".gms-tint > td, .gms-tint > th { background-image: linear-gradient(var(--gms-row-tint, transparent), var(--gms-row-tint, transparent)); }");
    expect(css).toContain(".gms-tint:hover { --gms-row-tint: rgb(19 146 137 / 0.04); }");
    expect(css).toContain(".gms-tint.gms-tint-on { --gms-row-tint: rgb(19 146 137 / 0.11); }");
    expect(css.indexOf(".gms-tint:hover")).toBeLessThan(css.indexOf(".gms-tint.gms-tint-on"));
  });
  it("the report tables (Stock Card / Value, Aging, O/S Payable / Receivable, Payable / Receivable) use it", () => {
    for (const file of [
      "src/features/stock-card/components/stock-card-transactions-table.tsx",
      "src/features/stock-value/components/stock-value-transactions-table.tsx",
      "src/features/aging-stock/components/aging-stock-table.tsx",
      "src/features/os-payable/components/os-payable-table.tsx",
      "src/features/os-receivable/components/os-receivable-table.tsx",
      "src/features/settlement/components/settlement-table.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain("gms-tint");
      expect(source, file).not.toContain("hover:bg-gms-row-hover");
    }
  });
});

describe("group cells darken in their own hue (owner 2026-12-18)", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  it("purple / green / orange / blue / red cells take their own colour on hover and ticked, not teal", () => {
    for (const [tone, rgb] of [["purple", "142 91 200"], ["green", "46 158 91"], ["orange", "224 138 46"], ["blue", "62 123 217"], ["red", "217 83 92"]]) {
      expect(css).toContain(`.gms-tint:hover > td[class*="bg-gms-group-${tone}-cell"] { --gms-row-tint: rgb(${rgb} / 0.06); }`);
      expect(css).toContain(`.gms-tint.gms-tint-on > td[class*="bg-gms-group-${tone}-cell"] { --gms-row-tint: rgb(${rgb} / 0.12); }`);
    }
  });
});

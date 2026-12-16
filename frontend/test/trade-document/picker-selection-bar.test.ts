import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PickerDialog, PickerToolbar } from "@/features/trade-document/picker-ui";
import { filterPickerRows, PickerFilterMenu, pickerFilterOptions, stoneFilterDefs } from "@/features/trade-document/picker-filters";

const search = { value: "", onChange: vi.fn(), placeholder: "Search…", label: "Search" };
const toolbar = (props: Partial<Parameters<typeof PickerToolbar>[0]>) =>
  renderToStaticMarkup(createElement(PickerToolbar, { search, lead: createElement("span", null, "LEAD-FILTERS"), ...props }));

// Owner 2026-12-16: every picker modal shows the action bar while rows are ticked; Select all turns into Clear selection.
describe("picker modal action bar", () => {
  it("shows the filters while nothing is ticked", () => {
    const out = toolbar({ selection: { count: 0, total: 4, allSelected: false, onSelectAll: vi.fn(), onClear: vi.fn() } });
    expect(out).toContain("LEAD-FILTERS");
    expect(out).not.toContain("data-item-selection-bar");
  });

  it("swaps the filters for the selection bar and keeps the search", () => {
    const some = toolbar({ selection: { count: 1, total: 4, allSelected: false, onSelectAll: vi.fn(), onClear: vi.fn() } });
    expect(some).not.toContain("LEAD-FILTERS");
    expect(some).toContain("Select all (4)");
    expect(some).toContain('aria-label="Search"');
    const all = toolbar({ selection: { count: 4, total: 4, allSelected: true, onSelectAll: vi.fn(), onClear: vi.fn() } });
    expect(all).toContain("All 4 selected");
    expect(all).toContain("Clear selection");
  });

  it.each([
    "src/features/load-to-stock/components/purchase-line-picker.tsx",
    "src/features/memo-out-return/components/MemoOutstandingModal.tsx",
    "src/features/merge-split/components/own-stock-picker.tsx",
    "src/features/settlement/components/outstanding-documents-dialog.tsx",
    "src/features/trade-document/memo-stock-modal.tsx",
    "src/features/trade-document/stock-picker.tsx",
  ])("%s passes its selection to the toolbar", (path) => {
    const src = readFileSync(path, "utf8");
    expect((src.match(/<PickerToolbar/g) ?? []).length).toBe((src.match(/selection=\{\{/g) ?? []).length);
  });
});

// Owner 2026-12-16: Load to Stock → From Purchase is 640 px wide, full height minus equal margins, centred.
describe("compact picker dialog", () => {
  it("is 640 px wide and fills the height minus 24 px top and bottom", () => {
    const out = renderToStaticMarkup(createElement(PickerDialog, { titleId: "t", title: "Add From Purchase", onClose: vi.fn(), size: "compact" }));
    expect(out).toContain("w-[min(640px,calc(var(--app-vw)_-_32px))]");
    expect(out).toContain("h-[calc(var(--app-vh)_-_48px)]");
    expect(out).toContain("items-center justify-center");
    expect(out).not.toContain("lg:px-14");
  });

  it("From Purchase uses it", () => {
    expect(readFileSync("src/features/load-to-stock/components/purchase-line-picker.tsx", "utf8")).toContain('<PickerDialog size="compact"');
  });
});

// Owner 2026-12-16: picker modals have Stone code · Location · Stone · Color · Clarity dropdowns.
describe("picker filter dropdowns", () => {
  type Row = { stoneCode: string; location: string; stone: string; color: string; clarity: string | null };
  const defs = stoneFilterDefs<Row>((row) => row);
  const rows: Row[] = [
    { stoneCode: "A1", location: "BKK", stone: "Ruby", color: "Red", clarity: "VVS" },
    { stoneCode: "B2", location: "BKK", stone: "Sapphire", color: "Blue", clarity: null },
    { stoneCode: "C3", location: "HK", stone: "Ruby", color: "Pink", clarity: "VS" },
  ];

  it("lists the five dropdowns in design order", () => {
    expect(defs.map((def) => def.label)).toEqual(["Stone code", "Location", "Stone", "Color", "Clarity"]);
  });

  it("offers distinct non-empty values, sorted", () => {
    expect(pickerFilterOptions(rows, defs[1]!)).toEqual(["BKK", "HK"]);
    expect(pickerFilterOptions(rows, defs[4]!)).toEqual(["VS", "VVS"]);
  });

  it("ANDs filters and ORs values within one filter", () => {
    expect(filterPickerRows(rows, defs, {}).length).toBe(3);
    expect(filterPickerRows(rows, defs, { stone: ["Ruby"] }).map((row) => row.stoneCode)).toEqual(["A1", "C3"]);
    expect(filterPickerRows(rows, defs, { stone: ["Ruby"], location: ["HK"] }).map((row) => row.stoneCode)).toEqual(["C3"]);
    expect(filterPickerRows(rows, defs, { color: ["Red", "Blue"] }).map((row) => row.stoneCode)).toEqual(["A1", "B2"]);
  });

  it("shows the label, or Label · n once values are ticked", () => {
    const menu = (selected: string[]) => renderToStaticMarkup(createElement(PickerFilterMenu, { label: "Stone", options: ["Ruby"], selected, onChange: vi.fn() }));
    expect(menu([])).toContain(">Stone<");
    expect(menu(["Ruby"])).toContain("Stone · 1");
  });

  it.each([
    "src/features/trade-document/memo-stock-modal.tsx",
    "src/features/load-to-stock/components/purchase-line-picker.tsx",
    "src/features/memo-out-return/components/MemoOutstandingModal.tsx",
    "src/features/merge-split/components/own-stock-picker.tsx",
    "src/features/purchase/components/purchase-pickers.tsx",
    "src/features/sale/components/sale-pickers.tsx",
  ])("%s uses the filter dropdowns", (path) => {
    expect(readFileSync(path, "utf8")).toContain("stoneFilterDefs<");
  });

  it("the picker table paints its scrollbar gutter (no white strip beside the header)", () => {
    const src = readFileSync("src/features/trade-document/picker-ui.tsx", "utf8");
    expect(src).toContain("useHeadBand(scroll)");
    expect(src).toContain('className="gms-head-band min-h-0 flex-1 overflow-auto"');
  });
});

// Owner 2026-12-16: filtering must not make the picker columns jump (Cer type moved); widths are kept from the first rows.
describe("picker columns stay put while filtering", () => {
  it("freezes header widths once, when the first rows show", () => {
    const src = readFileSync("src/features/trade-document/picker-ui.tsx", "utf8");
    expect(src).toContain("useSteadyColumns(scroll)");
    expect(src).toContain('if (frozen.current || !box || !box.querySelector("tbody input[type=checkbox]")) return;');
    expect(src).toContain("cell.style.minWidth = `${cell.offsetWidth}px`");
  });
});

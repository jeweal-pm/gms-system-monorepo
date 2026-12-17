import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PickerDialog, PickerToolbar } from "@/features/trade-document/picker-ui";
import { activeFilterCount, AddFilterMenu, chipValueText, filterPickerRows, PickerFilterChips, pickerFilterOptions, stoneFilterDefs } from "@/features/trade-document/picker-filters";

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

// Owner 2026-12-16: the 640 px From Purchase modal was dropped; it is the same size as the other pickers again.
describe("From Purchase picker size", () => {
  it("uses the standard picker dialog size", () => {
    expect(readFileSync("src/features/load-to-stock/components/purchase-line-picker.tsx", "utf8")).toContain("<PickerDialog titleId={titleId}");
    const out = renderToStaticMarkup(createElement(PickerDialog, { titleId: "t", title: "Add From Purchase", onClose: vi.fn() }));
    expect(out).toContain("w-[min(1632px,calc(var(--app-vw)_-_48px))]");
    expect(out).not.toContain("640px");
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

  // Owner 2026-12-16 (reui filters reference): one Add Filter button; each active filter is a chip.
  const fields = [{ key: "stone", label: "Stone", options: ["Ruby", "Sapphire"] }, { key: "color", label: "Color", options: ["Red"] }];

  it("the filter button is icon-only; with filters on it turns active with a count badge", () => {
    const button = (picked: Record<string, string[]>) => renderToStaticMarkup(createElement(AddFilterMenu, { fields, picked, onChange: vi.fn() }));
    expect(button({})).toContain('aria-label="Add filter"');
    expect(button({})).not.toContain(">Add Filter<");
    expect(button({})).not.toContain("data-active");
    const on = button({ stone: ["Ruby"], color: ["Red"] });
    expect(on).toContain('aria-label="Filter, 2 active"');
    expect(on).toContain("data-active");
    expect(on).toContain(">2</span>");
    // Owner 2026-12-16: the count sits centred in the badge (the Thai font has tall ascent/descent).
    expect(on).toContain("[text-box:trim-both_cap_alphabetic]");
    expect(activeFilterCount(fields, { stone: [], color: ["Red"] })).toBe(1);
  });

  it("shows a chip per active filter: field · is any of · values · remove", () => {
    const html = (picked: Record<string, string[]>) => renderToStaticMarkup(createElement(PickerFilterChips, { fields, picked, onChange: vi.fn() }));
    expect(html({})).not.toContain("is any of");
    const chips = html({ stone: ["Ruby", "Sapphire"] });
    expect(chips).toContain("is any of");
    expect(chips).toContain("2 selected");
    expect(chips).toContain('aria-label="Remove Stone filter"');
    expect(chips).not.toContain("Remove Color filter");
    expect(html({ color: ["Red"] })).toContain(">is<");
  });

  it("names a single picked value, else counts them", () => {
    expect(chipValueText(["Ruby"])).toBe("Ruby");
    expect(chipValueText(["Ruby", "Pink"])).toBe("2 selected");
  });

  it("puts the filter button at the right end and the chips on a row under the search", () => {
    const src = readFileSync("src/features/trade-document/picker-ui.tsx", "utf8");
    expect(src.indexOf("{filter.button}")).toBeGreaterThan(src.indexOf("<ReportDateRange"));
    expect(src).toContain('{filter?.chips && <div className="mt-3">{filter.chips}</div>}');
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

/** Owner 2026-12-16: Clear All in every picker toolbar clears search, dates, filters and ticked rows in one click. */
describe("picker Clear All", () => {
  it("is enabled only when there is something to clear", async () => {
    const { pickerToolbarDirty } = await import("@/features/trade-document/picker-ui");
    expect(pickerToolbarDirty({})).toBe(false);
    expect(pickerToolbarDirty({ search: "  " })).toBe(false);
    expect(pickerToolbarDirty({ search: "ruby" })).toBe(true);
    expect(pickerToolbarDirty({ from: "2026-12-01" })).toBe(true);
    expect(pickerToolbarDirty({ filters: 1 })).toBe(true);
    expect(pickerToolbarDirty({ selected: 2 })).toBe(true);
  });

  it("renders in the toolbar, disabled when clean, and resets every part", async () => {
    const { PickerToolbar } = await import("@/features/trade-document/picker-ui");
    const search = { value: "", onChange: vi.fn(), placeholder: "Search", label: "Search" };
    const clean = renderToStaticMarkup(createElement(PickerToolbar, { search }));
    expect(clean).toMatch(/<button type="button" disabled=""[^>]*>Clear All<\/button>/);
    const dirty = renderToStaticMarkup(createElement(PickerToolbar, { search: { ...search, value: "ruby" } }));
    expect(dirty).not.toMatch(/disabled=""[^>]*>Clear All</);
    const src = readFileSync("src/features/trade-document/picker-ui.tsx", "utf8");
    for (const call of ['search.onChange("")', 'dates?.onFrom("")', 'dates?.onTo("")', "filter?.clear()", "selection?.onClear()"]) expect(src).toContain(call);
    expect(readFileSync("src/features/trade-document/picker-filters.tsx", "utf8")).toContain("clear: () => setPicked({})");
  });
});

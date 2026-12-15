import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Owner 2026-12-15: an open main row stays under the header while its sub-rows scroll, then gives way to the next one.
describe("sticky main rows of expandable report tables", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("globals.css pins open main rows under the header, pushed by --gms-push", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("tr[data-group-open] > :is(td, th) {");
    expect(css).toContain("top: calc(var(--gms-sticky-top, 0px) - var(--gms-push, 0px));");
  });

  it("the hook sets the header height and each open row's push from its group end", () => {
    const hook = read("src/features/trade-document/use-sticky-groups.ts");
    expect(hook).toContain('box.style.setProperty("--gms-sticky-top"');
    expect(hook).toContain("Math.max(0, headBottom - zoom + rowHeight - groupBottom) / zoom");
    expect(hook).toContain('!last.nextElementSibling.hasAttribute("data-group-head")');
  });

  it.each([
    "src/features/memo-outstanding-vendor/components/outstanding-table.tsx",
    "src/features/os-payable/components/os-payable-table.tsx",
    "src/features/os-receivable/components/os-receivable-table.tsx",
  ])("%s marks main rows and uses the hook", (path) => {
    const source = read(path);
    expect(source).toContain('data-group-head="" data-group-open={open ? "" : undefined}');
    expect(source).toMatch(/useStickyGroups\((boxRef|band)\);/);
  });
});

describe("no seam, no gutter strip (owner 2026-12-15)", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  it("sticky rows tuck 1 px under the header, measured from the scrollport top", () => {
    const hook = read("src/features/trade-document/use-sticky-groups.ts");
    expect(hook).toContain("Math.max(0, Math.floor(headHeight) - 1)");
    expect(hook).toContain("box.getBoundingClientRect().top + box.clientTop * zoomNow");
  });
  it("the frame clips the scroll box's vertical gutter", () => {
    expect(read("src/features/trade-document/table-row.ts")).toContain('REPORT_TABLE_FRAME = "overflow-hidden rounded-gms-md border bg-gms-surface"');
    expect(read("src/features/trade-document/use-head-band.ts")).toContain("box.style.marginRight = gutter > 0 ?");
  });
});

// Owner 2026-12-15: User & Permission — an open group row sticks under Select All while its sub-menus scroll by.
describe("permission matrix sticky group rows", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("the hook supports a page-scrolled table with a fixed sticky top", () => {
    const hook = read("src/features/trade-document/use-sticky-groups.ts");
    expect(hook).toContain("page?: { top: number; head: string }");
    expect(hook).toContain('box.querySelector(pageHead ?? "thead")');
    expect(hook).toContain("found instanceof HTMLTableRowElement ? (found.cells[0] ?? found) : found");
    expect(hook).toContain("pageTop === undefined ? box : document");
  });

  it("group rows are marked; open groups stick at 177 px under Select All", () => {
    const matrix = read("src/features/user-permission/components/permission-matrix.tsx");
    expect(matrix).toContain('const STICKY_GROUP = { top: 177, head: "tr[data-select-all]" } as const;');
    expect(matrix).toContain("useStickyGroups(wrapRef, STICKY_GROUP);");
    expect(matrix).toContain('data-group-open={isCollapsed || count === 0 ? undefined : ""}');
    expect(matrix).toContain('<tr data-select-all="" className="bg-gms-surface-muted">');
    expect(matrix).toContain('data-group-head={nested ? undefined : ""}');
  });
});

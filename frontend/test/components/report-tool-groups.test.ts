import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToolGroups } from "@/features/memo-outstanding-vendor/components/filter-bar";
import { SubtasksIcon } from "@/components/ui/report-icons";

// Owner 2026-12-15: report actions = Show subtasks + Customize view | Print + Excel | Refresh, a divider between groups.
describe("report toolbar groups", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("puts one divider between each group present and none for a missing one", () => {
    const html = renderToStaticMarkup(createElement(ToolGroups, { groups: [createElement("b", { key: 1 }), false, createElement("i", { key: 2 }), createElement("u", { key: 3 })] }));
    expect(html.split("data-tool-divider").length - 1).toBe(2);
    expect(html).toMatch(/<b><\/b><span[^>]*data-tool-divider[^>]*><\/span><i><\/i><span[^>]*data-tool-divider[^>]*><\/span><u><\/u>/);
  });

  it("the Show subtasks icon is the owner's SVG in the text colour", () => {
    const svg = renderToStaticMarkup(createElement(SubtasksIcon));
    expect(svg).toContain('viewBox="0 0 16 16"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('d="M1.33301 10.6665H9.33301"');
    expect(read("src/features/memo-outstanding-vendor/components/filter-bar.tsx")).toContain("<SubtasksIcon />");
  });

  it("both report toolbars use the groups", () => {
    const vendor = read("src/features/memo-outstanding-vendor/components/filter-bar.tsx");
    // Show subtasks and Customize view share one group (no divider between them, owner design).
    expect(vendor).toMatch(/<div key="view" className="flex items-center gap-1">\s*<SubtasksMenu mode=\{mode\} onMode=\{onMode\} \/>\s*<IconButton ref=\{customizeRef\} label="Customize view"/);
    expect(vendor).not.toContain("ListTree");
    expect(read("src/features/stock-card/components/parts.tsx")).toContain("<ToolGroups");
  });

  it("every report page: title on the grey page, the body in one white card", async () => {
    const { REPORT_PAGE, REPORT_CARD } = await import("@/features/trade-document/table-row");
    expect(REPORT_PAGE).toBe("min-h-full space-y-4 bg-gms-page p-4 sm:p-6");
    expect(REPORT_CARD).toBe("space-y-4 rounded-gms-lg bg-gms-surface p-4 sm:p-6");
    for (const path of [
      "src/features/memo-outstanding-vendor/components/memo-outstanding-vendor-page.tsx",
      "src/features/stock-card/components/stock-card-list-page.tsx",
      "src/features/stock-card/components/stock-card-detail-page.tsx",
      "src/features/stock-value/components/stock-value-list-page.tsx",
      "src/features/stock-value/components/stock-value-detail-page.tsx",
      "src/features/aging-stock/components/aging-stock-list-page.tsx",
      "src/features/os-payable/components/os-payable-list-page.tsx",
      "src/features/os-receivable/components/os-receivable-list-page.tsx",
    ]) {
      const page = read(path);
      expect(page, path).toContain("<div className={REPORT_PAGE}>");
      expect(page, path).toMatch(/className=\{(REPORT_CARD|`\$\{REPORT_CARD\} print:hidden`)\}/);
    }
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Owner 2026-12-17: a Split group (main) row keeps "+ Split" and the trash in the locked Amount / More cells — opaque,
 * the row's #F9F9F9 — so they stay pinned with the locked columns and the scrolling text never shows through.
 */
describe("Split group rows pin their actions in the locked columns", () => {
  for (const file of ["src/features/merge-split/components/result-table.tsx", "src/features/load-to-stock/components/split-group-row.tsx"]) {
    it(file, () => {
      const source = readFileSync(file, "utf8");
      expect(source).toContain('<td colSpan={columns - 2} className="px-3 py-3">');
      expect(source).toContain('<td data-group-split className="gms-end2 bg-[#F9F9F9] px-3 py-3 text-right">');
      expect(source).toContain('<td data-group-remove className="gms-end bg-[#F9F9F9] px-3 py-3">');
      const split = source.indexOf("data-group-split");
      expect(source.indexOf("<Plus className=\"size-4\" /> {tx(\"Split\")}", split)).toBeGreaterThan(split);
      expect(source.indexOf("<Trash2 className=\"size-4\" />", split)).toBeGreaterThan(source.indexOf("data-group-remove"));
    });
  }
});

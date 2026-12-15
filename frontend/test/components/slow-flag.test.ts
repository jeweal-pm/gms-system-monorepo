import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SLOW_LOAD_MS } from "@/components/ui/use-slow-flag";

// Owner 2026-12-15 (flicker): picking a row in a Master Code list keeps the current form until the next record has
// loaded; the skeleton shows only when that load takes longer than SLOW_LOAD_MS.
describe("Master Code pages do not flash the skeleton between records", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("the hook turns on after the delay and resets in its cleanup", () => {
    expect(SLOW_LOAD_MS).toBe(300);
    const hook = read("src/components/ui/use-slow-flag.ts");
    expect(hook).toContain("const timer = setTimeout(() => setSlow(true), delayMs);");
    expect(hook).toContain("setSlow(false);");
    expect(hook).toContain("return active && slow;");
  });

  it.each([
    "src/features/vendor/vendor-page.tsx",
    "src/features/customer/customer-page.tsx",
    "src/features/currency/currency-page.tsx",
    "src/features/location-master/location-master-page.tsx",
    "src/features/stone-master/stone-master-page.tsx",
  ])("%s keeps the form (inert) while loading and shows the skeleton only when slow", (path) => {
    const page = read(path);
    expect(page).toContain("const pendingDetail = selectedId !== null && !loaded && !detail.isError;");
    expect(page).toContain("const slowDetail = useSlowFlag(pendingDetail);");
    expect(page).toContain("|| (pendingDetail && !slowDetail);");
    expect(page).toMatch(/\{slowDetail && [(<]/);
    expect(page).toContain("inert={pendingDetail}");
    expect(page).not.toContain("{selectedId !== null && !loaded && !detail.isError && ");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** UT-NAV-CRUMB-01 (owner 2026-11-13): the breadcrumb row under the top bar uses the page colour #F9F9F9. */
describe("breadcrumb row", () => {
  it("UT-NAV-CRUMB-01 is 36 px (owner design 2026-11-30) on bg-gms-page (#F9F9F9) with no line under it (Setup design 2026-11-13)", () => {
    const shell = readFileSync("src/features/home/app-shell.tsx", "utf8");
    const row = shell.slice(shell.indexOf("function ShellBreadcrumbs"), shell.indexOf("function AppShellSkeleton"));
    expect(row).toContain("flex h-9 shrink-0 items-center bg-gms-page px-4 py-2 md:px-6");
    expect(row).not.toContain("bg-gms-surface");
    expect(row).not.toContain("border-b");
    expect(readFileSync("src/app/globals.css", "utf8")).toMatch(/--color-gms-page:\s*#f9f9f9;/i);
  });
});

describe("UT-BREADCRUMB-TYPE (owner Figma 2026-12-04)", () => {
  it("12 px / 16 px, current page 500 #1C252E", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/features/home/breadcrumbs.tsx", "utf8");
    expect(src).toContain('<ol className="flex min-w-0 items-center gap-2 text-xs leading-4">');
    expect(src).toContain('className="truncate text-xs leading-4 font-medium text-[#1C252E]"');
  });
});

describe("UT-NAV-CRUMB-02 Approve panel in the shell (sources 01/02, owner 2026-12-14)", () => {
  it("the shell draws the Approve panel beside the sidebar, before the tab bar column; the page no longer does", () => {
    const shell = readFileSync("src/features/home/app-shell.tsx", "utf8");
    const panelAt = shell.indexOf("<ShellApprovePanel pathname={pathname} />");
    expect(panelAt).toBeGreaterThan(shell.indexOf("</aside>"));
    expect(panelAt).toBeLessThan(shell.indexOf("tabs={<ShellTabBar />}"));
    expect(shell).toContain("pathname.startsWith(`${APPROVE_HREF}/`) && <ShellApprovePanel");
    const page = readFileSync("src/features/approve-center/components/ApproveCenterPage.tsx", "utf8");
    expect(page).not.toContain("<ApprovePanel");
    expect(readFileSync("src/features/approve-center/components/ApprovePanel.tsx", "utf8")).toContain("export function ShellApprovePanel");
  });
});

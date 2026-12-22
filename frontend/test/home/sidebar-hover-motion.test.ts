import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-04: sidebar labels and their icons spring up together on hover. */
describe("UT-NAV-HOVER-MOTION", () => {
  it("labels and icons carry the motion classes; CSS lifts both 2 px with a slight overshoot, none for reduced motion", () => {
    const sidebar = readFileSync("src/features/home/sidebar.tsx", "utf8");
    const disclosure = readFileSync("src/features/home/sidebar-disclosure.tsx", "utf8");
    expect(sidebar).toContain('<NavLabel label={item.label} stage={item.stage} className="gms-nav-label truncate" />');
    expect(sidebar).toContain('className="gms-nav-icon shrink-0"');
    expect(disclosure.match(/gms-nav-label/g)).toHaveLength(2);
    expect(disclosure).toContain('<Icon aria-hidden size={SIDEBAR_ICON_SIZE} strokeWidth={1.5} className="gms-nav-icon shrink-0" />');
    // The disclosure chevron keeps its own centring transform.
    expect(disclosure).not.toMatch(/<Chevron[^>]*gms-nav-icon/);
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(":is(a, button):hover > :is(.gms-nav-label, .gms-nav-icon) { transform: translateY(-2px); }");
    expect(css).toContain("cubic-bezier(0.34, 1.56, 0.64, 1)");
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ :is\(\.gms-nav-label, \.gms-nav-icon\) \{ transition: none; \}/);
  });
});

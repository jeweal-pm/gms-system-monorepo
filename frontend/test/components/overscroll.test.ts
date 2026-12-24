import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-18: Apple devices must not rubber-band the page or the tables. */
describe("overscroll bounce", () => {
  const css = readFileSync("src/app/globals.css", "utf8");

  it("the page never bounces; sideways-scrolling boxes stop at their left / right edge", () => {
    expect(css).toContain("html, body { overscroll-behavior: none; }");
    expect(css).toContain(".overflow-auto, .overflow-x-auto, .overflow-scroll, .overflow-x-scroll { overscroll-behavior-x: none; }");
  });

  it("owner 2026-12-24: not on every element — overflow-hidden cells swallowed the wheel over the item table's unlocked columns", () => {
    expect(css).not.toMatch(/\*\s*\{\s*overscroll-behavior/);
    expect(css).not.toContain("html, body, * { overscroll-behavior: none; }");
  });
});

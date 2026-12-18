import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-18: Apple devices must not rubber-band the page or the tables. */
describe("overscroll bounce", () => {
  it("every scroll box (page, tab pane, tables, modals) stops at its edge", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("html, body, * { overscroll-behavior: none; }");
  });
});

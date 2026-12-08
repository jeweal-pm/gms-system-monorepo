import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-04: one checkbox look for the whole project (globals.css). */
describe("UT-CHECKBOX-LOOK", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  it("default radius 4, 1.538 px #EDEDED border, white; hover #006A70; ticked #006A70 fill", () => {
    expect(css).toContain("border: 1.538px solid #EDEDED;");
    expect(css).toContain("border-radius: 4px;");
    expect(css).toContain('input[type="checkbox"]:hover:not(:disabled):not([aria-disabled="true"]) { border-color: #006A70; }');
    expect(css).toContain("input[type=\"checkbox\"]:indeterminate { border-color: #006A70; background-color: #006A70; }");
  });
  it("disabled ticks are grey #A9A9A9", () => {
    expect(css).toMatch(/:disabled:checked \{[^}]*%23A9A9A9/);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("locked fields (owner 2026-12-14)", () => {
  it("disabled inputs / textareas show no caret and take no selection; read-only ones hide the caret", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("@layer base { :is(input, textarea):disabled { caret-color: transparent; user-select: none; -webkit-user-select: none; } :is(input, textarea)[readonly] { caret-color: transparent; } }");
  });

  it("TextField in view mode is a real disabled input (no focus on click)", () => {
    const source = readFileSync("src/components/ui/outlined-field.tsx", "utf8");
    expect(source).toContain("disabled={disabled || readOnly}");
  });
});

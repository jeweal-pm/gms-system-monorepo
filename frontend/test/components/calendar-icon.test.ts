import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CalendarIcon } from "@/components/ui/report-icons";

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : [];
  });

/** Owner 2026-12-17: one calendar icon on the whole website (Doc Date, Due Date, Start → Due ranges). */
describe("calendar icon", () => {
  it("draws the owner's 16 px calendar in currentColor", () => {
    const svg = renderToStaticMarkup(createElement(CalendarIcon));
    expect(svg).toContain('viewBox="0 0 16 16"');
    expect(svg).toContain('d="M10.6666 1.33333V3.99999M5.33325 1.33333V3.99999"');
    expect(svg).toContain('d="M2 6.66667H14"');
    expect(svg).toContain('stroke="currentColor"');
  });

  it("the date field uses it in #1C252E, and no page draws a lucide calendar", () => {
    const dateInput = readFileSync("src/components/ui/date-input.tsx", "utf8");
    expect(dateInput).toContain('{icon ?? <CalendarIcon className="size-4" />}');
    expect(dateInput).toContain("-translate-y-1/2 text-gms-text\"");
    for (const file of sources("src")) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/import \{[^}]*\bCalendar(Days|Range|Check|Clock)?\b[^}]*\} from "lucide-react"/);
    }
  });
});

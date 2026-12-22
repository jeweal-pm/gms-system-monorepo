import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("account menu", () => {
  it("first item is Setup and opens the Setup page", () => {
    const source = readFileSync("src/features/home/account-menu.tsx", "utf8").replace(/\r\n/g, "\n");
    expect(source).toMatch(/<Link href="\/setup" role="menuitem".*className=\{linkItemClass\}>\n\s+\{t\("setup"\)\}\n\s+<\/Link>/);
    expect(source).not.toContain("/settings/profile");
    expect(source).not.toMatch(/>\s*Settings\s*</);
  });
});

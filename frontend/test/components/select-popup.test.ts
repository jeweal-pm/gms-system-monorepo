import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listHost, listPlace, nextEnabled, selectItems } from "@/components/ui/select-popup";

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : name.endsWith(".tsx") ? [path] : [];
  });

const option = (value: string, label: string, disabled = false) => ({ value, label, text: label, disabled }) as HTMLOptionElement;

/** Owner 2026-12-17: no browser (OS) dropdown list anywhere — every select opens the website's own list. */
describe("SelectPopup", () => {
  it("lists the select's options without the disabled empty placeholder", () => {
    const items = selectItems({ options: [option("", "Select", true), option("1", "January"), option("2", "February", true)] as unknown as HTMLOptionsCollection });
    expect(items).toEqual([
      { value: "1", label: "January", disabled: false },
      { value: "2", label: "February", disabled: true },
    ]);
  });

  it("arrow keys skip disabled rows and stop at the ends", () => {
    const items = [
      { value: "a", label: "A", disabled: false },
      { value: "b", label: "B", disabled: true },
      { value: "c", label: "C", disabled: false },
    ];
    expect(nextEnabled(items, 0, 1)).toBe(2);
    expect(nextEnabled(items, 2, -1)).toBe(0);
    expect(nextEnabled(items, 2, 1)).toBe(2);
    expect(nextEnabled(items, -1, 1)).toBe(0);
  });

  it("mounts the open list outside transformed rows: open dialog / popover, un-zoomed sidebar, else body (stone code bug 2026-12-24)", () => {
    const body = { tag: "body" };
    const at = (host: unknown) => ({ closest: (selector: string) => { expect(selector).toBe("dialog[open], [popover], .gms-unzoom"); return host; }, ownerDocument: { body } }) as unknown as Element;
    const dialog = { tag: "dialog" };
    expect(listHost(at(dialog))).toBe(dialog);
    expect(listHost(at(null))).toBe(body);
  });

  it("opens below the select, or above when the window has less room below", () => {
    expect(listPlace({ top: 100, bottom: 136, left: 40, width: 115 }, 900)).toEqual({ placement: "below", left: 40, width: 115, top: 144, maxHeight: 320 });
    expect(listPlace({ top: 800, bottom: 836, left: 40, width: 115 }, 900)).toEqual({ placement: "above", left: 40, width: 115, bottom: 108, maxHeight: 320 });
  });

  it("every native <select> on the website is followed by SelectPopup", () => {
    for (const file of sources("src")) {
      const source = readFileSync(file, "utf8");
      const closes = source.match(/<\/select>/g)?.length ?? 0;
      if (!closes) continue;
      expect(source.match(/<\/select>\s*<SelectPopup \/>/g)?.length ?? 0, file).toBe(closes);
    }
  });

  it("uses the website's dropdown list look (SelectMenu) and fires a normal change event", () => {
    const source = readFileSync("src/components/ui/select-popup.tsx", "utf8");
    expect(source).toContain("rounded-gms-lg border border-gms-border bg-gms-surface py-2");
    expect(source).toContain("shadow-gms-overlay");
    expect(source).toContain("px-5 py-2.5 text-[length:calc(15px+var(--gms-text-step))]");
    expect(source).toContain('el.dispatchEvent(new Event("change", { bubbles: true }));');
  });
});

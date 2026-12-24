import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEXT_SIZE,
  readTextSize,
  saveTextSize,
  TEXT_SIZE_INIT_SCRIPT,
  TEXT_SIZE_STORAGE_KEY,
} from "@/lib/text-size";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const fakeStorage = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
};
const fakeRoot = () => {
  const attrs: Record<string, string> = {};
  return { attrs, setAttribute: (k: string, v: string) => void (attrs[k] = v) } as unknown as HTMLElement & { attrs: Record<string, string> };
};

describe("text size storage", () => {
  it("defaults to small when nothing is saved, the value is invalid, or storage is missing", () => {
    expect(DEFAULT_TEXT_SIZE).toBe("small");
    expect(readTextSize(fakeStorage())).toBe("small");
    expect(readTextSize(fakeStorage({ [TEXT_SIZE_STORAGE_KEY]: "huge" }))).toBe("small");
    expect(readTextSize(null)).toBe("small");
    expect(readTextSize({ getItem: () => { throw new Error("blocked"); }, setItem: () => undefined })).toBe("small");
  });
  it("reads a saved size", () => {
    expect(readTextSize(fakeStorage({ "gms.textSize": "large" }))).toBe("large");
    expect(readTextSize(fakeStorage({ "gms.textSize": "medium" }))).toBe("medium");
  });
  it("saves the size and sets data-text-size on the root", () => {
    const storage = fakeStorage();
    const root = fakeRoot();
    saveTextSize("medium", storage, root);
    expect(storage.data["gms.textSize"]).toBe("medium");
    expect(root.attrs["data-text-size"]).toBe("medium");
  });
  it("still applies when storage throws", () => {
    const root = fakeRoot();
    saveTextSize("large", { getItem: () => null, setItem: () => { throw new Error("full"); } }, root);
    expect(root.attrs["data-text-size"]).toBe("large");
  });
  it("the inline script reads the same key and falls back to small", () => {
    expect(TEXT_SIZE_INIT_SCRIPT).toContain('"gms.textSize"');
    expect(TEXT_SIZE_INIT_SCRIPT).toContain('"small"');
    const run = (stored: string | null) => {
      const attrs: Record<string, string> = {};
      new Function("localStorage", "document", TEXT_SIZE_INIT_SCRIPT)(
        { getItem: () => stored },
        { documentElement: { setAttribute: (k: string, v: string) => void (attrs[k] = v) } },
      );
      return attrs["data-text-size"];
    };
    expect(run("large")).toBe("large");
    expect(run("medium")).toBe("medium");
    expect(run("bogus")).toBe("small");
    expect(run(null)).toBe("small");
  });
});

describe("text size wiring", () => {
  it("the menu sits between the language flag and the bell", () => {
    const source = read("src/features/home/topbar.tsx");
    const flag = source.indexOf("<LanguageMenu");
    const size = source.indexOf("<TextSizeMenu");
    const bell = source.indexOf("<NotificationsBell");
    expect(flag).toBeLessThan(size);
    expect(size).toBeLessThan(bell);
  });
  it("the menu is an accessible radio menu that saves the choice", () => {
    const source = read("src/features/home/text-size-menu.tsx");
    expect(source).toContain('role="menuitemradio"');
    expect(source).toContain("aria-haspopup=\"menu\"");
    expect(source).toContain('event.key === "Escape"');
    expect(source).toContain("saveTextSize(size)");
  });
  it("the root layout applies the saved size before first paint", () => {
    expect(read("src/app/layout.tsx")).toContain("TEXT_SIZE_INIT_SCRIPT");
  });
  it("globals.css steps 0 / 2 / 4 px, forces 0 in print, and scales the tokens", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(":root { --gms-text-step: 0px; }");
    expect(css).toContain(':root[data-text-size="medium"] { --gms-text-step: 2px; }');
    expect(css).toContain(':root[data-text-size="large"] { --gms-text-step: 4px; }');
    expect(css).toMatch(/@media print \{ :root, :root\[data-text-size\] \{ --gms-text-step: 0px; \} \}/);
    expect(css).toContain("--text-gms-body: calc(14px + var(--gms-text-step));");
    expect(css).toContain("--text-sm--line-height: calc(20px + var(--gms-text-step));");
    expect(css).not.toMatch(/font-size: \d+px/);
  });
  it("has English and Thai labels", () => {
    const en = JSON.parse(read("messages/en.json")).textSize;
    const th = JSON.parse(read("messages/th.json")).textSize;
    expect([en.small, en.medium, en.large]).toEqual(["Small", "Medium", "Large"]);
    expect(th.menu).toBe("ขนาดตัวอักษร");
    expect([th.small, th.medium, th.large]).toEqual(["เล็ก", "กลาง", "ใหญ่"]);
    expect(th.note).toBe("เปลี่ยนขนาดตัวอักษรทุกหน้า หน้าพิมพ์ยังใช้ขนาดเดิม");
  });
});

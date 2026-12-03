import { describe, expect, it } from "vitest";
import { createViewStore, DEFAULT_VIEW, hideAllColumns, isShown, LOCKED_COLUMNS, parseViewPrefs, setColumnShown, showAllColumns, VIEW_STORAGE_KEY, viewLists } from "@/features/aging-stock/view-prefs";

describe("UT-AG-05 view prefs (FE-AG-008)", () => {
  it("key, locked columns and switchable ones", () => {
    expect(VIEW_STORAGE_KEY).toBe("gms.aging-stock.view.v1");
    expect(LOCKED_COLUMNS).toEqual(["Stock ID", "Load date", "Stone code", "Aging", "Balance"]);
    expect(viewLists(DEFAULT_VIEW).shown.map((column) => column.key)).toEqual(["loadNo", "account", "details"]);
  });

  it("parses defensively and keeps column order", () => {
    expect(parseViewPrefs(null)).toBe(DEFAULT_VIEW);
    expect(parseViewPrefs("{bad")).toBe(DEFAULT_VIEW);
    expect(parseViewPrefs('{"hidden":["details","nope","loadNo","loadNo"]}')).toEqual({ hidden: ["loadNo", "details"] });
  });

  it("toggles, hide all, show all", () => {
    const hidden = setColumnShown(DEFAULT_VIEW, "account", false);
    expect(isShown(hidden, "account")).toBe(false);
    expect(isShown(setColumnShown(hidden, "account", true), "account")).toBe(true);
    expect(hideAllColumns().hidden).toHaveLength(3);
    expect(showAllColumns().hidden).toEqual([]);
  });

  it("persists per browser and tolerates storage failure", () => {
    const map = new Map<string, string>();
    const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
    const store = createViewStore(() => storage);
    let calls = 0;
    store.subscribe(() => calls++);
    store.write({ hidden: ["loadNo"] });
    expect(map.get(VIEW_STORAGE_KEY)).toBe('{"hidden":["loadNo"]}');
    expect(store.read()).toEqual({ hidden: ["loadNo"] });
    expect(store.read()).toBe(store.read());
    expect(calls).toBe(1);

    const blocked = () => {
      throw new Error("blocked");
    };
    const broken = createViewStore(() => ({ getItem: blocked, setItem: blocked }));
    broken.write({ hidden: ["account"] });
    expect(broken.read()).toEqual({ hidden: ["account"] });
  });
});

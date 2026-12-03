import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { OsPayableViewPanel } from "@/features/os-payable/components/view-panel";
import { createViewStore, DEFAULT_VIEW, hideAllColumns, isShown, LOCKED_COLUMNS, parseViewPrefs, setColumnShown, showAllColumns, VIEW_STORAGE_KEY, viewLists } from "@/features/os-payable/view-prefs";

/** UT-OP-09 (FE-OP-009): Customize view prefs per browser. */
describe("UT-OP-09 view prefs", () => {
  it("parses stored JSON, drops unknown keys, malformed gives defaults", () => {
    expect(parseViewPrefs(null)).toBe(DEFAULT_VIEW);
    expect(parseViewPrefs("{bad")).toBe(DEFAULT_VIEW);
    expect(parseViewPrefs(JSON.stringify({ hidden: ["status", "amount", "date", "status"] }))).toEqual({ hidden: ["date", "status"] });
  });

  it("toggles, hide / show all; locked columns are fixed", () => {
    const hidden = setColumnShown(DEFAULT_VIEW, "paid", false);
    expect(isShown(hidden, "paid")).toBe(false);
    expect(setColumnShown(hidden, "paid", true)).toEqual({ hidden: [] });
    expect(hideAllColumns().hidden).toEqual(["date", "lines", "paid", "status"]);
    expect(showAllColumns()).toEqual({ hidden: [] });
    expect(viewLists(hidden).hidden.map((column) => column.key)).toEqual(["paid"]);
    expect(LOCKED_COLUMNS).toEqual(["Document", "Vendor", "Due date", "Amount", "Balance"]);
  });

  it("persists under its own key; storage failure is tolerated in memory", () => {
    const data = new Map<string, string>();
    const store = createViewStore(() => ({ getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }));
    const listener = vi.fn();
    store.subscribe(listener);
    store.write({ hidden: ["status"] });
    expect(data.get(VIEW_STORAGE_KEY)).toBe('{"hidden":["status"]}');
    expect(VIEW_STORAGE_KEY).toBe("gms.os-payable.view.v1");
    expect(store.read()).toEqual({ hidden: ["status"] });
    expect(listener).toHaveBeenCalled();
    const blocked = createViewStore(() => ({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    }));
    blocked.write({ hidden: ["date"] });
    expect(blocked.read()).toEqual({ hidden: ["date"] });
  });

  it("panel lists the locked and switchable columns", () => {
    const markup = renderToStaticMarkup(createElement(OsPayableViewPanel, { open: false, prefs: { hidden: ["status"] }, onChange: vi.fn(), onClose: vi.fn(), returnFocus: { current: null } }));
    expect(markup).toContain("Customize view");
    expect(markup).toContain("Due date");
    expect(markup).toContain("Line summary");
    expect(markup).toContain("Hidden in table");
  });
});

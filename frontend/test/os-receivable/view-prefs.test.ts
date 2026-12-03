import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { OsReceivableViewPanel } from "@/features/os-receivable/components/view-panel";
import { createViewStore, DEFAULT_VIEW, hideAllColumns, isShown, LOCKED_COLUMNS, parseViewPrefs, setColumnShown, showAllColumns, VIEW_STORAGE_KEY, viewLists } from "@/features/os-receivable/view-prefs";

/** UT-OR-09 (FE-OR-009): Customize view prefs per browser. */
describe("UT-OR-09 view prefs", () => {
  it("parses stored JSON, drops unknown keys, malformed gives defaults", () => {
    expect(parseViewPrefs(null)).toBe(DEFAULT_VIEW);
    expect(parseViewPrefs("{bad")).toBe(DEFAULT_VIEW);
    expect(parseViewPrefs(JSON.stringify({ hidden: ["status", "amount", "date", "status"] }))).toEqual({ hidden: ["date", "status"] });
  });

  it("toggles, hide / show all; locked columns are fixed", () => {
    const hidden = setColumnShown(DEFAULT_VIEW, "received", false);
    expect(isShown(hidden, "received")).toBe(false);
    expect(setColumnShown(hidden, "received", true)).toEqual({ hidden: [] });
    expect(hideAllColumns().hidden).toEqual(["date", "lines", "received", "status"]);
    expect(showAllColumns()).toEqual({ hidden: [] });
    expect(viewLists(hidden).hidden.map((column) => column.key)).toEqual(["received"]);
    expect(LOCKED_COLUMNS).toEqual(["Document", "Customer", "Due date", "Amount", "Balance"]);
  });

  it("persists under its own key; storage failure is tolerated in memory", () => {
    const data = new Map<string, string>();
    const store = createViewStore(() => ({ getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }));
    const listener = vi.fn();
    store.subscribe(listener);
    store.write({ hidden: ["status"] });
    expect(data.get(VIEW_STORAGE_KEY)).toBe('{"hidden":["status"]}');
    expect(VIEW_STORAGE_KEY).toBe("gms.os-receivable.view.v1");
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
    const markup = renderToStaticMarkup(createElement(OsReceivableViewPanel, { open: false, prefs: { hidden: ["status"] }, onChange: vi.fn(), onClose: vi.fn(), returnFocus: { current: null } }));
    expect(markup).toContain("Customize view");
    expect(markup).toContain("Due date");
    expect(markup).toContain("Line summary");
    expect(markup).toContain("Hidden in table");
  });
});

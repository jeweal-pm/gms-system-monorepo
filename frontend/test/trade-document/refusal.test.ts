import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { autoHides, noticeToast, refusalToast, showStoredCopy, TOAST_MS, useDocumentToast } from "@/features/trade-document/refusal";

/**
 * UT-INV-20261204-002-E2 (INV-20261204-002 E-2): a refused write keeps its message on screen and the page shows the stored
 * copy, never the unsaved edit.
 */
describe("UT-E2-01 document toast", () => {
  it("a notice closes by itself; a refusal stays until it is closed", () => {
    expect(noticeToast("Saved SL-5")).toEqual({ message: "Saved SL-5", sticky: false });
    expect(noticeToast(null)).toBeNull();
    expect(noticeToast("")).toBeNull();
    expect(refusalToast("SL-5 can't be changed: its items are used in Receivable 6.")).toEqual({ message: "SL-5 can't be changed: its items are used in Receivable 6.", sticky: true });
    expect(autoHides(noticeToast("Refreshed"))).toBe(true);
    expect(autoHides(refusalToast("refused"))).toBe(false);
    expect(autoHides(null)).toBe(false);
    expect(TOAST_MS).toBe(3000);
  });

  it("useDocumentToast starts with the handed-over notice, read once", () => {
    const initial = vi.fn(() => "Saved SL-5");
    let seen: string | null = "unset";
    function Probe() {
      seen = useDocumentToast(initial).toast;
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    expect(seen).toBe("Saved SL-5");
    expect(initial).toHaveBeenCalledTimes(1);
  });
});

describe("UT-E2-02 showStoredCopy", () => {
  it("puts the stored values back, then switches to view", () => {
    const order: string[] = [];
    const stored = { ref: "MT-2026-12-04-E2E" };
    const reset = vi.fn(() => order.push("reset"));
    showStoredCopy(stored, { reset }, () => order.push("view"));
    expect(reset).toHaveBeenCalledWith(stored);
    expect(order).toEqual(["reset", "view"]);
  });

  it("a page without a stored copy only switches to view", () => {
    const reset = vi.fn();
    const toView = vi.fn();
    showStoredCopy(undefined, { reset }, toView);
    expect(reset).not.toHaveBeenCalled();
    expect(toView).toHaveBeenCalledTimes(1);
  });
});

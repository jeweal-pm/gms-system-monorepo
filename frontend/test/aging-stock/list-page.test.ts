import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agingPage } from "./fixtures";

/** UT-AG-08 (FE-AG-002/006/007): list page states with the router and the data hooks replaced. */
const h = vi.hoisted(() => ({
  search: "",
  access: undefined as undefined | { view: boolean; print: boolean; excel: boolean; loadView: boolean },
  rows: {} as Record<string, unknown>,
  optionsError: null as unknown,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/report/aging-stock",
  useSearchParams: () => new URLSearchParams(h.search),
}));

vi.mock("@/features/aging-stock/api", async (original) => ({
  ...(await original<typeof import("@/features/aging-stock/api")>()),
  useAgingStockAccess: () => h.access,
  useAgingStockRows: () => h.rows,
  useAgingStockOptions: () => ({ data: { locations: ["Showroom"] }, isPending: false, error: h.optionsError }),
  useRefreshAgingStock: () => async () => {},
}));

vi.mock("@/features/aging-stock/components/print-view", async (original) => ({
  ...(await original<typeof import("@/features/aging-stock/components/print-view")>()),
  AgingStockPrintView: ({ children }: { children: ReactNode }) => createElement("div", { "data-print": "" }, children),
}));

const { AgingStockListPage } = await import("@/features/aging-stock/components/aging-stock-list-page");
const { InventoryApiError } = await import("@/lib/inventory-client");

const render = () => renderToStaticMarkup(createElement(AgingStockListPage));
const viewer = { view: true, print: false, excel: false, loadView: false };
const ok = (data = agingPage()) => ({ data, isPending: false, isError: false, error: null });

beforeEach(() => {
  h.search = "";
  h.access = viewer;
  h.rows = ok();
  h.optionsError = null;
});

describe("UT-AG-08 list page states", () => {
  it("access: loading, then no access without VIEW", () => {
    h.access = undefined;
    expect(render()).toContain("Loading…");
    h.access = { ...viewer, view: false };
    expect(render()).toContain("You don&#x27;t have access to Aging Stock");
  });

  it("toolbar: title, search placeholder, location, Load date range, Excel disabled, print hidden without PRINT", () => {
    const markup = render();
    expect(markup).toContain(">Aging Stock</h1>");
    expect(markup).toContain('placeholder="Search stock ID, stone code, load no. or account"');
    expect(markup).toContain("All locations");
    expect(markup).toContain('aria-label="Load date"');
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain("Excel export isn&#x27;t available yet");
    expect(markup).not.toContain("Print current page");
    expect(markup).not.toContain("data-print");
  });

  it("with PRINT: the print icon and the print view of the current page", () => {
    h.access = { ...viewer, print: true };
    const markup = render();
    expect(markup).toContain("Print current page");
    expect(markup).toContain("data-print");
    expect(markup).toContain("Current page");
  });

  it("loading skeleton, empty, filtered empty with Clear filters", () => {
    h.rows = { data: undefined, isPending: true, isError: false, error: null };
    expect(render()).toContain('aria-label="Loading aging stock"');
    h.rows = ok(agingPage([]));
    expect(render()).toContain("No stock to show.");
    h.search = "q=zzz";
    const filtered = render();
    expect(filtered).toContain("No stock matches these filters.");
    expect(filtered).toContain("Clear filters");
  });

  it("error banner with Retry; FORBIDDEN shows the no-access text", () => {
    h.rows = { data: undefined, isPending: false, isError: true, error: new InventoryApiError(503, "AGING_STOCK_BUSY", "busy") };
    const markup = render();
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Retry");
    h.rows = { data: undefined, isPending: false, isError: true, error: new InventoryApiError(403, "PERMISSION_DENIED", "no") };
    expect(render()).toContain("You don&#x27;t have access to Aging Stock");
  });

  it("rows render with the pager", () => {
    const markup = render();
    expect(markup).toContain("250012");
    expect(markup).toMatch(/Showing/);
  });
});

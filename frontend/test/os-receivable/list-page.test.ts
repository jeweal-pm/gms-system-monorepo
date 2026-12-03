import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { osPage } from "./fixtures";

/** UT-OR-06/07/08 (FE-OR-003/005/008): toolbar, page states and print / Excel, with the router and the data hooks replaced. */
const h = vi.hoisted(() => ({
  search: "",
  access: undefined as undefined | { view: boolean; print: boolean; excel: boolean; saleView: boolean; receivableView: boolean },
  rows: {} as Record<string, unknown>,
  rowsEnabled: [] as boolean[],
  optionsError: null as unknown,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/account/account-outstanding/receivable",
  useSearchParams: () => new URLSearchParams(h.search),
}));

vi.mock("@/features/os-receivable/api", async (original) => ({
  ...(await original<typeof import("@/features/os-receivable/api")>()),
  useOsReceivableAccess: () => h.access,
  useOsReceivableRows: (_state: unknown, enabled: boolean) => {
    h.rowsEnabled.push(enabled);
    return h.rows;
  },
  useOsReceivableOptions: () => ({ data: { companyCurrency: "THB", customers: [] }, isPending: false, isError: false, error: h.optionsError, refetch: vi.fn() }),
  useSaleReceivables: () => ({ data: undefined, isFetching: false, isError: false, refetch: vi.fn() }),
  useRefreshOsReceivable: () => async () => {},
}));

vi.mock("@/features/os-receivable/components/print-view", async (original) => ({
  ...(await original<typeof import("@/features/os-receivable/components/print-view")>()),
  OsReceivablePrintView: ({ children }: { children: ReactNode }) => createElement("div", { "data-print": "" }, children),
}));

const { OsReceivableListPage } = await import("@/features/os-receivable/components/os-receivable-list-page");
const { InventoryApiError } = await import("@/lib/inventory-client");

const render = () => renderToStaticMarkup(createElement(OsReceivableListPage));
const viewer = { view: true, print: false, excel: false, saleView: false, receivableView: false };
const ok = (data = osPage()) => ({ data, isPending: false, isError: false, error: null });

beforeEach(() => {
  h.search = "";
  h.access = viewer;
  h.rows = ok();
  h.rowsEnabled = [];
  h.optionsError = null;
});

describe("UT-OR-07 page states", () => {
  it("access: loading, then the no-access text without VIEW", () => {
    h.access = undefined;
    expect(render()).toContain("Loading…");
    h.access = { ...viewer, view: false };
    expect(render()).toContain("You don&#x27;t have access to O/S Receivable.");
  });

  it("title, no KPI cards, table and pager", () => {
    const markup = render();
    expect(markup).toContain(">O/S Receivable</h1>");
    expect(markup).toContain('aria-label="O/S Receivable"');
    expect(markup).toContain('aria-label="Pagination"');
    expect(markup).not.toContain("Grand total");
  });

  it("loading skeleton, empty, filtered empty with Clear filters", () => {
    h.rows = { data: undefined, isPending: true, isError: false, error: null };
    expect(render()).toContain('aria-label="Loading O/S Receivable"');
    h.rows = ok(osPage([]));
    expect(render()).toContain("No sales waiting for payment.");
    h.search = "status=overdue";
    const filtered = render();
    expect(filtered).toContain("No sales match these filters.");
    expect(filtered).toContain("Clear filters");
  });

  it("error banner with Retry; busy text; PERMISSION_DENIED shows no access", () => {
    h.rows = { data: undefined, isPending: false, isError: true, error: new InventoryApiError(503, "OS_RECEIVABLE_BUSY", "busy") };
    const markup = render();
    expect(markup).toContain("The report is busy. Try again in a moment.");
    expect(markup).toContain("Retry");
    h.rows = { data: undefined, isPending: false, isError: true, error: new Error("x") };
    expect(render()).toContain("Couldn&#x27;t load O/S Receivable. Try again.");
    h.rows = { data: undefined, isPending: false, isError: true, error: new InventoryApiError(403, "PERMISSION_DENIED", "no") };
    expect(render()).toContain("You don&#x27;t have access to O/S Receivable.");
  });
});

describe("UT-OR-06 toolbar", () => {
  it("search placeholder, status with counts, customers, Doc date range", () => {
    const markup = render();
    expect(markup).toContain('placeholder="Search sale no., customer, stone code"');
    expect(markup).toContain("Not settled (3)");
    expect(markup).toContain("Overdue (1)");
    expect(markup).toContain("Due in 7 days (0)");
    expect(markup).toContain("All customers");
    expect(markup).toContain('aria-label="Doc date"');
  });

  it("a bad date range shows its problem and the list is not requested", () => {
    h.search = "from=2026-02-01&to=2026-01-01";
    h.rows = { data: undefined, isPending: true, isError: false, error: null };
    const markup = render();
    expect(markup).toContain("Start must be on or before Due.");
    expect(h.rowsEnabled.at(-1)).toBe(false);
  });
});

describe("UT-OR-08 print and Excel", () => {
  it("Excel disabled with its reason; Print hidden without PRINT", () => {
    const markup = render();
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain("Excel export isn&#x27;t available yet");
    expect(markup).not.toContain("Print current page");
    expect(markup).not.toContain("data-print");
  });

  it("with PRINT: print icon and the current-page print view", () => {
    h.access = { ...viewer, print: true };
    const markup = render();
    expect(markup).toContain("Print current page");
    expect(markup).toContain("data-print");
    expect(markup).toContain("Current page");
  });
});

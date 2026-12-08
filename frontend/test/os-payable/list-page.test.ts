import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { osPage } from "./fixtures";

/** UT-OP-06/07/08 (FE-OP-003/005/008): toolbar, page states and print / Excel, with the router and the data hooks replaced. */
const h = vi.hoisted(() => ({
  search: "",
  access: undefined as undefined | { view: boolean; print: boolean; excel: boolean; purchaseView: boolean; payableView: boolean },
  rows: {} as Record<string, unknown>,
  rowsEnabled: [] as boolean[],
  optionsError: null as unknown,
  optionsRange: [] as unknown[],
}));

const OPTIONS_DATA = { companyCurrency: "THB", vendors: [] };

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/account/account-outstanding/payable",
  useSearchParams: () => new URLSearchParams(h.search),
}));

vi.mock("@/features/os-payable/api", async (original) => ({
  ...(await original<typeof import("@/features/os-payable/api")>()),
  useOsPayableAccess: () => h.access,
  useOsPayableRows: (_state: unknown, enabled: boolean) => {
    h.rowsEnabled.push(enabled);
    return h.rows;
  },
  useOsPayableOptions: (range: unknown) => {
    h.optionsRange.push(range);
    return { data: OPTIONS_DATA, isPending: false, isError: false, error: h.optionsError, refetch: vi.fn() };
  },
  usePurchasePayables: () => ({ data: undefined, isFetching: false, isError: false, refetch: vi.fn() }),
  useRefreshOsPayable: () => async () => {},
}));

vi.mock("@/features/os-payable/components/print-view", async (original) => ({
  ...(await original<typeof import("@/features/os-payable/components/print-view")>()),
  OsPayablePrintView: ({ children }: { children: ReactNode }) => createElement("div", { "data-print": "" }, children),
}));

const { OsPayableListPage } = await import("@/features/os-payable/components/os-payable-list-page");
const { gatewayError } = await import("../partner/helpers");

const render = () => renderToStaticMarkup(createElement(OsPayableListPage));
const viewer = { view: true, print: false, excel: false, purchaseView: false, payableView: false };
const ok = (data = osPage()) => ({ data, isPending: false, isError: false, error: null });

beforeEach(() => {
  h.search = "";
  h.access = viewer;
  h.rows = ok();
  h.rowsEnabled = [];
  h.optionsError = null;
  h.optionsRange = [];
});

describe("UT-OP-07 page states", () => {
  it("access: loading, then the no-access text without VIEW", () => {
    h.access = undefined;
    expect(render()).toContain("Loading…");
    h.access = { ...viewer, view: false };
    expect(render()).toContain("You don&#x27;t have access to O/S Payable.");
  });

  it("title, no KPI cards, table and pager", () => {
    const markup = render();
    expect(markup).toContain(">O/S Payable</h1>");
    expect(markup).toContain('aria-label="O/S Payable"');
    expect(markup).toContain('aria-label="Pagination"');
    expect(markup).not.toContain("Grand total");
  });

  it("loading skeleton, empty, filtered empty with Clear filters", () => {
    h.rows = { data: undefined, isPending: true, isError: false, error: null };
    expect(render()).toContain('aria-label="Loading O/S Payable"');
    h.rows = ok(osPage([]));
    expect(render()).toContain("No purchases waiting for payment.");
    h.search = "status=overdue";
    const filtered = render();
    expect(filtered).toContain("No purchases match these filters.");
    expect(filtered).toContain("Clear filters");
  });

  it("error banner with Retry; busy text; PERMISSION_DENIED shows no access", () => {
    h.rows = { data: undefined, isPending: false, isError: true, error: gatewayError({ domainCode: "OS_PAYABLE_BUSY", httpStatus: 503, code: "SERVICE_UNAVAILABLE", details: { retryAfterSeconds: 2 } }) };
    const markup = render();
    expect(markup).toContain("The report is busy. Try again in a moment.");
    expect(markup).toContain("Retry");
    h.rows = { data: undefined, isPending: false, isError: true, error: new Error("x") };
    expect(render()).toContain("Couldn&#x27;t load O/S Payable. Try again.");
    h.rows = { data: undefined, isPending: false, isError: true, error: gatewayError({ domainCode: "PERMISSION_DENIED", httpStatus: 403, code: "FORBIDDEN" }) };
    expect(render()).toContain("You don&#x27;t have access to O/S Payable.");
  });
});

describe("UT-OP-06 toolbar", () => {
  it("search placeholder, status with counts, vendors, Doc date range", () => {
    const markup = render();
    expect(markup).toContain('placeholder="Search purchase no., vendor, stone code"');
    expect(markup).toContain("Not settled (3)");
    expect(markup).toContain("Overdue (1)");
    expect(markup).toContain("Due in 7 days (0)");
    expect(markup).toContain("All vendors");
    expect(markup).toContain('aria-label="Due date"');
    expect(markup).toContain('placeholder="Due from"');
    expect(markup).toContain('placeholder="Due to"');
    for (const preset of ["This week", "Next 7 days", "This month", "Next month"]) expect(markup).not.toContain(`>${preset}</button>`);
    expect(markup).not.toContain('value="settled"');
    expect(markup).not.toContain('value="notSettled"');
    expect(h.optionsRange.at(-1)).toBeNull();
  });

  it("rev 2: with a range the status reads All in range and offers Not settled / Settled; options get the range", () => {
    h.search = "dueFrom=2026-12-01&dueTo=2026-12-31&status=settled";
    const markup = render();
    expect(markup).toContain("All in range (3)");
    expect(markup).toContain("Settled (0)");
    expect(markup).toContain('value="notSettled"');
    expect(markup).toContain('value="01/12/2026"');
    expect(h.optionsRange.at(-1)).toEqual({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(h.rowsEnabled.at(-1)).toBe(true);
  });

  it("rev 2: one date alone shows Choose both dates. and the list still loads without the range", () => {
    h.search = "dueFrom=2026-12-01";
    const markup = render();
    expect(markup).toContain("Choose both dates.");
    expect(h.rowsEnabled.at(-1)).toBe(true);
    expect(h.optionsRange.at(-1)).toBeNull();
  });

  it("a bad date range shows its problem and the list is not requested", () => {
    h.search = "dueFrom=2026-02-01&dueTo=2026-01-01";
    h.rows = { data: undefined, isPending: true, isError: false, error: null };
    const markup = render();
    expect(markup).toContain("Due from must be on or before Due to.");
    expect(h.rowsEnabled.at(-1)).toBe(false);
  });
});

describe("UT-OP-08 print and Excel", () => {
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

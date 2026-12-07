import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DaybookHostContext, DaybookPanel, type DaybookState } from "@/features/trade-document/daybook/daybook-panel";
import { DaybookPrintContent } from "@/features/trade-document/daybook/daybook-print";
import { DAYBOOK, DEFAULT_FILTERS, printRows, type DaybookConfig, type DaybookCounts, type DaybookFilters } from "@/features/trade-document/daybook/model";
import { daybookController, daybookStore } from "@/features/trade-document/daybook/use-daybook";
import { documentAccess, DocumentDaybook } from "@/features/trade-document/document-api";
import { flowDot } from "@/features/trade-document/flow-status";

/** daybook-filters FE-DB-002/004/005/006 (UT-DB-05…08): the Daybook panel, PRINT gating and the printed report. */

vi.mock("next/link", async () => {
  const { createElement: h } = await import("react");
  return { default: ({ href, children, ...rest }: { href: string; children: unknown }) => h("a", { href, ...rest }, children as never) };
});

const item = (n: number, patch: Partial<DaybookState["items"][number]> = {}) => ({
  id: `d${n}`,
  docNo: `GMS-000000${n}`,
  docDate: "2026-10-19",
  status: "PENDING_APPROVAL",
  name: "Royal Crown Jewelers",
  grandTotal: "100",
  currency: "USD",
  ...patch,
});
const state = (items = [item(1), item(2), item(3)], patch: Partial<DaybookState> = {}): DaybookState => ({ isPending: false, isError: false, items, ...patch });
const COUNTS: DaybookCounts = { counts: { DRAFT: 0, PENDING_APPROVAL: 5, REVISION_REQUESTED: 2, APPROVED: 3, REJECTED: 1 }, total: 11 };

function controller(config: DaybookConfig, { filters = DEFAULT_FILTERS, selected = [] as string[], canPrint = true, requireApproval = true } = {}) {
  return daybookController(config, { filters, selected }, { canPrint, requireApproval, now: new Date("2026-12-04T03:00:00Z"), setFilters: vi.fn(), dispatch: vi.fn() });
}

function render(element: ReactElement, onClose: (() => void) | undefined = () => undefined, partySource?: unknown) {
  return renderToStaticMarkup(createElement(DaybookHostContext.Provider, { value: { onClose, partySource } }, element));
}

const panel = (props: Partial<Parameters<typeof DaybookPanel>[0]> & { daybook?: ReturnType<typeof controller> }) =>
  createElement(DaybookPanel, { state: state(), href: (id: string) => `/x/${id}`, dot: (status: string) => flowDot(status, true), counts: { data: COUNTS, isError: false }, ...props });

beforeEach(() => daybookStore.reset());

describe("FE-DB-002 DocumentAccess.print", () => {
  it("reads <leaf>:PRINT and leaves the other flags as they were", () => {
    expect(documentAccess({ isSuperAdmin: false, permissions: ["sale:VIEW", "sale:PRINT"] }, "sale")).toEqual({ view: true, add: false, edit: false, delete: false, approve: false, print: true });
    expect(documentAccess({ isSuperAdmin: false, permissions: ["sale:VIEW"] }, "sale").print).toBe(false);
    expect(documentAccess({ isSuperAdmin: true, permissions: [] }, "sale").print).toBe(true);
  });
});

describe("UT-DB-05 DaybookPanel", () => {
  it("header without subtitle, close button, filter row with the party label per document", () => {
    const html = render(panel({ daybook: controller(DAYBOOK.quotation) }));
    expect(html).toContain(">Daybook</h2>");
    expect(html).toContain('aria-label="Close"');
    expect(html).not.toContain("Chronological daybook");
    expect(html).toContain('aria-label="Doc date: All dates"');
    expect(html).toContain('aria-label="Party: All customers"');
    expect(html).toContain('aria-label="Sort: Newest"');
    expect(render(panel({ daybook: controller(DAYBOOK.purchase) }))).toContain('aria-label="Party: All vendors"');
  });

  it("hides the party filter on documents without a party", () => {
    for (const config of [DAYBOOK.mergeSplit, DAYBOOK.stockTransfer, DAYBOOK.stockAdjustment]) {
      const html = render(panel({ daybook: controller(config) }));
      expect(html).not.toContain('aria-label="Party');
      expect(html).toContain('aria-label="Doc date: All dates"');
    }
  });

  it("the party filter shows the chosen party from the host's options", () => {
    const filters: DaybookFilters = { ...DEFAULT_FILTERS, partyId: "c1" };
    const html = render(panel({ daybook: controller(DAYBOOK.quotation, { filters }) }), undefined, { customers: [{ id: "c1", code: "C1", name: "Siam Fine" }] });
    expect(html).toContain('aria-label="Party: C1 · Siam Fine"');
  });

  it("status chips with counts (only when > 0), aria-pressed and the off style", () => {
    const html = render(panel({ daybook: controller(DAYBOOK.quotation, { filters: { ...DEFAULT_FILTERS, off: ["reject"] } }) }));
    expect(html).toContain('role="group" aria-label="Status filter"');
    expect(html).toMatch(/aria-pressed="false" aria-label="Reject, 1 document"[^>]*line-through/);
    expect(html).toMatch(/aria-pressed="true" aria-label="Awaiting, 7 documents"/);
    expect(html).toContain("Awaiting 7</button>");
    expect(html).toMatch(/aria-label="Draft, 0 documents"[^>]*>.*Draft<\/button>/);
  });

  it("\"{n} documents\" from the counts of the selected statuses", () => {
    expect(render(panel({ daybook: controller(DAYBOOK.quotation) }))).toContain(">11 documents<");
    const onlyApproved = controller(DAYBOOK.quotation, { filters: { ...DEFAULT_FILTERS, off: ["reject", "awaiting", "draft"] } });
    expect(render(panel({ daybook: onlyApproved }))).toContain(">3 documents<");
    const onlyReject = controller(DAYBOOK.quotation, { filters: { ...DEFAULT_FILTERS, off: ["awaiting", "approve", "draft"] } });
    expect(render(panel({ daybook: onlyReject }))).toContain(">1 document<");
  });

  it("rows: checkbox, dot with its name, doc no., party, dd/mm/yy, no #n; Revise note kept", () => {
    const html = render(panel({ daybook: controller(DAYBOOK.quotation), state: state([item(1, { status: "REVISION_REQUESTED", note: "Wrong weight" })]) }));
    expect(html).toContain('aria-label="Select GMS-0000001"');
    expect(html).toContain('role="img" aria-label="Revise"');
    expect(html).toContain(">GMS-0000001<");
    expect(html).toContain(">Royal Crown Jewelers<");
    expect(html).toContain(">19/10/26<");
    expect(html).toContain(">Wrong weight<");
    expect(html).not.toContain(">#1<");
    expect(html).toContain('href="/x/d1"');
  });

  it("empty state with the Daybook icon; every chip off shows it without a list", () => {
    const empty = render(panel({ daybook: controller(DAYBOOK.quotation), state: state([]) }));
    expect(empty).toContain('viewBox="0 0 48 48"');
    expect(empty).toContain("No results found.");
    expect(empty).toContain('aria-label="Doc date: All dates"');
    const allOff = controller(DAYBOOK.quotation, { filters: { ...DEFAULT_FILTERS, off: ["reject", "awaiting", "approve", "draft"] } });
    expect(allOff.enabled).toBe(false);
    const html = render(panel({ daybook: allOff, state: state([item(1)], { isPending: true }) }));
    expect(html).toContain("No results found.");
    expect(html).not.toContain("GMS-0000001");
  });

  it("loading and error keep the filters; a failed Load more keeps the rows", () => {
    expect(render(panel({ daybook: controller(DAYBOOK.sale), state: state([], { isPending: true }) }))).toContain("Loading…");
    const failed = render(panel({ daybook: controller(DAYBOOK.sale), state: state([], { isError: true, errorMessage: "Couldn't load sales. Try again." }), counts: { isError: true } }));
    expect(failed).toContain("Couldn&#x27;t load sales. Try again.");
    expect(failed).toContain('aria-label="Doc date: All dates"');
    expect(failed).toContain('aria-label="Awaiting, 0 documents"');
    const more = render(panel({ daybook: controller(DAYBOOK.sale), state: state([item(1)], { isError: true, hasMore: true }) }));
    expect(more).toContain("GMS-0000001");
    expect(more).toContain("Couldn&#x27;t load more. Try again.");
    expect(more).toContain("Load more");
  });

  it("footer: \"n selected\", Clear and Print report; selected rows tinted; Select all indeterminate", () => {
    const html = render(panel({ daybook: controller(DAYBOOK.quotation, { selected: ["d1", "d3"] }) }));
    expect(html).toContain(">2 selected<");
    expect(html).toContain("Clear");
    expect(html).toContain("Print report");
    expect(html.match(/bg-\[#E6F1F1\]/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Select all" aria-checked="mixed"');
    expect(render(panel({ daybook: controller(DAYBOOK.quotation) }))).not.toContain("Print report");
  });

  it("at the cap further rows are disabled with the cap tooltip", () => {
    const ids = Array.from({ length: 100 }, (_, i) => `s${i}`);
    const html = render(panel({ daybook: controller(DAYBOOK.quotation, { selected: ids }), state: state([item(1)]) }));
    expect(html).toMatch(/aria-label="Select GMS-0000001"[^>]*disabled=""[^>]*title="Up to 100 documents per report"/);
  });

  it("without a controller it is the plain list (older callers)", () => {
    const html = renderToStaticMarkup(createElement(DocumentDaybook, { plural: "sales", href: (id: string) => id, state: state([item(1)]) }));
    expect(html).toContain(">GMS-0000001<");
    expect(html).not.toContain('aria-label="Close"');
    expect(html).not.toContain("Select all");
    expect(html).not.toContain("Status filter");
  });
});

describe("UT-DB-06 no Active / Deleted toggle", () => {
  it("no config renders one", () => {
    for (const config of Object.values(DAYBOOK)) {
      const html = render(panel({ daybook: controller(config) }));
      expect(html).not.toMatch(/Active|Deleted/);
    }
  });
});

describe("UT-DB-07 PRINT gating", () => {
  it("no checkboxes, Select all or footer without PRINT", () => {
    const html = render(panel({ daybook: controller(DAYBOOK.quotation, { canPrint: false, selected: ["d1"] }) }));
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain("Select all");
    expect(html).not.toContain("Print report");
    expect(html).toContain(">GMS-0000001<");
  });
});

describe("UT-DB-08 print view", () => {
  const items = [item(3, { status: "APPROVED", grandTotal: "1234.5" }), item(1, { name: "Siam Fine", grandTotal: null, currency: null })];

  it("title, scope line and the columns of a document with a party", () => {
    const rows = printRows(items, ["d1", "d3"], { hasGrandTotal: true, pricePlaces: 2, requireApproval: true });
    const html = renderToStaticMarkup(createElement(DaybookPrintContent, { config: DAYBOOK.quotation, rows, scope: ["This month", "All statuses", "2 documents"], printedAt: "4 Dec 2026, 10:00" }));
    expect(html).toContain("Quotation Daybook");
    expect(html).toContain("Selected documents · This month · All statuses · 2 documents");
    for (const head of ["#", "Doc No.", "Doc date", "Customer", "Status", "Grand total"]) expect(html).toContain(`>${head}</th>`);
    expect(html.indexOf("GMS-0000003")).toBeLessThan(html.indexOf("GMS-0000001"));
    expect(html).toContain(">1,234.50 USD<");
    expect(html).toContain(">19/10/2026<");
    expect(html).toContain(">Approved<");
  });

  it("documents without a party print Details and no Grand total", () => {
    const rows = printRows(items, ["d1"], { hasGrandTotal: false, pricePlaces: 2, requireApproval: true });
    const html = renderToStaticMarkup(createElement(DaybookPrintContent, { config: DAYBOOK.stockAdjustment, rows, scope: [], printedAt: "" }));
    expect(html).toContain("Stock Adjustment Daybook");
    expect(html).toContain(">Details</th>");
    expect(html).not.toContain("Grand total");
    expect(renderToStaticMarkup(createElement(DaybookPrintContent, { config: DAYBOOK.payable, rows, scope: [], printedAt: "" }))).toContain(">Vendor</th>");
  });
});

describe("UT-DB-09 rail layout on every Daybook page", () => {
  const src = (path: string) => readFileSync(join(process.cwd(), "src/features", path), "utf8");
  const pages = [
    "quotation/components/QuotationForm.tsx",
    "trade-document/document-form.tsx",
    "memo-receive/components/MemoReceiveForm.tsx",
    "purchase-order/components/PurchaseOrderForm.tsx",
    "load-to-stock/components/LoadToStockPage.tsx",
    "merge-split/components/MergeSplitPage.tsx",
    "stock-transfer-location/components/StockTransferLocationPage.tsx",
    "stock-adjustment/components/StockAdjustmentPage.tsx",
    "payable/components/PayablePage.tsx",
    "receivable/components/ReceivablePage.tsx",
  ];

  it.each(pages)("%s opens the panel in the card's slot, not the old overlay", (page) => {
    const source = src(page);
    expect(source).toContain("<RailPanelSlot");
    expect(source).toContain("<RailButtons");
    expect(source).not.toContain("absolute top-4 right-16 bottom-4 z-30 w-[440px]");
    expect(source).not.toContain("fixed top-20 right-6 bottom-6");
    expect(source).not.toContain("Chronological daybook");
  });

  it("the row editor still hides the panel and the rail on the item pages", () => {
    for (const page of pages.slice(0, 4)) expect(src(page)).toMatch(/railPanel && editorIndex === null && \(\s*<RailPanelSlot/);
    for (const page of pages.slice(4, 6)) expect(src(page)).toMatch(/rail && !panelOpen && \(\s*<RailPanelSlot/);
  });

  it("Payable / Receivable get a Daybook-only rail column", () => {
    for (const page of pages.slice(8)) expect(src(page)).toContain('panels={["daybook"]}');
  });

  it("every Daybook passes its filters and counts", () => {
    const callers = [
      "quotation/components/rail/RightRail.tsx",
      "reserve/components/ReservePage.tsx",
      "memo-out/components/MemoOutPage.tsx",
      "memo-out-return/components/MemoOutReturnPage.tsx",
      "memo-return/components/MemoReturnPage.tsx",
      "purchase/components/PurchasePage.tsx",
      "memo-receive/components/MemoReceiveForm.tsx",
      "purchase-order/components/PurchaseOrderForm.tsx",
      "sale/components/SalePage.tsx",
      ...pages.slice(4),
    ];
    expect(callers).toHaveLength(15);
    for (const page of callers) {
      const source = src(page);
      expect(source, page).toMatch(/daybook=\{(daybook|filters)\}/);
      expect(source, page).toContain("counts={counts}");
    }
  });
});

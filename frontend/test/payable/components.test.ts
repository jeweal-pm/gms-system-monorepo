import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dec } from "@/features/quotation/lib/decimal";
import { addMethod, typeAmount } from "@/features/payable/form";
import { PayableTable } from "@/features/payable/components/payable-table";
import { PaymentMethodsPanel } from "@/features/payable/components/payment-methods-panel";
import { SlipAttachment, SlipChip } from "@/features/payable/components/slip-attachment";
import {
  DEFAULT_FILTERS,
  EMPTY_TEXT,
  FILTERED_EMPTY_TEXT,
  LOAD_ERROR,
  nextSort,
  OutstandingBody,
  OutstandingPayableDialog,
  outstandingInput,
  RANGE_ERROR,
  rangeError,
  visibleRows,
} from "@/features/payable/components/outstanding-payable-dialog";
import { createMasterTrpcClient, masterTrpc } from "@/lib/master-trpc";
import { BANK_ACCOUNTS, bank, cash, outstandingRow, tableRow, usdRow, VENDOR_ID } from "./fixtures";

/** IT-PA-02…05 (FE-PA-004/005/008/009): static renders of the payable components and their view-model helpers. */

const decoded = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
const render = (element: ReactElement) => decoded(renderToStaticMarkup(element));
const noop = () => undefined;

describe("IT-PA-03 payable table", () => {
  const table = (props: Partial<ComponentProps<typeof PayableTable>>) =>
    render(createElement(PayableTable, { rows: [], companyCurrency: "THB", readOnly: false, errors: new Map(), today: "2026-12-01", onPaidChange: noop, onRemarkChange: noop, onRemove: noop, ...props }));

  it("empty state text; no checkbox column", () => {
    const html = table({});
    expect(html).toContain("No data");
    expect(html).toContain("Choose a Vendor above, then Outstanding Payable lists what is still open.");
    expect(html).not.toContain('type="checkbox"');
  });
  it("rows: Paid 0.00, Balance 'left to pay' / 'settled', overdue, original-currency line, remove, Total row", () => {
    const usd = { ...tableRow({ key: "u", docNo: "PUGMS2609002", currency: "USD", rate: "34.000000", outstandingDoc: "1200.00", paidAmount: "40800.00" }) };
    const html = table({ rows: [tableRow(), usd] });
    expect(html).toContain('value="0.00"');
    expect(html).toContain("left to pay");
    expect(html).toContain("settled");
    expect(html).toContain("01/10/26 · due 31/10/26");
    expect(html).toContain("31 d overdue");
    expect(html).toContain("1,200.00 USD @ 34.00");
    expect(html).toContain('aria-label="Remove PUGMS2609001"');
    expect(html).toContain("Total");
    expect(html).toContain("81,600.00");
    expect(html).toContain('placeholder="Remark"');
  });
  it("error row on Save: red background and message tied to the input", () => {
    const html = table({ rows: [tableRow({ paidAmount: "" })], errors: new Map([[0, "Enter the amount paid."]]) });
    expect(html).toContain("bg-[#FDECEC]");
    expect(html).toContain("Enter the amount paid.");
    expect(html).toMatch(/aria-invalid="true"[^>]*aria-describedby="payable-row-row-1-error"|aria-describedby="payable-row-row-1-error"[^>]*aria-invalid="true"/);
  });
  it("view mode: no remove, Paid as text, PU links to the purchase, Remark '–'", () => {
    const html = table({ rows: [tableRow({ paidAmount: "40800" })], readOnly: true });
    expect(html).not.toContain("Remove PUGMS2609001");
    expect(html).toContain('href="/purchase-order/purchase/00000000-0000-4000-8000-000000000001"');
    expect(html).toContain("40,800.00");
    expect(html).toContain("–");
  });
});

describe("IT-PA-04 payment methods panel", () => {
  const panel = (props: Partial<ComponentProps<typeof PaymentMethodsPanel>>) =>
    render(createElement(PaymentMethodsPanel, { payments: [bank()], grandTotal: dec("0"), currency: "THB", readOnly: false, failed: false, errors: new Map(), onChange: noop, onToast: noop, ...props }));

  it("locked at Grand Total 0: notice, disabled Bank block, no Add method", () => {
    const html = panel({});
    expect(html).toContain("Payment Methods open once the Grand Total is more than 0. Choose the vendor, then add Purchase No. lines with Outstanding Payable.");
    expect(html).toMatch(/<fieldset disabled=""/);
    expect(html).not.toContain("Add method");
  });
  it("one method follows the Grand Total; Bank account select + Date & Time + Attach Slip", () => {
    const html = panel({ grandTotal: dec("40800"), bankAccounts: { accounts: BANK_ACCOUNTS, status: "ready", onRetry: noop, canOpenCompanyProfile: true } });
    expect(html).toContain(">40,800.00<");
    expect(html).toContain('value="40,800.00"');
    // company-bank-accounts: the free-text Bank became a select of the Company Profile accounts.
    expect(html).not.toContain('placeholder="e.g. KBank"');
    expect(html).toContain('name="payments.0.bankAccountId"');
    expect(html).toContain("KBank · Acc. no. 052-1-23456-7");
    expect(html).toContain(">Bank<");
    expect(html).not.toContain("From account");
    expect(html).toContain("Date &amp; Time".replace("&amp;", "&"));
    expect(html).toContain("Attach Slip");
    expect(html).toContain("One method follows the Grand Total by itself. With two or more, type each amount or use Fill.");
    expect(html).toContain("Add method");
  });
  it("short panel (design 15): warning tone, then red after a failed Save", () => {
    const payments = typeAmount([bank()], "BANK_TRANSFER", "30000");
    const warning = panel({ payments, grandTotal: dec("40800") });
    expect(warning).toContain('data-tone="warning"');
    expect(warning).toContain("<strong>10,800.00</strong> still to split. Paid in the table is 10,800.00 more than the payment methods.");
    expect(warning).toContain("Add 10,800.00 to Bank / Mobile Transfer");
    expect(warning).toContain("or lower Paid in the table");
    expect(warning).toContain("You typed this amount, so it no longer follows the Grand Total. The two must match before you save.");
    expect(panel({ payments, grandTotal: dec("40800"), failed: true })).toContain('data-tone="error"');
  });
  it("over panel (design 20)", () => {
    const html = panel({ payments: typeAmount([bank()], "BANK_TRANSFER", "30800"), grandTotal: dec("20800"), failed: true });
    expect(html).toContain("<strong>10,000.00</strong> more than the Grand Total. The payment methods add up to 30,800.00, the Grand Total is 20,800.00.");
    expect(html).toContain("Use the Grand Total (20,800.00)");
    expect(html).toContain("or raise Paid in the table");
  });
  it("two methods: Fill on each, remove ×, the Type-or-Fill hint", () => {
    const payments = [bank({ amount: "10800", typed: true }), cash({ amount: "5000", typed: true })];
    const html = panel({ payments, grandTotal: dec("20800") });
    expect(html.match(/>Fill</g)).toHaveLength(2);
    expect(html).toContain('aria-label="Remove Cash"');
    expect(html).toContain("Type the amounts or use Fill on a method.");
  });
  it("all four methods used: Add method hidden", () => {
    const all = (["CASH", "CARD", "OTHER"] as const).reduce((list, method) => addMethod(list, method, dec("100")), [bank()]);
    expect(panel({ payments: all, grandTotal: dec("100") })).not.toContain("Add method");
  });
  it("field errors show under Bank / Date & Time", () => {
    const html = panel({ payments: [bank({ bankAccountId: "", bankName: "" })], grandTotal: dec("100"), errors: new Map([["payments.0.bankAccountId", "Choose a bank account."], ["payments.0.paidAt", "Enter the date and time."]]) });
    expect(html).toContain("Choose a bank account.");
    expect(html).toContain("Enter the date and time.");
  });
  it("view mode: methods above 0 only, '{Bank} · datetime', slip chip, no helper", () => {
    const slip = { fileId: "f", name: "slip.jpg", sizeBytes: 451_584, url: "/api/v1/payable/slips/f" };
    const payments = [bank({ amount: "40800", typed: true, slip }), cash({ amount: "0", typed: true })];
    const html = panel({ payments, grandTotal: dec("40800"), readOnly: true });
    expect(html).toContain("KBank · 2026-12-01 10:30");
    expect(html).not.toContain(">Cash<");
    expect(html).toContain("441 KB • Click to preview");
    expect(html).not.toContain("One method follows");
  });
});

describe("IT-PA-05 slip attachment", () => {
  it("no slip: Attach Slip link with a hidden JPEG/PNG input", () => {
    const html = render(createElement(SlipAttachment, { slip: null, readOnly: false, onChange: noop, onToast: noop }));
    expect(html).toContain("Attach Slip");
    expect(html).toContain('accept="image/jpeg,image/png"');
  });
  it("chip: thumbnail, name, size, preview and remove; read-only hides remove", () => {
    const slip = { fileId: "f", name: "transfer.png", sizeBytes: 2048, url: "/api/v1/payable/slips/f" };
    const html = render(createElement(SlipChip, { slip, onPreview: noop, onRemove: noop }));
    expect(html).toContain('src="/api/v1/payable/slips/f"');
    expect(html).toContain("transfer.png");
    expect(html).toContain("2 KB • Click to preview");
    expect(html).toContain('aria-label="Remove transfer.png"');
    expect(render(createElement(SlipAttachment, { slip, readOnly: true, onChange: noop, onToast: noop }))).not.toContain("Remove transfer.png");
  });
});

describe("IT-PA-02 Outstanding Payable dialog", () => {
  it("input: default Doc Date desc, 50 a page, search trimmed ≤ 100, payableId on edit; invalid range → no query", () => {
    expect(outstandingInput(VENDOR_ID, DEFAULT_FILTERS, null)).toEqual({ vendorId: VENDOR_ID, sort: "docDate", dir: "desc", limit: 50 });
    expect(outstandingInput(VENDOR_ID, { ...DEFAULT_FILTERS, q: `  ${"x".repeat(120)} `, from: "2026-01-01", to: "2026-12-31" }, "p1")).toMatchObject({ q: "x".repeat(100), from: "2026-01-01", to: "2026-12-31", payableId: "p1" });
    expect(rangeError("2026-01-01", "2027-01-03")).toBe(RANGE_ERROR);
    expect(rangeError("2026-02-01", "2026-01-01")).toBe(RANGE_ERROR);
    expect(rangeError("2026-01-01", "2027-01-02")).toBeNull();
    expect(outstandingInput(VENDOR_ID, { ...DEFAULT_FILTERS, from: "2026-02-01", to: "2026-01-01" }, null)).toBeNull();
  });
  it("sort: one column at a time; same column flips", () => {
    const amount = nextSort(DEFAULT_FILTERS, "outstanding");
    expect([amount.sort, amount.dir]).toEqual(["outstanding", "desc"]);
    expect(nextSort(amount, "outstanding").dir).toBe("asc");
    expect(nextSort(DEFAULT_FILTERS, "docNo").dir).toBe("asc");
  });
  it("rows already on the form are hidden; each purchase once across pages", () => {
    const pages = [{ items: [outstandingRow(1), outstandingRow(2)] }, { items: [outstandingRow(2), outstandingRow(3)] }];
    expect(visibleRows(pages, new Set([outstandingRow(1).purchaseId])).map((r) => r.docNo)).toEqual(["PUGMS2609002", "PUGMS2609003"]);
  });

  const dialog = (data: unknown) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData([["payable", "outstanding"], { input: outstandingInput(VENDOR_ID, DEFAULT_FILTERS, null), type: "infinite" }], data);
    const masterProps = { client: createMasterTrpcClient(), queryClient } as ComponentProps<typeof masterTrpc.Provider>;
    return render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(masterTrpc.Provider, masterProps, createElement(OutstandingPayableDialog, { vendorId: VENDOR_ID, payableId: null, excluded: new Set([outstandingRow(9).purchaseId]), companyCurrency: "THB", onCancel: noop, onConfirm: noop })),
      ),
    );
  };

  it("columns, converted amounts with the USD line, select-all, OK disabled, Load more", () => {
    const rows = Array.from({ length: 50 }, (_, index) => (index === 1 ? usdRow(2) : outstandingRow(index + 1)));
    const html = dialog({ pages: [{ items: [...rows, outstandingRow(9)], nextCursor: "c2", total: 51 }], pageParams: [undefined] });
    expect(html).toContain("Outstanding Payable");
    for (const title of ["Purchase No.", "Date", "Due Date", "Amount", "Outstanding"]) expect(html).toContain(`>${title}<`);
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('placeholder="Search purchase no."');
    expect(html).toContain("1,200.00 USD @ 34.00");
    expect(html).toContain("40,800.00");
    expect(html).toContain('aria-label="Select all"');
    expect(html).not.toContain("PUGMS2609009");
    expect(html).toContain("Load more");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>OK<\/button>/);
  });
  it("empty and error states", () => {
    expect(dialog({ pages: [{ items: [], nextCursor: null, total: 0 }], pageParams: [undefined] })).toContain(EMPTY_TEXT);
    const body = (state: Partial<ComponentProps<typeof OutstandingBody>["state"]>, filtered = false) =>
      render(createElement("table", null, createElement(OutstandingBody, { state: { loading: false, error: false, hasMore: false, loadingMore: false, ...state }, rows: [], filtered, selected: new Map(), companyCurrency: "THB", onToggle: noop, onRetry: noop, onMore: noop })));
    const error = body({ error: true });
    expect(error).toContain(LOAD_ERROR);
    expect(error).toContain("Retry");
    expect(body({}, true)).toContain(FILTERED_EMPTY_TEXT);
    expect(body({ loading: true })).toContain("animate-pulse");
  });
});

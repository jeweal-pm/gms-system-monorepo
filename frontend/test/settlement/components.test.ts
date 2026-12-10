import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dec } from "@/features/quotation/lib/decimal";
import { OutstandingDocumentsDialog, type OutstandingList } from "@/features/settlement/components/outstanding-documents-dialog";
import { PaymentMethodsPanel } from "@/features/settlement/components/payment-methods-panel";
import { SettlementTable } from "@/features/settlement/components/settlement-table";
import { SlipAttachment } from "@/features/settlement/components/slip-attachment";
import { typeAmount, type OutstandingFilters } from "@/features/settlement/form";
import { RECEIVABLE_LABELS, saleDocumentHref, toSettlementRow } from "@/features/receivable/form";
import type { ReceivableOutstandingRow } from "@/features/receivable/types";
import { bank, outstandingRow, tableRow, usdRow } from "../receivable/fixtures";

/** IT-RC-01 (FE-RC-002/008): the shared settlement components with the Receivable labels and a fake data adapter. */

const decoded = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
const render = (element: ReactElement) => decoded(renderToStaticMarkup(element));
const noop = () => undefined;

describe("IT-RC-01 settlement table (Receivable labels)", () => {
  const table = (props: Partial<ComponentProps<typeof SettlementTable>>) =>
    render(
      createElement(SettlementTable, {
        labels: RECEIVABLE_LABELS,
        documentHref: saleDocumentHref,
        rows: [],
        companyCurrency: "THB",
        readOnly: false,
        errors: new Map(),
        today: "2026-12-02",
        onAmountChange: noop,
        onRemarkChange: noop,
        onRemove: noop,
        ...props,
      }),
    );
  it("empty: corrected copy, Sale No. / Received columns", () => {
    const html = table({});
    expect(html).toContain("Choose a Customer above, then Outstanding Receivable lists what is still open.");
    expect(html).toContain(">Sale No.<");
    expect(html).toMatch(/>Received<span[^>]*> \*<\/span>/);
    expect(html).not.toContain("Paid");
    expect(html).not.toContain("Purchase");
  });
  it("rows: Received input named for the contract, 'left to receive', USD line; view mode links the Sale", () => {
    const usd = tableRow({ key: "u", docNo: "SLGMS2609002", currency: "USD", rate: "34.000000", outstandingDoc: "1200.00", receivedAmount: "40800.00" });
    const html = table({ rows: [tableRow(), usd].map(toSettlementRow), errors: new Map([[0, "Enter the amount received."]]) });
    expect(html).toContain('name="lines.0.receivedAmount"');
    expect(html).toContain('aria-label="Received for SLGMS2609001"');
    expect(html).toContain("left to receive");
    expect(html).toContain("settled");
    expect(html).toContain("1,200.00 USD @ 34.00");
    expect(html).toContain('aria-describedby="receivable-row-row-1-error"');
    const view = table({ rows: [toSettlementRow(tableRow({ receivedAmount: "100" }))], readOnly: true });
    expect(view).toContain(`href="/sale/sale/${tableRow().saleId}"`);
  });
});

describe("IT-RC-01 payment methods panel (Receivable labels, inventory slip adapter)", () => {
  const panel = (props: Partial<ComponentProps<typeof PaymentMethodsPanel>>) =>
    render(createElement(PaymentMethodsPanel, { labels: RECEIVABLE_LABELS, payments: [bank()], grandTotal: dec("0"), currency: "THB", readOnly: false, failed: false, errors: new Map(), onChange: noop, onToast: noop, ...props }));
  it("locked notice names the customer and Sale No.", () => {
    expect(panel({})).toContain("Payment Methods open once the Grand Total is more than 0. Choose the customer, then add Sale No. lines with Outstanding Receivable.");
  });
  it("short panel says Received; ids use the receivable prefix", () => {
    const html = panel({ payments: typeAmount([bank()], "BANK_TRANSFER", "30000"), grandTotal: dec("40800"), errors: new Map([["payments.0.bankAccountId", "Choose a bank account."]]) });
    expect(html).toContain("<strong>10,800.00</strong> still to split. Received in the table is 10,800.00 more than the payment methods.");
    expect(html).toContain("or lower Received in the table");
    expect(html).toContain('id="receivable-BANK_TRANSFER-bankAccount-error"');
    expect(html).toContain('name="payments.0.bankAccountId"');
    expect(html).toContain("Attach Slip");
  });
  it("view mode shows the slip chip from the inventory URL", () => {
    const slip = { fileId: "f", name: "slip.jpg", sizeBytes: 451_584, url: "/api/inventory/v1/receivable/slips/f" };
    const html = panel({ payments: [bank({ amount: "100", typed: true, slip })], grandTotal: dec("100"), readOnly: true });
    expect(html).toContain('src="/api/inventory/v1/receivable/slips/f"');
    expect(html).toContain("441 KB • Click to preview");
  });
});

describe("IT-RC-01 slip attachment with an adapter", () => {
  it("renders Attach Slip; read-only without a slip renders nothing", () => {
    expect(render(createElement(SlipAttachment, { slip: null, readOnly: false, onChange: noop, onToast: noop, upload: async () => "id", slipUrl: (id) => `/s/${id}` }))).toContain("Attach Slip");
    expect(render(createElement(SlipAttachment, { slip: null, readOnly: true, onChange: noop, onToast: noop }))).toBe("");
  });
});

describe("IT-RC-01 Outstanding dialog with a fake adapter", () => {
  const list = (items: ReceivableOutstandingRow[], patch: Partial<OutstandingList<ReceivableOutstandingRow>> = {}): OutstandingList<ReceivableOutstandingRow> => ({
    data: { pages: [{ items }] },
    isPending: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    refetch: noop,
    fetchNextPage: noop,
    ...patch,
  });
  const dialog = (state: OutstandingList<ReceivableOutstandingRow>, inputs: unknown[] = []) =>
    render(
      createElement(OutstandingDocumentsDialog<ReceivableOutstandingRow, { customerId: string }>, {
        labels: RECEIVABLE_LABELS,
        rowId: (row) => row.saleId,
        toInput: (filters: OutstandingFilters) => ({ customerId: "c", sort: filters.sort }) as never,
        useRows: (input) => {
          inputs.push(input);
          return state;
        },
        excluded: new Set([outstandingRow(9).saleId]),
        companyCurrency: "THB",
        onCancel: noop,
        onConfirm: noop,
      }),
    );
  it("title, search, Sale No. column, converted amounts, excluded rows hidden, Load more", () => {
    const inputs: unknown[] = [];
    const html = dialog(list([outstandingRow(1), usdRow(2), outstandingRow(9)], { hasNextPage: true }), inputs);
    expect(inputs).toEqual([{ customerId: "c", sort: "docDate" }]);
    expect(html).toContain("Outstanding Receivable");
    expect(html).toContain('placeholder="Search sale no."');
    expect(html).toContain(">Sale No.<");
    expect(html).toContain("1,200.00 USD @ 34.00");
    expect(html).not.toContain("SLGMS2609009");
    expect(html).toContain("Load more");
  });
  it("empty and error texts", () => {
    expect(dialog(list([]))).toContain("No outstanding sales for this customer.");
    expect(dialog(list([], { isError: true }))).toContain("Couldn't load outstanding sales.");
  });
});

describe("FE-RC-002 boundary", () => {
  it("no domain client inside features/settlement/**", () => {
    const root = "src/features/settlement";
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));
    for (const file of files(root)) {
      const source = readFileSync(file, "utf8");
      const imports = source.split(/\r?\n/).filter((line) => /^\s*(import|export) .* from /.test(line)).join(" ");
      expect(imports, file).not.toMatch(/master-trpc|inventory-client|features\/(payable|receivable|sale|purchase)\//);
    }
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { createElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReceivableRoutePage from "@/app/(app)/account/receivable/page";
import { invalidateAfterReview, detailQueryKey } from "@/features/approve-center/api";
import { SettlementPreviewBody } from "@/features/approve-center/components/DocumentPreviewModal";
import { receivableDocumentClient, receivablePreview, toPendingItem } from "@/features/approve-center/inventory";
import { approveMenuFor, searchPlaceholder, type AvailableMenu } from "@/features/approve-center/menus";
import { approveConfirm, detailSubLine, documentsText, emptySearchText, isPaymentMenu, toApprovalRow, visibleMenus } from "@/features/approve-center/model";
import { mergeSettings, SETUP_ROWS } from "@/features/approval-setup/model";
import { navigationHref, REAL_PAGE_HREFS, sidebarSections, isNavItemActive } from "@/features/home/navigation";
import { INVENTORY_APPROVAL_TYPES, isInventoryApprovalType } from "@/features/inventory/approval";
import { invalidateForNotification } from "@/features/notifications/api";
import { documentHref, typeLabel } from "@/features/notifications/model";
import { receivableKeys } from "@/features/receivable/api";
import { EditReceivablePage, outstandingInputFor, receivableFlow } from "@/features/receivable/components/ReceivablePage";
import { todayIso } from "@/features/quotation/lib/format";
import { DEFAULT_FILTERS } from "@/features/settlement/form";
import { saleFlow } from "@/features/sale/api";
import { APPROVAL_DOCUMENTS, flowStatusNote, mapFlowError } from "@/features/trade-document/flow-status";
import { authTrpc, createAuthTrpcClient } from "@/lib/auth-trpc";
import { InventoryApiError } from "@/lib/inventory-client";
import { createMasterTrpcClient, masterTrpc } from "@/lib/master-trpc";
import { BANK_ACCOUNTS, CUSTOMER_ID, RECEIVABLE_ID, savedReceivable } from "./fixtures";

/**
 * IT-RC-02…06 (FE-RC-001/004/006/007/009/010): the route pages through the app's providers with seeded inventory caches,
 * the Approve Center / Approval Setup / notification wiring on the inventory platform, and the Sale in-use message.
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/account/receivable",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

beforeEach(() => {
  // No request may leave the test: every read is seeded.
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const OPTIONS = { customers: [{ id: CUSTOMER_ID, code: "C001", name: "Siam Jewelry", active: true }], companyCurrency: "THB", requireApproval: false, numbering: { configured: true }, bankAccounts: BANK_ACCOUNTS };

function withProviders(queryClient: QueryClient, children: ReactNode) {
  const authProps = { client: createAuthTrpcClient(), queryClient } as ComponentProps<typeof authTrpc.Provider>;
  const masterProps = { client: createMasterTrpcClient(), queryClient } as ComponentProps<typeof masterTrpc.Provider>;
  return createElement(QueryClientProvider, { client: queryClient }, createElement(authTrpc.Provider, authProps, createElement(masterTrpc.Provider, masterProps, children)));
}

function seeded(permissions: string[], requireApproval = false) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(getQueryKey(authTrpc.permission.mine, undefined, "query"), { isSuperAdmin: false, permissions });
  queryClient.setQueryData(receivableKeys.options(undefined), OPTIONS);
  queryClient.setQueryData(receivableKeys.options(CUSTOMER_ID), OPTIONS);
  queryClient.setQueryData(receivableKeys.nextNumber(todayIso()), { docNo: "REGMS2609001" });
  queryClient.setQueryData(["inventory", "approval-settings"], { items: [{ type: "receivable", requireApproval, version: 1 }] });
  return queryClient;
}

const decoded = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const render = (queryClient: QueryClient, element: ReactElement) => decoded(renderToStaticMarkup(withProviders(queryClient, element)));
const button = (html: string, label: string) => new RegExp(`<button[^>]*>(?:(?!</button>).)*${label}(?:(?!</button>).)*</button>`).exec(html)?.[0] ?? "";
const ALL = ["receivable:VIEW", "receivable:ADD", "receivable:EDIT", "receivable:DELETE"];

describe("IT-RC-05 navigation (FE-RC-001)", () => {
  it("Account › Receivable opens /account/receivable and stays active on a saved receivable", () => {
    expect(REAL_PAGE_HREFS.receivable).toBe("/account/receivable");
    const account = sidebarSections.find((section) => section.id === "account")!;
    const link = account.items.find((item) => item.kind === "link" && item.id === "receivable")!;
    expect(link.kind === "link" && link.href).toBe("/account/receivable");
    expect(isNavItemActive(link as never, `/account/receivable/${RECEIVABLE_ID}`)).toBe(true);
    expect(navigationHref({ label: "Receivable", slug: "receivable" })).toBe("/account/receivable");
  });
});

describe("IT-RC-02 page shell and access (FE-RC-004/006)", () => {
  it("new receivable (21.png, corrected copy): Customer, Currency read-only, Outstanding Receivable disabled, empty text, lock notice", () => {
    const html = render(seeded(ALL), createElement(ReceivableRoutePage));
    expect(html).toContain("Receivable No.:");
    expect(html).toContain("REGMS2609001");
    for (const label of ["Doc Date", "Customer", "Currency", "Ref."]) expect(html).toContain(`>${label}`);
    expect(html).toContain("Select customer...");
    expect(html).toMatch(/aria-readonly="true"[^>]*>(?:(?!<\/div>).)*THB/);
    expect(button(html, "Outstanding Receivable")).toContain('disabled=""');
    // INV-20261204-001 P-7: it looks disabled (grey, not solid dark) and the tooltip reaches the pointer.
    expect(button(html, "Outstanding Receivable")).toContain("disabled:bg-[#F8F8F8]");
    expect(button(html, "Outstanding Receivable")).toContain("disabled:pointer-events-none");
    expect(button(html, "Outstanding Receivable")).toContain('title="Choose a customer first."');
    expect(html).toContain('title="Choose a customer first."');
    expect(html).toContain(">Sale No.<");
    expect(html).toMatch(/>Received<span/);
    expect(html).toContain("Choose a Customer above, then Outstanding Receivable lists what is still open.");
    expect(html).toContain("Payment Methods open once the Grand Total is more than 0. Choose the customer, then add Sale No. lines with Outstanding Receivable.");
    expect(html).toMatch(/<button[^>]*aria-label="Duplicate"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*aria-label="Print"[^>]*disabled=""/);
    expect(html).toContain("0 / 250");
    for (const text of ["Vendor", "Purchase", "Paid", "From account", "Company Currency"]) expect(html).not.toContain(text);
  });
  it("no VIEW → no-access text; no ADD → Save disabled", () => {
    expect(render(seeded(["sale:VIEW"]), createElement(ReceivableRoutePage))).toContain("You don't have permission to view receivables.");
    expect(button(render(seeded(["receivable:VIEW"]), createElement(ReceivableRoutePage)), "Save")).toContain('disabled=""');
  });
  it("outstanding input: customer, shared filters, receivableId on edit; invalid range → no query", () => {
    expect(outstandingInputFor(CUSTOMER_ID, null)(DEFAULT_FILTERS)).toEqual({ customerId: CUSTOMER_ID, sort: "docDate", dir: "desc", limit: 50 });
    expect(outstandingInputFor(CUSTOMER_ID, RECEIVABLE_ID)(DEFAULT_FILTERS)).toMatchObject({ receivableId: RECEIVABLE_ID });
    expect(outstandingInputFor(CUSTOMER_ID, null)({ ...DEFAULT_FILTERS, from: "2026-02-01", to: "2026-01-01" })).toBeNull();
  });
});

describe("IT-CBA-03 Receivable Bank account (company-bank-accounts FE-CBA-006)", () => {
  it("new receivable: the Bank select lists the inventory options' bankAccounts; empty list → hint", () => {
    const html = render(seeded(ALL), createElement(ReceivableRoutePage));
    expect(html).toContain('name="payments.0.bankAccountId"');
    expect(html).toContain("KBank · Acc. no. 052-1-23456-7");
    expect(html).not.toContain('placeholder="e.g. KBank"');
    const queryClient = seeded(ALL);
    queryClient.setQueryData(receivableKeys.options(undefined), { ...OPTIONS, bankAccounts: [] });
    expect(render(queryClient, createElement(ReceivableRoutePage))).toContain("Add bank accounts in Company Profile.");
  });
  it("a legacy saved receivable shows its stored text", () => {
    const detail = savedReceivable();
    detail.payments[0] = { ...detail.payments[0]!, bankAccountId: null, bankAccountDetails: null, bankName: "SCB legacy" };
    expect(render(seededSaved(detail), createElement(EditReceivablePage, { id: RECEIVABLE_ID }))).toContain("SCB legacy · 2026-12-01 10:30");
  });
});

function seededSaved(detail = savedReceivable(), requireApproval = false, permissions = ALL) {
  const queryClient = seeded(permissions, requireApproval);
  queryClient.setQueryData(receivableKeys.get(RECEIVABLE_ID), detail);
  return queryClient;
}

describe("IT-RC-04 saved receivable and document flow (FE-RC-007)", () => {
  it("approval off, auto-approved: Receivable Details, Approved, Edit / Delete, SL links, methods and slip; no Restore", () => {
    const html = render(seededSaved(), createElement(EditReceivablePage, { id: RECEIVABLE_ID }));
    expect(html).toContain("Receivable Details");
    expect(html).toContain('data-status="APPROVED"');
    expect(button(html, "Edit")).not.toContain('disabled=""');
    expect(button(html, "Delete")).not.toContain('disabled=""');
    expect(html).toContain("Siam Jewelry");
    expect(html).toContain("KBank · 2026-12-01 10:30");
    expect(html).toContain("441 KB • Click to preview");
    expect(html).toContain("2 documents");
    expect(html).toContain("1,200.00 USD @ 34.00");
    expect(html).toContain('href="/sale/sale/');
    expect(html).not.toContain("Restore");
  });
  it("approval on: Draft shows Send to approve; Pending hides Edit / Delete", () => {
    const flow = savedReceivable().flow;
    const draft = render(seededSaved(savedReceivable({ flow: { ...flow, status: "DRAFT", autoApproved: false, canSubmit: true } }), true), createElement(EditReceivablePage, { id: RECEIVABLE_ID }));
    expect(draft).toContain("Send to approve");
    const pending = render(seededSaved(savedReceivable({ flow: { ...flow, status: "PENDING_APPROVAL", autoApproved: false, canEdit: false, canDelete: false } }), true), createElement(EditReceivablePage, { id: RECEIVABLE_ID }));
    expect(pending).toContain('data-status="PENDING_APPROVAL"');
    expect(button(pending, "Send to approve")).toBe("");
  });
  it("deleted: read-only banner without Restore; flow never 'used'", () => {
    const html = render(seededSaved(savedReceivable({ deletedAt: "2026-12-02T05:00:00.000Z", deletedBy: "Nok" })), createElement(EditReceivablePage, { id: RECEIVABLE_ID }));
    expect(html).not.toContain(">Restore<");
    expect(receivableFlow(savedReceivable()).usedBy).toBeNull();
  });
  it("ADR-0050 codes with prefix RECEIVABLE go through the shared flow mapping", () => {
    expect(APPROVAL_DOCUMENTS.receivable).toEqual({ code: "RECEIVABLE", menu: "Receivable" });
    expect(mapFlowError(new InventoryApiError(409, "RECEIVABLE_APPROVAL_OFF", "x"), "receivable", "REGMS2609001", "submit")?.message).toBe("Approval is now off for Receivable. Save to approve it.");
    expect(mapFlowError(new InventoryApiError(409, "RECEIVABLE_REVISE_LIMIT", "x"), "receivable", "REGMS2609001", "save")?.refetch).toBe(true);
  });
});

const menu = approveMenuFor("receivable") as AvailableMenu;

describe("IT-RC-05 Approve Center on the inventory platform (FE-RC-009)", () => {
  it("menu after Payable: customer, inventory type, /account/receivable, consequence and search texts", () => {
    expect(menu).toMatchObject({ label: "Receivable", leaf: "receivable", type: "receivable", party: "customer", availability: "available", proc: "receivable", documentBase: "/account/receivable", dueLabel: null });
    expect(INVENTORY_APPROVAL_TYPES).toContain("receivable");
    expect(isInventoryApprovalType("receivable")).toBe(true);
    expect(approveConfirm(menu, "REGMS2609001", 2).body).toBe("Its 2 sale receipts reduce the sales' outstanding, and it can no longer be edited.");
    // INV-20261204-002 E-7: singular agrees.
    expect(approveConfirm(menu, "REGMS2609001", 1).body).toBe("Its 1 sale receipt reduces the sale's outstanding, and it can no longer be edited.");
    expect(searchPlaceholder(menu)).toBe("Search no., customer, sale no.");
    expect(emptySearchText(menu)).toBe("Try another document no., customer or sale no.");
    expect(visibleMenus({ isSuperAdmin: false, permissions: ["receivable:VIEW"] }, [menu])).toEqual([]);
    expect(visibleMenus({ isSuperAdmin: false, permissions: ["receivable:APPROVE"] }, [menu])).toEqual([menu]);
  });
  it("pending row (lineCount, dueDate null) → 'N documents', no sub line", () => {
    const item = toPendingItem({ id: RECEIVABLE_ID, docNo: "REGMS2609001", docDate: "2026-12-02", partyName: "Siam Jewelry", submittedAt: "2026-12-02T03:00:00Z", submittedByName: "Nok", totalPcs: 0, totalWeightCt: "0.000", value: "40800.00", currency: "THB", revisionCount: 0, lineCount: 2, version: 3 }, "THB", "receivable");
    const row = toApprovalRow(item);
    expect([row.grandTotal, row.currency, row.lineCount]).toEqual(["40800.00", "THB", 2]);
    expect(isPaymentMenu(menu)).toBe(true);
    expect(documentsText(row.lineCount)).toBe("2 documents");
    expect(detailSubLine(menu, row)).toBe("");
  });
  it("settlement preview: Customer / Sale No. / Received, company currency rows with the USD line, methods", () => {
    const preview = receivablePreview(savedReceivable({ flow: { ...savedReceivable().flow, status: "PENDING_APPROVAL", revisionCount: 1 } }));
    expect(preview).toMatchObject({ id: RECEIVABLE_ID, status: "PENDING_APPROVAL", version: 3, revisionCount: 1, customer: { name: "Siam Jewelry" } });
    expect(preview.settlement?.rows.map((row) => [row.docNo, row.outstanding, row.amount, row.balance, row.original])).toEqual([
      ["SLGMS2609001", "20,800.00", "20,800.00", "0.00", null],
      ["SLGMS2609002", "40,800.00", "20,000.00", "20,800.00", "1,200.00 USD @ 34.00"],
    ]);
    expect(preview.settlement?.totals).toEqual({ outstanding: "61,600.00", amount: "40,800.00", balance: "20,800.00" });
    const html = renderToStaticMarkup(createElement(SettlementPreviewBody, { preview: preview.settlement!, docDate: "02/12/26", note: "", docNo: "REGMS2609001" })).replaceAll("&#x27;", "'");
    for (const text of ["Customer", "Siam Jewelry", "Sale No.", "Received", "Balance", "40,800.00 THB", "KBank · 2026-12-01 10:30", "No note"]) expect(html).toContain(text);
    expect(html).not.toContain("Purchase No.");
    expect(html).not.toContain(">Paid<");
  });
  it("document client: get adapts; review calls send the listed version", async () => {
    const calls = {
      get: vi.fn(async () => savedReceivable()),
      approve: vi.fn(async () => ({}) as never),
      reject: vi.fn(async () => ({}) as never),
      requestRevision: vi.fn(async () => ({}) as never),
    };
    const client = receivableDocumentClient(calls as never);
    expect((await client.get.query({ id: RECEIVABLE_ID })).settlement?.rows).toHaveLength(2);
    await client.approve.mutate({ id: RECEIVABLE_ID, expectedVersion: 3 });
    await client.reject.mutate({ id: RECEIVABLE_ID, expectedVersion: 5, reason: "no" });
    await client.requestRevision.mutate({ id: RECEIVABLE_ID, expectedVersion: 5, note: "fix" });
    expect(calls.approve).toHaveBeenCalledWith(RECEIVABLE_ID, 3);
    expect(calls.reject).toHaveBeenCalledWith(RECEIVABLE_ID, 5, "no");
    expect(calls.requestRevision).toHaveBeenCalledWith(RECEIVABLE_ID, 5, "fix");
    expect(calls.get).toHaveBeenCalledTimes(1);
    expect(detailQueryKey("receivable", "x")).toEqual(["inventory", "receivable", "preview", "x"]);
  });
  it("after a review every inventory read refreshes (receivable, sale, approval)", async () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await invalidateAfterReview(queryClient, "receivable", "approve");
    expect(spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))).toEqual(['["inventory"]']);
  });
});

describe("IT-RC-05 Approval Setup and notifications", () => {
  it("Approval Setup row from the registry; its setting comes from inventory and is available", () => {
    expect(SETUP_ROWS.map((row) => row.label)).toContain("Receivable");
    const merged = mergeSettings([{ type: "receivable", requireApproval: false, available: false, version: 9, updatedAt: "", updatedByName: null, waiting: null }], [{ type: "receivable", requireApproval: true, version: 1, waitingCount: { pending: 1, revision: 1 } }]);
    expect(merged).toEqual([expect.objectContaining({ type: "receivable", requireApproval: true, available: true, version: 1, waiting: 2 })]);
  });
  it("notification label / link; an approved receivable refreshes inventory reads (Sales included)", async () => {
    expect(typeLabel("receivable")).toBe("Receivable");
    expect(documentHref({ documentType: "receivable", documentId: RECEIVABLE_ID })).toBe(`/account/receivable/${RECEIVABLE_ID}`);
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await invalidateForNotification(queryClient, { type: "document.approved", documentType: "receivable" } as never);
    expect(spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))).toEqual(['["inventory"]']);
  });
});

describe("IT-RC-06 Sale in use by a receivable (FE-RC-010, existing mapping)", () => {
  it("SALE_IN_USE {usedBy} names the receivable; the {stockIds} variant keeps the generic text", () => {
    const used = new InventoryApiError(409, "SALE_IN_USE", "x", "r", { usedBy: "REGMS2609001" });
    // INV-20261204-002 E-6: "Used in <Type> <No.>".
    expect(mapFlowError(used, "sale", "SLGMS2609001", "save")?.message).toBe("SLGMS2609001 can't be changed: its items are used in Receivable REGMS2609001.");
    expect(mapFlowError(used, "sale", "SLGMS2609001", "delete")?.refetch).toBe(true);
    const stock = new InventoryApiError(409, "SALE_IN_USE", "x", "r", { stockIds: ["S1"] });
    expect(mapFlowError(stock, "sale", "SLGMS2609001", "save")?.message).toBe("SLGMS2609001 can't be changed: its items are used in another document.");
  });
  it("a Sale with flow.usedBy reads 'Used in Receivable {docNo} · Read-only'", () => {
    const flow = saleFlow({
      status: "APPROVED",
      syncing: false,
      approval: { autoApproved: true, revisionCount: 0, review: null },
      flow: { canEdit: false, canDelete: false, canSubmit: false, canRestore: false, usedBy: "REGMS2609001" },
    } as never);
    expect(flow.usedBy).toEqual({ docNo: "REGMS2609001" });
    expect(flowStatusNote(flow, "sale")?.text).toBe("Used in Receivable REGMS2609001 · Read-only");
  });
});

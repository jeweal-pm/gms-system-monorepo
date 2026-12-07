import { QueryClient } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { invalidateAfterReview } from "@/features/approve-center/api";
import { PayablePreviewBody } from "@/features/approve-center/components/DocumentPreviewModal";
import { approveMenuFor, searchPlaceholder, type AvailableMenu } from "@/features/approve-center/menus";
import { approveConfirm, detailSubLine, documentsText, emptySearchText, isPaymentMenu, pendingInput, DEFAULT_SORT, toApprovalRow, visibleMenus } from "@/features/approve-center/model";
import { payableDocumentClient, payablePreview } from "@/features/approve-center/payable";
import { mergeSettings, SETUP_ROWS } from "@/features/approval-setup/model";
import { invalidateForNotification } from "@/features/notifications/api";
import { documentHref, typeLabel } from "@/features/notifications/model";
import { APPROVAL_DOCUMENTS, flowStatusNote, mapFlowError } from "@/features/trade-document/flow-status";
import { gatewayError } from "../partner/helpers";
import { PAYABLE_ID, savedPayable } from "./fixtures";

/** IT-PA-08 (FE-PA-014) Approve Center / Approval Setup / notifications, IT-PA-09 (FE-PA-010) Purchase in-use. */

const menu = approveMenuFor("payable") as AvailableMenu;

describe("IT-PA-08 registry", () => {
  it("Payable after Stock Adjustment: leaf payable, vendor, proc payable, /account/payable, no due label", () => {
    expect(menu).toMatchObject({ label: "Payable", leaf: "payable", type: "payable", party: "vendor", availability: "available", proc: "payable", documentBase: "/account/payable", dueLabel: null });
    expect(APPROVAL_DOCUMENTS.payable).toEqual({ code: "PAYABLE", menu: "Payable" });
    expect(approveConfirm(menu, "PAGMS2609001", 2).body).toBe("Its 2 purchase payments reduce the purchases' outstanding, and it can no longer be edited.");
    // INV-20261204-002 E-7: singular agrees.
    expect(menu.consequence(1)).toBe("Its 1 purchase payment reduces the purchase's outstanding, and it can no longer be edited.");
    expect(searchPlaceholder(menu)).toBe("Search no., vendor, purchase no.");
    expect(emptySearchText(menu)).toBe("Try another document no., vendor or purchase no.");
  });
  it("visible only with payable:APPROVE; pending input uses type payable", () => {
    expect(visibleMenus({ isSuperAdmin: false, permissions: ["payable:VIEW"] }, [menu])).toEqual([]);
    expect(visibleMenus({ isSuperAdmin: false, permissions: ["payable:APPROVE"] }, [menu])).toEqual([menu]);
    expect(pendingInput(menu, undefined, DEFAULT_SORT)).toMatchObject({ type: "payable" });
  });
  it("row: dueDate null, quantity column shows 'N documents', no '2 lines' sub line", () => {
    const row = toApprovalRow({
      type: "payable", id: PAYABLE_ID, docNo: "PAGMS2609001", docDate: "2026-12-01", dueDate: null, version: 3, status: "PENDING_APPROVAL",
      party: { id: "v", code: "V001", name: "Aom Gems" }, ref: "", currency: "THB", grandTotal: "40800.00", lineCount: 2, totalPcs: 0, totalWeightCt: "0.000",
      stoneNames: [], moreStoneCount: 0, submittedAt: "2026-12-01T03:00:00Z", submittedBy: "u", submittedByName: "Nok", revisionCount: 0, lastReview: null, updatedAt: "2026-12-01T03:00:00Z",
    });
    expect(row.dueDate).toBeNull();
    expect(isPaymentMenu(menu)).toBe(true);
    expect(documentsText(row.lineCount)).toBe("2 documents");
    expect(detailSubLine(menu, row)).toBe("");
  });
});

describe("IT-PA-08 payable preview variant", () => {
  it("maps payable.get to the preview: status / version / revisionCount, rows in company currency with the original line, methods", () => {
    const pending = savedPayable({ flow: { ...savedPayable().flow, status: "PENDING_APPROVAL", autoApproved: false, revisionCount: 1 } });
    const preview = payablePreview(pending);
    expect(preview).toMatchObject({ id: PAYABLE_ID, status: "PENDING_APPROVAL", version: 3, revisionCount: 1, vendor: { name: "Aom Gems" }, currency: "THB" });
    expect(preview.payable.rows.map((row) => [row.docNo, row.outstanding, row.paid, row.balance, row.original])).toEqual([
      ["PUGMS2609001", "20,800.00", "20,800.00", "0.00", null],
      ["PUGMS2609002", "40,800.00", "20,000.00", "20,800.00", "1,200.00 USD @ 34.00"],
    ]);
    expect(preview.payable.totals).toEqual({ outstanding: "61,600.00", paid: "40,800.00", balance: "20,800.00" });
    expect(preview.payable.payments).toEqual([
      { method: "BANK_TRANSFER", label: "Bank / Mobile Transfer", amount: "30,800.00", detail: "KBank · 2026-12-01 10:30", slip: { url: `/api/v1/payable/slips/${pending.payments[0]!.slip!.fileId}`, name: "slip.jpg" } },
      { method: "CASH", label: "Cash", amount: "10,000.00", detail: null, slip: null },
    ]);
  });
  it("renders Vendor / Doc Date / Currency, the purchase table, Total, payment methods and the note", () => {
    const html = renderToStaticMarkup(createElement(PayablePreviewBody, { preview: payablePreview(savedPayable()).payable, docDate: "01/12/26", note: "", docNo: "PAGMS2609001" })).replaceAll("&#x27;", "'");
    for (const text of ["Vendor", "Aom Gems", "01/12/26", "Purchase No.", "Outstanding", "Paid", "Balance", "Total", "40,800.00 THB", "Payment methods", "Bank / Mobile Transfer", "KBank · 2026-12-01 10:30", "View slip of Bank / Mobile Transfer", "No note"]) expect(html).toContain(text);
    expect(html).not.toContain("Stone code");
  });
  it("document client: get adapts, approve / reject / revise pass through", async () => {
    const client = {
      get: { query: vi.fn(async () => savedPayable()) },
      approve: { mutate: vi.fn(async () => ({})) },
      reject: { mutate: vi.fn(async () => ({})) },
      requestRevision: { mutate: vi.fn(async () => ({})) },
    };
    const adapter = payableDocumentClient(client);
    expect((await adapter.get.query({ id: PAYABLE_ID })).payable?.rows).toHaveLength(2);
    await adapter.approve.mutate({ id: PAYABLE_ID, expectedVersion: 3 });
    await adapter.reject.mutate({ id: PAYABLE_ID, expectedVersion: 3, reason: "no" });
    await adapter.requestRevision.mutate({ id: PAYABLE_ID, expectedVersion: 3, note: "fix" });
    expect(client.approve.mutate).toHaveBeenCalledWith({ id: PAYABLE_ID, expectedVersion: 3 });
    expect(client.reject.mutate).toHaveBeenCalledWith({ id: PAYABLE_ID, expectedVersion: 3, reason: "no" });
    expect(client.requestRevision.mutate).toHaveBeenCalledWith({ id: PAYABLE_ID, expectedVersion: 3, note: "fix" });
  });
  it("after a review: approval, payable, approvalSetting and purchase reads refresh", async () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await invalidateAfterReview(queryClient, "payable", "reject");
    expect(spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))).toEqual(expect.arrayContaining(['[["approval"]]', '[["payable"]]', '[["approvalSetting"]]', '[["purchase"]]']));
  });
});

describe("IT-PA-08 Approval Setup and notifications", () => {
  it("Approval Setup has a Payable row from the registry; master's payable setting is kept", () => {
    expect(SETUP_ROWS.map((row) => row.label)).toContain("Payable");
    const merged = mergeSettings([{ type: "payable", requireApproval: true, available: true, version: 1, updatedAt: "", updatedByName: null, waiting: 2 }], []);
    expect(merged).toEqual([expect.objectContaining({ type: "payable", available: true, waiting: 2 })]);
  });
  it("notification labels / links come from the registry; an approved payable also refreshes purchases", async () => {
    expect(typeLabel("payable")).toBe("Payable");
    expect(documentHref({ documentType: "payable", documentId: PAYABLE_ID })).toBe(`/account/payable/${PAYABLE_ID}`);
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await invalidateForNotification(queryClient, { type: "document.approved", documentType: "payable" } as never);
    const keys = spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey));
    expect(keys).toEqual(expect.arrayContaining(['[["approval"]]', '[["payable"]]', '[["purchase"]]']));
    spy.mockClear();
    await invalidateForNotification(queryClient, { type: "document.rejected", documentType: "payable" } as never);
    expect(spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))).not.toContain('[["purchase"]]');
  });
});

describe("IT-PA-09 Purchase in-use (FE-PA-010, existing mapping)", () => {
  it("PURCHASE_IN_USE with usedBy = payable no. names the payable", () => {
    const error = gatewayError({ domainCode: "PURCHASE_IN_USE", httpStatus: 409, details: { usedBy: "PAGMS2609001" } } as never);
    // INV-20261204-002 E-6: "Used in <Type> <No.>".
    expect(mapFlowError(error, "purchase", "PUGMS2609001", "save")?.message).toBe("PUGMS2609001 can't be changed: its items are used in Payable PAGMS2609001.");
    const load = gatewayError({ domainCode: "PURCHASE_IN_USE", httpStatus: 409, details: { usedBy: "Load to Stock" } } as never);
    expect(mapFlowError(load, "purchase", "PUGMS2609001", "save")?.message).toBe("PUGMS2609001 can't be changed: its items are used in Load to Stock.");
    expect(mapFlowError(error, "purchase", "PUGMS2609001", "delete")?.refetch).toBe(true);
  });
  it("a purchase used by a payable reads 'Used in Payable {docNo} · Read-only'", () => {
    const flow = { status: "APPROVED", autoApproved: true, revisionCount: 0, canEdit: false, canDelete: false, canSubmit: false, usedBy: { docNo: "PAGMS2609001" }, review: null };
    expect(flowStatusNote(flow, "purchase")?.text).toBe("Used in Payable PAGMS2609001 · Read-only");
    expect(flowStatusNote({ ...flow, usedBy: { docNo: "Load to Stock" } }, "purchase")?.text).toBe("Used in Load to Stock · Read-only");
    // Without a type (callers that don't know it) the number is kept as sent.
    expect(flowStatusNote(flow)?.text).toBe("Used in PAGMS2609001 · Read-only");
  });
});

import { FLOW_DETAIL } from "../trade-document/flow-fixture";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { navigationHref } from "@/features/home/navigation";
import {
  emptyMemoOut,
  fromMemoOut,
  mapMemoOutSaveError,
  memoOutHref,
  memoOutLoadError,
  memoOutSchema,
  lotToOutLine,
  pickedStockIds,
  toMemoOutInput,
  type MemoOutDetail,
  type MemoOutFormValues,
  type MemoOutLine,
} from "@/features/memo-out/api";
import { canViewMemoOut, MEMO_OUT_HREF, MEMO_OUT_KIND } from "@/features/memo-out/components/MemoOutPage";
import { ItemTable } from "@/features/quotation/components/items/ItemTable";
import { DocumentKindContext, QUOTATION_KIND, type DocumentKind } from "@/features/quotation/document-kind";
import { calculateTotals } from "@/features/quotation/lib/calculate";
import { QuotationHeader } from "@/features/quotation/components/header/QuotationHeader";
import { emptyLine, emptyQuotation } from "@/features/quotation/lib/defaults";
import type { FromStockItem } from "@/features/trade-document/from-stock-api";
import { lotShortText } from "@/features/trade-document/lot-stock";
import { gatewayError } from "../partner/helpers";

/** UT-MO-01…04: memo-out UI rev 1 + SA rev 1 (owner 2026-10-28); UT-MO-201…205: UI rev 2 + SA rev 2 (owner 2026-10-31). */

const ID = "11111111-1111-4111-8111-111111111111";
const noop = () => undefined;
const manual = (patch: Partial<MemoOutLine> = {}): MemoOutLine => ({ ...emptyMemoOut().lines[0], ...emptyLine(), stone: "Ruby", pcs: "1", weightCt: "1.12", unitPrice: "65000", ...patch });
const LOT = `ML${"b".repeat(32)}`;
const stockItem: FromStockItem = {
  lotKey: LOT, source: "MEMO_STOCK", lot: "L-1", merged: false, stoneCode: "", location: "Memo", itemNote: "vendor note", stone: "Sapphire", shape: "Oval", size: "7×5", color: "Blue", clarity: "VS",
  cutting: "Excellent", quality: "AA", cerType: "GIA", cerNo: "G-1", pendingPcs: 5, pendingWeightCt: "5.000", refCount: 1,
  priceUnit: "PER_CT", unitPrice: "100.00", netUnitPrice: "100.0000", currency: "THB", amount: "500.00", vendor: { id: ID, code: "V001", name: "Aom" },
  ref: { type: "MEMO_RECEIVE" as const, id: ID, docNo: "3", docDate: "2026-10-29" },
};
const values = (patch: Partial<MemoOutFormValues> = {}): MemoOutFormValues => ({ ...emptyMemoOut(), docDate: "2026-10-31", dueDate: "2026-11-30", currency: "THB", customerId: ID, shippingAddressId: ID, invoiceAddressId: ID, ...patch });
const header = (props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(QuotationHeader, {
    docNo: "MO-1", isPreview: true, mode: "edit", saving: false, canSave: true, canCreate: true, canEdit: false, canDelete: false,
    actions: { onCancel: noop, onSave: noop, onEdit: noop, onDelete: noop, onDuplicate: noop, onRefresh: noop },
    ...props,
  }));

describe("navigation and access (UT-MO-01)", () => {
  it("links Memo Out to its pages and needs memo-out:VIEW", () => {
    expect(navigationHref({ label: "Memo Out", slug: "memo-out" })).toBe("/memo/memo-out");
    expect(MEMO_OUT_HREF).toBe("/memo/memo-out");
    expect(memoOutHref(ID)).toBe(`/memo/memo-out/${ID}`);
    expect(canViewMemoOut({ isSuperAdmin: false, permissions: ["memo-out:VIEW"] })).toBe(true);
    expect(canViewMemoOut({ isSuperAdmin: false, permissions: ["quotation:VIEW"] })).toBe(false);
    expect(canViewMemoOut(undefined)).toBe(false);
  });
});

describe("shared header (UT-MO-02)", () => {
  it("shows the Memo Out label and link; keeps the Quotation defaults", () => {
    // Create New is a link while viewing; disabled while editing (QA 2026-11-30, TC-05).
    const html = header({ noLabel: "Memo Out No.:", newHref: MEMO_OUT_HREF, mode: "view" });
    expect(header({ noLabel: "Memo Out No.:", newHref: MEMO_OUT_HREF })).toContain('<span aria-disabled="true"');
    expect(html).toContain("Memo Out No.:");
    expect(html).toContain('href="/memo/memo-out"');
    expect(header()).toContain("Quotation No.:");
  });
});

describe("mapping (UT-MO-03)", () => {
  it("sends the customer and both addresses, drops empty rows, sends the photos in order (ADR-0048)", () => {
    const input = toMemoOutInput(values({ lines: [manual({ photos: [{ id: "p", name: "a", url: "/x" }] }), emptyMemoOut().lines[0]] }));
    expect(input).toMatchObject({ customerId: ID, shippingAddressId: ID, invoiceAddressId: ID });
    expect(input.lines).toHaveLength(1);
    expect(input.lines[0]).toMatchObject({ photoIds: ["p"], memoStockId: null });
  });

  it("loads a saved memo out into the quotation form shape", () => {
    const detail = {
      id: ID, docNo: "MO-2609001", status: "PENDING_APPROVAL", version: 2, docDate: "2026-10-28", dueDate: "2026-11-28",
      customerId: ID, customer: { code: "C001", name: "Siam Gems" }, shippingAddressId: ID, shippingAddressText: "S", invoiceAddressId: null, invoiceAddressText: "I",
      currency: "THB", exchangeRate: null, ref: "", documentNote: "", lines: [], discount: { type: "NONE", value: "0" },
      tax: { enabled: true, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null,
      totals: { subtotal: "0.00", discountAmount: "0.00", priceBeforeTax: "0.00", taxAmount: "0.00", chargesAmount: "0.00", laborAmount: "0.00", grandTotal: "0.00" },
      approvedAt: null, approvedBy: null, createdAt: "", createdBy: "", updatedAt: "", deletedAt: null, deletedBy: null, syncState: "IDLE" as const, ...FLOW_DETAIL,
    } satisfies MemoOutDetail;
    expect(fromMemoOut(detail)).toMatchObject({ docNo: "MO-2609001", version: 2, status: "PENDING_APPROVAL", customerId: ID, shippingAddressId: ID, invoiceAddressId: "" });
  });
});

describe("errors (UT-MO-04)", () => {
  it("maps MEMO_OUT_* codes", () => {
    expect(mapMemoOutSaveError(gatewayError({ domainCode: "MEMO_OUT_REFERENCE_INVALID", httpStatus: 422, fieldErrors: [{ path: "shippingAddressId", code: "invalid_reference" }] })).fieldErrors)
      .toEqual([{ name: "shippingAddressId", message: "Choose an active option" }]);
    expect(memoOutLoadError(gatewayError({ domainCode: "MEMO_OUT_NOT_FOUND", httpStatus: 404, code: "NOT_FOUND" }))).toBe("This memo out no longer exists.");
  });
});

describe("From Stock rows (UT-MO-201…205, memo-out rev 2)", () => {
  it("UT-MO-201 a picked lot becomes a From Stock row: lot, no Stock ID, location Memo, full pending, empty Sale Price, no vendor note", () => {
    expect(lotToOutLine(stockItem)).toMatchObject({
      source: "STOCK", stockId: "", lot: "L-1", lotKey: LOT, memoStockId: "", ownStockId: "", stoneCode: "", stoneCodeId: "", locationId: "Memo", stone: "Sapphire", cerNo: "G-1",
      pcs: "5", weightCt: "5.000", priceUnit: "PER_CT", unitPrice: "", itemNote: "", stockPendingPcs: "5", stockPendingWeightCt: "5.000",
    });
    expect(lotToOutLine({ ...stockItem, priceUnit: "PER_PCS" }).priceUnit).toBe("PER_PCS");
    expect([...pickedStockIds([lotToOutLine(stockItem), manual()])]).toEqual([LOT]);
  });

  it("UT-MO-202 a stock row takes part or all of its pending, needs a quantity and a Sale Price; manual rows keep their rules", () => {
    const issues = (v: MemoOutFormValues) => (memoOutSchema.safeParse(v).error?.issues ?? []).map((issue) => `${issue.path.join(".")}:${issue.message}`);
    const picked = (patch: Partial<MemoOutLine> = {}) => ({ ...lotToOutLine(stockItem), unitPrice: "2500", ...patch });
    expect(issues(values({ lines: [picked({ pcs: "3", weightCt: "3.00" })] }))).toEqual([]);
    expect(issues(values({ lines: [picked({ pcs: "6", weightCt: "5.01" })] }))).toEqual(["lines.0.pcs:More than pending", "lines.0.weightCt:More than pending"]);
    expect(issues(values({ lines: [picked({ pcs: "0", weightCt: "0" })] }))).toEqual(["lines.0.pcs:Enter the quantity"]);
    expect(issues(values({ lines: [picked({ unitPrice: "" })] }))).toEqual(["lines.0.unitPrice:Enter the sale price"]);
    expect(issues(values({ lines: [manual({ unitPrice: "" })] }))).toEqual([]);
    // ADR-0050: every flow status is a valid saved status; anything else is refused.
    expect(issues(values({ status: "DRAFT" })).filter((issue) => issue.startsWith("status:"))).toEqual([]);
    expect(issues(values({ status: "BOGUS" as never })).some((issue) => issue.startsWith("status:"))).toBe(true);
  });

  it("UT-MO-203 sends the lotKey of a stock row and none for a manual row; loads both back", () => {
    const input = toMemoOutInput(values({ lines: [{ ...lotToOutLine(stockItem), pcs: "2", weightCt: "2.00", unitPrice: "2500" }, manual()] }));
    expect(input.lines.map((line) => [line.lotKey, line.memoStockId, line.ownStockId, line.pcs, line.weightCt, line.unitPrice])).toEqual([[LOT, null, null, 2, "2.00", "2500"], [null, null, null, 1, "1.12", "65000"]]);
    const base = { id: ID, source: "MANUAL" as const, stoneCodeId: null, stoneCode: "", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "", cerType: "", cerNo: "",
      priceUnit: "PER_CT" as const, discount: { type: "NONE" as const, value: "0" }, discountAmount: "0.00", itemNote: "", photoIds: [], outstandingPcs: null, outstandingWeightCt: null };
    const detail = {
      id: ID, docNo: "MO-1", status: "APPROVED", version: 3, docDate: "2026-10-31", dueDate: "2026-11-30",
      customerId: ID, customer: { code: "C001", name: "Siam Gems" }, shippingAddressId: ID, shippingAddressText: "S", invoiceAddressId: ID, invoiceAddressText: "I",
      currency: "THB", exchangeRate: null, ref: "", documentNote: "",
      lines: [
        { ...base, source: "STOCK" as const, stone: "Sapphire", location: "Memo", pcs: 2, weightCt: "2.000", unitPrice: "2500.00", amount: "5000.00", memoStockId: null, ownStockId: null, stockId: null, lotKey: LOT, allocated: true, stockPendingPcs: 5, stockPendingWeightCt: "5.000" },
        { ...base, stone: "Ruby", location: "Shelf 1", pcs: 1, weightCt: "1.120", unitPrice: "65000.00", amount: "72800.00", memoStockId: null, ownStockId: null, stockId: null, lotKey: null, allocated: false, stockPendingPcs: null, stockPendingWeightCt: null },
      ],
      discount: { type: "NONE", value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null,
      totals: { subtotal: "77800.00", discountAmount: "0.00", priceBeforeTax: "77800.00", taxAmount: "0.00", chargesAmount: "0.00", laborAmount: "0.00", grandTotal: "77800.00" },
      approvedAt: "2026-10-31T03:00:00.000Z", approvedBy: "u", createdAt: "", createdBy: "", updatedAt: "", deletedAt: null, deletedBy: null, syncState: "IDLE" as const, ...FLOW_DETAIL,
    } satisfies MemoOutDetail;
    // ADR-0048 (owner 2026-11-11): saved photos load back in order, read from this document's own photo route.
    expect(fromMemoOut({ ...detail, lines: detail.lines.map((line) => ({ ...line, photoIds: ["p1", "p2"] })) } as typeof detail).lines[0]?.photos).toEqual([
      { id: "p1", name: "Photo 1", url: "/api/v1/memo-out/photos/p1" },
      { id: "p2", name: "Photo 2", url: "/api/v1/memo-out/photos/p2" },
    ]);
    const loaded = fromMemoOut(detail);
    expect(loaded.status).toBe("APPROVED");
    expect(loaded.lines[0]).toMatchObject({ source: "STOCK", stockId: "", lotKey: LOT, memoStockId: "", stockPendingPcs: "5", stockPendingWeightCt: "5.000", pcs: "2" });
    expect(loaded.lines[1]).toMatchObject({ source: "MANUAL", stockId: "", memoStockId: "", lotKey: "", stockPendingPcs: "" });
  });

  it("UT-MO-204 maps a short approval (another document took the stock) and the status errors", () => {
    expect(mapMemoOutSaveError(gatewayError({ domainCode: "MEMO_OUT_PENDING_SHORT", httpStatus: 409, code: "CONFLICT" })).message).toContain("no longer have enough pending");
    expect(mapMemoOutSaveError(gatewayError({ domainCode: "MEMO_OUT_STATUS_INVALID", httpStatus: 409, code: "CONFLICT" })).message).toContain("can't be changed in its current status");
  });

  it("UT-MO-204b a short lot row reads \"Row n: only x pcs / y ct left in lot L\"; a lot with nothing left and a too-large lot have their own text", () => {
    const form = values({ lines: [manual(), { ...lotToOutLine(stockItem), unitPrice: "1" }] });
    const short = gatewayError({ domainCode: "MEMO_OUT_PENDING_SHORT", httpStatus: 409, code: "CONFLICT" });
    expect(mapMemoOutSaveError(short, form).message).toContain("no longer have enough pending");
    const withDetails = gatewayError({ domainCode: "MEMO_OUT_PENDING_SHORT", httpStatus: 409, code: "CONFLICT", details: { lines: [{ index: 1, lotKey: LOT, availablePcs: 3, availableWeightCt: "1.500" }] } });
    expect(mapMemoOutSaveError(withDetails, form).message).toBe(`${lotShortText(2, { pcs: 3, weightCt: "1.500" }, "L-1")}. Nothing was saved.`);
    const gone = gatewayError({ domainCode: "STOCK_LOT_UNAVAILABLE", httpStatus: 422, fieldErrors: [{ path: "lines.1.reference", code: "unavailable" }] });
    expect(mapMemoOutSaveError(gone, form).message).toBe("Row 2: this lot has nothing left");
    const large = gatewayError({ domainCode: "STOCK_LOT_TOO_LARGE", httpStatus: 422, details: { lotKey: LOT, limit: 500 } });
    expect(mapMemoOutSaveError(large, form).message).toBe("Lot L-1 is too large to pick in one document; contact admin");
  });

  it("UT-MO-205 the approval badges and a new memo out waiting for approval", () => {
    expect(emptyMemoOut()).toMatchObject({ status: "DRAFT" });
    expect(header({ status: "PENDING_APPROVAL", statusLabels: { PENDING_APPROVAL: { label: "Pending Approval", tone: "" } } })).toContain("Pending Approval");
  });
});

/** UT-MO-F12 memo-out rev 3 (owner 2026-10-31): every row comes from From Stock, nothing keyed in by hand. */
describe("UT-MO-F12 From Stock rows only", () => {
  const table = (kind: DocumentKind) =>
    renderToStaticMarkup(
      createElement(
        DocumentKindContext.Provider,
        { value: kind },
        createElement(ItemTable, {
          lines: [emptyLine()],
          currency: "THB",
          totals: calculateTotals(emptyQuotation()),
          selectedIndex: null,
          checkedKeys: new Set<string>(),
          readOnly: false,
          onSelectRow: () => undefined,
          onToggleCheck: () => undefined,
          onToggleAll: () => undefined,
          onRowAction: () => undefined,
          onAddRow: () => undefined,
        }),
      ),
    );

  it("hides Add row and points empty rows at From Stock; Quotation keeps Add row", () => {
    expect(MEMO_OUT_KIND.pickOnly).toBe(true);
    const memoOut = table(MEMO_OUT_KIND);
    expect(memoOut).not.toContain("Add row");
    expect(memoOut).toContain("Empty row · click to pick From Stock");
    expect(table(QUOTATION_KIND)).toContain("Add row");
  });
});

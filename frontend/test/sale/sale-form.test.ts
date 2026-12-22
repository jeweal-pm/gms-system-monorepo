import { describe, expect, it } from "vitest";
import {
  clearMemoOutRows,
  clearReserveRows,
  clearSourceRows,
  emptySale,
  lotToSaleLine,
  memoOutLineAmount,
  memoOutLineToSaleLine,
  memoOutRowCount,
  pickedMemoOutLineIds,
  pickedReserveLineIds,
  pickedStockIds,
  reserveLineToSaleLine,
  reserveRowCount,
  SALE_HREF,
  SALE_LINES_MAX,
  saleHeaderChangeConfirm,
  saleHref,
  saleLineSource,
  salePickerBlocked,
  saleSchema,
  saleSourceTag,
  saleStockNote,
  saleTableLine,
  toSaleInput,
  type SaleFormValues,
  type SaleLine,
} from "@/features/sale/form";
import { ID, LOT, MEMO_OUT_LINE, memoOutLine, RESERVE_LINE, reserveLine, STOCK, stockItem } from "./fixtures";

/** UT-SL-01…04 and UT-SL-06: the Sale form model (sale UI rev 1 + SA rev 1, FE-SL-003). */

const valid = (lines: SaleLine[]): SaleFormValues => ({
  ...emptySale(),
  docDate: "2026-11-18",
  dueDate: "2026-11-30",
  customerId: ID,
  shippingAddressId: ID,
  invoiceAddressId: ID,
  currency: "THB",
  lines: [...lines, ...emptySale().lines.slice(lines.length)],
});
const issues = (values: SaleFormValues) => {
  const result = saleSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((issue) => [issue.path.join("."), issue.message]);
};

describe("UT-SL-01 new sale and routes", () => {
  it("starts as a Draft with five empty rows and no source; routes under /sale/sale", () => {
    const sale = emptySale();
    expect(sale.status).toBe("DRAFT");
    expect(sale.lines).toHaveLength(5);
    expect(sale.lines.every((line) => line.saleSource === "" && line.reserveLineId === "" && line.memoStockId === "")).toBe(true);
    expect(SALE_HREF).toBe("/sale/sale");
    expect(saleHref(ID)).toBe(`/sale/sale/${ID}`);
  });

  it("requires the customer, both addresses, Due Date ≥ Doc Date and at least one row", () => {
    const empty = issues({ ...emptySale(), dueDate: "2026-11-01", docDate: "2026-11-18" }).map(([path]) => path);
    expect(empty).toEqual(expect.arrayContaining(["customerId", "shippingAddressId", "invoiceAddressId", "dueDate", "lines"]));
  });

  it("allows at most 200 rows", () => {
    const many = Array.from({ length: SALE_LINES_MAX + 1 }, () => reserveLineToSaleLine(reserveLine()));
    expect(issues({ ...valid([]), lines: many }).some(([, message]) => message === "Up to 200 rows")).toBe(true);
  });
});

describe("UT-SL-02 picked rows: reserve line and memo stock mapping, price prefill", () => {
  it("a Reserve line fills a locked row at its open quantity with the Reserve price (2 dp)", () => {
    const line = reserveLineToSaleLine(reserveLine());
    expect(line).toMatchObject({
      source: "STOCK", saleSource: "RESERVE", reserveLineId: RESERVE_LINE, memoStockId: STOCK, sourceDocNo: "RS-26110001",
      stockId: "260003", stoneCode: "TM-OV", locationId: "Memo", pcs: "2", weightCt: "1.360", priceUnit: "PER_CT", unitPrice: "12500.46",
      stockPendingPcs: "2", stockPendingWeightCt: "1.36",
    });
    expect(saleLineSource(line)).toBe("RESERVE");
  });

  it("an own-stock lot is an OWN_STOCK row with its real Location and no Stock ID; Sale Price is prefilled (company currency as is, foreign ÷ rate), editable, empty without a price or rate", () => {
    const own = stockItem({ source: "OWN_STOCK", location: "Safe A", lotKey: "OS" + ID, salePrice: "1250.50", ref: { type: "LOAD", id: ID, docNo: "LS-001", docDate: "2026-11-01" } });
    const line = lotToSaleLine(own, { currency: "THB", exchangeRate: "", companyCurrency: "THB" });
    expect(line).toMatchObject({ source: "STOCK", saleSource: "OWN_STOCK", lotKey: "OS" + ID, stockId: "", locationId: "Safe A", sourceDocNo: "LS-001", unitPrice: "1250.50", reserveLineId: "", memoStockId: "" });
    expect(lotToSaleLine(own, { currency: "USD", exchangeRate: "35", companyCurrency: "THB" }).unitPrice).toBe("35.73");
    expect(lotToSaleLine(own, { currency: "USD", exchangeRate: "", companyCurrency: "THB" }).unitPrice).toBe("");
    expect(lotToSaleLine({ ...own, salePrice: "0.00" }, { currency: "THB", exchangeRate: "", companyCurrency: "THB" }).unitPrice).toBe("");
    expect(lotToSaleLine(stockItem(), { currency: "THB", exchangeRate: "", companyCurrency: "THB" }).unitPrice).toBe("");
    // INV-20261214-002: a Memo Stock lot priced in another currency is converted when the rates are known.
    const memoAfn = { ...stockItem(), salePrice: "500", saleCurrency: "AFN" } as Parameters<typeof lotToSaleLine>[0];
    const rates = { baseCode: "THB", items: [{ code: "AFN", name: "Afghani", active: true, sellingRate: "100", buyingRate: null }] };
    expect(lotToSaleLine(memoAfn, { currency: "USD", exchangeRate: "33", companyCurrency: "THB", book: rates }).unitPrice).toBe("1515.15");
    expect(lotToSaleLine(memoAfn, { currency: "USD", exchangeRate: "33", companyCurrency: "THB" }).unitPrice).toBe("");
    expect(saleLineSource(line)).toBe("OWN_STOCK");
    // Revision 2 (FE-LOT-R2-001): a merged own lot (OL…, several Loads) prefills from its average Sale Price (÷ Selling Rate abroad).
    const merged = stockItem({ source: "OWN_STOCK", lotKey: "OL" + ID, merged: true, refCount: 3, salePrice: "1066.67", ref: { type: "LOAD", id: ID, docNo: "LS-001", docDate: "2026-11-01" } });
    expect(lotToSaleLine(merged, { currency: "THB", exchangeRate: "", companyCurrency: "THB" })).toMatchObject({ lotKey: "OL" + ID, saleSource: "OWN_STOCK", unitPrice: "1066.67" });
    expect(lotToSaleLine(merged, { currency: "USD", exchangeRate: "35", companyCurrency: "THB" }).unitPrice).toBe("30.48");
    expect(saleStockNote(line)).toBe("Available 3 pcs / 2.100 ct");
    const input = toSaleInput({ ...emptySale(), customerId: ID, shippingAddressId: ID, invoiceAddressId: ID, currency: "THB", lines: [{ ...line, unitPrice: "900" }] });
    expect(input.lines[0]).toMatchObject({ source: "OWN_STOCK", lotKey: "OS" + ID, unitPrice: "900" });
    expect(input.lines[0]).not.toHaveProperty("memoStockId");
    expect([...pickedStockIds([line])]).toEqual(["OS" + ID]);
    expect(issues(valid([{ ...line, pcs: "4" }])).join()).toContain("More than the available 3 pcs");
  });

  it("INV-20261204-002 E-3: a picked lot shows its stone code on the row before Save (not sent; the server keeps its own)", () => {
    const line = lotToSaleLine(stockItem({ source: "OWN_STOCK", lotKey: "OS" + ID, stoneCode: "RUBRD-1221GAAVVSSQAAA", location: "SAFE1" }));
    expect(line.stoneCode).toBe("RUBRD-1221GAAVVSSQAAA");
    expect(lotToSaleLine(stockItem()).stoneCode).toBe("");
    const input = toSaleInput({ ...emptySale(), customerId: ID, shippingAddressId: ID, invoiceAddressId: ID, currency: "THB", lines: [{ ...line, unitPrice: "900" }] });
    expect(input.lines[0]).not.toHaveProperty("stoneCode");
  });

  it("a Memo Stock lot fills a From Stock row at its pending with an empty Sale Price, its Memo Receive No. and no Stock ID", () => {
    const line = lotToSaleLine(stockItem());
    expect(line).toMatchObject({
      source: "STOCK", saleSource: "STOCK", reserveLineId: "", memoStockId: "", lotKey: LOT, sourceDocNo: "MR-26100012",
      stockId: "", locationId: "Memo", pcs: "3", weightCt: "2.100", priceUnit: "PER_PCS", unitPrice: "", stockPendingPcs: "3", stockPendingWeightCt: "2.100",
    });
  });
});

describe("UT-SL-03 row rules (Q-SL-06/08)", () => {
  it("accepts quantities up to the cap and a Sale Price > 0", () => {
    expect(issues(valid([{ ...reserveLineToSaleLine(reserveLine()), pcs: "2", weightCt: "1.36" }, { ...lotToSaleLine(stockItem()), unitPrice: "900" }]))).toEqual([]);
  });

  it("0 quantity, above the cap and a missing price are row errors naming the cap", () => {
    const reserve = { ...reserveLineToSaleLine(reserveLine()), pcs: "3", weightCt: "1.5" };
    const stock = { ...lotToSaleLine(stockItem()), pcs: "0", weightCt: "0" };
    const found = issues(valid([reserve, stock]));
    expect(found).toEqual(
      expect.arrayContaining([
        ["lines.0.pcs", "More than the reserved 2 pcs"],
        ["lines.0.weightCt", "More than the reserved 1.36 ct"],
        ["lines.1.pcs", "Enter the quantity"],
        ["lines.1.unitPrice", "Enter the sale price"],
      ]),
    );
    const overStock = issues(valid([{ ...lotToSaleLine(stockItem()), pcs: "4", unitPrice: "1" }]));
    expect(overStock).toContainEqual(["lines.0.pcs", "More than the available 3 pcs"]);
    expect(issues(valid([{ ...reserveLineToSaleLine(reserveLine()), unitPrice: "0" }]))).toContainEqual(["lines.0.unitPrice", "Enter the sale price"]);
  });

  it("a filled row without a picker source is refused (pick-only)", () => {
    const typed = { ...emptySale().lines[0]!, stone: "Ruby", pcs: "1", unitPrice: "10" };
    expect(issues(valid([typed]))).toContainEqual(["lines.0.pcs", "Pick this item From Reserve, From Memo Out or From Stock"]);
  });
});

describe("UT-SL-04 toSaleInput (api-contract SaleInput / LineInput)", () => {
  it("sends the customer, both addresses and per row only the contract line fields", () => {
    const reserve = { ...reserveLineToSaleLine(reserveLine()), pcs: "1", weightCt: "0.68", discountValue: "5", itemNote: "  gift  " };
    const stock = { ...lotToSaleLine(stockItem()), lineId: "saved-line", unitPrice: "950" };
    const input = toSaleInput(valid([reserve, stock]));
    expect(input).toMatchObject({ customerId: ID, shippingAddressId: ID, invoiceAddressId: ID, currency: "THB", docDate: "2026-11-18", dueDate: "2026-11-30" });
    expect(input.lines).toEqual([
      { source: "RESERVE", reserveLineId: RESERVE_LINE, pcs: 1, weightCt: "0.68", unitPrice: "12500.46", discount: { type: "PERCENT", value: "5" }, itemNote: "gift", photoIds: [] },
      { id: "saved-line", source: "STOCK", lotKey: LOT, pcs: 3, weightCt: "2.100", unitPrice: "950", discount: { type: "NONE", value: "0" }, itemNote: "", photoIds: [] },
    ]);
  });
});

describe("UT-SL-05a picker helpers", () => {
  it("From Reserve is blocked until a customer, then a currency, is chosen", () => {
    expect(salePickerBlocked({ customerId: "", currency: "THB" })).toBe("Choose a customer first");
    expect(salePickerBlocked({ customerId: ID, currency: "" })).toBe("Choose a currency first");
    expect(salePickerBlocked({ customerId: ID, currency: "THB" })).toBeNull();
  });

  it("each picker leaves out only its own rows already on the document", () => {
    const lines = [reserveLineToSaleLine(reserveLine()), lotToSaleLine(stockItem({ lotKey: "other" })), ...emptySale().lines];
    expect([...pickedReserveLineIds(lines)]).toEqual([RESERVE_LINE]);
    // The Reserve row's Memo Stock item is not "picked From Stock".
    expect([...pickedStockIds(lines)]).toEqual(["other"]);
    expect(STOCK).toBeTruthy();
  });

  it("row panel note and table caption name the source", () => {
    expect(saleStockNote(reserveLineToSaleLine(reserveLine()))).toBe("Reserved 2 pcs / 1.36 ct · RS-26110001");
    expect(saleStockNote(lotToSaleLine(stockItem()))).toBe("Available 3 pcs / 2.100 ct");
    expect(saleStockNote(emptySale().lines[0]!)).toBeNull();
    expect(saleTableLine(reserveLineToSaleLine(reserveLine())).stockId).toBe("260003 · from RS-26110001");
    // A lot line has no Stock ID: the caption stands alone (Sale shows the Stock ID of reserve / legacy lines, owner Q3).
    expect(saleTableLine(lotToSaleLine(stockItem())).stockId).toBe("from MR-26100012");
    const empty = emptySale().lines[0]!;
    expect(saleTableLine(empty)).toBe(empty);
  });
});

describe("UT-SL-06 customer / currency change clears From Reserve rows only (Q-SL-05)", () => {
  it("empties From Reserve rows, keeps From Stock rows, and does nothing without them", () => {
    const stock = lotToSaleLine(stockItem());
    const lines = [reserveLineToSaleLine(reserveLine()), stock, ...emptySale().lines.slice(2)];
    expect(reserveRowCount(lines)).toBe(1);
    const cleared = clearReserveRows(lines)!;
    expect(cleared).toHaveLength(lines.length);
    expect(cleared[0]).toMatchObject({ saleSource: "", reserveLineId: "", stockId: "", pcs: "" });
    expect(cleared[1]).toBe(stock);
    expect(clearReserveRows([stock])).toBeNull();
  });

  it("asks with the row count and the changed field", () => {
    expect(saleHeaderChangeConfirm(1, "customer")).toEqual({
      title: "Change the customer?",
      body: "This removes the 1 row taken From Reserve. Rows taken From Stock stay.",
      cancelLabel: "Keep customer",
      confirmLabel: "Change customer",
    });
    expect(saleHeaderChangeConfirm(2, "currency").body).toContain("2 rows");
    expect(saleHeaderChangeConfirm(2, "currency").cancelLabel).toBe("Cancel");
    // INV-20261214-002: with prices to convert the question is Recalculate / Cancel.
    expect(saleHeaderChangeConfirm(0, "currency", { from: "THB", to: "USD" })).toEqual({
      title: "Recalculate prices?",
      body: "Prices are in THB. Recalculate them in USD at the new exchange rate? Cancel keeps THB.",
      cancelLabel: "Cancel",
      confirmLabel: "Recalculate",
      confirmVariant: "primary",
    });
    expect(saleHeaderChangeConfirm(1, "customer", { from: "THB", to: "USD" }).title).toBe("Change the customer?");
  });
});

describe("UT-SL-09 From Memo Out row (sale UI rev 2, P-03 / T-09b)", () => {
  it("an outstanding Memo Out line fills a locked row at its outstanding with the Memo Out net price (2 dp) and its Memo Out No.", () => {
    const line = memoOutLineToSaleLine(memoOutLine());
    expect(line).toMatchObject({
      source: "STOCK", saleSource: "MEMO_OUT", memoOutLineId: MEMO_OUT_LINE, reserveLineId: "", memoStockId: "", lotKey: "", sourceDocNo: "MO-26120004",
      stockId: "260021", lot: "L-2612-001", locationId: "Bangkok", stone: "Sapphire", cerNo: "GRS-77", stoneCode: "SP-RD",
      pcs: "2", weightCt: "1.400", priceUnit: "PER_CT", unitPrice: "950.50", stockPendingPcs: "2", stockPendingWeightCt: "1.400",
    });
    expect(saleLineSource(line)).toBe("MEMO_OUT");
    // A lot Memo Out line has no Stock ID: the caption stands alone.
    expect(saleTableLine(memoOutLineToSaleLine(memoOutLine({ stockId: "" }))).stockId).toBe("from MO-26120004");
    expect(saleTableLine(line).stockId).toBe("260021 · from MO-26120004");
  });

  it("P-03c Amount: net price × outstanding weight (per ct) or pcs (per pcs), 2 dp", () => {
    expect(memoOutLineAmount(memoOutLine())).toBe("1330.70");
    expect(memoOutLineAmount(memoOutLine({ priceUnit: "PER_PCS" }))).toBe("1901.00");
  });
});

describe("UT-SL-10 From Memo Out caps and Save (T-09b, api-contract rev 2)", () => {
  it("Pcs / Weight > 0 and ≤ the outstanding; Sale Price > 0", () => {
    expect(issues(valid([{ ...memoOutLineToSaleLine(memoOutLine()), pcs: "1", weightCt: "0.7" }]))).toEqual([]);
    const over = issues(valid([{ ...memoOutLineToSaleLine(memoOutLine()), pcs: "3", weightCt: "1.5", unitPrice: "0" }]));
    expect(over).toEqual(
      expect.arrayContaining([
        ["lines.0.pcs", "More than the outstanding 2 pcs"],
        ["lines.0.weightCt", "More than the outstanding 1.400 ct"],
        ["lines.0.unitPrice", "Enter the sale price"],
      ]),
    );
  });

  it("toSaleInput sends only the Memo Out line reference with Pcs / Weight / price / discount", () => {
    const row = { ...memoOutLineToSaleLine(memoOutLine()), pcs: "1", weightCt: "0.7", unitPrice: "1000", discountValue: "10" };
    expect(toSaleInput(valid([row])).lines).toEqual([
      { source: "MEMO_OUT", memoOutLineId: MEMO_OUT_LINE, pcs: 1, weightCt: "0.7", unitPrice: "1000", discount: { type: "PERCENT", value: "10" }, itemNote: "", photoIds: [] },
    ]);
  });

  it("row panel note: Out x pcs / y ct · Memo Out No.", () => {
    expect(saleStockNote(memoOutLineToSaleLine(memoOutLine()))).toBe("Out 2 pcs / 1.400 ct · MO-26120004");
    expect(saleSourceTag(memoOutLineToSaleLine(memoOutLine()))).toBe("From Memo Out");
    expect(saleSourceTag(lotToSaleLine(stockItem()))).toBeNull();
    expect(saleSourceTag(emptySale().lines[0]!)).toBeNull();
  });
});

describe("UT-SL-11 From Memo Out helpers (I-02b)", () => {
  const lines = () => [reserveLineToSaleLine(reserveLine()), memoOutLineToSaleLine(memoOutLine()), lotToSaleLine(stockItem()), ...emptySale().lines.slice(3)];

  it("each customer picker leaves out only its own lines; From Stock ignores Memo Out rows", () => {
    expect([...pickedMemoOutLineIds(lines())]).toEqual([MEMO_OUT_LINE]);
    expect([...pickedReserveLineIds(lines())]).toEqual([RESERVE_LINE]);
    expect([...pickedStockIds(lines())]).toEqual([LOT]);
  });

  it("clears Memo Out rows alone, Reserve rows alone, or both (customer / currency change); From Stock stays", () => {
    expect(memoOutRowCount(lines())).toBe(1);
    expect(reserveRowCount(lines())).toBe(1);
    const memoCleared = clearMemoOutRows(lines())!;
    expect(memoCleared.map((line) => line.saleSource).slice(0, 3)).toEqual(["RESERVE", "", "STOCK"]);
    expect(memoCleared[1]).toMatchObject({ memoOutLineId: "", sourceDocNo: "", pcs: "" });
    expect(clearReserveRows(lines())!.map((line) => line.saleSource).slice(0, 3)).toEqual(["", "MEMO_OUT", "STOCK"]);
    expect(clearSourceRows(lines())!.map((line) => line.saleSource).slice(0, 3)).toEqual(["", "", "STOCK"]);
    expect(clearMemoOutRows([lotToSaleLine(stockItem())])).toBeNull();
  });

  it("the confirm names both kinds with the total row count", () => {
    expect(saleHeaderChangeConfirm({ reserve: 1, memoOut: 2 }, "customer").body).toBe("This removes the 3 rows taken From Reserve and From Memo Out. Rows taken From Stock stay.");
    expect(saleHeaderChangeConfirm({ reserve: 0, memoOut: 1 }, "currency").body).toBe("This removes the 1 row taken From Memo Out. Rows taken From Stock stay.");
    expect(saleHeaderChangeConfirm({ reserve: 0, memoOut: 0 }, "currency").body).toBe("");
  });
});

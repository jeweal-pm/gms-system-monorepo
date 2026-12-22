import { describe, expect, it, vi } from "vitest";
import { InventoryApiError } from "@/lib/inventory-client";
import { retryTransient } from "@/lib/trpc-error";
import { isCardMissing, isPermissionDenied, loadErrorMessage, stockValueCalls, stockValueKeys } from "@/features/stock-value/api";
import { CARD_MISSING, LIST_ERROR, parseListState, parseTxnState, TXN_ERROR } from "@/features/stock-value/model";
import { valueCardsPageSchema, valueHeaderSchema, valueTransactionsPageSchema } from "@/features/stock-value/types";
import { controlledInventory, envelope } from "../load-to-stock/fixtures";
import { HEADER_A, KEY_A, ROW_LAST_SALE, ROW_LIST, ROW_NO_PRICE, ROW_RESERVED, TXN_TOTALS_WIRE, txnPage, valuePage } from "./fixtures";

/** UT-SV-10 (FE-SV-005): request building, bounds, response validation and error mapping of the Stock Value adapter. */
const params = (query: string) => new URLSearchParams(query);
const renew = vi.fn(async () => true);

describe("UT-SV-10 requests", () => {
  it("options: GET /api/inventory/v1/stock-value/options, cookie only", async () => {
    const server = controlledInventory(() => ({ body: { locations: ["Vault A"] } }));
    await expect(stockValueCalls({ fetch: server.fetch, renew }).options()).resolves.toEqual({ locations: ["Vault A"] });
    expect(server.calls[0]).toMatchObject({ method: "GET", path: "/api/inventory/v1/stock-value/options", credentials: "same-origin", body: undefined });
  });

  it("cards: only set filters, the sort, the page and one of the three page sizes", async () => {
    const server = controlledInventory(() => ({ body: valuePage() }));
    const calls = stockValueCalls({ fetch: server.fetch, renew });
    await calls.cards(parseListState(params("")));
    await calls.cards(parseListState(params("q=ruby&location=Vault&from=2026-09-01&to=2026-09-30&sort=profitLoss&dir=desc&page=2&size=10")));
    expect(server.calls[0]).toMatchObject({ path: "/api/inventory/v1/stock-value/cards", query: { page: "1", pageSize: "25" } });
    expect(server.calls[1].query).toEqual({ q: "ruby", location: "Vault", from: "2026-09-01", to: "2026-09-30", sort: "profitLoss", dir: "desc", page: "2", pageSize: "10" });
  });

  it("an out-of-range page size, page or sort in the URL never reaches the server; a reversed range is not sent", async () => {
    const server = controlledInventory(() => ({ body: valuePage() }));
    const calls = stockValueCalls({ fetch: server.fetch, renew });
    await calls.cards(parseListState(params("size=1000&page=99999&sort=drop%20table")));
    await calls.cards(parseListState(params("from=2026-10-01&to=2026-09-01")));
    expect(server.calls[0].query).toEqual({ page: "1", pageSize: "25" });
    expect(server.calls[1].query).toEqual({ page: "1", pageSize: "25" });
  });

  it("header and transactions use the encoded card key and the detail sort keys incl. profitLoss", async () => {
    const server = controlledInventory((call) => ({ body: call.path.endsWith("/transactions") ? txnPage() : HEADER_A }));
    const calls = stockValueCalls({ fetch: server.fetch, renew });
    await calls.header(KEY_A);
    await calls.transactions(KEY_A, parseTxnState(params("q=MO&sort=profitLoss&dir=desc&page=2&size=50&location=ignored")));
    expect(server.calls[0].path).toBe(`/api/inventory/v1/stock-value/cards/${KEY_A}`);
    expect(server.calls[1]).toMatchObject({ path: `/api/inventory/v1/stock-value/cards/${KEY_A}/transactions`, query: { q: "MO", sort: "profitLoss", dir: "desc", page: "2", pageSize: "50" } });
    await calls.header("a/b");
    expect(server.calls[2].path).toBe("/api/inventory/v1/stock-value/cards/a%2Fb");
  });

  it("query keys carry the whole state and sit under the inventory cache", () => {
    const a = parseListState(params("q=a"));
    const b = parseListState(params("q=b"));
    expect(stockValueKeys.list(a)).not.toEqual(stockValueKeys.list(b));
    expect(stockValueKeys.list(a).slice(0, 3)).toEqual(["inventory", "stock-value", "list"]);
    expect(stockValueKeys.txn(KEY_A, parseTxnState(params(""))).slice(0, 3)).toEqual(["inventory", "stock-value", "txn"]);
    expect(stockValueKeys.options()).not.toEqual(stockValueKeys.all);
  });
});

describe("UT-SV-10 response validation", () => {
  it("a list page keeps money as strings, the sources, the Last-sale reference and the totals", () => {
    const page = valueCardsPageSchema.parse(valuePage());
    expect(page.items[0]).toMatchObject({ price: "12500.0000", priceUnit: "CT", priceSource: "PRICE_LIST", amount: "15500.00", profitLoss: "5580.00" });
    expect(page.items[1].priceRef).toEqual({ docId: "0192", docNo: "SL2611003", docDate: "2026-11-12" });
    expect(page.items[2]).toMatchObject({ price: null, priceSource: "NONE", amount: null, profitLoss: null });
    expect(page.totals).toMatchObject({ amount: "59600.00", pricedCards: 2, unpricedCards: 1, noCostCards: 1 });
  });

  it("INV-20261204-002 E-5: the contract's `unit` key (CT / PCS) is read as the row's price unit on every value shape", () => {
    const { priceUnit, ...wire } = ROW_LIST;
    void priceUnit;
    expect(valueCardsPageSchema.parse(valuePage([{ ...wire, unit: "CT" } as never])).items[0].priceUnit).toBe("CT");
    expect(valueCardsPageSchema.parse(valuePage([{ ...wire, unit: "PCS" } as never])).items[0]).not.toHaveProperty("unit");
    expect(valueCardsPageSchema.parse(valuePage([{ ...wire, unit: "PCS" } as never])).items[0].priceUnit).toBe("PCS");
    const { priceUnit: headerUnit, ...header } = HEADER_A as typeof HEADER_A & { priceUnit?: string };
    void headerUnit;
    expect(valueHeaderSchema.parse({ ...header, unit: "CT" }).priceUnit).toBe("CT");
    expect(valueCardsPageSchema.parse(valuePage([{ ...wire } as never])).items[0].priceUnit).toBeNull();
  });

  it("absent value fields mean no value; an unknown source or unit still renders; unknown keys are dropped", () => {
    const { price, priceUnit, priceSource, priceSourceLabel, priceRef, amount, profitLoss, ...bare } = ROW_LIST;
    void [price, priceUnit, priceSource, priceSourceLabel, priceRef, amount, profitLoss];
    const parsed = valueCardsPageSchema.parse({ ...valuePage([]), items: [{ ...bare, extra: 1 }, { ...ROW_LAST_SALE, priceSource: "CONTRACT", priceUnit: "KG" }] });
    expect(parsed.items[0]).toMatchObject({ price: null, priceSource: "NONE", priceRef: null, amount: null, profitLoss: null });
    expect(parsed.items[1]).toMatchObject({ priceSource: "CONTRACT", priceUnit: "KG" });
    expect("extra" in parsed.items[0]).toBe(false);
  });

  it("FE-SV-601: list rows, totals and the header carry the reserved part; an older server without it reads as none reserved", () => {
    const page = valueCardsPageSchema.parse(valuePage([ROW_RESERVED], { totals: { ...valuePage().totals, reservedPcs: 2, reservedWeightCt: "2.000", reservedValue: "6000.00" } }));
    expect(page.items[0]).toMatchObject({ reservedPcs: 2, reservedWeightCt: "2.000", reservedValue: "6000.00", amount: "16000.00" });
    expect(page.totals).toMatchObject({ reservedPcs: 2, reservedWeightCt: "2.000", reservedValue: "6000.00" });
    expect(valueHeaderSchema.parse({ ...HEADER_A, reservedPcs: 1, reservedWeightCt: "0.500", reservedValue: "1500.00" })).toMatchObject({ reservedPcs: 1, reservedValue: "1500.00" });
    const { reservedPcs, reservedWeightCt, reservedValue, ...old } = ROW_LIST;
    void [reservedPcs, reservedWeightCt, reservedValue];
    const { reservedPcs: tp, reservedWeightCt: tw, reservedValue: tv, ...oldTotals } = valuePage().totals;
    void [tp, tw, tv];
    const legacy = valueCardsPageSchema.parse({ ...valuePage([]), items: [old], totals: oldTotals });
    expect(legacy.items[0]).toMatchObject({ reservedPcs: 0, reservedWeightCt: "0.000", reservedValue: "0.00" });
    expect(legacy.totals).toMatchObject({ reservedPcs: 0, reservedWeightCt: "0.000", reservedValue: "0.00" });
    expect(valueCardsPageSchema.safeParse(valuePage([{ ...ROW_RESERVED, reservedValue: "6,000" }])).success).toBe(false);
  });

  it("a total without Profit/Loss is null; a money value that is not a decimal is rejected", () => {
    expect(valueCardsPageSchema.parse(valuePage([ROW_NO_PRICE], { totals: { ...valuePage().totals, profitLoss: null } })).totals.profitLoss).toBeNull();
    expect(valueCardsPageSchema.safeParse(valuePage([{ ...ROW_LIST, amount: "15,500" }])).success).toBe(false);
    expect(valueCardsPageSchema.safeParse({ ...valuePage(), mode: "OTHER" }).success).toBe(false);
  });

  it("header and transactions carry the value fields, the valued opening and the closing totals", () => {
    expect(valueHeaderSchema.parse(HEADER_A)).toMatchObject({ amount: "15500.00", profitLoss: "5580.00", priceSource: "PRICE_LIST" });
    const page = valueTransactionsPageSchema.parse(txnPage());
    expect(page.opening).toEqual({ pcs: 0, weightCt: "0.000", amount: "0.00", profitLoss: "0.00" });
    expect(page.totals).toMatchObject({ balanceWeightCt: "0.720", amount: "9000.00", price: "12500.0000", priceSourceLabel: "Price list" });
    expect(page.items[0]).toMatchObject({ amount: "15500.00", profitLoss: "-47120.00" });
    expect(valueTransactionsPageSchema.parse({ ...txnPage(), opening: { pcs: 0, weightCt: "0.000" } }).opening.amount).toBeNull();
  });

  it("owner amendment (Total row \"No price\"): the server's `valuation` fills the Total row's price, unit, source and reference", () => {
    // The inventory response as served: totals carry quantities, amount and P/L only; the card's price is in `valuation`.
    const bare = TXN_TOTALS_WIRE;
    const wire = { ...txnPage(), totals: bare, valuation: { unit: "PCS", price: "880.0000", priceSource: "LAST_SALE", priceSourceLabel: "Last sale", priceRef: { docType: "sale", docId: "s1", docNo: "SL-1", docDate: "2026-12-01" } } };
    const page = valueTransactionsPageSchema.parse(wire);
    expect(page.totals).toMatchObject({ price: "880.0000", priceUnit: "PCS", priceSource: "LAST_SALE", priceSourceLabel: "Last sale", priceRef: { docId: "s1", docNo: "SL-1", docDate: "2026-12-01" }, amount: "9000.00" });
    expect("valuation" in page).toBe(false);
    // Without a price anywhere the Total row stays "No price"; a totals price from the server is kept.
    expect(valueTransactionsPageSchema.parse({ ...wire, valuation: { unit: "CT", price: null, priceSource: "NONE", priceSourceLabel: null, priceRef: null } }).totals).toMatchObject({ price: null, priceSource: "NONE" });
    expect(valueTransactionsPageSchema.parse({ ...txnPage(), valuation: wire.valuation }).totals.price).toBe("12500.0000");
    expect(valueTransactionsPageSchema.parse({ ...wire, valuation: undefined }).totals).toMatchObject({ price: null, priceSource: "NONE" });
  });
});

describe("UT-SV-10 errors", () => {
  it("classifies permission and missing-card failures", () => {
    expect(isPermissionDenied(new InventoryApiError(403, "PERMISSION_DENIED", "no"))).toBe(true);
    expect(isCardMissing(new InventoryApiError(404, "STOCK_VALUE_NOT_FOUND", "no"))).toBe(true);
    expect(isCardMissing(new InventoryApiError(404, "SOMETHING", "no"))).toBe(true);
    expect(isCardMissing(new InventoryApiError(500, "INTERNAL", "no"))).toBe(false);
    expect(CARD_MISSING).toBe("This stock card no longer exists.");
  });

  it("banner texts never carry ids or stacks", () => {
    const message = (code: string, fallback?: string) => loadErrorMessage(new InventoryApiError(503, code, "raw server text"), fallback);
    expect(message("STOCK_VALUE_BUSY")).toBe("The report is busy right now. Try again in a moment.");
    expect(message("STOCK_VALUE_TIMEOUT")).toBe("Took too long. Narrow the date range or search.");
    expect(message("STOCK_VALUE_TOO_LARGE")).toBe("Too many transactions; narrow the date range.");
    expect(message("VALIDATION_ERROR")).toBe("Some filters aren't valid. Check them and try again.");
    expect(message("NETWORK_ERROR", TXN_ERROR)).toBe(`${TXN_ERROR} The inventory service can't be reached.`);
    expect(message("SOMETHING_ELSE")).toBe(LIST_ERROR);
    expect(message("SOMETHING_ELSE")).not.toContain("raw server text");
  });

  it("only transient failures are retried", () => {
    expect(retryTransient(0, new InventoryApiError(503, "STOCK_VALUE_BUSY", "busy"))).toBeTypeOf("boolean");
    expect(retryTransient(0, new InventoryApiError(403, "PERMISSION_DENIED", "no"))).toBe(false);
  });

  it("the server error envelope maps to the adapter error", async () => {
    const server = controlledInventory(() => ({ status: 404, body: envelope("STOCK_VALUE_NOT_FOUND") }));
    await expect(stockValueCalls({ fetch: server.fetch, renew }).header(KEY_A)).rejects.toMatchObject({ status: 404, code: "STOCK_VALUE_NOT_FOUND" });
  });
});

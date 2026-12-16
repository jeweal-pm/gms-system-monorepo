import { describe, expect, it } from "vitest";
import { emptyLine } from "@/features/quotation/lib/defaults";
import { currencyChangeConfirm, currencyChangePatch, type CurrencyBoundRows, type RateBook } from "@/features/trade-document/document-currency";
import { emptyPurchaseLine, memoStockToPurchaseLine, purchaseOrderLineToPurchaseLine } from "@/features/purchase/form";
import { memoRow, poRow } from "../purchase/fixtures";
import { MEMO_RETURN_CURRENCY_BOUND } from "@/features/memo-return/api";

/** INV-20261214-002 on vendor documents (owner 2026-12-16): Recalculate / Cancel, rows bound to the old currency go. */
const book: RateBook = {
  baseCode: "THB",
  items: [
    { code: "THB", name: "Thai Baht", active: true, sellingRate: null, buyingRate: null },
    { code: "USD", name: "US Dollar", active: true, sellingRate: "33.0000", buyingRate: "32.5" },
  ],
};
const THB = { currency: "THB", exchangeRate: "" };
const USD = { currency: "USD", exchangeRate: "33.0000" };
const line = (over: Record<string, string> = {}) => ({ ...emptyLine(), stone: "Ruby", pcs: "1", weightCt: "1", unitPrice: "3300", discountType: "PERCENT", discountValue: "", ...over });
const money = (lines: ReturnType<typeof line>[]) => ({
  lines,
  discount: { enabled: true, type: "AMOUNT", value: "330" },
  serviceCharges: [{ chargeId: "c1", amount: "66" }],
  labor: { enabled: false, work: "", basis: "PCS", qty: "", rate: "" },
});

describe("currencyChangePatch", () => {
  it("recalculates every amount (old × old rate ÷ new rate) when no row is bound", () => {
    const plan = currencyChangePatch(money([line()]), THB, USD, book);
    expect(plan.removed).toBe(0);
    expect(plan.recalculated).toBe(true);
    expect(plan.patch?.lines?.[0].unitPrice).toBe("100.00");
    expect(plan.patch?.discount?.value).toBe("10.00");
    expect(plan.patch?.serviceCharges?.[0].amount).toBe("2.00");
  });

  it("removes bound rows and recalculates only what is left", () => {
    const bound: CurrencyBoundRows<ReturnType<typeof line>> = {
      count: (lines) => lines.filter((l) => l.lot === "L1").length,
      clear: (lines) => lines.map((l) => (l.lot === "L1" ? line({ stone: "", pcs: "", weightCt: "", unitPrice: "" }) : l)),
      removal: (n) => `removes ${n}`,
    };
    const plan = currencyChangePatch(money([line({ lot: "L1" }), line({ unitPrice: "66" })]), THB, USD, book, bound);
    expect(plan.removed).toBe(1);
    expect(plan.patch?.lines?.map((l) => l.unitPrice)).toEqual(["", "2.00"]);
  });

  it("no money and no bound rows, the same currency, or unknown rates: nothing to ask", () => {
    const empty = { lines: [line({ unitPrice: "" })] };
    expect(currencyChangePatch(empty, THB, USD, book).patch).toBeNull();
    expect(currencyChangePatch(money([line()]), USD, USD, book).patch).toBeNull();
    expect(currencyChangePatch(money([line()]), THB, USD, undefined).patch).toBeNull();
    expect(currencyChangePatch(money([line()]), { currency: "", exchangeRate: "" }, USD, book).patch).toBeNull();
  });
});

describe("currencyChangeConfirm", () => {
  it("Recalculate / Cancel, naming removed rows first; only removal asks Change currency", () => {
    expect(currencyChangeConfirm("", { from: "THB", to: "USD" })).toMatchObject({ title: "Recalculate prices?", confirmLabel: "Recalculate", cancelLabel: "Cancel", confirmVariant: "primary" });
    expect(currencyChangeConfirm("This removes 2 rows.", { from: "THB", to: "USD" }).body).toBe(
      "This removes 2 rows. Prices are in THB. Recalculate them in USD at the new exchange rate? Cancel keeps THB.",
    );
    expect(currencyChangeConfirm("This removes 2 rows.", null)).toEqual({ title: "Change the currency?", body: "This removes 2 rows.", cancelLabel: "Cancel", confirmLabel: "Change currency" });
  });
});

describe("vendor document bound rows", () => {
  it("UT-PU-17 (SA-PU-30): a source row's starting Price in the purchase currency (Setup › Currency Selling Rate)", () => {
    const thb = { document: THB, book };
    const usd = { document: USD, book };
    expect(memoStockToPurchaseLine(memoRow({ currency: "USD", netUnitPrice: "100.0000" }), undefined, thb).unitPrice).toBe("3300.00");
    expect(purchaseOrderLineToPurchaseLine(poRow({ currency: "THB", netUnitPrice: "3300.00" }), usd).unitPrice).toBe("100.00");
    expect(purchaseOrderLineToPurchaseLine(poRow({ currency: "USD", netUnitPrice: "12.345" }), usd).unitPrice).toBe("12.35");
    expect(memoStockToPurchaseLine(memoRow({ currency: "XXX", netUnitPrice: "10" }), undefined, thb).unitPrice).toBe("");
    // Without a purchase context the price is copied as it is.
    expect(purchaseOrderLineToPurchaseLine(poRow({ currency: "USD", netUnitPrice: "100" })).unitPrice).toBe("100.00");
  });

  it("UT-PU-19 (SA-PU-31): a Purchase currency change keeps picked rows and recalculates them with the rest", () => {
    const picked = { ...purchaseOrderLineToPurchaseLine(poRow({ currency: "USD", netUnitPrice: "100" }), { document: THB, book }), discountType: "PERCENT", discountValue: "" };
    const plan = currencyChangePatch({ lines: [picked] }, THB, USD, book);
    expect(plan.removed).toBe(0);
    expect(plan.patch?.lines?.[0]).toMatchObject({ purchaseOrderLineId: picked.purchaseOrderLineId, unitPrice: "100.00" });
  });

  it("Memo Return: every filled row is a Memo Stock lot and goes", () => {
    const lot = { ...emptyPurchaseLine(), stone: "Ruby", pcs: "1", weightCt: "1", unitPrice: "100", lotKey: "k1" };
    const lines = [lot, { ...emptyPurchaseLine() }] as never[];
    expect(MEMO_RETURN_CURRENCY_BOUND.count(lines)).toBe(1);
    expect(MEMO_RETURN_CURRENCY_BOUND.clear(lines)!.some((l) => (l as { lotKey: string }).lotKey === "k1")).toBe(false);
    expect(MEMO_RETURN_CURRENCY_BOUND.clear([{ ...emptyPurchaseLine() }] as never[])).toBeNull();
    expect(MEMO_RETURN_CURRENCY_BOUND.removal(2)).toBe("This removes the 2 rows taken from Memo Stock.");
  });
});

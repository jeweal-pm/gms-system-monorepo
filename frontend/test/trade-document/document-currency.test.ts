import { describe, expect, it } from "vitest";
import { dec } from "@/features/quotation/lib/decimal";
import { convertDocumentMoney, convertMoney, lotPriceIn, rateOf, recalculateConfirm, type RateBook } from "@/features/trade-document/document-currency";
import { lotUnitPrice } from "@/features/trade-document/customer-stock";

/** INV-20261214-002: document money follows the document currency (owner 2026-12-15: Recalculate / Cancel). */
const book: RateBook = {
  baseCode: "THB",
  items: [
    { code: "THB", name: "Thai Baht", active: true, sellingRate: null, buyingRate: null },
    { code: "USD", name: "US Dollar", active: true, sellingRate: "33.0000", buyingRate: "32.5" },
    { code: "AED", name: "UAE Dirham", active: true, sellingRate: "10.0000", buyingRate: "9.8" },
    { code: "AFN", name: "Afghani", active: true, sellingRate: "100.0000", buyingRate: "99" },
    { code: "XXX", name: "No rate", active: true, sellingRate: null, buyingRate: null },
  ],
};

describe("rateOf", () => {
  it("company currency is 1, the document currency uses its own rate, others the Selling Rate", () => {
    expect(rateOf("THB", book)).toBe(dec(1));
    expect(rateOf("USD", book)).toBe(dec("33"));
    expect(rateOf("USD", book, { currency: "USD", exchangeRate: "35" })).toBe(dec("35"));
    expect(rateOf("USD", book, { currency: "USD", exchangeRate: "" })).toBe(dec("33"));
    expect(rateOf("XXX", book)).toBeNull();
    expect(rateOf("USD", undefined)).toBeNull();
    expect(rateOf("", book)).toBeNull();
  });
});

describe("convertMoney", () => {
  it("old price × old rate ÷ new rate, 2 dp half up; empty or unknown stays", () => {
    expect(convertMoney("15000", dec(1), dec(33))).toBe("454.55");
    expect(convertMoney("454.55", dec(33), dec(10))).toBe("1500.02");
    expect(convertMoney("", dec(1), dec(33))).toBe("");
    expect(convertMoney("100", null, dec(33))).toBe("100");
    expect(convertMoney("100", dec(33), dec(33))).toBe("100");
  });
});

describe("lotPriceIn / lotUnitPrice", () => {
  const usd = { currency: "USD", exchangeRate: "33.0000" };
  it("own stock (company currency) and Memo Stock (its currency) are converted to the document currency", () => {
    expect(lotPriceIn({ salePrice: "15000", saleCurrency: "THB" }, usd, book)).toBe("454.55");
    expect(lotPriceIn({ salePrice: "500", saleCurrency: "AFN" }, { currency: "THB", exchangeRate: "" }, book)).toBe("50000.00");
    expect(lotPriceIn({ salePrice: "500", saleCurrency: "AFN" }, usd, book)).toBe("1515.15");
    expect(lotPriceIn({ salePrice: "600", saleCurrency: "USD" }, usd, book)).toBe("600.00");
  });
  it("no price, no currency or an unknown rate leaves it empty", () => {
    expect(lotPriceIn({ salePrice: null, saleCurrency: "THB" }, usd, book)).toBe("");
    expect(lotPriceIn({ salePrice: "0", saleCurrency: "THB" }, usd, book)).toBe("");
    expect(lotPriceIn({ salePrice: "10", saleCurrency: null }, usd, book)).toBe("");
    expect(lotPriceIn({ salePrice: "10", saleCurrency: "XXX" }, usd, book)).toBe("");
    expect(lotPriceIn({ salePrice: "10", saleCurrency: "THB" }, usd, undefined)).toBe("");
  });
  it("lotUnitPrice keeps the code-only form (same currency only) and converts with a document + rates", () => {
    expect(lotUnitPrice({ salePrice: "600", saleCurrency: "THB" }, "THB")).toBe("600.00");
    expect(lotUnitPrice({ salePrice: "600", saleCurrency: "THB" }, "USD")).toBe("");
    expect(lotUnitPrice({ salePrice: "600", saleCurrency: "THB" }, usd, book)).toBe("18.18");
    expect(lotUnitPrice({ salePrice: "600", saleCurrency: "THB" })).toBe("");
  });
});

describe("convertDocumentMoney", () => {
  const line = (unitPrice: string, discountType = "PERCENT", discountValue = "") => ({ unitPrice, discountType, discountValue, stone: "Ruby" });
  const values = {
    lines: [line("15000", "AMOUNT", "330"), line("600", "PERCENT", "10"), line("")],
    discount: { enabled: true, type: "AMOUNT", value: "3300" },
    serviceCharges: [{ chargeId: "c1", amount: "66" }],
    labor: { enabled: true, work: "Setting", basis: "PCS", qty: "2", rate: "330" },
  };
  it("converts prices, amount discounts, charges and the labor rate; percentages and empty rows stay", () => {
    const patch = convertDocumentMoney(values, dec(1), dec(33))!;
    expect(patch.lines!.map((l) => [l.unitPrice, l.discountValue])).toEqual([["454.55", "10.00"], ["18.18", "10"], ["", ""]]);
    expect(patch.lines![2]).toBe(values.lines[2]);
    expect(patch.discount).toEqual({ enabled: true, type: "AMOUNT", value: "100.00" });
    expect(patch.serviceCharges).toEqual([{ chargeId: "c1", amount: "2.00" }]);
    expect(patch.labor!.rate).toBe("10.00");
  });
  it("nothing to convert or unknown rates: null", () => {
    expect(convertDocumentMoney({ lines: [line("")] }, dec(1), dec(33))).toBeNull();
    expect(convertDocumentMoney(values, null, dec(33))).toBeNull();
    expect(convertDocumentMoney(values, dec(33), dec(33))).toBeNull();
    expect(convertDocumentMoney({ ...values, discount: { enabled: false, type: "PERCENT", value: "5" } }, dec(1), dec(33))!.discount).toBeUndefined();
  });
});

describe("recalculateConfirm", () => {
  it("Recalculate / Cancel, Cancel keeps the previous currency", () => {
    expect(recalculateConfirm("THB", "USD")).toEqual({
      title: "Recalculate prices?",
      body: "Prices on this document are in THB. Recalculate them in USD at the new exchange rate? Cancel keeps THB.",
      cancelLabel: "Cancel",
      confirmLabel: "Recalculate",
      confirmVariant: "primary",
    });
  });
});

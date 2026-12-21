import { describe, expect, it } from "vitest";
import { reserveUnitPrices, type ReservePricePart } from "../../src/trade-document/reserve-hold-price";
import { PRICE_BACKFILL_DELAY_MS, PRICE_BACKFILL_PAGE } from "../../src/scripts/reserve-price-backfill";

/** UT-SV-R6-02 (stock-value testing.md): the Reserve unit price master sends per held stock (decisions D-R6-2 / D-R6-3). */
const A = "0193a000-0000-7000-8000-00000000000a";
const B = "0193a000-0000-7000-8000-00000000000b";
const part = (patch: Partial<ReservePricePart>): ReservePricePart => ({ stock: A, priceUnit: "PER_CT", amount: "0", linePcs: 1, lineWeightCt: "1.000", pcs: 1, weightCt: "1.000", ...patch });

describe("UT-SV-R6-02 Reserve unit price per stock", () => {
  it("one line wholly on one stock: line amount / held basis (worked example 5 ct at 3,000 = 15,000)", () => {
    expect(reserveUnitPrices([part({ amount: "15000.00", linePcs: 5, lineWeightCt: "5.000", pcs: 5, weightCt: "5.000" })], null)).toEqual(new Map([[A, "3000.0000"]]));
  });

  it("a lot line allocated over two stocks: each stock gets the line amount share of its allocated basis (weight for PER_CT, pieces for PER_PCS)", () => {
    const lot = { amount: "9000.00", linePcs: 4, lineWeightCt: "3.000" };
    expect(reserveUnitPrices([part({ ...lot, stock: A, pcs: 1, weightCt: "2.000" }), part({ ...lot, stock: B, pcs: 3, weightCt: "1.000" })], null))
      .toEqual(new Map([[A, "3000.0000"], [B, "3000.0000"]]));
    const perPcs = { priceUnit: "PER_PCS", amount: "1000.00", linePcs: 4, lineWeightCt: "3.000" };
    expect(reserveUnitPrices([part({ ...perPcs, stock: A, pcs: 1, weightCt: "2.000" }), part({ ...perPcs, stock: B, pcs: 3, weightCt: "1.000" })], null))
      .toEqual(new Map([[A, "250.0000"], [B, "250.0000"]]));
  });

  it("two lines on one stock: amount-weighted (Σ amount share ÷ Σ held basis)", () => {
    // 2 ct at 3,000 + 1 ct at 1,500 -> 7,500 / 3 ct
    expect(reserveUnitPrices([part({ amount: "6000.00", lineWeightCt: "2.000", weightCt: "2.000" }), part({ amount: "1500.00", lineWeightCt: "1.000", weightCt: "1.000" })], null).get(A)).toBe("2500.0000");
  });

  it("foreign currency: the Reserve's stored rate (300 AED/ct at rate 10 -> 3,000.0000); 4 dp half away from zero", () => {
    expect(reserveUnitPrices([part({ amount: "600.00", lineWeightCt: "2.000", weightCt: "2.000" })], "10.000000").get(A)).toBe("3000.0000");
    expect(reserveUnitPrices([part({ amount: "100.00", lineWeightCt: "3.000", weightCt: "3.000" })], null).get(A)).toBe("33.3333");
    expect(reserveUnitPrices([part({ amount: "0.01", lineWeightCt: "8.000", weightCt: "8.000" })], null).get(A)).toBe("0.0013"); // 0.00125
  });

  it("the line discount is in the line amount; document discount, tax and charges are not inputs (excluded by design)", () => {
    // 2 ct x 3,000 = 6,000 less a 10 % line discount = 5,400 net -> 2,700 per ct
    expect(reserveUnitPrices([part({ amount: "5400.00", lineWeightCt: "2.000", weightCt: "2.000" })], null).get(A)).toBe("2700.0000");
    expect(reserveUnitPrices.length).toBe(2); // (parts, rate): no document-level amount can reach the price
  });

  it("no usable basis, mixed line units or nothing held: no price (inventory falls back to the card price)", () => {
    expect(reserveUnitPrices([part({ amount: "100.00", lineWeightCt: "0.000", weightCt: "0.000" })], null).size).toBe(0);
    expect(reserveUnitPrices([part({ amount: "100.00" }), part({ priceUnit: "PER_PCS", amount: "100.00" })], null).size).toBe(0);
    expect(reserveUnitPrices([], "10").size).toBe(0);
    expect(reserveUnitPrices([part({ amount: "0.00" })], null).get(A)).toBe("0.0000");
  });

  it("back-fill bounds: pages of 200, one call per 300 ms", () => {
    expect([PRICE_BACKFILL_PAGE, PRICE_BACKFILL_DELAY_MS]).toEqual([200, 300]);
  });
});

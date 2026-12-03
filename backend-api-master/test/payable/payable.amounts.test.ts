import { describe, expect, it } from "vitest";
import { balanceOf, counterDeltas, Dec, holdingOf, lineRate, ownHolding, round2, settleLine, toCompany, type LineAmount } from "../../src/payable/payable.amounts";

/** UT-PA-B02 / UT-PA-B03 / UT-PA-B04 (payable SA rev 2, ADR-0061 D3/D4): balance rule, settle rule and counter plan. */

const d = (value: string | number) => new Dec(value);
const asText = (map: Map<string, Dec>) => Object.fromEntries([...map].map(([id, value]) => [id, value.toFixed(2)]));

describe("UT-PA-B03 amounts: rate, conversion and the exact-settle rule", () => {
  it("rate 1 for the company currency, the purchase rate otherwise, null when a foreign purchase has none", () => {
    expect(lineRate("THB", "THB", null)?.toString()).toBe("1");
    expect(lineRate("THB", "THB", d("35"))?.toString()).toBe("1");
    expect(lineRate("USD", "THB", d("35.123456"))?.toString()).toBe("35.123456");
    expect(lineRate("USD", "THB", null)).toBeNull();
    expect(lineRate("USD", "THB", d("0"))).toBeNull();
  });

  it("rate 1: doc = paid; exceeding the outstanding is refused with the outstanding", () => {
    expect(settleLine(d("400.00"), d(1), d("1000.00"))).toEqual({ ok: true, paidAmountDoc: d("400.00") });
    expect(settleLine(d("1000.00"), d(1), d("1000.00"))).toEqual({ ok: true, paidAmountDoc: d("1000.00") });
    const over = settleLine(d("1000.01"), d(1), d("1000.00"));
    expect(over).toMatchObject({ ok: false, code: "exceeds_outstanding" });
    expect(over.ok === false && over.code === "exceeds_outstanding" && over.outstanding.toFixed(2)).toBe("1000.00");
  });

  it("foreign rate: 1,000.00 USD × 35.123456 → 35,123.46; paying it settles exactly 1,000.00; 10,000.00 → 284.71 (half-up)", () => {
    const rate = d("35.123456");
    expect(toCompany(d("1000.00"), rate).toFixed(2)).toBe("35123.46");
    const exact = settleLine(d("35123.46"), rate, d("1000.00"));
    expect(exact.ok && exact.paidAmountDoc.toFixed(2)).toBe("1000.00");
    const partial = settleLine(d("10000.00"), rate, d("1000.00"));
    expect(partial.ok && partial.paidAmountDoc.toFixed(2)).toBe("284.71");
    // 35,123.45 rounds to 1,000.00 doc as well, but it is not the exact settle: it stays ≤ availDoc and is accepted.
    const nearly = settleLine(d("35123.45"), rate, d("1000.00"));
    expect(nearly.ok && nearly.paidAmountDoc.toFixed(2)).toBe("1000.00");
    expect(settleLine(d("35123.47"), rate, d("1000.00"))).toMatchObject({ ok: false, code: "exceeds_outstanding" });
  });

  it("a paid amount that converts to 0.00 in the purchase currency is too small", () => {
    expect(settleLine(d("0.01"), d("35"), d("10.00"))).toEqual({ ok: false, code: "too_small" });
    expect(settleLine(d("0.18"), d("35"), d("10.00"))).toEqual({ ok: true, paidAmountDoc: d("0.01") });
  });

  it("never more than the doc outstanding; nothing outstanding refuses any amount", () => {
    expect(settleLine(d("0.01"), d(1), d("0"))).toMatchObject({ ok: false, code: "exceeds_outstanding" });
    expect(settleLine(d("1.00"), d(1), d("-1"))).toMatchObject({ ok: false, code: "exceeds_outstanding" });
    expect(round2(d("1.005")).toFixed(2)).toBe("1.01");
  });
});

describe("UT-PA-B02 balance rule", () => {
  it("equal passes; less is short, more is over, difference absolute at 2 dp, decimal arithmetic", () => {
    expect(balanceOf(["0.10", "0.20"], ["0.30"])).toBeNull();
    expect(balanceOf(["1000.00"], ["400.00", "500.00"])).toEqual({ code: "short", difference: "100.00" });
    expect(balanceOf(["1000.00"], ["1200.50"])).toEqual({ code: "over", difference: "200.50" });
    expect(balanceOf(["9999999999999999.99"], ["9999999999999999.98"])).toEqual({ code: "short", difference: "0.01" });
  });
});

describe("UT-PA-B04 counter plan per transition", () => {
  const A = "a";
  const B = "b";
  const C = "c";
  const lines = (entries: [string, string][]): LineAmount[] => entries.map(([purchaseId, doc]) => ({ purchaseId, paidAmountDoc: d(doc) }));

  it("holding per status: DRAFT / REJECTED / deleted none, PENDING / REVISION reserved, APPROVED paid", () => {
    expect(["DRAFT", "REJECTED", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED"].map((status) => holdingOf(status))).toEqual([null, null, "reserved", "reserved", "paid"]);
    expect(holdingOf("APPROVED", true)).toBeNull();
  });

  it("create ON holds nothing; create OFF pays; submit from DRAFT reserves; approve moves reserved → paid", () => {
    const L = lines([[A, "100.00"], [B, "50.00"]]);
    const none = counterDeltas(null, [], holdingOf("DRAFT"), L);
    expect(none.reserved.size + none.paid.size).toBe(0);
    expect(asText(counterDeltas(null, [], holdingOf("APPROVED"), L).paid)).toEqual({ a: "100.00", b: "50.00" });
    expect(asText(counterDeltas(holdingOf("DRAFT"), L, "reserved", L).reserved)).toEqual({ a: "100.00", b: "50.00" });
    const approve = counterDeltas("reserved", L, "paid", L);
    expect(asText(approve.reserved)).toEqual({ a: "-100.00", b: "-50.00" });
    expect(asText(approve.paid)).toEqual({ a: "100.00", b: "50.00" });
  });

  it("reject and delete release; revise keeps (no delta); resubmit from REVISION has no delta", () => {
    const L = lines([[A, "100.00"]]);
    expect(asText(counterDeltas("reserved", L, null, []).reserved)).toEqual({ a: "-100.00" });
    expect(asText(counterDeltas("paid", L, null, []).paid)).toEqual({ a: "-100.00" });
    const revise = counterDeltas("reserved", L, "reserved", L);
    expect(revise.reserved.size + revise.paid.size).toBe(0);
    expect(counterDeltas(null, L, null, []).reserved.size).toBe(0);
  });

  it("edit deltas per purchase: raised, lowered, removed and added (REVISION reserved, auto-approved paid)", () => {
    const before = lines([[A, "100.00"], [B, "50.00"], [C, "10.00"]]);
    const after = lines([[A, "120.00"], [B, "20.00"], ["d", "5.00"]]);
    expect(asText(counterDeltas("reserved", before, "reserved", after).reserved)).toEqual({ a: "20.00", b: "-30.00", c: "-10.00", d: "5.00" });
    expect(asText(counterDeltas("paid", before, "paid", after).paid)).toEqual({ a: "20.00", b: "-30.00", c: "-10.00", d: "5.00" });
    // DRAFT (OFF) → APPROVED auto: the whole new content is paid.
    expect(asText(counterDeltas(null, before, "paid", after).paid)).toEqual({ a: "120.00", b: "20.00", d: "5.00" });
  });

  it("own holding is added back only when the payable holds", () => {
    const L = lines([[A, "100.00"]]);
    expect(ownHolding(null, L).size).toBe(0);
    expect(ownHolding("reserved", L).get(A)?.toFixed(2)).toBe("100.00");
  });
});

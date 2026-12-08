import { describe, expect, it, vi } from "vitest";
import { settleNowBlock } from "@/features/settlement/components/settle-now-button";
import { collectOutstanding, parsePrefill, PREFILL_MAX_IDS, prefillHref, prefillToast, singleParty } from "@/features/settlement/prefill";

type Row = { id: string; party: string; status: string };
const copy = { label: "Pay now", party: "vendor", documents: "purchases", settledLabel: "Paid" };
const partyOf = (row: Row) => row.party;
const settled = (row: Row) => row.status === "SETTLED";

describe("Pay now / Receive now hand-off (owner 2026-12-07)", () => {
  it("builds and parses the link; rejects malformed ids and caps the count", () => {
    const href = prefillHref("/account/payable", "vendorId", "v-1", ["p-1", "p-2"]);
    expect(href).toBe("/account/payable?vendorId=v-1&ids=p-1%2Cp-2");
    expect(parsePrefill(new URL(href, "http://x").searchParams, "vendorId")).toEqual({ partyId: "v-1", ids: ["p-1", "p-2"] });
    expect(parsePrefill(new URLSearchParams("vendorId=v-1&ids=p-1,<x>,p-1"), "vendorId")).toEqual({ partyId: "v-1", ids: ["p-1"] });
    expect(parsePrefill(new URLSearchParams("customerId=c&ids=s"), "vendorId")).toBeNull();
    expect(parsePrefill(new URLSearchParams("vendorId=v&ids="), "vendorId")).toBeNull();
    expect(parsePrefill(null, "vendorId")).toBeNull();
    const many = Array.from({ length: PREFILL_MAX_IDS + 5 }, (_, index) => `p${index}`).join(",");
    expect(parsePrefill(new URLSearchParams(`vendorId=v&ids=${many}`), "vendorId")?.ids).toHaveLength(PREFILL_MAX_IDS);
  });

  it("single party only; settled rows block; empty selection hides", () => {
    const a: Row = { id: "1", party: "A", status: "OPEN" };
    const b: Row = { id: "2", party: "B", status: "OVERDUE" };
    expect(singleParty([a, { ...a, id: "3" }], partyOf)).toBe("A");
    expect(singleParty([a, b], partyOf)).toBeNull();
    expect(singleParty([], partyOf)).toBeNull();
    expect(settleNowBlock([a], partyOf, settled, copy)).toBeNull();
    expect(settleNowBlock([a, b], partyOf, settled, copy)).toBe("Select purchases of one vendor only.");
    expect(settleNowBlock([a, { ...a, status: "SETTLED" }], partyOf, settled, copy)).toBe("Paid purchases can't be added. Clear them from the selection.");
    expect(settleNowBlock([], partyOf, settled, copy)).toBeNull();
    expect(settleNowBlock([a], partyOf, settled, copy, () => true)).toBe("Some selected purchases have no exchange rate. Add the rate on the document first, or clear them from the selection.");
  });

  it("reads pages until every id is found, keeps the selection order, counts the missing", async () => {
    const fetchPage = vi.fn(async (cursor: string | null) =>
      cursor === null ? { items: [{ id: "x" }, { id: "b" }], nextCursor: "c2" } : { items: [{ id: "a" }], nextCursor: "c3" },
    );
    const result = await collectOutstanding(["a", "b", "gone"], (row: { id: string }) => row.id, fetchPage, 2);
    expect(result.rows.map((row) => row.id)).toEqual(["a", "b"]);
    expect(result.missing).toBe(1);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    const early = vi.fn(async () => ({ items: [{ id: "a" }], nextCursor: "more" }));
    expect((await collectOutstanding(["a"], (row: { id: string }) => row.id, early)).missing).toBe(0);
    expect(early).toHaveBeenCalledTimes(1);
  });

  it("toast text", () => {
    expect(prefillToast(2, 0, "purchase")).toBe("Added 2 purchases.");
    expect(prefillToast(1, 1, "sale")).toBe("Added 1 sale. 1 is no longer outstanding or waiting for approval, so it was not added.");
  });
});

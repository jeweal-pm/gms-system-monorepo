import { describe, expect, it } from "vitest";
import { approveMenuFor, type AvailableMenu } from "@/features/approve-center/menus";
import { actionFailure, STOCK_SHORT_TEXT } from "@/features/approve-center/model";
import { InventoryApiError } from "@/lib/inventory-client";

/** INV-20261217-003: an inventory approve refused for missing stock says why and offers the document, never a bare "Try again". */
const transfer = approveMenuFor("transfer-location") as AvailableMenu;
const inventoryError = (code: string, status = 409, details: Record<string, unknown> | null = null) => new InventoryApiError(status, code, "refused", "req-1", details);

describe("INV-20261217-003 stock-short approve refusals", () => {
  it("the observed Transfer refusal (409 STOCK_TRANSFER_EXCEEDS_ON_HAND) names the stock problem and links the document", () => {
    const error = inventoryError("STOCK_TRANSFER_EXCEEDS_ON_HAND", 409, { lines: [{ lineId: "l1", rowPath: "lines.0", onHandPcs: 0, onHandWeightCt: "0.000" }] });
    const failure = actionFailure(error, transfer, "ST-3", "approve");
    expect(failure).toMatchObject({ toast: `Couldn't approve ST-3. ${STOCK_SHORT_TEXT}`, inline: STOCK_SHORT_TEXT, link: true, refetch: false });
    expect(failure.toast).not.toContain("Try again");
  });

  it.each([
    "STOCK_TRANSFER_LINE_UNAVAILABLE",
    "MERGE_SPLIT_SOURCE_UNAVAILABLE",
    "MERGE_SPLIT_SOURCE_PENDING",
    "MERGE_SPLIT_STOCK_CHANGED",
    "STOCK_ADJUSTMENT_STOCK_CHANGED",
    "STOCK_ADJUSTMENT_LINE_UNAVAILABLE",
    "SALE_SOURCE_SHORT",
    "SALE_CONSUMPTION_EXCEEDS_AVAILABLE",
    "LOAD_TO_STOCK_EXCEEDS_REMAINING",
    "LOAD_TO_STOCK_LINE_UNAVAILABLE",
  ])("%s → stock message with the document link", (code) => {
    expect(actionFailure(inventoryError(code), transfer, "DOC-1", "approve")).toMatchObject({ inline: STOCK_SHORT_TEXT, link: true });
  });

  it("document-level codes keep their own messages (not swallowed by the stock rule)", () => {
    expect(actionFailure(inventoryError("STOCK_TRANSFER_CHANGED"), transfer, "ST-3", "approve").toast).toBe("ST-3 was changed by someone else. The list was refreshed.");
    expect(actionFailure(inventoryError("MASTER_UNAVAILABLE", 503), transfer, "ST-3", "approve").inline).not.toBe(STOCK_SHORT_TEXT);
    expect(actionFailure(inventoryError("RECEIVABLE_EXCEEDS_OUTSTANDING"), transfer, "RC-1", "approve").inline).not.toBe(STOCK_SHORT_TEXT);
    expect(actionFailure(new Error("offline"), transfer, "ST-3", "approve").toast).toBe("Couldn't approve ST-3. Try again.");
  });
});

import { TRPCClientError } from "@trpc/client";
import { describe, expect, it } from "vitest";
import { InventoryApiError } from "@/lib/inventory-client";
import { readLocationForbidden } from "@/lib/location-forbidden";
import { mapSaveError } from "@/features/quotation/api";
import { mapReserveSaveError } from "@/features/reserve/api";
import { mapMemoOutSaveError } from "@/features/memo-out/api";
import { mapSaleSaveError } from "@/features/sale/api";
import { mapTransferSaveError } from "@/features/stock-transfer-location/api";
import { mapMergeSplitError } from "@/features/merge-split/api";
import { mapAdjustmentWriteError } from "@/features/stock-adjustment/errors";

/** ADR-0068 Phase 2 (FE-UL-002): `422 LOCATION_FORBIDDEN` reads as "Row N: you have no access to location X" on every save. */
const master = (fieldErrors: unknown[]) =>
  TRPCClientError.from({ error: { message: "LOCATION_FORBIDDEN", code: -32000, data: { code: "UNPROCESSABLE_CONTENT", httpStatus: 422, domainCode: "LOCATION_FORBIDDEN", fieldErrors } } } as never);
const inventory = (fieldErrors: unknown[]) => new InventoryApiError(422, "LOCATION_FORBIDDEN", "forbidden", null, { fieldErrors, lines: [] });
const row = (index: number, location: string, field = "reference") => ({ path: `lines.${index}.${field}`, code: "location_forbidden", params: { location } });

describe("readLocationForbidden", () => {
  it("reads master (tRPC) and inventory (REST) errors; other codes → null", () => {
    expect(readLocationForbidden(master([row(1, "Vault")]))).toEqual({ rows: [{ index: 1, location: "Vault" }], message: "Row 2: you have no access to location Vault. Remove the row or pick stock from your locations." });
    expect(readLocationForbidden(inventory([row(0, "Safe B", "stockUuid")]))!.rows).toEqual([{ index: 0, location: "Safe B" }]);
    expect(readLocationForbidden(new InventoryApiError(422, "LOCATION_INVALID", "x"))).toBeNull();
    expect(readLocationForbidden(new Error("x"))).toBeNull();
  });

  it("caps the listed rows at 3 and falls back without row details", () => {
    const many = readLocationForbidden(master([row(0, "A"), row(1, "B"), row(2, "C"), row(3, "D"), row(4, "E")]))!;
    expect(many.message).toContain("Row 3: you have no access to location C (and 2 more)");
    expect(readLocationForbidden(master([]))!.message).toBe("You have no access to a location on this document. Pick stock from your locations.");
  });
});

describe("every save mapper shows the location message", () => {
  const error = master([row(0, "Vault")]);
  const text = "Row 1: you have no access to location Vault. Remove the row or pick stock from your locations.";

  it("Quotation, Reserve, Memo Out and Sale (master / inventory)", () => {
    expect(mapSaveError(error).message).toBe(text);
    expect(mapReserveSaveError(error).message).toBe(text);
    expect(mapMemoOutSaveError(error).message).toBe(text);
    expect(mapSaleSaveError(inventory([row(0, "Vault", "stockUuid")])).message).toBe(text);
  });

  it("Stock Transfer and Stock Adjustment mark the row; Merge/Split names the source", () => {
    const refused = inventory([row(1, "Vault", "stockUuid")]);
    const transfer = mapTransferSaveError(refused, { rows: [{ key: "k0" }, { key: "k1" }] as never });
    expect(transfer.rowErrors).toEqual([{ key: "k1", message: "No access to location Vault" }]);
    expect(transfer.message).toContain("Row 2: you have no access to location Vault");
    const adjust = mapAdjustmentWriteError(refused, [{ key: "a0" }, { key: "a1" }] as never);
    expect(adjust).toMatchObject({ rowErrors: [{ key: "a1", message: "No access to location Vault" }], refetch: false });
    expect(mapMergeSplitError(inventory([row(0, "Vault", "stockUuid")])).message).toContain("Source 1: you have no access to location Vault");
  });
});

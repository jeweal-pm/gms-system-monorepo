import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/database/prisma-client", () => ({ prisma: {} }));
vi.mock("../../src/inventory-client/inventory-client", () => ({ inventoryClient: {} }));

import { memoLotSql } from "../../src/trade-document/lot-stock.service";

describe("Memo Stock lot search (owner 2026-12-11)", () => {
  it("matches the location", () => {
    expect(memoLotSql({ bucket: "pending", q: "vault", limit: 50 }).sql).toContain("s.location ILIKE");
  });
});

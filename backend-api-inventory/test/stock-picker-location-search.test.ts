import { describe, expect, it } from "vitest";
import type { Client } from "../src/platform/db";
import { lotsAvailablePage, transferStockPage } from "../src/modules/stock/lots";

/** Owner 2026-12-11: the From Stock search also matches the location. */
function capture() {
  const sql: string[] = [];
  const client = { $queryRaw: async (query: { sql: string }) => { sql.push(query.sql); return []; } } as unknown as Client;
  return { client, sql };
}

describe("From Stock picker search matches location", () => {
  it("our-stock lots (Quotation / Reserve / Memo Out / Sale From Stock)", async () => {
    const { client, sql } = capture();
    await lotsAvailablePage(client, { q: "vault", limit: 50 });
    expect(sql.join(" ")).toContain('s."location" ILIKE');
  });

  it("Stock Transfer Location stock", async () => {
    const { client, sql } = capture();
    await transferStockPage(client, { q: "vault", exclude: [], limit: 50 });
    expect(sql.join(" ")).toContain('s."location" ILIKE');
  });
});

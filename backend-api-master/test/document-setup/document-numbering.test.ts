import { describe, expect, it, vi } from "vitest";
import { nextRunningNo } from "../../src/document-setup/document-numbering";

vi.mock("../../src/database/prisma-client", () => ({ prisma: {} }));

/**
 * Owner 2026-12-24 (Memo Receive save → "Someone changed this document"): two Memo Receive numbering rows both print
 * "MR-"; the newer one (start 1001) re-issued MR-1030 that the older row had already given. The next number now counts
 * every row of the transaction with the same prefix + separator.
 */
function client(siblings: string[], maxByRow: Record<string, number>) {
  const aggregate = vi.fn(async ({ where }: { where: { numberingId: string | { in: string[] } } }) => {
    const ids = typeof where.numberingId === "string" ? [where.numberingId] : where.numberingId.in;
    const values = ids.map((id) => maxByRow[id]).filter((value) => value !== undefined);
    return { _max: { runningNo: values.length > 0 ? Math.max(...values) : null } };
  });
  return { aggregate, client: { $queryRaw: vi.fn(async () => siblings.map((id) => ({ id }))), memoReceive: { aggregate } } as never };
}

const NEW_ROW = { id: "new", prefix: "MR", separator: "-", startNo: 1001 };

describe("nextRunningNo (UT-DN-1)", () => {
  it("continues after the highest number of every row with the same prefix + separator", async () => {
    const { client: db, aggregate } = client(["old", "new"], { old: 1049, new: 1029 });
    await expect(nextRunningNo(db, "memoReceive", NEW_ROW)).resolves.toBe(1050);
    expect(aggregate).toHaveBeenCalledWith({ where: { numberingId: { in: ["new", "old"] } }, _max: { runningNo: true } });
  });

  it("a row alone keeps its own sequence and start number", async () => {
    await expect(nextRunningNo(client(["new"], { new: 1029 }).client, "memoReceive", NEW_ROW)).resolves.toBe(1030);
    await expect(nextRunningNo(client([], {}).client, "memoReceive", NEW_ROW)).resolves.toBe(1001);
    await expect(nextRunningNo(client(["new"], { new: 5 }).client, "memoReceive", NEW_ROW)).resolves.toBe(1001);
  });
});

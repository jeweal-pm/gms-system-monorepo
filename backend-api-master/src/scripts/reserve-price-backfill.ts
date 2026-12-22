import { prisma } from "../database/prisma-client";
import { inventoryClient, InventoryRefusal, type InventoryClient } from "../inventory-client/inventory-client";
import { refreshReservePrices } from "../trade-document/inventory-hold-saga";

/**
 * One-off, re-runnable Reserve price back-fill (stock-value SA rev 6 D-R6-3, BE-SV-602): `node dist/scripts/reserve-price-backfill.js [--dry-run]`.
 * For every applied, live Reserve that holds our stock (`APPROVED`, not deleted, `hold_revision > 0`) it re-sends the applied hold set at its
 * applied revision with the current Reserve prices (`refreshReservePrices`): inventory replays the revision and only writes
 * `stock_hold.unit_price_base`. Holds saved before rev 6 stop falling back to the card price. Idempotent (the same prices again change
 * nothing); a SYNCING Reserve or one without own-stock holds is skipped (its next PUT carries the prices); a refusal is counted and logged
 * by code only. Bounded: keyset pages of 200 ids, one call at a time, one call per 300 ms. Never changes a quantity. `--dry-run` counts and
 * sends nothing. Prints counts only (no customer names, numbers or ids).
 */
export const PRICE_BACKFILL_PAGE = 200;
export const PRICE_BACKFILL_DELAY_MS = 300;
const ZERO_UUID = "00000000-0000-0000-0000-000000000000";

export type PriceBackfillCounts = { seen: number; sent: number; skipped: number; failed: number };
export type PriceBackfillOptions = { client?: Pick<InventoryClient, "putHolds">; dryRun?: boolean; delayMs?: number; log?: (line: string) => void };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function backfillReservePrices(options: PriceBackfillOptions = {}): Promise<PriceBackfillCounts> {
  const client = options.client ?? inventoryClient();
  const delayMs = options.delayMs ?? PRICE_BACKFILL_DELAY_MS;
  const log = options.log ?? ((line: string) => console.log(line));
  const counts: PriceBackfillCounts = { seen: 0, sent: 0, skipped: 0, failed: 0 };
  let last = ZERO_UUID;
  for (;;) {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM "partner"."reserve"
      WHERE status = 'APPROVED' AND deleted_at IS NULL AND hold_revision > 0 AND id > ${last}::uuid ORDER BY id LIMIT ${PRICE_BACKFILL_PAGE}`;
    if (rows.length === 0) break;
    for (const row of rows) {
      counts.seen += 1;
      if (options.dryRun) continue;
      try {
        if ((await refreshReservePrices(row.id, { actorId: "reserve-price-backfill" }, client)) === "sent") counts.sent += 1;
        else counts.skipped += 1;
      } catch (error) {
        counts.failed += 1;
        log(`reserve-price:backfill failed: ${error instanceof InventoryRefusal ? error.code.slice(0, 64) : error instanceof Error ? error.name : "error"}`);
      }
      if (delayMs > 0) await sleep(delayMs);
    }
    last = rows[rows.length - 1].id;
    if (rows.length < PRICE_BACKFILL_PAGE) break;
  }
  log(`reserve-price:backfill: seen ${counts.seen}, sent ${counts.sent}, skipped ${counts.skipped}, failed ${counts.failed}${options.dryRun ? " (dry run)" : ""}`);
  return counts;
}

async function main() {
  const dryRun = process.argv.slice(2).includes("--dry-run");
  const counts = await backfillReservePrices({ dryRun });
  if (counts.failed > 0) process.exitCode = 1;
}

if (require.main === module) {
  main().then(
    () => prisma.$disconnect().then(() => process.exit(process.exitCode ?? 0)),
    (error: unknown) => {
      console.error(`reserve-price:backfill failed: ${error instanceof Error ? error.name : "unknown"}`);
      void prisma.$disconnect().then(() => process.exit(1));
    },
  );
}

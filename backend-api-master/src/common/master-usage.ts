import { HttpStatus, Logger } from "@nestjs/common";
import { prisma } from "../database/prisma-client";
import { inventoryClient, InventoryRefusal, InventoryUnavailable } from "../inventory-client/inventory-client";
import { partnerException } from "./errors";
import { isPrismaUnavailable } from "./persistence";

/**
 * Tester list 2026-12 #1 "master in use cannot be deleted" (reference: Tiara): a customer, vendor, location or stone master
 * record that any transaction names is refused with `<CODE>_IN_USE` (409); the user turns Active off instead. Ids are
 * matched on their id columns; stone attributes and locations are copied into documents as the master name, so those are
 * matched on the text columns, trimmed and case-insensitive. Master tables come from the catalog (every schema this role
 * can read except `inventory`; a record's own address tables are not usage) and inventory answers for its own schema
 * (`POST /internal/v1/master/master-data/usage`). Read-only. Fails closed: when inventory can't answer, nothing is deleted.
 */
export const USAGE_FIELDS = {
  customer: { type: "uuid", columns: ["customer_id"] },
  vendor: { type: "uuid", columns: ["vendor_id"] },
  stoneCode: { type: "uuid", columns: ["stone_code_id"] },
  location: { type: "text", columns: ["location", "from_location", "to_location"] },
  stone: { type: "text", columns: ["stone"] },
  shape: { type: "text", columns: ["shape"] },
  size: { type: "text", columns: ["size"] },
  color: { type: "text", columns: ["color"] },
  clarity: { type: "text", columns: ["clarity"] },
  cutting: { type: "text", columns: ["cutting"] },
  quality: { type: "text", columns: ["quality"] },
} as const;
export type UsageField = keyof typeof USAGE_FIELDS;

/** A record's own child tables (cascade-deleted with it), never usage. */
const OWN_TABLES = ["customer_address", "vendor_address"];

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;
type CatalogColumn = { schema: string; table: string; column: string };

/** The `EXISTS` statement over the given catalog columns; `$1` is the id or the lower-cased, trimmed name. */
export function usageSql(field: UsageField, columns: readonly CatalogColumn[]): string | null {
  if (columns.length === 0) return null;
  const uuid = USAGE_FIELDS[field].type === "uuid";
  const probes = columns.map(({ schema, table, column }) => {
    const where = uuid ? `${quote(column)} = $1::uuid` : `lower(btrim(${quote(column)})) = $1`;
    return `EXISTS (SELECT 1 FROM ${quote(schema)}.${quote(table)} WHERE ${where})`;
  });
  return `SELECT (${probes.join(" OR ")}) AS used`;
}

export function usageKey(field: UsageField, value: string): string {
  return USAGE_FIELDS[field].type === "uuid" ? value.toLowerCase() : value.trim().toLowerCase();
}

async function usedInMaster(field: UsageField, key: string): Promise<boolean> {
  const spec = USAGE_FIELDS[field];
  const dataTypes = spec.type === "uuid" ? ["uuid"] : ["character varying", "text"];
  const columns = await prisma.$queryRaw<CatalogColumn[]>`
    SELECT c.table_schema AS schema, c.table_name AS table, c.column_name AS column
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema NOT IN ('inventory', 'pg_catalog', 'information_schema')
      AND c.table_name <> ALL(${OWN_TABLES}::text[])
      AND c.column_name = ANY(${[...spec.columns]}::text[]) AND c.data_type = ANY(${dataTypes}::text[])
    ORDER BY 1, 2, 3`;
  const sql = usageSql(field, columns);
  if (!sql) return false;
  const [row] = await prisma.$queryRawUnsafe<{ used: boolean }[]>(sql, key);
  return row?.used === true;
}

const logger = new Logger("MasterUsage");

const unavailable = () => partnerException("PARTNER_UNAVAILABLE", HttpStatus.SERVICE_UNAVAILABLE);

/** True when any master or inventory row names the record; 503 PARTNER_UNAVAILABLE when either side can't answer. */
export async function masterDataInUse(field: UsageField, value: string, requestId?: string): Promise<boolean> {
  const key = usageKey(field, value);
  if (key === "") return false;
  try {
    if (await usedInMaster(field, key)) return true;
  } catch (error) {
    if (!isPrismaUnavailable(error)) throw error;
    logger.warn({ event: "master.usage_db_unavailable", field });
    throw unavailable();
  }
  try {
    return (await inventoryClient().masterDataUsed?.(field, key, { requestId })) === true;
  } catch (error) {
    // "disabled" = no inventory service configured (tests / rollback switch): nothing there can use the record.
    if (error instanceof InventoryUnavailable && error.reason === "disabled") return false;
    if (!(error instanceof InventoryUnavailable) && !(error instanceof InventoryRefusal)) throw error;
    // A refusal (e.g. an inventory without this route yet) also fails closed: nothing is deleted.
    logger.warn({ event: "master.usage_inventory_unavailable", field, reason: error instanceof InventoryUnavailable ? error.reason : error.code });
    throw unavailable();
  }
}

/** Refuses the delete with `inUse()` when any record names any of `checks` (field → value). */
export async function assertNotInUse(checks: readonly (readonly [UsageField, string])[], inUse: () => unknown): Promise<void> {
  for (const [field, value] of checks) {
    if (await masterDataInUse(field, value)) throw inUse();
  }
}

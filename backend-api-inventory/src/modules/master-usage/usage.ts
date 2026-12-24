import type { Db } from "../../platform/db";

/**
 * Tester list 2026-12 #1 "master in use cannot be deleted": api-master asks, before it deletes a master record, whether
 * any inventory row still names it. Ids are matched on their id columns; stone attributes and locations are copied
 * into transactions as text (the master name), so those are matched on the text columns, trimmed and case-insensitive.
 * The tables come from the catalog (schema `inventory`, base tables only), so a new transaction table is covered as soon
 * as it has the column. Read-only; one statement with `EXISTS` per table (stops at the first hit).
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
export const USAGE_FIELD_NAMES = Object.keys(USAGE_FIELDS) as [UsageField, ...UsageField[]];

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;

/** The `EXISTS` statement over the given catalog columns; `$1` is the id or the lower-cased, trimmed name. */
export function usageSql(field: UsageField, columns: readonly { schema: string; table: string; column: string }[]): string | null {
  if (columns.length === 0) return null;
  const uuid = USAGE_FIELDS[field].type === "uuid";
  const probes = columns.map(({ schema, table, column }) => {
    const target = `${quote(schema)}.${quote(table)}`;
    const where = uuid ? `${quote(column)} = $1::uuid` : `lower(btrim(${quote(column)})) = $1`;
    return `EXISTS (SELECT 1 FROM ${target} WHERE ${where})`;
  });
  return `SELECT (${probes.join(" OR ")}) AS used`;
}

export async function masterDataUsed(db: Db, field: UsageField, value: string): Promise<boolean> {
  const spec = USAGE_FIELDS[field];
  const key = spec.type === "uuid" ? value.toLowerCase() : value.trim().toLowerCase();
  if (key === "") return false;
  const dataTypes = spec.type === "uuid" ? ["uuid"] : ["character varying", "text"];
  const columns = await db.$queryRaw<{ schema: string; table: string; column: string }[]>`
    SELECT c.table_schema AS schema, c.table_name AS table, c.column_name AS column
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'inventory' AND c.column_name = ANY(${[...spec.columns]}::text[]) AND c.data_type = ANY(${dataTypes}::text[])
    ORDER BY 1, 2, 3`;
  const sql = usageSql(field, columns);
  if (!sql) return false;
  const [row] = await db.$queryRawUnsafe<{ used: boolean }[]>(sql, key);
  return row?.used === true;
}

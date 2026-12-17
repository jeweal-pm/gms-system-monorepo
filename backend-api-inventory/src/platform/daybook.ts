import { z } from "zod";
import { Prisma, type Db } from "./db";
import { validationError } from "./errors";

/**
 * daybook-filters SA rev 1 / ADR-0065 (owner 2026-12-04): the shared Daybook query fields (status chips as one comma
 * list, sort, period), the direction-aware keyset cursor, the SQL fragments and the grouped status count used by the
 * six inventory Daybook lists (SA-DBK-02). Raw SQL fragments come only from closed enums / fixed column names in code;
 * every user value is a bind parameter.
 */
export const DAYBOOK_SORTS = ["newest", "oldest"] as const;
export type DaybookSort = (typeof DAYBOOK_SORTS)[number];
export const DAYBOOK_STATUSES = ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"] as const;
export type DaybookStatus = (typeof DAYBOOK_STATUSES)[number];
export type DaybookCounts = { counts: Record<DaybookStatus, number>; total: number };
export const DAYBOOK_RANGE_DAYS_MAX = 366;

const issue = (ctx: z.RefinementCtx, path: string[], code: string) => ctx.addIssue({ code: "custom", path, message: code, params: { code } });

/** A real calendar day `YYYY-MM-DD` (2026-13-01 and 2026-02-30 are not). */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, { params: { code: "invalid_date" } });

/**
 * `statuses` (SA-DBK-03): one comma-separated parameter (`queryObject` refuses repeated keys), 1…5 unique Daybook
 * statuses. Empty, unknown or repeated values → `statuses` / `invalid`; more than five → `too_big`.
 */
export const statusesQuery = z.string().max(200).transform((value, ctx) => {
  const list = value.split(",").map((part) => part.trim());
  if (list.length > DAYBOOK_STATUSES.length) {
    issue(ctx, [], "too_big");
    return z.NEVER;
  }
  if (list.some((part) => !(DAYBOOK_STATUSES as readonly string[]).includes(part)) || new Set(list).size !== list.length) {
    issue(ctx, [], "invalid");
    return z.NEVER;
  }
  return list as DaybookStatus[];
});

/** Query fields added to every Daybook list (party keys are per module). */
export const daybookQueryFields = {
  statuses: statusesQuery.optional(),
  sort: z.enum(DAYBOOK_SORTS).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
};

/** SA-DBK-07: `to < from` → `to` / `before_from`; over 366 days → `to` / `range_too_long`. */
export function refineDaybookRange(value: { from?: string; to?: string }, ctx: z.RefinementCtx) {
  if (!value.from || !value.to) return;
  if (value.to < value.from) issue(ctx, ["to"], "before_from");
  else if ((Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / 86_400_000 > DAYBOOK_RANGE_DAYS_MAX) issue(ctx, ["to"], "range_too_long");
}

/** Range + `status` and `statuses` together → `statuses` / `conflict` (SA-DBK-03). */
export function refineDaybookList(value: { from?: string; to?: string; status?: string; statuses?: readonly string[] }, ctx: z.RefinementCtx) {
  refineDaybookRange(value, ctx);
  if (value.status !== undefined && value.statuses !== undefined) issue(ctx, ["statuses"], "conflict");
}

export type DaybookParty = "customerId" | "vendorId";

/** `GET /<path>/daybook-counts` query (SA-DBK-09): strict `from?`, `to?` and the module's optional party key. */
export function daybookCountsQuery(party?: DaybookParty) {
  return z.object({ from: isoDate.optional(), to: isoDate.optional(), ...(party ? { [party]: z.uuid().optional() } : {}) }).strict().superRefine(refineDaybookRange);
}
export type DaybookCountsQuery = { from?: string; to?: string; customerId?: string; vendorId?: string };

// ---------- cursor (SA-DBK-05) ----------

export type DaybookCursor = { d: string; c?: string; i: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** base64url JSON `{d, c, i}` (Stock Adjustment `{d, i}`) plus `o:"a"` for `oldest`; absent `o` = newest. */
export function encodeDaybookCursor(cursor: DaybookCursor, sort: DaybookSort = "newest"): string {
  const body = { d: cursor.d, ...(cursor.c !== undefined ? { c: cursor.c } : {}), i: cursor.i, ...(sort === "oldest" ? { o: "a" } : {}) };
  return Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
}

/**
 * Strict decode: `d`, `i`, `c` (when the list keys on created_at), optional `o:"a"` and the legacy Receivable `v:1`.
 * Malformed, extra keys or the other direction than `sort` → `cursor` / `invalid`.
 */
export function decodeDaybookCursor(value: string, sort: DaybookSort, options: { createdAt: boolean }): DaybookCursor {
  const invalid = () => validationError([{ path: "cursor", code: "invalid" }]);
  if (!/^[A-Za-z0-9_-]{1,300}$/.test(value)) throw invalid();
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw invalid();
    body = parsed as Record<string, unknown>;
  } catch {
    throw invalid();
  }
  const allowed = new Set(["d", "i", "o", "v", ...(options.createdAt ? ["c"] : [])]);
  if (Object.keys(body).some((key) => !allowed.has(key))) throw invalid();
  // INV-20261120-001 H2: a real calendar date, or the `::date` cast fails as a 500.
  if (typeof body.d !== "string" || !isCalendarDate(body.d) || typeof body.i !== "string" || !UUID.test(body.i)) throw invalid();
  if (options.createdAt && (typeof body.c !== "string" || !/^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(body.c) || Number.isNaN(Date.parse(body.c)))) throw invalid();
  if (body.v !== undefined && body.v !== 1) throw invalid();
  if (body.o !== undefined && body.o !== "a") throw invalid();
  if ((body.o === "a") !== (sort === "oldest")) throw invalid();
  return { d: body.d, ...(options.createdAt ? { c: body.c as string } : {}), i: body.i };
}

// ---------- SQL fragments ----------

/** Closed set of Daybook header tables and their fixed options (no user text reaches `Prisma.raw`). */
export type DaybookTable = {
  table: "sale" | "receivable" | "load_to_stock" | "merge_split" | "stock_adjustment" | "stock_transfer";
  /** Sale and Load to Stock: provisional headers never appear in a Daybook. */
  provisional?: boolean;
  party?: { key: DaybookParty; column: "customer_id" | "vendor_id" };
  /** Keyset on `(doc_date, created_at, id)`; Stock Adjustment uses `(doc_date, id)`. */
  createdAt: boolean;
};

/** Party, period and status filters on alias `h` (SA-DBK-07/08 + statuses), in contract order. */
export function daybookFilters(spec: DaybookTable, query: { from?: string; to?: string; statuses?: readonly string[]; customerId?: string; vendorId?: string }): Prisma.Sql[] {
  const where: Prisma.Sql[] = [];
  const partyValue = spec.party ? query[spec.party.key] : undefined;
  if (spec.party && partyValue) where.push(Prisma.sql`h.${Prisma.raw(`"${spec.party.column}"`)} = ${partyValue}::uuid`);
  if (query.from) where.push(Prisma.sql`h."doc_date" >= ${query.from}::date`);
  if (query.to) where.push(Prisma.sql`h."doc_date" <= ${query.to}::date`);
  if (query.statuses?.length) where.push(Prisma.sql`h."status" IN (${Prisma.join([...query.statuses])})`);
  return where;
}

/** Rows after the cursor in `sort` order (row comparison matches the list index in either direction). */
export function daybookKeyset(spec: Pick<DaybookTable, "createdAt">, sort: DaybookSort, cursor: DaybookCursor): Prisma.Sql {
  const op = Prisma.raw(sort === "oldest" ? ">" : "<");
  return spec.createdAt
    ? Prisma.sql`(h."doc_date", h."created_at", h."id") ${op} (${cursor.d}::date, ${cursor.c}::timestamptz, ${cursor.i}::uuid)`
    : Prisma.sql`(h."doc_date", h."id") ${op} (${cursor.d}::date, ${cursor.i}::uuid)`;
}

/** `ORDER BY` keys: newest = DESC, oldest = ASC (SA-DBK-04). */
export function daybookOrder(spec: Pick<DaybookTable, "createdAt">, sort: DaybookSort = "newest"): Prisma.Sql {
  const dir = sort === "oldest" ? "ASC" : "DESC";
  return Prisma.raw(spec.createdAt ? `h."doc_date" ${dir}, h."created_at" ${dir}, h."id" ${dir}` : `h."doc_date" ${dir}, h."id" ${dir}`);
}

/** Decodes `cursor` (if any) for the list's sort and returns its keyset condition. */
export function daybookCursorWhere(spec: Pick<DaybookTable, "createdAt">, sort: DaybookSort, cursor: string | undefined): Prisma.Sql | null {
  return cursor ? daybookKeyset(spec, sort, decodeDaybookCursor(cursor, sort, { createdAt: spec.createdAt })) : null;
}

// ---------- grouped count (SA-DBK-09) ----------

/** Zero-filled counts; unknown statuses are ignored (defensive). */
export function zeroFilledCounts(rows: readonly { status: string; n: number }[]): DaybookCounts {
  const counts = Object.fromEntries(DAYBOOK_STATUSES.map((status) => [status, 0])) as Record<DaybookStatus, number>;
  for (const row of rows) {
    if ((DAYBOOK_STATUSES as readonly string[]).includes(row.status)) counts[row.status as DaybookStatus] += Number(row.n);
  }
  return { counts, total: DAYBOOK_STATUSES.reduce((sum, status) => sum + counts[status], 0) };
}

/**
 * One statement: `SELECT status, count(*) … WHERE deleted_at IS NULL [AND NOT provisional] [party] [period]
 * GROUP BY status`. Ignores statuses, sort, search, mode and cursor.
 */
export async function countByStatus(db: Db, spec: DaybookTable, query: DaybookCountsQuery): Promise<DaybookCounts> {
  const where: Prisma.Sql[] = [Prisma.sql`h."deleted_at" IS NULL`];
  if (spec.provisional) where.push(Prisma.sql`NOT h."provisional"`);
  where.push(...daybookFilters(spec, { from: query.from, to: query.to, customerId: query.customerId, vendorId: query.vendorId }));
  const rows = await db.$queryRaw<{ status: string; n: number }[]>`
    SELECT h."status", count(*)::int AS "n"
    FROM "inventory".${Prisma.raw(`"${spec.table}"`)} h
    WHERE ${Prisma.join(where, " AND ")}
    GROUP BY h."status"`;
  return zeroFilledCounts(rows);
}

/** The six Daybook tables (SA-DBK-08 party keys). */
export const DAYBOOK_TABLES = {
  sale: { table: "sale", provisional: true, party: { key: "customerId", column: "customer_id" }, createdAt: true },
  receivable: { table: "receivable", party: { key: "customerId", column: "customer_id" }, createdAt: true },
  loadToStock: { table: "load_to_stock", provisional: true, party: { key: "vendorId", column: "vendor_id" }, createdAt: true },
  mergeSplit: { table: "merge_split", createdAt: true },
  stockAdjustment: { table: "stock_adjustment", createdAt: false },
  stockTransfer: { table: "stock_transfer", createdAt: true },
} as const satisfies Record<string, DaybookTable>;

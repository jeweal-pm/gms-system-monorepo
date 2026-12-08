import { z } from "zod";
import { validationException } from "./errors";

/**
 * daybook-filters SA rev 1 / ADR-0065 (owner 2026-12-04): the shared Daybook list inputs (status chips, sort, period),
 * the direction-aware keyset cursor and the grouped status count used by quotation, the seven engine documents and
 * payable. One rule set; each document keeps its own list procedure, party key and output (SA-DBK-01/02).
 */
export const DAYBOOK_SORTS = ["newest", "oldest"] as const;
export type DaybookSort = (typeof DAYBOOK_SORTS)[number];
/** The statuses a Daybook chip counts (quotation's CANCELLED is never counted, SA-DBK-09). */
export const DAYBOOK_STATUSES = ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"] as const;
export type DaybookStatus = (typeof DAYBOOK_STATUSES)[number];
export type DaybookCounts = { counts: Record<DaybookStatus, number>; total: number };
/** SA-DBK-07: the shared period bound (the Purchase / Payable / Receivable rule, now on every Daybook list). */
export const DAYBOOK_RANGE_DAYS_MAX = 366;

const DAY_MS = 86_400_000;
const isoDate = z.iso.date();
const issue = (ctx: z.RefinementCtx, path: string[], code: string) => ctx.addIssue({ code: "custom", path, params: { code }, message: code });

/**
 * `statuses` (SA-DBK-03): 1…n unique values of the document's own enum. Unknown or repeated values are one
 * `{path:"statuses", code:"invalid"}`; more values than the enum has is `too_big`. The accepted input is exactly the
 * enum array, so the schema is typed as such for tRPC clients.
 */
export function statusesField<const T extends readonly [string, ...string[]]>(values: T) {
  const allowed = new Set<string>(values);
  const schema = z.array(z.string().max(32)).min(1).max(values.length).superRefine((list, ctx) => {
    if (list.length > values.length) return; // already `too_big`
    if (list.some((value) => !allowed.has(value)) || new Set(list).size !== list.length) issue(ctx, [], "invalid");
  });
  return schema as unknown as z.ZodType<T[number][], T[number][]>;
}

/** List fields added to every Daybook list (`statuses`, `sort`); `from` / `to` already exist on each list. */
export function daybookListFields<const T extends readonly [string, ...string[]]>(values: T) {
  return {
    statuses: statusesField(values).optional(),
    sort: z.enum(DAYBOOK_SORTS).optional(),
  };
}

/** SA-DBK-07: `to < from` → `to` / `before_from`; a span over 366 days → `to` / `range_too_long`. */
export function refineDaybookRange(value: { from?: string; to?: string }, ctx: z.RefinementCtx) {
  if (!value.from || !value.to) return;
  if (value.to < value.from) issue(ctx, ["to"], "before_from");
  else if ((Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / DAY_MS > DAYBOOK_RANGE_DAYS_MAX) issue(ctx, ["to"], "range_too_long");
}

/** SA-DBK-03: the legacy single `status` and `statuses` together → `statuses` / `conflict`. */
export function refineStatusConflict(value: { status?: string; statuses?: readonly string[] }, ctx: z.RefinementCtx) {
  if (value.status !== undefined && value.statuses !== undefined) issue(ctx, ["statuses"], "conflict");
}

/** Range + conflict, for a list object schema. */
export function refineDaybookList(value: { from?: string; to?: string; status?: string; statuses?: readonly string[] }, ctx: z.RefinementCtx) {
  refineDaybookRange(value, ctx);
  refineStatusConflict(value, ctx);
}

/** `<router>.daybookCounts` input (SA-DBK-09): strict `{ from?, to?, [partyKey]? }`; both dates omitted = "All time". */
export function daybookCountsSchema<const K extends string>(partyKey: K) {
  const party = { [partyKey]: z.uuid().optional() } as { [P in K]: z.ZodOptional<z.ZodUUID> };
  return z.object({ from: isoDate.optional(), to: isoDate.optional(), ...party }).strict()
    .superRefine((value, ctx) => refineDaybookRange(value as { from?: string; to?: string }, ctx));
}

/** Counts input without a party (shared shape; the documents add their own key). */
export type DaybookCountsInput = { from?: string; to?: string };

// ---- period / status filters (Prisma where fragments) ----

const toDbDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** `doc_date BETWEEN from AND to` (inclusive, either side optional) or nothing. */
export function docDateWhere(from?: string, to?: string): { docDate?: { gte?: Date; lte?: Date } } {
  if (!from && !to) return {};
  return { docDate: { ...(from ? { gte: toDbDate(from) } : {}), ...(to ? { lte: toDbDate(to) } : {}) } };
}

/** `status = ANY(statuses)`, else the legacy `status`, else nothing. */
export function statusWhere(statuses?: readonly string[], status?: string): { status?: string | { in: string[] } } {
  if (statuses?.length) return { status: { in: [...statuses] } };
  return status ? { status } : {};
}

// ---- direction-aware keyset cursor (SA-DBK-05) ----

export type DaybookCursor = { docDate: string; createdAt: string; id: string };
const cursorSchema = z.object({ d: isoDate, c: z.iso.datetime(), i: z.uuid(), v: z.literal(1), o: z.literal("a").optional() }).strict();

/** base64url JSON `{d, c, i, v:1}` plus `o:"a"` for `oldest` (absent = newest, so pre-Daybook cursors stay valid). */
export function encodeDaybookCursor(cursor: DaybookCursor, sort: DaybookSort = "newest"): string {
  const body = { d: cursor.docDate, c: cursor.createdAt, i: cursor.id, v: 1, ...(sort === "oldest" ? { o: "a" } : {}) };
  return Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
}

/** Malformed, or of the other direction than `sort` → `VALIDATION_ERROR {path:"cursor", code:"invalid"}`. */
export function decodeDaybookCursor(value: string, sort: DaybookSort = "newest", maxLength = 300): DaybookCursor {
  const invalid = () => validationException([{ path: "cursor", code: "invalid" }]);
  if (value.length > maxLength || !/^[A-Za-z0-9_-]+$/.test(value)) throw invalid();
  let json: unknown;
  try { json = JSON.parse(Buffer.from(value, "base64url").toString("utf8")); } catch { throw invalid(); }
  const parsed = cursorSchema.safeParse(json);
  if (!parsed.success) throw invalid();
  if ((parsed.data.o === "a") !== (sort === "oldest")) throw invalid();
  return { docDate: parsed.data.d, createdAt: parsed.data.c, id: parsed.data.i };
}

/** Rows after `after` in `sort` order: `(doc_date, created_at, id)` below (newest) or above (oldest) the cursor. */
export function daybookKeyset(sort: DaybookSort, after: DaybookCursor) {
  const op = sort === "oldest" ? "gt" : "lt";
  const docDate = toDbDate(after.docDate);
  const createdAt = new Date(after.createdAt);
  return { OR: [{ docDate: { [op]: docDate } }, { docDate, createdAt: { [op]: createdAt } }, { docDate, createdAt, id: { [op]: after.id } }] };
}

/** `newest` = `doc_date DESC, created_at DESC, id DESC`; `oldest` = the same keys ascending (SA-DBK-04). */
export function daybookOrderBy(sort: DaybookSort = "newest") {
  const dir = sort === "oldest" ? ("asc" as const) : ("desc" as const);
  return [{ docDate: dir }, { createdAt: dir }, { id: dir }];
}

// ---- grouped status count (SA-DBK-09) ----

type GroupByDelegate = { groupBy(args: unknown): Promise<unknown> };

/** Zero-filled counts from `(status, n)` rows; statuses outside the Daybook set (e.g. CANCELLED) are ignored. */
export function zeroFilledCounts(rows: readonly { status: string; n: number }[]): DaybookCounts {
  const counts = Object.fromEntries(DAYBOOK_STATUSES.map((status) => [status, 0])) as Record<DaybookStatus, number>;
  for (const row of rows) {
    if ((DAYBOOK_STATUSES as readonly string[]).includes(row.status)) counts[row.status as DaybookStatus] += row.n;
  }
  return { counts, total: DAYBOOK_STATUSES.reduce((sum, status) => sum + counts[status], 0) };
}

/** One `SELECT status, count(*) … GROUP BY status` statement through the model's Prisma delegate. */
export async function countByStatus(delegate: GroupByDelegate, where: Record<string, unknown>): Promise<DaybookCounts> {
  const rows = (await delegate.groupBy({ by: ["status"], where, _count: { _all: true } })) as { status: string; _count: { _all: number } }[];
  return zeroFilledCounts(rows.map((row) => ({ status: row.status, n: row._count._all })));
}

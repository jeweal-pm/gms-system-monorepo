import { randomUUID } from "node:crypto";

/**
 * daybook-filters integration fixtures: inserts bare document headers straight into a header table so the Daybook reads
 * (list filters, sort, keyset, grouped counts) can be checked over many statuses, parties and ties without building
 * every document through its save flow. Runs as the disposable test database owner inside one transaction with
 * `session_replication_role = replica` (FK triggers off: no lines, parties or addresses are needed). Every CHECK
 * constraint still applies, so each status gets the columns its rules require. Columns are discovered from
 * information_schema; NOT NULL columns without a default get a neutral value by type.
 */
export type Executor = {
  $transaction<T>(fn: (tx: Executor) => Promise<T>): Promise<T>;
  $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<number>;
  $queryRawUnsafe<T = unknown>(sql: string, ...values: unknown[]): Promise<T>;
};

export type HeaderSeed = {
  docNo: string;
  docDate: string;
  createdAt: string;
  status: "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED" | "CANCELLED";
  partyId?: string;
  deleted?: boolean;
  provisional?: boolean;
  id?: string;
  extra?: Record<string, unknown>;
};

type Column = { column_name: string; data_type: string; is_nullable: string; column_default: string | null; character_maximum_length: number | null };

const columnCache = new Map<string, Column[]>();
let counter = 1000;

async function columnsOf(db: Executor, schema: string, table: string): Promise<Column[]> {
  const key = `${schema}.${table}`;
  if (!columnCache.has(key)) {
    columnCache.set(key, await db.$queryRawUnsafe<Column[]>(
      `SELECT column_name, data_type, is_nullable, column_default, character_maximum_length FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2`,
      schema, table,
    ));
  }
  return columnCache.get(key)!;
}

function neutral(column: Column): unknown {
  switch (column.data_type) {
    case "uuid": return randomUUID();
    case "character": return column.character_maximum_length === 3 ? "THB" : "X".repeat(column.character_maximum_length ?? 1);
    case "character varying": case "text": return "it";
    case "numeric": return "0";
    case "integer": case "smallint": case "bigint": return 1;
    case "boolean": return false;
    case "date": return "2079-01-01";
    case "timestamp with time zone": case "timestamp without time zone": return new Date();
    case "jsonb": case "json": return "{}";
    case "ARRAY": return "{}";
    default: return null;
  }
}

/** Status-consistent column values (submitted / review / approval / revision rules of the approval documents). */
function statusColumns(seed: HeaderSeed, now: Date): Record<string, unknown> {
  const submitted = { submitted_at: now, submitted_by: "it-user", submitted_by_name: "IT" };
  const review = (action: "REVISE" | "REJECT") => ({ review_action: action, review_note: "note", reviewed_at: now, reviewed_by: "it-approver", reviewed_by_name: "IT" });
  switch (seed.status) {
    case "PENDING_APPROVAL": return submitted;
    case "REVISION_REQUESTED": return { ...submitted, ...review("REVISE"), revision_count: 1 };
    case "REJECTED": return { ...submitted, ...review("REJECT") };
    case "APPROVED": return { auto_approved: true, approved_at: now, approved_by: "it-user", applied_at: now };
    case "CANCELLED": return { ...submitted };
    default: return {};
  }
}

export async function insertHeaders(db: Executor, schema: "partner" | "inventory", table: string, partyColumn: string | null, seeds: HeaderSeed[]): Promise<string[]> {
  const columns = await columnsOf(db, schema, table);
  const names = new Set(columns.map((column) => column.column_name));
  const ids: string[] = [];
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    for (const seed of seeds) {
      const now = new Date(seed.createdAt);
      const id = seed.id ?? randomUUID();
      ids.push(id);
      const values: Record<string, unknown> = {};
      for (const column of columns) {
        if (column.is_nullable === "NO" && column.column_default === null) values[column.column_name] = neutral(column);
      }
      Object.assign(values, {
        id, doc_no: seed.docNo, doc_date: seed.docDate, due_date: seed.docDate, created_at: now, updated_at: now, status: seed.status,
        running_no: counter++, line_count: 1, row_count: 1, source_count: 1, result_count: 1, grand_total: "100.00", total_cost_base: "100.00",
        currency_code: "THB", created_by: "it-user", updated_by: "it-user", mode: table === "load_to_stock" ? "NONE" : "SPLIT",
        discount_type: "NONE",
        ...statusColumns(seed, now),
        ...(seed.deleted ? { deleted_at: now, deleted_by: "it-user" } : {}),
        ...(seed.provisional !== undefined ? { provisional: seed.provisional } : {}),
        ...(partyColumn && seed.partyId ? { [partyColumn]: seed.partyId } : {}),
        ...seed.extra,
      });
      const entries = Object.entries(values).filter(([name]) => names.has(name));
      const sql = `INSERT INTO "${schema}"."${table}" (${entries.map(([name]) => `"${name}"`).join(", ")}) VALUES (${entries.map((_, index) => `$${index + 1}`).join(", ")})`;
      await tx.$executeRawUnsafe(sql, ...entries.map(([, value]) => value));
    }
  });
  return ids;
}

export async function deleteHeaders(db: Executor, schema: "partner" | "inventory", table: string, ids: readonly string[]) {
  if (ids.length === 0) return;
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    await tx.$executeRawUnsafe(`DELETE FROM "${schema}"."${table}" WHERE "id" = ANY($1::uuid[])`, [...ids]);
  });
}

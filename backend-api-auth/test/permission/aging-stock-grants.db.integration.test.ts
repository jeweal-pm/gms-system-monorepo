import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * IT-AG-AUTH-01 (aging-stock SA rev 1 / ADR-0061 D9, owner approval 2026-12-01): the one-time auth data migration
 * `20261201100000_aging_stock_grants` copies the union of VIEW / PRINT / EXCEL of `closing-stock-primary` and
 * `closing-stock-consignment` to `aging-stock`, copies no other action, is idempotent, keeps the old rows, and the copied cells reach
 * the session authorization block (`loadSessionAuthz`) while the old rows are ignored on read. The migration SQL itself is executed
 * (twice) against fixture users.
 *
 * Opt-in like the other auth DB integrations: runs only with `AUTH_TEST_DATABASE_URL` on a disposable `f1_system` database on
 * 127.0.0.1 with a port other than 5432, migrated with `prisma migrate deploy`. Only the users created here are touched.
 */
const testUrl = process.env.AUTH_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));
const MIGRATION = path.resolve(__dirname, "../../prisma/migrations/20261201100000_aging_stock_grants/migration.sql");
const run = randomUUID().slice(0, 8);
const users = {
  mixed: `ag-grants-it-mixed-${run}`,
  all: `ag-grants-it-all-${run}`,
  editOnly: `ag-grants-it-edit-${run}`,
  none: `ag-grants-it-none-${run}`,
  already: `ag-grants-it-already-${run}`,
};
const ALL = ["VIEW", "ADD", "EDIT", "DELETE", "CANCEL", "APPROVE", "PRICE", "PRINT", "EXCEL"];
const initial: Record<keyof typeof users, string[]> = {
  mixed: ["closing-stock-primary:VIEW", "closing-stock-consignment:PRINT", "closing-stock-consignment:VIEW"],
  all: ALL.map((action) => `closing-stock-primary:${action}`),
  editOnly: ["closing-stock-primary:ADD", "closing-stock-consignment:EDIT", "quotation:VIEW"],
  none: ["quotation:VIEW", "stock-card:VIEW"],
  already: ["closing-stock-primary:VIEW", "closing-stock-primary:EXCEL", "aging-stock:VIEW"],
};

let prisma: typeof import("../../src/database/prisma-client").prisma;
let loadSessionAuthz: typeof import("../../src/permission/grants").loadSessionAuthz;

async function grantsOf(userId: string) {
  const rows = await prisma.userPermission.findMany({ where: { userId }, select: { menuKey: true, action: true } });
  return rows.map((row) => `${row.menuKey}:${row.action}`).sort();
}

/**
 * The migration file holds one statement, run as `prisma migrate deploy` would send it, but scoped to this file's users: the auth
 * DB integrations run in parallel and another file's fixtures (stock-card-grants) hold `closing-stock-primary` rows on purpose.
 */
async function applyMigration(sql: string) {
  const statements = sql.split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").split(";").map((statement) => statement.trim()).filter(Boolean);
  expect(statements).toHaveLength(1);
  const where = `WHERE p."menu_key" IN`;
  expect(statements[0]).toContain(where);
  const scoped = statements[0].replace(where, `WHERE p."user_id" LIKE 'ag-grants-it-%-${run}' AND p."menu_key" IN`);
  await prisma.$executeRawUnsafe(scoped);
}

describe.runIf(canRun)("IT-AG-AUTH-01 aging-stock grant copy on PostgreSQL", () => {
  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", testUrl!);
    ({ prisma } = await import("../../src/database/prisma-client"));
    ({ loadSessionAuthz } = await import("../../src/permission/grants"));
    const now = new Date();
    for (const [name, id] of Object.entries(users) as [keyof typeof users, string][]) {
      await prisma.user.create({ data: { id, name: `Aging grants ${name}`, username: `${id}@example.test`, email: `${id}@users.invalid`, createdAt: now, updatedAt: now } });
      await prisma.userPermission.createMany({ data: initial[name].map((key) => {
        const [menuKey, action] = key.split(":");
        return { userId: id, menuKey, action: action as "VIEW" };
      }) });
    }
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
      await prisma.$disconnect();
    }
    vi.unstubAllEnvs();
  });

  it("copies the union of VIEW / PRINT / EXCEL to aging-stock, nothing else, keeps the old rows, and is idempotent", async () => {
    const sql = await readFile(MIGRATION, "utf8");
    expect(sql).toContain("ON CONFLICT");
    await applyMigration(sql);
    const expected: Record<keyof typeof users, string[]> = {
      mixed: [...initial.mixed, "aging-stock:PRINT", "aging-stock:VIEW"].sort(),
      all: [...initial.all, "aging-stock:EXCEL", "aging-stock:PRINT", "aging-stock:VIEW"].sort(),
      editOnly: [...initial.editOnly].sort(),
      none: [...initial.none].sort(),
      already: [...initial.already, "aging-stock:EXCEL"].sort(),
    };
    for (const [name, id] of Object.entries(users) as [keyof typeof users, string][]) expect(await grantsOf(id), name).toEqual(expected[name]);
    await applyMigration(sql);
    for (const [name, id] of Object.entries(users) as [keyof typeof users, string][]) expect(await grantsOf(id), name).toEqual(expected[name]);
  });

  it("the copied cells reach the session authorization; the old closing-stock rows are ignored on read", async () => {
    const mixed = await loadSessionAuthz(users.mixed, "user");
    expect(mixed.permissions).toEqual(expect.arrayContaining(["aging-stock:VIEW", "aging-stock:PRINT"]));
    expect(mixed.permissions.some((key: string) => key.startsWith("closing-stock"))).toBe(false);
    const editOnly = await loadSessionAuthz(users.editOnly, "user");
    expect(editOnly.permissions.some((key: string) => key.startsWith("aging-stock:") || key.startsWith("closing-stock"))).toBe(false);
  });
});

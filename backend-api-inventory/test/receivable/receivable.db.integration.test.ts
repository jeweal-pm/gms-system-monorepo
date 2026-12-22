/* eslint-disable @typescript-eslint/no-explicit-any -- api-master modules and JSON bodies are untyped here */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MasterUnavailable } from "../../src/platform/master-client";
import { canRun, masterFixtures, masterModule, startHarness, type Harness } from "../support/harness";
import { cleanupLoads, seedLoad } from "../stock-card/support";

/**
 * Receivable end to end on PostgreSQL with the REAL master internal API (receivable SA rev 1 testing.md, BE-RC-001…008):
 * IT-RC-B01 (approval OFF, exact settle), B02 (ON reservation + concurrent submits), B03 (guard before the CHECK),
 * B04 (transitions), B05 (OFF edit + picker add-back + delete), B06 (stale), B07 (references / customer / slips),
 * B08 (counter invariants after every scenario), B09 (Sale in use), B10 (receivable vs Sale delete race), B11
 * (permissions / CSRF), B12 (slips), B13 (lists, picker, query budgets), B14 (numbering), B15 (approval platform +
 * notifications), B16 (MASTER_UNAVAILABLE), B17 (master routes over HTTP with the service token), B18 (migration + rollback).
 * Opt-in: INVENTORY_TEST_DATABASE_URL (the disposable database with auth, partner and inventory migrated).
 */
const TAG = `rc-it-${randomUUID().slice(0, 8)}`;
const DATE = "2026-12-02";
const MAKER = ["receivable:VIEW", "receivable:ADD", "receivable:EDIT", "receivable:DELETE", "approval-setup:VIEW", "approval-setup:EDIT", "sale:VIEW", "sale:ADD", "sale:EDIT", "sale:DELETE"];
const APPROVER = ["receivable:VIEW", "receivable:APPROVE", "approval-setup:VIEW"];

type User = Awaited<ReturnType<Harness["user"]>>;
let h: Harness;
let fx: Awaited<ReturnType<typeof masterFixtures>>;
let prisma: any;
let maker: User;
let approver: User;
let viewer: User;
let outsider: User;
let otherMaker: User;
const customerA = { id: randomUUID(), shipping: randomUUID(), invoice: randomUUID() };
const customerB = randomUUID();
const customerOff = randomUUID();
const customers = [customerA.id, customerB, customerOff];
const fixtureNumbering = randomUUID();
/** company-bank-accounts SA-CBA-07: master company bank accounts the BANK_TRANSFER payments refer to (removed in afterAll). */
const BANK = randomUUID();
const bankIds = [BANK];
const loadIds: string[] = [];
let seq = 0;
let setupState: { created: boolean; original: any; version: number } = { created: false, original: null, version: 1 };

const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const form = (bytes: Uint8Array, type = "image/png") => { const data = new FormData(); data.append("file", new Blob([bytes], { type }), "slip.png"); return data; };
const line = (saleId: string, receivedAmount: string, remark = "") => ({ saleId, receivedAmount, remark });
const cash = (amount: string) => [{ method: "CASH", amount }];
const body = (lines: unknown[], payments: unknown[], patch: Record<string, unknown> = {}) => ({ docDate: DATE, customerId: customerA.id, ref: TAG, documentNote: "", lines, payments, ...patch });

async function setting(on: boolean, type = "receivable") {
  await h.ownerDb.$executeRaw`UPDATE "inventory"."approval_setting" SET "require_approval" = ${on}, "version" = "version" + 1 WHERE "type" = ${type}`;
}

type SaleFixture = { total: string; currency?: string; rate?: string | null; status?: string; customerId?: string; provisional?: boolean; sync?: string; deleted?: boolean; docDate?: string; ref?: string };
/** An inventory Sale row as the Sale module stores it (header only; receivable never reads Sale lines). */
async function sale(options: SaleFixture) {
  const id = randomUUID();
  seq += 1;
  const docNo = `SL-${TAG.slice(-8)}-${String(seq).padStart(3, "0")}`;
  const status = options.status ?? "APPROVED";
  const deleted = options.deleted ? new Date() : null;
  const docDate = options.docDate ?? "2026-11-20";
  const total = options.total;
  await h.ownerDb.$executeRaw`
    INSERT INTO "inventory"."sale" ("id", "numbering_id", "running_no", "doc_no", "status", "provisional", "sync_state", "doc_date", "due_date", "customer_id",
      "customer_code_snapshot", "customer_name_snapshot", "currency_code", "exchange_rate", "ref", "subtotal", "discount_amount", "price_before_tax", "tax_amount",
      "charges_amount", "labor_amount", "grand_total", "line_count", "total_pcs", "total_weight_ct", "auto_approved", "deleted_at", "deleted_by", "created_by", "updated_by")
    VALUES (${id}::uuid, ${fixtureNumbering}::uuid, ${seq}::int, ${docNo}, ${status}, ${options.provisional ?? false}, ${options.sync ?? "IDLE"}, ${docDate}::date, (${docDate}::date + 30),
      ${options.customerId ?? customerA.id}::uuid, 'C', 'Customer', ${options.currency ?? "THB"}, ${options.rate ?? null}::numeric, ${options.ref ?? ""},
      ${total}::numeric, 0, ${total}::numeric, 0, 0, 0, ${total}::numeric, 1, 1, 1, ${status === "APPROVED"}, ${deleted}, ${deleted ? TAG : null}, ${TAG}, ${TAG})`;
  return { id, docNo };
}
const counters = async (id: string) => {
  const [row] = await h.ownerDb.$queryRaw<{ received: string; reserved: string; version: number }[]>`
    SELECT "received_amount"::text AS "received", "receivable_reserved_amount"::text AS "reserved", "version" FROM "inventory"."sale" WHERE "id" = ${id}::uuid`;
  return { received: Number(row.received).toFixed(2), reserved: Number(row.reserved).toFixed(2), version: row.version };
};
/** IT-RC-B08: per Sale, received = Σ live APPROVED line doc; reserved = Σ live PENDING + REVISION line doc. */
async function invariantsHold() {
  const rows = await h.ownerDb.$queryRaw<{ id: string }[]>`
    SELECT s."id" FROM "inventory"."sale" s
    LEFT JOIN LATERAL (
      SELECT COALESCE(sum(l."received_amount_doc") FILTER (WHERE r."status" = 'APPROVED'), 0) AS received,
             COALESCE(sum(l."received_amount_doc") FILTER (WHERE r."status" IN ('PENDING_APPROVAL', 'REVISION_REQUESTED')), 0) AS reserved
      FROM "inventory"."receivable_line" l JOIN "inventory"."receivable" r ON r."id" = l."receivable_id" AND r."deleted_at" IS NULL
      WHERE l."sale_id" = s."id") x ON true
    WHERE s."customer_id" = ANY(${customers}::uuid[]) AND (s."received_amount" <> x.received OR s."receivable_reserved_amount" <> x.reserved)`;
  expect(rows).toEqual([]);
}
async function create(user: User, payload: unknown) {
  return user.call("POST", "/receivable", payload);
}
const detail = async (id: string, user = maker) => (await user.call("GET", `/receivable/${id}`)).body;

async function configureNumbering() {
  const setupModule = await masterModule("src/document-setup/document-setup.service");
  const service = new setupModule.DocumentSetupService();
  const original = await prisma.documentSetup.findUnique({ where: { transactionKey: "receivable" }, include: { rows: true } });
  const ours = { effectiveDate: "2026-12-01", prefix: "REGMS", separator: "", startNo: 2609001 };
  if (original) {
    const rows = original.rows.filter((row: any) => row.effectiveDate.toISOString().slice(0, 10) !== ours.effectiveDate)
      .map((row: any) => ({ effectiveDate: row.effectiveDate.toISOString().slice(0, 10), prefix: row.prefix, separator: row.separator, startNo: row.startNo }));
    const updated = await service.save(TAG, { transactionKey: "receivable", name: original.name, code: original.code, startFrom: original.startFrom, declaration: original.declaration, expectedVersion: original.version, rows: [...rows, ours] });
    setupState = { created: false, original, version: updated.setup.version };
    return;
  }
  const created = await service.save(TAG, { transactionKey: "receivable", name: "Receivable", code: `R${TAG.slice(-4).toUpperCase()}`, startFrom: 1, declaration: "", expectedVersion: null, rows: [ours] });
  setupState = { created: true, original: null, version: created.setup.version };
}
async function restoreNumbering() {
  await prisma.documentNumbering.updateMany({ where: { transactionKey: "receivable" }, data: { externalUsedAt: null } });
  if (setupState.created) {
    await prisma.documentSetup.deleteMany({ where: { transactionKey: "receivable" } });
  } else if (setupState.original) {
    const setupModule = await masterModule("src/document-setup/document-setup.service");
    const original = setupState.original;
    await new setupModule.DocumentSetupService().save(TAG, { transactionKey: "receivable", name: original.name, code: original.code, startFrom: original.startFrom, declaration: original.declaration, expectedVersion: setupState.version,
      rows: original.rows.map((row: any) => ({ effectiveDate: row.effectiveDate.toISOString().slice(0, 10), prefix: row.prefix, separator: row.separator, startNo: row.startNo })) });
  }
}

/** Statements of a SQL script, keeping `$$ … $$` bodies whole. */
function statements(sql: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (const lineText of sql.split("\n")) {
    if (/^\s*--/.test(lineText) && !quoted) continue;
    current += `${lineText}\n`;
    quoted = ((lineText.match(/\$\$/g) ?? []).length % 2 === 1) ? !quoted : quoted;
    if (!quoted && /;\s*$/.test(lineText)) { out.push(current.trim()); current = ""; }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

describe.runIf(canRun)("IT-RC receivable on PostgreSQL", () => {
  beforeAll(async () => {
    h = await startHarness();
    fx = await masterFixtures(h, TAG);
    prisma = h.master.prisma;
    const address = { position: 1, name: `RC Customer ${TAG}`, address: "2 Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", isDefault: true };
    const make = (id: string, n: string, active: boolean, extra: Record<string, unknown> = {}) => prisma.customer.create({ data: {
      id, name: `RC Inv Customer ${n} ${TAG}`, nameKey: `rc inv customer ${n} ${TAG}`.toLowerCase(), code: `RC${n}${TAG.slice(-5)}`.toUpperCase(), codeKey: `rc${n}${TAG.slice(-5)}`.toLowerCase(),
      currencyCode: "THB", active, firstName: "It", email: "rc-it@example.test", createdBy: TAG, updatedBy: TAG, ...extra,
    } });
    await make(customerA.id, "A", true, { addresses: { create: [{ ...address, id: customerA.shipping, type: "SHIPPING" }, { ...address, id: customerA.invoice, type: "INVOICE" }] } });
    await make(customerB, "B", true);
    await make(customerOff, "C", false);
    await configureNumbering();
    await prisma.companyBankAccount.create({ data: { id: BANK, position: 20, bankName: "Kasikornbank", accountDetails: "RC IT 001-1", createdBy: TAG, updatedBy: TAG } });
    maker = await h.user(MAKER, { name: "Receivable Maker" });
    approver = await h.user(APPROVER, { name: "Receivable Approver" });
    viewer = await h.user(["receivable:VIEW"], { name: "Receivable Viewer" });
    outsider = await h.user(["sale:VIEW"], { name: "Outsider" });
    otherMaker = await h.user(MAKER, { name: "Other Maker" });
    h.approverIds.push(approver.userId);
  }, 120_000);

  afterAll(async () => {
    if (!h) return;
    const db = h.ownerDb;
    await setting(true);
    await setting(true, "sale");
    await db.receivable.deleteMany({ where: { customer_id: { in: customers } } });
    await db.notification_event.deleteMany({ where: { document_type: "receivable" } });
    await db.stored_file.deleteMany({ where: { source_type: "receivable.slip" } });
    const sales = (await db.sale.findMany({ where: { customer_id: { in: customers } }, select: { id: true } })).map((row) => row.id);
    for (const id of sales) await db.stock_hold_document.deleteMany({ where: { document_type: "sale", document_id: id } });
    await db.sale.deleteMany({ where: { customer_id: { in: customers } } });
    await cleanupLoads(h, loadIds);
    await restoreNumbering();
    await prisma.customer.deleteMany({ where: { id: { in: customers } } });
    await prisma.companyBankAccount.deleteMany({ where: { id: { in: bankIds } } });
    await fx.cleanup();
    await h.close();
  });

  it("IT-RC-B18 migration: existing Sales have counters 0, CHECK refuses over-receipt, partial index, 6 setting rows; rollback script restores the schema (rolled back)", async () => {
    const s = await sale({ total: "100.00" });
    expect(await counters(s.id)).toMatchObject({ received: "0.00", reserved: "0.00" });
    await expect(h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "received_amount" = 100.01 WHERE "id" = ${s.id}::uuid`).rejects.toThrow();
    await expect(h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = -1 WHERE "id" = ${s.id}::uuid`).rejects.toThrow();
    const [index] = await h.ownerDb.$queryRaw<{ def: string }[]>`SELECT indexdef AS "def" FROM pg_indexes WHERE schemaname = 'inventory' AND indexname = 'sale_receivable_open_idx'`;
    expect(index.def).toMatch(/WHERE .*APPROVED.*deleted_at IS NULL.*NOT provisional/);
    const types = await h.ownerDb.$queryRaw<{ type: string; require_approval: boolean }[]>`SELECT "type", "require_approval" FROM "inventory"."approval_setting" ORDER BY "type"`;
    expect(types.map((row) => row.type)).toEqual(["load-to-stock", "merge-split", "receivable", "sale", "stock-adjustment", "stock-transfer-location"]);
    const existing = await h.ownerDb.receivable.count();
    const script = readFileSync(resolve(__dirname, "../../prisma/rollback/20261202090000_receivable.down.sql"), "utf8");
    const probe = await h.ownerDb.$transaction(async (tx) => {
      for (const statement of statements(script)) await tx.$executeRawUnsafe(statement);
      const columns = await tx.$queryRaw<{ c: number }[]>`SELECT count(*)::int AS "c" FROM information_schema.columns WHERE table_schema = 'inventory' AND table_name = 'sale' AND column_name IN ('received_amount', 'receivable_reserved_amount')`;
      const tables = await tx.$queryRaw<{ c: number }[]>`SELECT count(*)::int AS "c" FROM information_schema.tables WHERE table_schema = 'inventory' AND table_name LIKE 'receivable%'`;
      throw Object.assign(new Error("rollback probe"), { result: { columns: columns[0].c, tables: tables[0].c } });
    }, { timeout: 20_000, maxWait: 5_000 }).catch((error: any) => error.result ?? error);
    if (existing === 0) expect(probe).toEqual({ columns: 0, tables: 0 });
    else expect(String(probe.message ?? probe)).toMatch(/forward-fix only/);
    expect(await counters(s.id)).toMatchObject({ received: "0.00" });
  });

  it("IT-RC-B17 master internal routes over HTTP: service token required; reference / prepare shapes; numbering resolve accepts receivable", async () => {
    const url = `${h.master.url}/internal/v1/inventory/receivable/reference`;
    expect((await fetch(url)).status).toBe(401);
    const reference = await fetch(`${url}?includeCustomerId=${customerOff}`, { headers: { authorization: `Bearer ${h.token}` } });
    expect(reference.status).toBe(200);
    expect(reference.headers.get("cache-control")).toBe("no-store");
    const json = await reference.json() as any;
    expect(json).toMatchObject({ companyCurrency: "THB", numbering: { configured: true } });
    expect(json.customers.find((row: any) => row.id === customerOff)).toMatchObject({ active: false });
    expect(json.customers.find((row: any) => row.id === customerA.id)).toEqual({ id: customerA.id, code: expect.any(String), name: `RC Inv Customer A ${TAG}`, active: true });
    expect(await h.masterApi.receivablePrepare(customerOff)).toMatchObject({ customer: { id: customerOff, active: false }, companyCurrency: "THB" });
    expect(await h.masterApi.receivablePrepare(randomUUID())).toEqual({ customer: null, companyCurrency: "THB", bankAccount: null });
    const bad = await fetch(`${h.master.url}/internal/v1/inventory/receivable/prepare?customerId=x`, { headers: { authorization: `Bearer ${h.token}` } });
    expect(bad.status).toBe(400);
    expect((await h.masterApi.numbering(DATE, false, {}, "receivable")).numbering).toMatchObject({ prefix: "REGMS", startNo: 2609001 });
  });

  it("IT-RC-B01 / B14 approval OFF: THB partial + USD exact settle → received_amount; picker keeps the partial Sale only; REGMS numbering, markUsed on create only", async () => {
    await setting(false);
    const thb = await sale({ total: "1000.00" });
    const usd = await sale({ total: "1000.00", currency: "USD", rate: "35.123456" });
    const numberingId = (await h.masterApi.numbering(DATE, false, {}, "receivable")).numbering!.id;
    const [{ last }] = await h.ownerDb.$queryRaw<{ last: number | null }[]>`SELECT max("running_no") AS "last" FROM "inventory"."receivable" WHERE "numbering_id" = ${numberingId}::uuid`;
    const expected = `REGMS${last === null ? 2609001 : last + 1}`;
    const preview = await maker.call("GET", `/receivable/next-number?docDate=${DATE}`);
    expect(preview.body).toEqual({ docNo: expected });
    expect((await prisma.documentNumbering.findUniqueOrThrow({ where: { id: numberingId } })).externalUsedAt).toBeNull();
    const saved = await create(maker, body([line(thb.id, "400.00"), line(usd.id, "35123.46")], [
      { method: "BANK_TRANSFER", amount: "30000.00", bankAccountId: BANK, paidAt: "2026-12-02T10:00:00+07:00", slipFileId: null }, { method: "CASH", amount: "5523.46" },
    ]));
    expect(saved.status).toBe(201);
    expect(saved.body).toEqual({ id: expect.any(String), docNo: expected, version: 1, status: "APPROVED", grandTotal: "35523.46" });
    expect((await prisma.documentNumbering.findUniqueOrThrow({ where: { id: numberingId } })).externalUsedAt).not.toBeNull();
    expect(await counters(thb.id)).toMatchObject({ received: "400.00", reserved: "0.00", version: 1 });
    expect(await counters(usd.id)).toMatchObject({ received: "1000.00", reserved: "0.00" });
    const picker = await maker.call("GET", `/receivable/outstanding?customerId=${customerA.id}`);
    expect(picker.status).toBe(200);
    expect(picker.body.items.find((row: any) => row.saleId === usd.id)).toBeUndefined();
    expect(picker.body.items.find((row: any) => row.saleId === thb.id)).toMatchObject({ currency: "THB", rate: "1.000000", grandTotalDoc: "1000.00", outstandingDoc: "600.00", grandTotal: "1000.00", outstanding: "600.00" });
    const doc = await detail(saved.body.id);
    expect(doc).toMatchObject({ docNo: expected, currency: "THB", grandTotal: "35523.46", lineCount: 2, customer: { id: customerA.id, name: `RC Inv Customer A ${TAG}` },
      flow: { status: "APPROVED", autoApproved: true, canEdit: true, canDelete: true, canSubmit: false, canRestore: false, usedBy: null } });
    expect(doc.lines[1]).toMatchObject({ saleId: usd.id, receivedAmount: "35123.46", receivedAmountDoc: "1000.00", sale: { currency: "USD", rate: "35.123456", grandTotalDoc: "1000.00", outstandingNow: "35123.46" } });
    expect(doc.lines[0].sale.outstandingNow).toBe("1000.00");
    expect(doc.payments[0]).toMatchObject({ method: "BANK_TRANSFER", bankName: "Kasikornbank", bankAccountId: BANK, bankAccountDetails: "RC IT 001-1", paidAt: "2026-12-02T03:00:00.000Z", slip: null });
    const next = await create(maker, body([line(thb.id, "1.00")], cash("1.00")));
    expect(next.body.docNo).toBe(`REGMS${Number(expected.slice(5)) + 1}`);
    await invariantsHold();
  });

  it("IT-RC-B05 approval OFF edit raise / lower / remove / add moves received_amount exactly; picker add-back; delete releases; deleted refuses writes; number kept", async () => {
    await setting(false);
    const s1 = await sale({ total: "1000.00" });
    const s2 = await sale({ total: "500.00" });
    const s3 = await sale({ total: "300.00" });
    const saved = await create(maker, body([line(s1.id, "400.00"), line(s2.id, "500.00")], cash("900.00")));
    expect(saved.status).toBe(201);
    const id = saved.body.id as string;
    const raised = await maker.call("PUT", `/receivable/${id}`, { ...body([line(s1.id, "500.00"), line(s3.id, "300.00")], cash("800.00")), expectedVersion: 1 });
    expect(raised.body).toEqual({ id, version: 2, status: "APPROVED", grandTotal: "800.00" });
    expect([(await counters(s1.id)).received, (await counters(s2.id)).received, (await counters(s3.id)).received]).toEqual(["500.00", "0.00", "300.00"]);
    const withOwn = await maker.call("GET", `/receivable/outstanding?customerId=${customerA.id}&receivableId=${id}&q=${encodeURIComponent(s1.docNo)}`);
    expect(withOwn.body.items).toEqual([expect.objectContaining({ saleId: s1.id, outstandingDoc: "1000.00" })]);
    const covered = await maker.call("GET", `/receivable/outstanding?customerId=${customerA.id}&receivableId=${id}&q=${encodeURIComponent(s3.docNo)}`);
    expect(covered.body.items).toEqual([expect.objectContaining({ saleId: s3.id, outstandingDoc: "300.00" })]);
    expect((await maker.call("GET", `/receivable/outstanding?customerId=${customerA.id}&q=${encodeURIComponent(s3.docNo)}`)).body.items).toEqual([]);
    const lowered = await maker.call("PUT", `/receivable/${id}`, { ...body([line(s1.id, "100.00")], cash("100.00")), expectedVersion: 2 });
    expect(lowered.status).toBe(200);
    expect([(await counters(s1.id)).received, (await counters(s3.id)).received]).toEqual(["100.00", "0.00"]);
    await invariantsHold();
    const removed = await maker.call("POST", `/receivable/${id}/delete`, { expectedVersion: 3 });
    expect(removed.body).toEqual({ id, version: 4, status: "APPROVED" });
    expect((await counters(s1.id)).received).toBe("0.00");
    expect((await maker.call("PUT", `/receivable/${id}`, { ...body([line(s1.id, "1.00")], cash("1.00")), expectedVersion: 4 })).body.error.code).toBe("RECEIVABLE_DELETED");
    expect((await maker.call("POST", `/receivable/${id}/delete`, { expectedVersion: 4 })).body.error.code).toBe("RECEIVABLE_DELETED");
    const deletedList = await maker.call("GET", `/receivable?deleted=true&q=${encodeURIComponent(saved.body.docNo)}`);
    expect(deletedList.body.items).toEqual([expect.objectContaining({ id, deletedAt: expect.any(String) })]);
    const after = await create(maker, body([line(s2.id, "1.00")], cash("1.00")));
    expect(after.body.docNo).not.toBe(saved.body.docNo);
    await invariantsHold();
  });

  it("IT-RC-B02 approval ON: drafts above the outstanding both save; first submit reserves, second → EXCEEDS {outstanding}; concurrent submits → exactly one wins", async () => {
    await setting(true);
    const s = await sale({ total: "1000.00" });
    const d1 = await create(maker, body([line(s.id, "700.00")], cash("700.00")));
    const d2 = await create(maker, body([line(s.id, "700.00")], cash("700.00")));
    expect([d1.body.status, d2.body.status]).toEqual(["DRAFT", "DRAFT"]);
    expect(await counters(s.id)).toMatchObject({ received: "0.00", reserved: "0.00" });
    const first = await maker.call("POST", `/receivable/${d1.body.id}/submit`, { expectedVersion: 1 });
    expect(first.body).toMatchObject({ status: "PENDING_APPROVAL", version: 2, submittedAt: expect.any(String) });
    expect((await counters(s.id)).reserved).toBe("700.00");
    const second = await maker.call("POST", `/receivable/${d2.body.id}/submit`, { expectedVersion: 1 });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatchObject({ code: "RECEIVABLE_EXCEEDS_OUTSTANDING", details: { fieldErrors: [{ path: "lines.0.receivedAmount", code: "exceeds_outstanding", params: { outstanding: "300.00" } }] } });
    expect((await detail(d2.body.id)).flow.status).toBe("DRAFT");
    const race = await sale({ total: "1000.00" });
    const r1 = await create(maker, body([line(race.id, "600.00")], cash("600.00")));
    const r2 = await create(otherMaker, body([line(race.id, "600.00")], cash("600.00")));
    const results = await Promise.all([maker.call("POST", `/receivable/${r1.body.id}/submit`, { expectedVersion: 1 }), otherMaker.call("POST", `/receivable/${r2.body.id}/submit`, { expectedVersion: 1 })]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(results.find((result) => result.status === 409)!.body.error.code).toBe("RECEIVABLE_EXCEEDS_OUTSTANDING");
    expect(await counters(race.id)).toMatchObject({ reserved: "600.00", received: "0.00" });
    // Six parallel submits on one Sale never over-reserve and never deadlock.
    const many = await sale({ total: "1000.00" });
    const drafts = [];
    for (let index = 0; index < 6; index += 1) drafts.push((await create(maker, body([line(many.id, "300.00")], cash("300.00")))).body.id as string);
    const outcomes = await Promise.all(drafts.map((id) => maker.call("POST", `/receivable/${id}/submit`, { expectedVersion: 1 })));
    expect(outcomes.filter((outcome) => outcome.status === 200)).toHaveLength(3);
    expect(outcomes.every((outcome) => outcome.status === 200 || outcome.body.error.code === "RECEIVABLE_EXCEEDS_OUTSTANDING")).toBe(true);
    expect((await counters(many.id)).reserved).toBe("900.00");
    await invariantsHold();
  });

  it("IT-RC-B04 / B15 transitions: submit reserves, revise keeps, edit in revision re-applies, resubmit, approve moves; reject / delete release; refused statuses; revise limit; APPROVAL_OFF; notifications", async () => {
    await setting(true);
    const s = await sale({ total: "1000.00" });
    const r = await create(maker, body([line(s.id, "400.00")], cash("400.00")));
    const id = r.body.id as string;
    await maker.call("POST", `/receivable/${id}/submit`, { expectedVersion: 1 });
    expect((await counters(s.id)).reserved).toBe("400.00");
    const inbox = await approver.call("GET", "/notifications");
    expect(inbox.body.items.find((item: any) => item.documentId === id)).toMatchObject({ type: "approval.pending", documentType: "receivable", docNo: r.body.docNo, summary: { partyName: `RC Inv Customer A ${TAG}`, amount: "400.00", currency: "THB" } });
    const pendingEdit = await maker.call("PUT", `/receivable/${id}`, { ...body([line(s.id, "1.00")], cash("1.00")), expectedVersion: 2 });
    expect(pendingEdit.body.error).toMatchObject({ code: "RECEIVABLE_STATUS_INVALID", details: { status: "PENDING_APPROVAL" } });
    expect((await maker.call("POST", `/receivable/${id}/delete`, { expectedVersion: 2 })).body.error.code).toBe("RECEIVABLE_STATUS_INVALID");
    expect((await maker.call("POST", `/receivable/${id}/approve`, { expectedVersion: 2 })).status).toBe(403);
    const revised = await approver.call("POST", `/receivable/${id}/request-revision`, { expectedVersion: 2, note: "fix the amount" });
    expect(revised.body).toEqual({ id, version: 3, status: "REVISION_REQUESTED" });
    expect((await counters(s.id)).reserved).toBe("400.00");
    expect((await maker.call("GET", "/notifications")).body.items.find((item: any) => item.documentId === id)).toMatchObject({ type: "document.revision_requested", summary: expect.objectContaining({ reason: "fix the amount" }) });
    const edited = await maker.call("PUT", `/receivable/${id}`, { ...body([line(s.id, "450.00")], cash("450.00")), expectedVersion: 3 });
    expect(edited.body).toMatchObject({ status: "REVISION_REQUESTED", version: 4, grandTotal: "450.00" });
    expect((await counters(s.id)).reserved).toBe("450.00");
    expect((await detail(id)).flow).toMatchObject({ status: "REVISION_REQUESTED", revisionCount: 1, canSubmit: true, review: { action: "REVISE", note: "fix the amount", byName: "Receivable Approver" } });
    await maker.call("POST", `/receivable/${id}/submit`, { expectedVersion: 4 });
    expect((await counters(s.id)).reserved).toBe("450.00");
    expect((await approver.call("POST", `/receivable/${id}/request-revision`, { expectedVersion: 5, note: "again" })).body.error.code).toBe("RECEIVABLE_REVISE_LIMIT");
    expect((await approver.call("POST", `/receivable/${id}/approve`, { expectedVersion: 4 })).body.error).toMatchObject({ code: "RECEIVABLE_CHANGED", details: { currentVersion: 5 } });
    const approved = await approver.call("POST", `/receivable/${id}/approve`, { expectedVersion: 5 });
    expect(approved.body).toEqual({ id, version: 6, status: "APPROVED" });
    expect(await counters(s.id)).toMatchObject({ reserved: "0.00", received: "450.00" });
    expect((await maker.call("GET", "/notifications")).body.items.find((item: any) => item.documentId === id && item.type === "document.approved")).toBeTruthy();
    expect((await maker.call("PUT", `/receivable/${id}`, { ...body([line(s.id, "1.00")], cash("1.00")), expectedVersion: 6 })).body.error.code).toBe("RECEIVABLE_STATUS_INVALID");
    expect((await maker.call("POST", `/receivable/${id}/delete`, { expectedVersion: 6 })).body.error.code).toBe("RECEIVABLE_STATUS_INVALID");
    // Reject releases; REJECTED is final.
    const rj = await create(maker, body([line(s.id, "100.00")], cash("100.00")));
    await maker.call("POST", `/receivable/${rj.body.id}/submit`, { expectedVersion: 1 });
    expect((await counters(s.id)).reserved).toBe("100.00");
    expect((await approver.call("POST", `/receivable/${rj.body.id}/reject`, { expectedVersion: 2, reason: "duplicate" })).body).toMatchObject({ status: "REJECTED", version: 3 });
    expect((await counters(s.id)).reserved).toBe("0.00");
    expect((await maker.call("POST", `/receivable/${rj.body.id}/delete`, { expectedVersion: 3 })).body.error.code).toBe("RECEIVABLE_STATUS_INVALID");
    expect((await maker.call("PUT", `/receivable/${rj.body.id}`, { ...body([line(s.id, "1.00")], cash("1.00")), expectedVersion: 3 })).body.error.code).toBe("RECEIVABLE_STATUS_INVALID");
    // Delete of a REVISION_REQUESTED receivable releases its reservation; a DRAFT holds nothing.
    const rv = await create(maker, body([line(s.id, "50.00")], cash("50.00")));
    await maker.call("POST", `/receivable/${rv.body.id}/submit`, { expectedVersion: 1 });
    await approver.call("POST", `/receivable/${rv.body.id}/request-revision`, { expectedVersion: 2, note: "x" });
    expect((await counters(s.id)).reserved).toBe("50.00");
    expect((await maker.call("POST", `/receivable/${rv.body.id}/delete`, { expectedVersion: 3 })).status).toBe(200);
    expect((await counters(s.id)).reserved).toBe("0.00");
    const dr = await create(maker, body([line(s.id, "10.00")], cash("10.00")));
    expect((await maker.call("POST", `/receivable/${dr.body.id}/delete`, { expectedVersion: 1 })).body).toMatchObject({ status: "DRAFT", version: 2 });
    // Submit while OFF.
    const off = await create(maker, body([line(s.id, "10.00")], cash("10.00")));
    await setting(false);
    expect((await maker.call("POST", `/receivable/${off.body.id}/submit`, { expectedVersion: 1 })).body.error.code).toBe("RECEIVABLE_APPROVAL_OFF");
    // A DRAFT saved while OFF becomes APPROVED (auto) and is applied.
    const applied = await maker.call("PUT", `/receivable/${off.body.id}`, { ...body([line(s.id, "10.00")], cash("10.00")), expectedVersion: 1 });
    expect(applied.body).toMatchObject({ status: "APPROVED" });
    expect((await counters(s.id)).received).toBe("460.00");
    await setting(true);
    await invariantsHold();
  });

  it("IT-RC-B03 / B06 guard before the CHECK: counter drift → RECEIVABLE_CHANGED (never 500); stale version → RECEIVABLE_CHANGED {currentVersion}", async () => {
    await setting(true);
    const s = await sale({ total: "100.00" });
    const r = await create(maker, body([line(s.id, "60.00")], cash("60.00")));
    await maker.call("POST", `/receivable/${r.body.id}/submit`, { expectedVersion: 1 });
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = 0 WHERE "id" = ${s.id}::uuid`;
    const drift = await approver.call("POST", `/receivable/${r.body.id}/approve`, { expectedVersion: 2 });
    expect(drift.status).toBe(409);
    expect(drift.body.error.code).toBe("RECEIVABLE_CHANGED");
    expect((await detail(r.body.id)).flow.status).toBe("PENDING_APPROVAL");
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = 60 WHERE "id" = ${s.id}::uuid`;
    const over = await create(maker, body([line(s.id, "40.01")], cash("40.01")));
    expect(over.body.error).toMatchObject({ code: "RECEIVABLE_EXCEEDS_OUTSTANDING", details: { fieldErrors: [{ path: "lines.0.receivedAmount", params: { outstanding: "40.00" } }] } });
    const draft = await create(maker, body([line(s.id, "10.00")], cash("10.00")));
    expect((await maker.call("PUT", `/receivable/${draft.body.id}`, { ...body([line(s.id, "10.00")], cash("10.00")), expectedVersion: 99 })).body.error).toMatchObject({ code: "RECEIVABLE_CHANGED", details: { currentVersion: 1 } });
    expect((await maker.call("POST", `/receivable/${draft.body.id}/submit`, { expectedVersion: 7 })).body.error.code).toBe("RECEIVABLE_CHANGED");
    await approver.call("POST", `/receivable/${r.body.id}/reject`, { expectedVersion: 2, reason: "cleanup" });
    await invariantsHold();
  });

  it("IT-RC-B07 references: every refused line reported with its code; inactive / missing customer; slips of others or already linked → RECEIVABLE_SLIP_INVALID", async () => {
    await setting(true);
    const bad = [
      await sale({ total: "10.00", status: "DRAFT" }), await sale({ total: "10.00", status: "PENDING_APPROVAL" }), await sale({ total: "10.00", status: "REJECTED" }),
      await sale({ total: "10.00", deleted: true }), await sale({ total: "10.00", provisional: true, sync: "SYNCING" }), await sale({ total: "10.00", sync: "SYNCING" }),
      await sale({ total: "10.00", customerId: customerOff }), await sale({ total: "10.00", currency: "USD", rate: null }),
    ];
    const refused = await create(maker, body(bad.map((row) => line(row.id, "1.00")), cash("8.00")));
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatchObject({ code: "RECEIVABLE_REFERENCE_INVALID", details: { fieldErrors: [
      { path: "lines.0.saleId", code: "not_approved" }, { path: "lines.1.saleId", code: "not_approved" }, { path: "lines.2.saleId", code: "not_approved" },
      { path: "lines.3.saleId", code: "deleted" }, { path: "lines.4.saleId", code: "not_found" }, { path: "lines.5.saleId", code: "sync_pending" },
      { path: "lines.6.saleId", code: "other_customer" }, { path: "lines.7.saleId", code: "rate_missing" },
    ] } });
    expect((await create(maker, body([line(randomUUID(), "1.00")], cash("1.00")))).body.error.details.fieldErrors).toEqual([{ path: "lines.0.saleId", code: "not_found" }]);
    const ok = await sale({ total: "10.00", customerId: customerOff });
    expect((await create(maker, body([line(ok.id, "1.00")], cash("1.00"), { customerId: customerOff }))).body.error).toMatchObject({ code: "RECEIVABLE_REFERENCE_INVALID", details: { fieldErrors: [{ path: "customerId", code: "invalid_reference" }] } });
    expect((await create(maker, body([line(ok.id, "1.00")], cash("1.00"), { customerId: randomUUID() }))).body.error.details.fieldErrors).toEqual([{ path: "customerId", code: "invalid_reference" }]);
    // Picker excludes every refused kind (only live, approved, idle, non-provisional Sales of the customer with a usable rate).
    const picker = await maker.call("GET", `/receivable/outstanding?customerId=${customerA.id}&limit=50&q=${encodeURIComponent(`SL-${TAG.slice(-8)}`)}`);
    const ids = new Set(picker.body.items.map((row: any) => row.saleId));
    expect(bad.some((row) => ids.has(row.id))).toBe(false);
    // Slips.
    const s = await sale({ total: "100.00" });
    const mine = (await maker.call("POST", "/receivable/slips", form(png()))).body.id as string;
    const theirs = (await otherMaker.call("POST", "/receivable/slips", form(png()))).body.id as string;
    const bank = (slipFileId: string) => [{ method: "BANK_TRANSFER", amount: "5.00", bankAccountId: BANK, paidAt: "2026-12-02T09:00:00Z", slipFileId }];
    const foreign = await create(maker, body([line(s.id, "5.00")], bank(theirs)));
    expect(foreign.status).toBe(400);
    expect(foreign.body.error).toMatchObject({ code: "RECEIVABLE_SLIP_INVALID", details: { fieldErrors: [{ path: "payments.0.slipFileId", code: "invalid_slip" }] } });
    const linked = await create(maker, body([line(s.id, "5.00")], bank(mine)));
    expect(linked.status).toBe(201);
    expect((await create(maker, body([line(s.id, "5.00")], bank(mine)))).body.error.code).toBe("RECEIVABLE_SLIP_INVALID");
    expect((await create(maker, body([line(s.id, "5.00")], bank(randomUUID())))).body.error.code).toBe("RECEIVABLE_SLIP_INVALID");
    // Another editor keeps the slip already linked to this receivable.
    const kept = await otherMaker.call("PUT", `/receivable/${linked.body.id}`, { ...body([line(s.id, "5.00")], bank(mine)), expectedVersion: 1 });
    expect(kept.status).toBe(200);
    await invariantsHold();
  });

  it("IT-RC-B12 slips: PNG stored under files/receivable-slip/ as receivable.slip; read headers; owner-only while unlinked; refusals; limiter 429", async () => {
    const up = await maker.call("POST", "/receivable/slips", form(png()));
    expect(up.status).toBe(201);
    const file = await h.ownerDb.stored_file.findUniqueOrThrow({ where: { id: up.body.id } });
    expect(file).toMatchObject({ source_type: "receivable.slip", status: "ready", content_type: "image/png", created_by: maker.userId });
    expect(file.object_key.startsWith("receivable-slip/")).toBe(true);
    expect(existsSync(join(h.dir, "inventory", "files", file.object_key))).toBe(true);
    const read = await maker.call("GET", `/receivable/slips/${up.body.id}`);
    expect(read.status).toBe(200);
    expect(Object.fromEntries(["content-type", "content-length", "x-content-type-options", "content-disposition", "cache-control"].map((key) => [key, read.response.headers.get(key)])))
      .toEqual({ "content-type": "image/png", "content-length": "12", "x-content-type-options": "nosniff", "content-disposition": "inline", "cache-control": "no-store" });
    expect((await viewer.call("GET", `/receivable/slips/${up.body.id}`)).status).toBe(404);
    expect((await maker.call("GET", "/receivable/slips/not-a-uuid")).status).toBe(404);
    expect((await maker.call("POST", "/receivable/slips", form(new TextEncoder().encode("GIF89a-------"), "image/gif"))).body.error.code).toBe("PHOTO_TYPE_INVALID");
    expect((await maker.call("POST", "/receivable/slips", form(new TextEncoder().encode("hello, not an image"), "image/png"))).body.error.code).toBe("PHOTO_TYPE_INVALID");
    expect((await maker.call("POST", "/receivable/slips", form(new Uint8Array(0)))).status).toBe(413);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(png());
    expect((await maker.call("POST", "/receivable/slips", form(big))).body.error.code).toBe("PHOTO_TOO_LARGE");
    expect((await maker.call("POST", "/receivable/slips", { not: "multipart" })).status).toBe(415);
    expect((await viewer.call("POST", "/receivable/slips", form(png()))).status).toBe(403);
    // Linked → readable by VIEW holders; slip metadata on the detail.
    await setting(true);
    const s = await sale({ total: "20.00" });
    const saved = await create(maker, body([line(s.id, "20.00")], [{ method: "BANK_TRANSFER", amount: "20.00", bankAccountId: BANK, paidAt: "2026-12-02T09:00:00Z", slipFileId: up.body.id }]));
    expect((await detail(saved.body.id)).payments[0].slip).toEqual({ fileId: up.body.id, contentType: "image/png", sizeBytes: 12, url: `/api/inventory/v1/receivable/slips/${up.body.id}` });
    expect((await viewer.call("GET", `/receivable/slips/${up.body.id}`)).status).toBe(200);
    expect((await create(maker, body([line(s.id, "20.00")], [
      { method: "BANK_TRANSFER", amount: "10.00", bankAccountId: BANK, paidAt: "2026-12-02T09:00:00Z" }, { method: "BANK_TRANSFER", amount: "10.00", bankAccountId: BANK, paidAt: "2026-12-02T09:00:00Z" },
    ]))).body.error.details.fieldErrors).toEqual([{ path: "payments.1.method", code: "duplicate" }]);
    const gates: (() => void)[] = [];
    const held = [0, 1, 2].map(() => h.photos.writes.run(() => new Promise<void>((done) => gates.push(done))));
    expect((await maker.call("POST", "/receivable/slips", form(png()))).body.error.code).toBe("RATE_LIMITED");
    gates.forEach((done) => done());
    await Promise.all(held);
    expect((await maker.call("POST", "/receivable/slips", form(png()))).status).toBe(201);
  });

  it("IT-RC-B09 Sale in use: a draft receivable makes an auto-approved Sale refuse edit / delete with SALE_IN_USE {usedBy} in tx0 (no saga op, no master consumption); counters and flow.usedBy exposed", async () => {
    await setting(false, "sale");
    await setting(true);
    const stock = await seedLoad(h, { pcs: 5, weightCt: "2.500", docDate: "2026-11-01", vendorId: randomUUID(), lot: `RC-${TAG}`, stoneCode: `RC-${TAG}`, stone: "Ruby" });
    loadIds.push(stock.loadId);
    const lotKey = (await h.ownerDb.stock.findUniqueOrThrow({ where: { id: stock.id } })).lot_key!;
    const saleBody = (lines: unknown[]) => ({
      docDate: "2026-11-25", dueDate: "2026-12-25", customerId: customerA.id, shippingAddressId: customerA.shipping, invoiceAddressId: customerA.invoice, currency: "THB", exchangeRate: null, ref: TAG, documentNote: "",
      discount: { type: "NONE", value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null, lines,
    });
    const ownLine = (pcs: number, weightCt: string, patch: Record<string, unknown> = {}) => ({ source: "OWN_STOCK", lotKey, pcs, weightCt, unitPrice: "200", discount: { type: "NONE", value: "0" }, photoIds: [], ...patch });
    const created = await maker.call("POST", "/sale", saleBody([ownLine(2, "1.000")]));
    expect(created.body).toMatchObject({ status: "APPROVED" });
    const saleId = created.body.id as string;
    const before = (await maker.call("GET", `/sale/${saleId}`)).body;
    expect(before).toMatchObject({ receivedAmount: "0.00", receivableReservedAmount: "0.00", outstandingAmount: before.totals.grandTotal, flow: { usedBy: null, canEdit: true, canDelete: true } });
    const r = await create(maker, body([line(saleId, "10.00")], cash("10.00")));
    expect(r.body.status).toBe("DRAFT");
    const used = (await maker.call("GET", `/sale/${saleId}`)).body;
    expect(used.flow).toMatchObject({ usedBy: r.body.docNo, canEdit: false, canDelete: false });
    const ops = await h.ownerDb.sale_sync_op.count({ where: { sale_id: saleId } });
    const edit = await h.measured(() => maker.call("PUT", `/sale/${saleId}`, { ...saleBody([ownLine(1, "0.500", { id: before.lines[0].id })]), expectedVersion: used.version }));
    expect(edit.result.status).toBe(409);
    expect(edit.result.body.error).toMatchObject({ code: "SALE_IN_USE", details: { usedBy: r.body.docNo } });
    expect(edit.master.some((call) => call.includes("sale-consumptions"))).toBe(false);
    const remove = await h.measured(() => maker.call("POST", `/sale/${saleId}/delete`, { expectedVersion: used.version }));
    expect(remove.result.body.error).toMatchObject({ code: "SALE_IN_USE", details: { usedBy: r.body.docNo } });
    expect(remove.master).toEqual([]);
    expect(await h.ownerDb.sale_sync_op.count({ where: { sale_id: saleId } })).toBe(ops);
    expect((await maker.call("GET", `/sale/${saleId}`)).body).toMatchObject({ version: used.version, syncing: false });
    // Sale list rows carry the counters.
    const listed = await maker.call("GET", `/sale?q=${encodeURIComponent(created.body.docNo)}`);
    expect(listed.body.items[0]).toMatchObject({ id: saleId, receivedAmount: "0.00", receivableReservedAmount: "0.00", outstandingAmount: expect.any(String) });
    // A rejected receivable does not hold the Sale; a submitted one reserves and shows in the Sale counters.
    await maker.call("POST", `/receivable/${r.body.id}/submit`, { expectedVersion: 1 });
    expect((await maker.call("GET", `/sale/${saleId}`)).body).toMatchObject({ receivableReservedAmount: "10.00", flow: { usedBy: r.body.docNo } });
    await approver.call("POST", `/receivable/${r.body.id}/reject`, { expectedVersion: 2, reason: "no" });
    const free = (await maker.call("GET", `/sale/${saleId}`)).body;
    expect(free).toMatchObject({ receivableReservedAmount: "0.00", flow: { usedBy: null, canEdit: true, canDelete: true } });
    // The Sale may change again (here: delete succeeds once nothing live references it).
    const r2 = await create(maker, body([line(saleId, "5.00")], cash("5.00")));
    expect((await maker.call("POST", `/sale/${saleId}/delete`, { expectedVersion: free.version })).body.error.code).toBe("SALE_IN_USE");
    await maker.call("POST", `/receivable/${r2.body.id}/delete`, { expectedVersion: 1 });
    expect((await maker.call("POST", `/sale/${saleId}/delete`, { expectedVersion: free.version })).status).toBe(200);
    await setting(true, "sale");
    await invariantsHold();
  });

  it("IT-RC-B10 race: a concurrent receivable save and Sale delete on the same Sale → exactly one wins (SALE_IN_USE or deleted), counters consistent", async () => {
    await setting(false, "sale");
    await setting(true);
    const stock = await seedLoad(h, { pcs: 20, weightCt: "10.000", docDate: "2026-11-02", vendorId: randomUUID(), lot: `RC2-${TAG}`, stoneCode: `RC2-${TAG}`, stone: "Ruby" });
    loadIds.push(stock.loadId);
    const lotKey = (await h.ownerDb.stock.findUniqueOrThrow({ where: { id: stock.id } })).lot_key!;
    for (let round = 0; round < 4; round += 1) {
      const created = await maker.call("POST", "/sale", {
        docDate: "2026-11-25", dueDate: "2026-12-25", customerId: customerA.id, shippingAddressId: customerA.shipping, invoiceAddressId: customerA.invoice, currency: "THB", exchangeRate: null, ref: TAG, documentNote: "",
        discount: { type: "NONE", value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null,
        lines: [{ source: "OWN_STOCK", lotKey, pcs: 1, weightCt: "0.500", unitPrice: "200", discount: { type: "NONE", value: "0" }, photoIds: [] }],
      });
      expect(created.status).toBe(201);
      const [receivable, removed] = await Promise.all([
        create(maker, body([line(created.body.id, "10.00")], cash("10.00"))),
        maker.call("POST", `/sale/${created.body.id}/delete`, { expectedVersion: 1 }),
      ]);
      const wins = [receivable.status === 201, removed.status === 200];
      expect(wins.filter(Boolean)).toHaveLength(1);
      if (receivable.status !== 201) expect(receivable.body.error).toMatchObject({ code: "RECEIVABLE_REFERENCE_INVALID", details: { fieldErrors: [{ path: "lines.0.saleId", code: expect.stringMatching(/^(deleted|sync_pending)$/) }] } });
      else {
        expect(removed.body.error.code).toBe("SALE_IN_USE");
        await maker.call("POST", `/receivable/${receivable.body.id}/delete`, { expectedVersion: 1 });
      }
    }
    await setting(true, "sale");
    await invariantsHold();
  });

  it("IT-RC-B11 permissions per route, non-uuid id → 404, CSRF on mutations", async () => {
    await setting(true);
    const s = await sale({ total: "50.00" });
    const r = await create(maker, body([line(s.id, "10.00")], cash("10.00")));
    expect((await outsider.call("GET", "/receivable")).status).toBe(403);
    expect((await outsider.call("GET", `/receivable/${r.body.id}`)).status).toBe(403);
    expect((await outsider.call("GET", `/receivable/outstanding?customerId=${customerA.id}`)).status).toBe(403);
    expect((await outsider.call("GET", "/receivable/options")).status).toBe(403);
    expect((await viewer.call("GET", `/receivable/${r.body.id}`)).status).toBe(200);
    expect((await viewer.call("POST", "/receivable", body([line(s.id, "1.00")], cash("1.00")))).status).toBe(403);
    expect((await viewer.call("PUT", `/receivable/${r.body.id}`, { ...body([line(s.id, "1.00")], cash("1.00")), expectedVersion: 1 })).status).toBe(403);
    expect((await viewer.call("POST", `/receivable/${r.body.id}/submit`, { expectedVersion: 1 })).status).toBe(403);
    expect((await viewer.call("POST", `/receivable/${r.body.id}/delete`, { expectedVersion: 1 })).status).toBe(403);
    expect((await viewer.call("POST", `/receivable/${r.body.id}/approve`, { expectedVersion: 1 })).status).toBe(403);
    expect((await viewer.call("POST", `/receivable/${r.body.id}/reject`, { expectedVersion: 1, reason: "x" })).status).toBe(403);
    expect((await viewer.call("POST", `/receivable/${r.body.id}/request-revision`, { expectedVersion: 1, note: "x" })).status).toBe(403);
    expect((await viewer.call("GET", "/approval/pending?type=receivable")).status).toBe(403);
    expect((await maker.call("GET", "/receivable/not-a-uuid")).body.error.code).toBe("RECEIVABLE_NOT_FOUND");
    expect((await maker.call("GET", `/receivable/${randomUUID()}`)).body.error.code).toBe("RECEIVABLE_NOT_FOUND");
    expect((await maker.call("POST", `/receivable/${randomUUID()}/submit`, { expectedVersion: 1 })).body.error.code).toBe("RECEIVABLE_NOT_FOUND");
    expect((await maker.call("POST", "/receivable", body([line(s.id, "1.00")], cash("1.00")), { origin: "https://evil.example" })).body.error.code).toBe("CSRF_INVALID");
    expect((await maker.call("POST", `/receivable/${r.body.id}/restore`, { expectedVersion: 1 })).status).toBe(404);
    const invalid = await maker.call("POST", "/receivable", body([line(s.id, "10.00")], cash("9.00")));
    expect(invalid.body.error).toMatchObject({ code: "VALIDATION_ERROR", details: { fieldErrors: [{ path: "payments", code: "short", params: { difference: "1.00" } }] } });
  });

  it("IT-RC-B13 lists and picker: keyset, filters, deleted view, q escaping, company-value sorts over mixed currencies, total; query budgets independent of row / line count", async () => {
    await setting(true);
    const b1 = await sale({ total: "1000.00", customerId: customerB, docDate: "2026-11-01", ref: "ALPHA" });
    const b2 = await sale({ total: "100.00", customerId: customerB, currency: "USD", rate: "35", docDate: "2026-11-02" });
    const b3 = await sale({ total: "10.00", customerId: customerB, currency: "USD", rate: "35", docDate: "2026-11-03" });
    const page1 = await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&sort=outstanding&dir=asc&limit=2`);
    expect(page1.body.items.map((row: any) => [row.saleId, row.outstanding])).toEqual([[b3.id, "350.00"], [b1.id, "1000.00"]]);
    expect(page1.body.total).toBe(3);
    const page2 = await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&sort=outstanding&dir=asc&limit=2&cursor=${page1.body.nextCursor}`);
    expect(page2.body).toMatchObject({ items: [expect.objectContaining({ saleId: b2.id, outstanding: "3500.00", outstandingDoc: "100.00", rate: "35.000000" })], nextCursor: null, total: 3 });
    expect((await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&sort=docDate&cursor=${page1.body.nextCursor}`)).body.error.code).toBe("VALIDATION_ERROR");
    expect((await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&sort=grandTotal&dir=desc`)).body.items.map((row: any) => row.saleId)).toEqual([b2.id, b1.id, b3.id]);
    expect((await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&q=alpha`)).body.items.map((row: any) => row.saleId)).toEqual([b1.id]);
    expect((await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&q=%25`)).body).toMatchObject({ items: [], total: 0 });
    expect((await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&from=2026-11-02&to=2026-11-02`)).body.items.map((row: any) => row.saleId)).toEqual([b2.id]);
    expect((await maker.call("GET", `/receivable/outstanding?customerId=${customerB}&from=2025-01-01&to=2026-11-02`)).body.error.details.fieldErrors).toEqual([{ path: "to", code: "range_too_long" }]);
    // Five receivables of customer B, then the list.
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) ids.push((await create(maker, body([line(b1.id, "1.00")], cash("1.00"), { customerId: customerB, ref: `LIST-${index}` }))).body.id);
    const list = await maker.call("GET", `/receivable?customerId=${customerB}&limit=2`);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.total).toBe(5);
    expect(list.body.items[0]).toEqual({ id: expect.any(String), docNo: expect.any(String), docDate: DATE, customerName: `RC Inv Customer B ${TAG}`, currency: "THB", grandTotal: "1.00", lineCount: 1, status: "DRAFT", reviewAction: null, reviewNote: null, updatedAt: expect.any(String), deletedAt: null });
    const rest = await maker.call("GET", `/receivable?customerId=${customerB}&limit=50&cursor=${list.body.nextCursor}`);
    expect(rest.body.items).toHaveLength(3);
    expect(new Set([...list.body.items, ...rest.body.items].map((row: any) => row.id))).toEqual(new Set(ids));
    expect((await maker.call("GET", `/receivable?customerId=${customerB}&q=LIST-3`)).body.items.map((row: any) => row.id)).toEqual([ids[3]]);
    expect((await maker.call("GET", `/receivable?customerId=${customerB}&status=APPROVED`)).body.total).toBe(0);
    expect((await maker.call("GET", `/receivable?customerId=${customerB}&q=${encodeURIComponent("_")}`)).body.total).toBe(0);
    expect((await maker.call("GET", "/receivable?cursor=bad")).body.error.code).toBe("VALIDATION_ERROR");
    // N+1 budgets: the same statement count for 1 and 5 list rows, for 1 and 3 lines on the detail / save.
    const one = await h.measured(() => maker.call("GET", `/receivable?customerId=${customerB}&limit=1`));
    const five = await h.measured(() => maker.call("GET", `/receivable?customerId=${customerB}&limit=5`));
    expect([one.queries, five.queries]).toEqual([2, 2]);
    expect(five.master).toEqual([]);
    const picker = await h.measured(() => maker.call("GET", `/receivable/outstanding?customerId=${customerB}`));
    expect(picker.queries).toBe(2);
    expect(picker.master).toEqual(["GET /internal/v1/inventory/receivable/reference"]);
    const options = await h.measured(() => maker.call("GET", `/receivable/options?customerId=${customerOff}`));
    expect(options.result.body).toMatchObject({ companyCurrency: "THB", requireApproval: true, numbering: { configured: true } });
    expect(options.result.body.customers.find((row: any) => row.id === customerOff)).toMatchObject({ active: false });
    expect([options.queries, options.master]).toEqual([1, ["GET /internal/v1/inventory/receivable/reference"]]);
    const saveOne = await h.measured(() => create(maker, body([line(b1.id, "1.00")], cash("1.00"), { customerId: customerB })));
    const saveThree = await h.measured(() => create(maker, body([line(b1.id, "1.00"), line(b2.id, "35.00"), line(b3.id, "35.00")], cash("71.00"), { customerId: customerB })));
    expect(saveThree.result.status).toBe(201);
    expect(saveOne.queries).toBe(saveThree.queries);
    expect(saveThree.queries).toBeLessThanOrEqual(10);
    expect(saveThree.master).toEqual(["GET /internal/v1/inventory/receivable/prepare", "POST /internal/v1/inventory/document-numbering/resolve"]);
    const getOne = await h.measured(() => maker.call("GET", `/receivable/${saveOne.result.body.id}`));
    const getThree = await h.measured(() => maker.call("GET", `/receivable/${saveThree.result.body.id}`));
    expect([getOne.queries, getThree.queries]).toEqual([3, 3]);
    expect(getThree.result.body.lines).toHaveLength(3);
    const submitThree = await h.measured(() => maker.call("POST", `/receivable/${saveThree.result.body.id}/submit`, { expectedVersion: 1 }));
    expect(submitThree.result.status).toBe(200);
    expect(submitThree.queries).toBeLessThanOrEqual(12);
    expect(submitThree.master).toEqual(["GET /internal/v1/inventory/receivable/prepare"]);
    const pending = await h.measured(() => approver.call("GET", "/approval/pending?type=receivable"));
    expect(pending.queries).toBe(1);
    await approver.call("POST", `/receivable/${saveThree.result.body.id}/reject`, { expectedVersion: 2, reason: "budget" });
    await invariantsHold();
  });

  it("IT-RC-B15 approval platform: 6 inventory settings incl. receivable; OFF refused while waiting; summary / pending row shape, qty sort, sale-doc search", async () => {
    await setting(true);
    const settings = await maker.call("GET", "/approval-settings");
    expect(settings.body.items.map((item: any) => item.type)).toEqual(["load-to-stock", "merge-split", "stock-transfer-location", "sale", "stock-adjustment", "receivable"]);
    const mine = settings.body.items.find((item: any) => item.type === "receivable");
    expect(mine).toMatchObject({ requireApproval: true, waitingCount: { pending: expect.any(Number), revision: expect.any(Number) } });
    const s1 = await sale({ total: "500.00" });
    const s2 = await sale({ total: "500.00" });
    const big = await create(maker, body([line(s1.id, "100.00"), line(s2.id, "100.00")], cash("200.00"), { ref: `PEND-${TAG}` }));
    await maker.call("POST", `/receivable/${big.body.id}/submit`, { expectedVersion: 1 });
    const small = await create(maker, body([line(s1.id, "5.00")], cash("5.00"), { ref: `PEND-${TAG}` }));
    await maker.call("POST", `/receivable/${small.body.id}/submit`, { expectedVersion: 1 });
    const current = (await maker.call("GET", "/approval-settings")).body.items.find((item: any) => item.type === "receivable");
    const off = await maker.call("PUT", "/approval-settings/receivable", { requireApproval: false, expectedVersion: current.version });
    expect(off.body.error).toMatchObject({ code: "APPROVAL_SETTING_HAS_WAITING" });
    const summary = await approver.call("GET", "/approval/summary");
    expect(summary.body.items.find((item: any) => item.type === "receivable").count).toBeGreaterThanOrEqual(2);
    expect((await maker.call("GET", "/approval/summary")).body.items.find((item: any) => item.type === "receivable")).toBeUndefined();
    const bySale = await approver.call("GET", `/approval/pending?type=receivable&q=${encodeURIComponent(s2.docNo)}`);
    expect(bySale.body.items).toEqual([{
      id: big.body.id, docNo: big.body.docNo, docDate: DATE, partyName: `RC Inv Customer A ${TAG}`, submittedAt: expect.any(String), submittedByName: "Receivable Maker",
      totalPcs: 0, totalWeightCt: "0.000", value: "200.00", currency: "THB", revisionCount: 0, version: expect.any(Number), lineCount: 2, dueDate: null,
    }]);
    const byQty = await approver.call("GET", `/approval/pending?type=receivable&q=PEND-${TAG}&sort=qty&dir=desc&limit=1`);
    expect(byQty.body.items.map((row: any) => row.id)).toEqual([big.body.id]);
    const nextPage = await approver.call("GET", `/approval/pending?type=receivable&q=PEND-${TAG}&sort=qty&dir=desc&limit=1&cursor=${byQty.body.nextCursor}`);
    expect(nextPage.body.items.map((row: any) => row.id)).toEqual([small.body.id]);
    expect((await approver.call("GET", `/approval/pending?type=receivable&sort=value&cursor=${byQty.body.nextCursor}`)).body.error.code).toBe("VALIDATION_ERROR");
    // "All" notifications of a VIEW holder include receivable events.
    const all = await viewer.call("GET", "/notifications?scope=all");
    expect(all.body.items.some((item: any) => item.documentType === "receivable")).toBe(true);
    for (const id of [big.body.id, small.body.id]) await approver.call("POST", `/receivable/${id}/reject`, { expectedVersion: 2, reason: "cleanup" });
    await invariantsHold();
  });

  it("IT-RC-B16 master unavailable during create / update / submit → 503 MASTER_UNAVAILABLE, nothing written", async () => {
    await setting(true);
    const s = await sale({ total: "100.00" });
    const draft = await create(maker, body([line(s.id, "10.00")], cash("10.00")));
    const before = await h.ownerDb.receivable.count();
    const down = () => vi.spyOn(h.masterApi.transport, "json").mockRejectedValueOnce(new MasterUnavailable("down"));
    down();
    const created = await create(maker, body([line(s.id, "10.00")], cash("10.00")));
    expect(created.status).toBe(503);
    expect(created.body.error.code).toBe("MASTER_UNAVAILABLE");
    expect(created.response.headers.get("retry-after")).toBe("5");
    down();
    expect((await maker.call("PUT", `/receivable/${draft.body.id}`, { ...body([line(s.id, "20.00")], cash("20.00")), expectedVersion: 1 })).body.error.code).toBe("MASTER_UNAVAILABLE");
    down();
    expect((await maker.call("POST", `/receivable/${draft.body.id}/submit`, { expectedVersion: 1 })).body.error.code).toBe("MASTER_UNAVAILABLE");
    vi.restoreAllMocks();
    expect(await h.ownerDb.receivable.count()).toBe(before);
    expect(await detail(draft.body.id)).toMatchObject({ version: 1, grandTotal: "10.00", flow: { status: "DRAFT" } });
    expect(await counters(s.id)).toMatchObject({ reserved: "0.00", received: "0.00" });
  });

  // ---------- company-bank-accounts SA rev 1 (ADR-0067): IT-CBA-B08 / B09 / B10 / B11, inventory side ----------

  it("IT-CBA-B09 migration 20261208100000: columns + validated CHECK; the CHECK refuses an id without details or on another method; rollback drops only the two columns", async () => {
    const [check] = await h.ownerDb.$queryRaw<{ ok: boolean }[]>`SELECT convalidated AS "ok" FROM pg_constraint WHERE conname = 'receivable_payment_bank_account_check'`;
    expect(check.ok).toBe(true);
    const [applied] = await h.ownerDb.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "inventory"."_prisma_migrations" WHERE "migration_name" = '20261208100000_receivable_bank_account' AND "finished_at" IS NOT NULL`;
    expect(applied.n).toBe(1);
    await setting(true);
    const s = await sale({ total: "100.00" });
    const saved = await create(maker, body([line(s.id, "10.00")], [{ method: "BANK_TRANSFER", amount: "10.00", bankAccountId: BANK, paidAt: "2026-12-08T09:00:00Z", slipFileId: null }]));
    expect(saved.status).toBe(201);
    await expect(h.ownerDb.$executeRaw`UPDATE "inventory"."receivable_payment" SET "bank_account_details" = NULL WHERE "receivable_id" = ${saved.body.id}::uuid`).rejects.toThrow();
    const cashDoc = await create(maker, body([line(s.id, "1.00")], cash("1.00")));
    await expect(h.ownerDb.$executeRaw`UPDATE "inventory"."receivable_payment" SET "bank_account_id" = ${BANK}::uuid, "bank_account_details" = 'x' WHERE "receivable_id" = ${cashDoc.body.id}::uuid`).rejects.toThrow();
    const columns = (tx: any) => tx.$queryRaw`SELECT column_name AS "name" FROM information_schema.columns WHERE table_schema = 'inventory' AND table_name = 'receivable_payment' ORDER BY 1` as Promise<{ name: string }[]>;
    const before = (await columns(h.ownerDb)).map((row) => row.name);
    expect(before).toEqual(expect.arrayContaining(["bank_account_id", "bank_account_details", "bank_name"]));
    const script = readFileSync(resolve(__dirname, "../../prisma/rollback/20261208100000_receivable_bank_account.down.sql"), "utf8");
    const probe = await h.ownerDb.$transaction(async (tx) => {
      for (const statement of statements(script)) await tx.$executeRawUnsafe(statement);
      throw Object.assign(new Error("rollback probe"), { result: (await columns(tx)).map((row) => row.name) });
    }, { timeout: 20_000, maxWait: 5_000 }).catch((error: any) => error.result ?? error);
    expect(probe).toEqual(before.filter((name) => name !== "bank_account_id" && name !== "bank_account_details"));
    expect((await columns(h.ownerDb)).map((row) => row.name)).toEqual(before);
  });

  it("IT-CBA-B08 / B10 receivable through the real master: options for VIEW; id + snapshot; edit keeps the old snapshot; removed + same id keeps it; other removed id refused; legacy row; bankName refused", async () => {
    await setting(true);
    const [acc2, acc3] = [randomUUID(), randomUUID()];
    bankIds.push(acc2, acc3);
    await prisma.companyBankAccount.createMany({ data: [
      { id: acc2, position: 19, bankName: "Bank of Tokyo", accountDetails: "RC 2", createdBy: TAG, updatedBy: TAG },
      { id: acc3, position: 18, bankName: "Siam Commercial Bank", accountDetails: "RC 3", createdBy: TAG, updatedBy: TAG },
    ] });
    const options = await viewer.call("GET", "/receivable/options");
    expect(options.status).toBe(200);
    const listed = options.body.bankAccounts.filter((row: any) => bankIds.includes(row.id));
    expect(listed).toEqual(expect.arrayContaining([
      { id: BANK, bankName: "Kasikornbank", accountDetails: "RC IT 001-1" },
      { id: acc2, bankName: "Bank of Tokyo", accountDetails: "RC 2" },
    ]));
    expect(options.body.bankAccounts.every((row: any) => !("showOnInvoice" in row) && !("bankCode" in row))).toBe(true);
    expect((await outsider.call("GET", "/receivable/options")).status).toBe(403);

    const s = await sale({ total: "100.00" });
    const transfer = (bankAccountId: string, extra: Record<string, unknown> = {}) => [{ method: "BANK_TRANSFER", amount: "10.00", bankAccountId, paidAt: "2026-12-08T09:00:00Z", slipFileId: null, ...extra }];
    const saved = await create(maker, body([line(s.id, "10.00")], transfer(acc2.toUpperCase())));
    expect(saved.status).toBe(201);
    expect((await detail(saved.body.id)).payments[0]).toMatchObject({ bankAccountId: acc2, bankName: "Bank of Tokyo", bankAccountDetails: "RC 2" });
    // Edit in master: the stored document keeps its snapshot; a re-save while active refreshes it.
    await prisma.companyBankAccount.update({ where: { id: acc2 }, data: { bankName: "Bank of Tokyo (Bangkok)", accountDetails: "RC 2b" } });
    expect((await detail(saved.body.id)).payments[0]).toMatchObject({ bankName: "Bank of Tokyo", bankAccountDetails: "RC 2" });
    const put = (version: number, payments: unknown[]) => maker.call("PUT", `/receivable/${saved.body.id}`, { ...body([line(s.id, "10.00")], payments), expectedVersion: version });
    expect((await put(1, transfer(acc2))).status).toBe(200);
    expect((await detail(saved.body.id)).payments[0]).toMatchObject({ bankName: "Bank of Tokyo (Bangkok)", bankAccountDetails: "RC 2b" });
    // Removed in master: the same stored id keeps the stored snapshot; another removed id / a create with it is refused.
    await prisma.companyBankAccount.updateMany({ where: { id: { in: [acc2, acc3] } }, data: { deletedAt: new Date(), deletedBy: TAG } });
    expect((await put(2, transfer(acc2))).status).toBe(200);
    expect((await detail(saved.body.id)).payments[0]).toMatchObject({ bankAccountId: acc2, bankName: "Bank of Tokyo (Bangkok)", bankAccountDetails: "RC 2b" });
    const refused = await put(3, transfer(acc3));
    expect([refused.status, refused.body.error.code, refused.body.error.details.fieldErrors]).toEqual([422, "RECEIVABLE_REFERENCE_INVALID", [{ path: "payments.0.bankAccountId", code: "invalid_reference" }]]);
    expect((await create(maker, body([line(s.id, "10.00")], transfer(acc2)))).body.error.code).toBe("RECEIVABLE_REFERENCE_INVALID");
    expect((await create(maker, body([line(s.id, "10.00")], transfer(randomUUID())))).body.error.code).toBe("RECEIVABLE_REFERENCE_INVALID");
    // Legacy free-text row: readable with null id / details; it must pick an active account when re-saved.
    await h.ownerDb.$executeRaw`UPDATE "inventory"."receivable_payment" SET "bank_account_id" = NULL, "bank_account_details" = NULL, "bank_name" = 'KBank (old text)' WHERE "receivable_id" = ${saved.body.id}::uuid`;
    expect((await detail(saved.body.id)).payments[0]).toMatchObject({ bankName: "KBank (old text)", bankAccountId: null, bankAccountDetails: null });
    expect((await put(3, transfer(acc2))).body.error.code).toBe("RECEIVABLE_REFERENCE_INVALID");
    const bad = await put(3, transfer(BANK, { bankName: "KBank" }));
    expect([bad.status, bad.body.error.code, bad.body.error.details.fieldErrors]).toEqual([422, "VALIDATION_ERROR", [{ path: "payments.0.bankName", code: "not_allowed" }]]);
    expect((await put(3, transfer(BANK))).status).toBe(200);
    expect((await detail(saved.body.id)).payments[0]).toMatchObject({ bankAccountId: BANK, bankName: "Kasikornbank", bankAccountDetails: "RC IT 001-1" });
    // Submit does not re-validate the account (snapshot used): still one prepare call without bankAccountId.
    const submitted = await h.measured(() => maker.call("POST", `/receivable/${saved.body.id}/submit`, { expectedVersion: 4 }));
    expect(submitted.result.status).toBe(200);
    expect(submitted.master).toEqual(["GET /internal/v1/inventory/receivable/prepare"]);
    await approver.call("POST", `/receivable/${saved.body.id}/reject`, { expectedVersion: 5, reason: "cba" });
    await invariantsHold();
  });

  it("IT-CBA-B08 master unavailable on a BANK_TRANSFER create → 503, nothing written; IT-CBA-B11 budgets: a BANK_TRANSFER save costs the same statements and master calls as a cash save", async () => {
    await setting(true);
    const s = await sale({ total: "100.00" });
    const before = await h.ownerDb.receivable.count();
    vi.spyOn(h.masterApi.transport, "json").mockRejectedValueOnce(new MasterUnavailable("down"));
    const down = await create(maker, body([line(s.id, "10.00")], [{ method: "BANK_TRANSFER", amount: "10.00", bankAccountId: BANK, paidAt: "2026-12-08T09:00:00Z", slipFileId: null }]));
    vi.restoreAllMocks();
    expect([down.status, down.body.error.code]).toEqual([503, "MASTER_UNAVAILABLE"]);
    expect(await h.ownerDb.receivable.count()).toBe(before);

    const viaCash = await h.measured(() => create(maker, body([line(s.id, "1.00")], cash("1.00"))));
    const viaBank = await h.measured(() => create(maker, body([line(s.id, "1.00")], [{ method: "BANK_TRANSFER", amount: "1.00", bankAccountId: BANK, paidAt: "2026-12-08T09:00:00Z", slipFileId: null }])));
    expect([viaCash.result.status, viaBank.result.status]).toEqual([201, 201]);
    expect(viaBank.queries).toBe(viaCash.queries);
    expect(viaBank.master).toEqual(["GET /internal/v1/inventory/receivable/prepare", "POST /internal/v1/inventory/document-numbering/resolve"]);
    const options = await h.measured(() => maker.call("GET", "/receivable/options"));
    expect([options.queries, options.master]).toEqual([1, ["GET /internal/v1/inventory/receivable/reference"]]);
    const getBank = await h.measured(() => maker.call("GET", `/receivable/${viaBank.result.body.id}`));
    expect(getBank.queries).toBe(3);
  });
});

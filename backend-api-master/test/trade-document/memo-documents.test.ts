import { HttpException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
// Static imports are fine: vi.mock calls are hoisted above them (CommonJS tsconfig).
import { documentListSchema } from "../../src/trade-document/document-engine";
import { MemoOutService } from "../../src/trade-document/memo-out.service";
import { MemoOutReturnService } from "../../src/trade-document/memo-out-return.service";
import { createMemoOutReturnSchema, createMemoOutSchema } from "../../src/trade-document/memo-schemas";

/**
 * UT-MO-B01…B09, B11: memo out / memo out return SA rev 1 (ADR-0033, owner 2026-10-28) — the shared engine against a
 * mocked Prisma: Document Setup keys, party references and snapshots, server totals, version/draft guards,
 * list and options. Real SQL (row lock, CHECKs) is covered by the live checks.
 */

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [CUSTOMER, SHIP, INVOICE, VENDOR, VADDR, STONE, NUMBERING, DOC] = [1, 2, 3, 4, 5, 6, 7, 8].map(ID);

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  numbering: null as null | { id: string; prefix: string; separator: string; start_no: number },
  maxRunning: null as number | null,
  customer: null as Row | null,
  vendor: null as Row | null,
  stoneCodes: [] as { id: string; active: boolean }[],
  companyCurrency: "THB" as string | null,
  stored: null as Row | null,
  writeCount: 1,
  rawSql: [] as { text: string; values: unknown[] }[],
  created: [] as { model: string; data: Row }[],
  updates: [] as Row[],
  lines: [] as { model: string; data: Row[] }[],
  charges: [] as Row[],
  findManyArgs: [] as Row[],
  memoOutStatus: "APPROVED",
}));

vi.mock("@gms/storage", () => ({
  uuidV7: (() => { let n = 100; return () => `00000000-0000-7000-8000-${String(++n).padStart(12, "0")}`; })(),
  createStorage: () => ({}),
  buildKey: () => "x",
}));

vi.mock("../../src/database/prisma-client", () => {
  const document = (model: string) => ({
    aggregate: vi.fn(async () => ({ _max: { runningNo: db.maxRunning } })),
    create: vi.fn(async ({ data }: { data: Row }) => { db.created.push({ model, data }); return data; }),
    findUnique: vi.fn(async () => db.stored),
    updateMany: vi.fn(async (args: Row) => { db.updates.push(args); return { count: db.writeCount }; }),
    update: vi.fn(async (args: Row) => { db.updates.push(args); return {}; }),
    // Soft delete / restore (ADR-0045): one guarded UPDATE … RETURNING.
    updateManyAndReturn: vi.fn(async (args: Row) => { db.updates.push(args); return db.writeCount ? [{ docNo: "MO-1", status: "PENDING_APPROVAL" }] : []; }),
    findMany: vi.fn(async (args: Row) => { db.findManyArgs.push(args); return []; }),
    count: vi.fn(async () => 0),
  });
  const children = (model: string) => ({
    createMany: vi.fn(async ({ data }: { data: Row[] }) => {
      if (model.endsWith("Charge")) db.charges.push(...data);
      else db.lines.push({ model, data });
      return { count: data.length };
    }),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  });
  const empty = { findMany: vi.fn(async () => []) };
  const tx = {
    // Prisma.sql objects and tagged-template calls (the approval setting read, ADR-0050: no row → approval ON).
    $queryRaw: vi.fn(async (sql: { strings: string[]; values: unknown[] } | TemplateStringsArray, ...rest: unknown[]) => {
      const strings = Array.isArray(sql) ? [...sql] : (sql as { strings: string[] }).strings;
      const values = Array.isArray(sql) ? rest : (sql as { values: unknown[] }).values;
      db.rawSql.push({ text: strings.join("?"), values });
      return strings.join("?").includes("document_numbering") && db.numbering ? [db.numbering] : [];
    }),
    customer: { findUnique: vi.fn(async () => db.customer), findMany: vi.fn(async () => []) },
    vendor: {
      findUnique: vi.fn(async () => db.vendor),
      findMany: vi.fn(async () => [{ id: VENDOR, code: "V001", name: "Bangkok Gems", active: true, currencyCode: "USD", addresses: [vendorAddress(VADDR)] }]),
    },
    stoneCode: { findMany: vi.fn(async (args?: { where?: { id?: unknown } }) => (args?.where?.id ? db.stoneCodes : [])) },
    stoneName: empty, stoneShape: empty, stoneSize: empty, stoneColor: empty, stoneClarity: empty, stoneCutting: empty, stoneQuality: empty,
    companyProfile: { findUnique: vi.fn(async () => (db.companyCurrency ? { currencyCode: db.companyCurrency } : null)) },
    documentSetup: { findUnique: vi.fn(async () => null) },
    currency: {
      findUnique: vi.fn(async ({ where }: { where: { code: string } }) => ({ THB: { active: true }, USD: { active: true }, EUR: { active: false } } as Record<string, { active: boolean }>)[where.code] ?? null),
      findMany: vi.fn(async () => [{ code: "EUR", name: "Euro", active: false }, { code: "THB", name: "Baht", active: true }]),
    },
    memoStock: { findMany: vi.fn(async () => [{ ...(await import("../../src/generated/prisma/client").then(({ Prisma }) => ({ pendingWeightCt: new Prisma.Decimal(5) }))), id: "00000000-0000-4000-8000-0000000000aa", stockId: "260001", lot: "", location: "Memo", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", cerType: "", cerNo: "", priceUnit: "PER_CT", pendingPcs: 5 }]) },
    memoOutLine: {
      ...children("memoOutLine"),
      findMany: vi.fn(async () => {
        const { Prisma } = await import("../../src/generated/prisma/client");
        return [{
          id: "00000000-0000-4000-8000-0000000000bb", memoStockId: "00000000-0000-4000-8000-0000000000aa", stockId: "260001",
          stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "", location: "Memo", cerType: "", cerNo: "",
          pcs: 2, weightCt: new Prisma.Decimal("2.5"), returnedPcs: 0, returnedWeightCt: new Prisma.Decimal(0), soldPcs: 0, soldWeightCt: new Prisma.Decimal(0),
          priceUnit: "PER_CT", unitPrice: new Prisma.Decimal(1000), amount: new Prisma.Decimal(2500),
          document: { status: db.memoOutStatus, customerId: "00000000-0000-4000-8000-000000000001", currencyCode: "THB" },
        }];
      }),
    },
    memoOut: document("memoOut"),
    memoOutCharge: children("memoOutCharge"),
    memoOutReturn: document("memoOutReturn"),
    memoOutReturnLine: children("memoOutReturnLine"),
    memoOutReturnCharge: children("memoOutReturnCharge"),
    // ADR-0049: a document created for approval records its notification in the same transaction.
    notificationEvent: { create: vi.fn(async () => ({})) },
    notificationRecipient: { createMany: vi.fn(async () => ({ count: 0 })) },
  };
  return { prisma: { ...tx, $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)) } };
});

function customerAddress(id: string, type: "SHIPPING" | "INVOICE") {
  return { id, type, name: "Siam Gems", taxId: null, address: "919/1 Silom Rd", city: "Bang Rak", state: "Bangkok", postcode: "10500", countryCode: "TH", isDefault: true, position: 1 };
}
function vendorAddress(id: string) {
  return { id, name: "Bangkok Gems Co., Ltd.", taxId: "0105550000000", address: "88 Silom Rd", city: "Bang Rak", state: "Bangkok", postcode: "10500", countryCode: "TH", isDefault: true, position: 1 };
}

const shared = (patch: Row = {}) => ({
  docDate: "2026-10-28", dueDate: "2026-11-28", currency: "THB", exchangeRate: null, ref: "", documentNote: "",
  lines: [{
    source: "MANUAL", stoneCodeId: STONE, stoneCode: "RU-1", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "",
    lot: "", location: "", cerType: "", cerNo: "", pcs: 1, weightCt: "1.12", priceUnit: "PER_CT", unitPrice: "65000", discount: { type: "NONE", value: "0" }, itemNote: "", photoIds: [],
  }],
  discount: { type: "NONE", value: "0" }, tax: { enabled: true, rate: "7", includeInPrice: false }, serviceCharges: [{ type: "SHIPPING", amount: "100" }], labor: null,
  ...patch,
});
// memo-out rev 3 (owner 2026-10-31): every Memo Out line comes from From Stock.
const MEMO_STOCK = "00000000-0000-4000-8000-0000000000aa";
const outLine = () => ({ ...shared().lines[0], memoStockId: MEMO_STOCK });
const outInput = (patch: Row = {}) => createMemoOutSchema.parse({ ...shared(), lines: [outLine()], customerId: CUSTOMER, shippingAddressId: SHIP, invoiceAddressId: INVOICE, ...patch });
// memo-out-return rev 4 (owner 2026-10-31): customer + both addresses; each line names an approved Memo Out line.
const MEMO_OUT_LINE = "00000000-0000-4000-8000-0000000000bb";
const returnLine = (patch: Row = {}) => ({ ...shared().lines[0], memoOutLineId: MEMO_OUT_LINE, outstandingPcs: 2, outstandingWeightCt: "2.5", ...patch });
const returnInput = (patch: Row = {}) => createMemoOutReturnSchema.parse({ ...shared(), lines: [returnLine()], customerId: CUSTOMER, shippingAddressId: SHIP, invoiceAddressId: INVOICE, ...patch });

async function failure(promise: Promise<unknown>) {
  try { await promise; } catch (error) {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { error: { code: string; fieldErrors?: { path: string }[] } };
      return { status: error.getStatus(), code: body.error.code, path: body.error.fieldErrors?.[0]?.path };
    }
    throw error;
  }
  throw new Error("expected a failure");
}

const memoOut = new MemoOutService();
const memoOutReturn = new MemoOutReturnService();

beforeEach(() => {
  Object.assign(db, {
    numbering: { id: NUMBERING, prefix: "MO", separator: "-", start_no: 2609001 },
    maxRunning: null,
    customer: { code: "C001", name: "Siam Gems", active: true, addresses: [customerAddress(SHIP, "SHIPPING"), customerAddress(INVOICE, "INVOICE")] },
    vendor: { code: "V001", name: "Bangkok Gems", active: true, addresses: [vendorAddress(VADDR)] },
    stoneCodes: [{ id: STONE, active: true }],
    companyCurrency: "THB",
    stored: null,
    writeCount: 1,
    rawSql: [], created: [], updates: [], lines: [], charges: [], findManyArgs: [],
  });
});

describe("schemas", () => {
  it("UT-MO-B01 memo lines take up to 5 distinct photos (ADR-0048); each document takes only its own party fields", () => {
    expect(createMemoOutSchema.safeParse({ ...outInput(), lines: [{ ...outInput().lines[0], photoIds: [STONE] }] }).success).toBe(true);
    expect(createMemoOutSchema.safeParse({ ...outInput(), lines: [{ ...outInput().lines[0], photoIds: [STONE, STONE] }] }).success).toBe(false);
    expect(createMemoOutSchema.safeParse({ ...outInput(), vendorId: VENDOR }).success).toBe(false);
    expect(createMemoOutReturnSchema.safeParse({ ...returnInput(), vendorId: VENDOR }).success).toBe(false);
    expect(createMemoOutReturnSchema.safeParse({ ...returnInput(), dueDate: "2026-10-01" }).success).toBe(false);
  });

  it("UT-MO-B12 memo out rev 3: a row keyed in by hand (no memoStockId) is rejected, lines.N.memoStockId required", () => {
    const manual = createMemoOutSchema.safeParse({ ...outInput(), lines: [outLine(), { ...shared().lines[0] }] });
    expect(manual.success).toBe(false);
    expect(manual.error?.issues).toEqual([expect.objectContaining({ path: ["lines", 1, "memoStockId"], params: { code: "required" } })]);
  });
});

describe("numbering from Document Setup (SA-MO-04)", () => {
  it("UT-MO-B02 memo out reads key memo-out under a row lock; first number = start no, then max + 1", async () => {
    await expect(memoOut.create("actor", outInput())).resolves.toMatchObject({ docNo: "MO-2609001", version: 1 });
    // ADR-0050: the approval setting is read FOR SHARE first (lock order: setting → numbering / header).
    expect(db.rawSql[0].text).toContain("approval_setting");
    expect(db.rawSql[0].text).toContain("FOR SHARE");
    expect(db.rawSql[0].values[0]).toBe("memo-out");
    expect(db.rawSql[1].values[0]).toBe("memo-out");
    expect(db.rawSql[1].text).toContain("FOR UPDATE");
    expect(db.created[0]).toMatchObject({ model: "memoOut", data: { numberingId: NUMBERING, runningNo: 2609001, status: "DRAFT", autoApproved: false, createdBy: "actor" } });
    expect(db.created[0].data).not.toHaveProperty("submittedAt");
    db.maxRunning = 2609004;
    await expect(memoOut.create("actor", outInput())).resolves.toMatchObject({ docNo: "MO-2609005" });
  });

  it("UT-MO-B03 memo out return reads key memo-out-return; no setup row → MOR1, MOR2 … under its own advisory lock", async () => {
    db.numbering = { id: NUMBERING, prefix: "MOR", separator: "", start_no: 1 };
    await expect(memoOutReturn.create("actor", returnInput())).resolves.toMatchObject({ docNo: "MOR1" });
    // ADR-0055: the own-stock lookup of the source lines (one read) runs before the save; the numbering read follows.
    expect(db.rawSql.find((sql) => sql.values[0] === "memo-out-return")).toBeDefined();
    db.numbering = null;
    db.rawSql = [];
    await expect(memoOutReturn.nextNumber("2026-10-28")).resolves.toEqual({ docNo: "MOR1" });
    await memoOutReturn.create("actor", returnInput());
    expect(db.rawSql.some((sql) => sql.text.includes("pg_advisory_xact_lock") && sql.values.includes("partner.memo_out_return.plain_running_no"))).toBe(true);
  });
});

describe("party references, snapshots and totals (SA-MO-05/06)", () => {
  it("UT-MO-B04 memo out stores the customer + both address snapshots and server totals", async () => {
    await memoOut.create("actor", outInput());
    const data = db.created[0].data;
    expect(data).toMatchObject({ customerId: CUSTOMER, customerCodeSnapshot: "C001", customerNameSnapshot: "Siam Gems", shippingAddressId: SHIP, invoiceAddressId: INVOICE });
    expect(String(data.shippingAddressSnapshot)).toContain("919/1 Silom Rd");
    expect(String(data.subtotal)).toBe("72800");
    expect(String(data.grandTotal)).toBe("77996"); // 72,800 + 7% tax 5,096 + shipping 100
    expect(db.lines[0]).toMatchObject({ model: "memoOutLine" });
    expect(db.charges).toEqual([expect.objectContaining({ chargeType: "SHIPPING" })]);
  });

  it("UT-MO-B05 memo out return (rev 4) stores the customer + both addresses, its Memo Out line, Outstanding and the net price from it", async () => {
    await memoOutReturn.create("actor", returnInput());
    expect(db.created[0]).toMatchObject({ model: "memoOutReturn", data: { customerId: CUSTOMER, customerCodeSnapshot: "C001", shippingAddressId: SHIP, invoiceAddressId: INVOICE, status: "DRAFT" } });
    expect(String(db.created[0].data.shippingAddressSnapshot)).toContain("919/1 Silom Rd");
    expect(db.lines[0]).toMatchObject({ model: "memoOutReturnLine", data: [expect.objectContaining({ memoOutLineId: MEMO_OUT_LINE, source: "STOCK", stoneCodeId: null, pcs: 1, weightCt: "1.12", unitPrice: "1000.00", outstandingPcs: 2, outstandingWeightCt: "2.500" })] });
  });

  it("UT-MOR-B21 memo out return rejects a Memo Out line that is not approved or above its outstanding (SA-MOR-16)", async () => {
    db.memoOutStatus = "PENDING_APPROVAL";
    expect(await failure(memoOutReturn.create("actor", returnInput()))).toMatchObject({ status: 422, code: "MEMO_OUT_RETURN_REFERENCE_INVALID", path: "lines.0.memoOutLineId" });
    db.memoOutStatus = "APPROVED";
    expect(await failure(memoOutReturn.create("actor", returnInput({ customerId: ID(42) })))).toMatchObject({ code: "MEMO_OUT_RETURN_REFERENCE_INVALID" });
    // The client claims 9 outstanding; the server sees 2 left on the Memo Out line.
    expect(await failure(memoOutReturn.create("actor", returnInput({ lines: [returnLine({ pcs: 3, outstandingPcs: 9, outstandingWeightCt: "9" })] })))).toMatchObject({ status: 400, code: "VALIDATION_ERROR", path: "lines.0.pcs" });
    const dup = createMemoOutReturnSchema.safeParse({ ...returnInput(), lines: [returnLine(), returnLine()] });
    expect(dup.success ? [] : dup.error.issues.map((issue) => issue.path.join("."))).toContain("lines.1.memoOutLineId");
    const empty = createMemoOutReturnSchema.safeParse({ ...returnInput(), lines: [returnLine({ pcs: 0, weightCt: "0" })] });
    expect(empty.success ? [] : empty.error.issues.map((issue) => issue.path.join("."))).toEqual(["lines.0.pcs"]);
  });

  it("UT-MO-B11 memo out return lines need an Outstanding quantity and may not return more than it (UI rev 3)", () => {
    const parse = (line: Row) => createMemoOutReturnSchema.safeParse({ ...shared(), lines: [line], customerId: CUSTOMER, shippingAddressId: SHIP, invoiceAddressId: INVOICE });
    expect(parse(returnLine({ pcs: 2, weightCt: "2.5" })).success).toBe(true);
    expect(parse(shared().lines[0]).success).toBe(false);
    expect(parse(returnLine({ memoOutLineId: undefined })).success).toBe(false);
    const tooMany = parse(returnLine({ pcs: 3 }));
    expect(tooMany.success ? [] : tooMany.error.issues.map((issue) => issue.path.join("."))).toEqual(["lines.0.pcs"]);
    const tooHeavy = parse(returnLine({ weightCt: "2.501" }));
    expect(tooHeavy.success ? [] : tooHeavy.error.issues.map((issue) => issue.path.join("."))).toEqual(["lines.0.weightCt"]);
    // Memo out lines have no Outstanding quantity.
    expect(createMemoOutSchema.safeParse({ ...outInput(), lines: [returnLine()] }).success).toBe(false);
  });

  it("UT-MO-B06 rejects an inactive party, a wrong address, an inactive currency and a missing exchange rate", async () => {
    db.customer = { ...db.customer!, active: false };
    expect(await failure(memoOut.create("actor", outInput()))).toMatchObject({ status: 422, code: "MEMO_OUT_REFERENCE_INVALID", path: "customerId" });
    db.customer = { ...db.customer!, active: true };
    expect(await failure(memoOut.create("actor", outInput({ shippingAddressId: INVOICE })))).toMatchObject({ code: "MEMO_OUT_REFERENCE_INVALID", path: "shippingAddressId" });
    expect(await failure(memoOutReturn.create("actor", returnInput({ invoiceAddressId: SHIP })))).toMatchObject({ code: "MEMO_OUT_RETURN_REFERENCE_INVALID", path: "invoiceAddressId" });
    // A currency other than the Memo Out line's is rejected on the line first (SA-MOR-16).
    expect(await failure(memoOutReturn.create("actor", returnInput({ currency: "EUR", exchangeRate: "39" })))).toMatchObject({ code: "MEMO_OUT_RETURN_REFERENCE_INVALID", path: "lines.0.memoOutLineId" });
    expect(await failure(memoOut.create("actor", outInput({ currency: "USD" })))).toMatchObject({ status: 400, code: "VALIDATION_ERROR", path: "exchangeRate" });
  });
});

describe("update and delete (SA-MO-07)", () => {
  it("UT-MO-B07 replaces the document under the version guard; a stored inactive customer may stay; stale → CHANGED", async () => {
    db.stored = { docNo: "MOR-1", status: "DRAFT", autoApproved: false, revisionCount: 0, version: 2, currencyCode: "THB", customerId: CUSTOMER, lines: [{ stoneCodeId: null, id: ID(50) }] };
    db.customer = { ...db.customer!, active: false };
    await expect(memoOutReturn.update("editor", DOC, 2, returnInput())).resolves.toMatchObject({ id: DOC, version: 3, status: "DRAFT", autoApproved: false });
    // The header lock: one guarded version bump over the changeable statuses (ADR-0050 rule 2).
    expect(db.updates[0]).toMatchObject({ where: { id: DOC, version: 2, status: { in: ["DRAFT", "REVISION_REQUESTED", "APPROVED"] }, deletedAt: null }, data: { version: { increment: 1 } } });
    db.writeCount = 0;
    db.stored = { ...db.stored, version: 5 };
    expect(await failure(memoOutReturn.update("editor", DOC, 2, returnInput()))).toMatchObject({ status: 409, code: "MEMO_OUT_RETURN_CHANGED" });
    // Pending is locked (ADR-0050): status first, before the version.
    db.stored = { ...db.stored, status: "PENDING_APPROVAL" };
    expect(await failure(memoOutReturn.update("editor", DOC, 2, returnInput()))).toMatchObject({ status: 409, code: "MEMO_OUT_RETURN_STATUS_INVALID" });
    db.stored = null;
    expect(await failure(memoOut.update("editor", DOC, 2, outInput()))).toMatchObject({ status: 404, code: "MEMO_OUT_NOT_FOUND" });
  });

  it("UT-MO-B08 delete (now soft, ADR-0045 / ADR-0050) needs the current version of a draft memo out; a pending one is locked", async () => {
    db.stored = { docNo: "MO-1", status: "DRAFT", autoApproved: false, revisionCount: 0, version: 1 };
    await expect(memoOut.delete("actor", DOC, 1)).resolves.toEqual({ ok: true, version: 2 });
    expect(db.updates[0]).toMatchObject({ where: { id: DOC, version: 1, status: { in: ["DRAFT", "REVISION_REQUESTED", "APPROVED"] }, deletedAt: null } });
    expect(db.updates[1]).toMatchObject({ where: { id: DOC }, data: { deletedBy: "actor" } });
    db.stored = { docNo: "MO-1", status: "PENDING_APPROVAL", autoApproved: false, revisionCount: 0, version: 1 };
    expect(await failure(memoOut.delete("actor", DOC, 1))).toMatchObject({ status: 409, code: "MEMO_OUT_STATUS_INVALID" });
    db.writeCount = 0;
    db.stored = { status: "DRAFT", version: 4 };
    expect(await failure(memoOut.delete("actor", DOC, 1))).toMatchObject({ status: 409, code: "MEMO_OUT_CHANGED" });
    db.stored = null;
    expect(await failure(memoOutReturn.delete("actor", DOC, 1))).toMatchObject({ status: 404, code: "MEMO_OUT_RETURN_NOT_FOUND" });
  });
});

describe("list and options (SA-MO-09)", () => {
  it("UT-MO-B09 lists newest first searching the party name; both options have the quotation (customer) shape", async () => {
    await memoOut.list(documentListSchema.parse({ q: "gem", partyId: CUSTOMER }));
    expect(db.findManyArgs[0]).toMatchObject({ orderBy: [{ docDate: "desc" }, { createdAt: "desc" }, { id: "desc" }], take: 51, where: { customerId: CUSTOMER } });
    expect(JSON.stringify(db.findManyArgs[0])).toContain("customerNameSnapshot");
    expect(await failure(memoOutReturn.list(documentListSchema.parse({ cursor: "!!" })))).toMatchObject({ status: 400, path: "cursor" });
    await expect(memoOut.options()).resolves.toMatchObject({ customers: [], currencies: ["THB"], companyCurrency: "THB", numbering: { configured: false } });
    await expect(memoOutReturn.options()).resolves.toMatchObject({ customers: [], currencies: ["THB"], companyCurrency: "THB", numbering: { configured: false } });
  });
});

describe("reject / revise notifications (ADR-0049, BE-NT-007)", () => {
  it("UT-MO-NT-01 reject and revise tell the creator with the reason in the review transaction; a refused review records nothing", async () => {
    const { prisma } = await import("../../src/database/prisma-client");
    const events = prisma.notificationEvent.create as unknown as ReturnType<typeof vi.fn>;
    const recipients = prisma.notificationRecipient.createMany as unknown as ReturnType<typeof vi.fn>;
    const transaction = prisma.$transaction as unknown as ReturnType<typeof vi.fn>;
    events.mockClear(); recipients.mockClear(); transaction.mockClear();
    const { Prisma } = await import("../../src/generated/prisma/client");
    db.stored = { docNo: "MO-1", createdBy: "creator", customerNameSnapshot: "Siam Gems", grandTotal: new Prisma.Decimal("2500"), currencyCode: "THB" };

    await memoOut.reject({ id: "boss", name: "Boss" }, DOC, 2, "Wrong price");
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(events).toHaveBeenLastCalledWith({ data: expect.objectContaining({ type: "document.rejected", documentType: "memo-out", documentId: DOC, docNo: "MO-1", actorUserId: "boss", summary: expect.objectContaining({ amount: "2500.00", currency: "THB", reason: "Wrong price" }) }) });
    expect(recipients).toHaveBeenLastCalledWith({ data: [expect.objectContaining({ userId: "creator" })] });

    await memoOut.requestRevision({ id: "boss", name: null }, DOC, 2, "Fix the lines");
    expect(events).toHaveBeenLastCalledWith({ data: expect.objectContaining({ type: "document.revision_requested", summary: expect.objectContaining({ reason: "Fix the lines" }) }) });

    // The creator reviewing their own document is not notified.
    recipients.mockClear();
    await memoOut.reject({ id: "creator", name: null }, DOC, 2, "Mine");
    expect(recipients).not.toHaveBeenCalled();

    events.mockClear();
    db.writeCount = 0;
    db.stored = { status: "REJECTED", version: 3, deletedAt: null, revisionCount: 0 };
    expect(await failure(memoOut.reject({ id: "boss", name: null }, DOC, 2, "Again"))).toMatchObject({ status: 409 });
    expect(events).not.toHaveBeenCalled();
  });
});

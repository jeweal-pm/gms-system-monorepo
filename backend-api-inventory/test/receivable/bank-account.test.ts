import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../src/platform/errors";
import { bankSnapshot, bankTransferOf, resolveBankSnapshot } from "../../src/modules/receivable/repository";
import { receivableInputSchema } from "../../src/modules/receivable/schemas";
import { options } from "../../src/modules/receivable/read";

/**
 * company-bank-accounts SA rev 1 testing.md, inventory side: UT-CBA-B05 (BANK_TRANSFER `bankAccountId` schema) and UT-CBA-B06
 * (snapshot resolver + the in-transaction rule), plus the options passthrough. No database (the transaction client is a stub).
 */
const ACCOUNT = "0193a6c0-0000-7000-8000-0000000000ba";
const OTHER = "0193a6c0-0000-7000-8000-0000000000bb";
const RECEIVABLE = "0193a6c0-0000-7000-8000-0000000000d1";
const SALE = "0193a6c0-0000-7000-8000-00000000000a";
const CUSTOMER = "0193a6c0-0000-7000-8000-0000000000c1";

const body = (payments: unknown[]) => ({ docDate: "2026-12-08", customerId: CUSTOMER, lines: [{ saleId: SALE, receivedAmount: "100.00" }], payments });
const issues = (value: unknown) => {
  const parsed = receivableInputSchema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join(".")}:${(issue as { params?: { code?: string } }).params?.code ?? issue.code}`);
};
const transfer = (fields: Record<string, unknown>) => ({ method: "BANK_TRANSFER", amount: "100.00", paidAt: "2026-12-08T10:00:00+07:00", ...fields });

describe("UT-CBA-B05 receivable BANK_TRANSFER schema", () => {
  it("requires a uuid bankAccountId (lower-cased); bankName is not_allowed for every method", () => {
    expect(receivableInputSchema.parse(body([transfer({ bankAccountId: ACCOUNT.toUpperCase() })])).payments[0]).toEqual({ method: "BANK_TRANSFER", amount: "100.00", bankAccountId: ACCOUNT, paidAt: "2026-12-08T10:00:00+07:00", slipFileId: null });
    expect(issues(body([transfer({})]))).toEqual(["payments.0.bankAccountId:required"]);
    expect(issues(body([transfer({ bankAccountId: "KBank" })]))).toEqual(["payments.0.bankAccountId:invalid"]);
    expect(issues(body([transfer({ bankAccountId: ACCOUNT, bankName: "KBank" })]))).toEqual(["payments.0.bankName:not_allowed"]);
    expect(issues(body([{ method: "CASH", amount: "100.00", bankName: "K" }]))).toEqual(["payments.0.bankName:not_allowed"]);
    expect(issues(body([{ method: "CARD", amount: "100.00", note: "", bankAccountId: ACCOUNT }]))).toEqual(["payments.0.bankAccountId:not_allowed"]);
  });

  it("bankTransferOf finds the (single) BANK_TRANSFER payment and its index", () => {
    const parsed = receivableInputSchema.parse(body([{ method: "CASH", amount: "50.00" }, transfer({ amount: "50.00", bankAccountId: ACCOUNT })]));
    expect(bankTransferOf(parsed.payments)).toEqual({ index: 1, bankAccountId: ACCOUNT });
    expect(bankTransferOf([{ method: "CASH", amount: "1" }])).toBeNull();
  });
});

describe("UT-CBA-B06 receivable snapshot rule", () => {
  const account = (active: boolean, id = ACCOUNT) => ({ id, bankName: "Kasikornbank", accountDetails: "Acc 1", active });
  const stored = { bankAccountId: ACCOUNT, bankName: "Kasikornbank", bankAccountDetails: "Acc 0 (old)" };

  it("resolver: active → fresh; inactive + stored id → stored snapshot; otherwise null", () => {
    expect(resolveBankSnapshot(account(true), stored)).toEqual({ bankAccountId: ACCOUNT, bankName: "Kasikornbank", bankAccountDetails: "Acc 1" });
    expect(resolveBankSnapshot(account(false), stored)).toEqual({ bankAccountId: ACCOUNT, bankName: "Kasikornbank", bankAccountDetails: "Acc 0 (old)" });
    expect(resolveBankSnapshot(account(false), { ...stored, bankAccountId: OTHER })).toBeNull();
    expect(resolveBankSnapshot(account(false), { bankAccountId: null, bankName: "KBank", bankAccountDetails: null })).toBeNull();
    expect(resolveBankSnapshot(account(false), null)).toBeNull();
    expect(resolveBankSnapshot(null, stored)).toBeNull();
  });

  const tx = (row: unknown) => ({ receivable_payment: { findFirst: vi.fn(async () => row) } });
  const payments = [{ method: "BANK_TRANSFER" as const, amount: "100.00", bankAccountId: ACCOUNT, paidAt: "2026-12-08T10:00:00Z", slipFileId: null }];

  it("in the transaction: no query for an active account or without BANK_TRANSFER; one stored read for an inactive one on update", async () => {
    const none = tx(null);
    expect(await bankSnapshot(none as never, [{ method: "CASH", amount: "1" }], null, RECEIVABLE)).toBeNull();
    expect(await bankSnapshot(none as never, payments, account(true), RECEIVABLE)).toMatchObject({ bankAccountDetails: "Acc 1" });
    expect(none.receivable_payment.findFirst).not.toHaveBeenCalled();

    const kept = tx({ bank_account_id: ACCOUNT, bank_name: "Kasikornbank", bank_account_details: "Acc 0 (old)" });
    expect(await bankSnapshot(kept as never, payments, account(false), RECEIVABLE)).toEqual({ bankAccountId: ACCOUNT, bankName: "Kasikornbank", bankAccountDetails: "Acc 0 (old)" });
    expect(kept.receivable_payment.findFirst).toHaveBeenCalledWith({ where: { receivable_id: RECEIVABLE, method: "BANK_TRANSFER" }, select: { bank_account_id: true, bank_name: true, bank_account_details: true } });
  });

  it("refusals: missing account, inactive on create, inactive and not stored, or prepare answered for another id", async () => {
    const refusal = { status: 422, code: "RECEIVABLE_REFERENCE_INVALID" };
    for (const [client, account_, id] of [
      [tx(null), null, RECEIVABLE], [tx(null), account(false), null], [tx({ bank_account_id: OTHER, bank_name: "x", bank_account_details: "y" }), account(false), RECEIVABLE], [tx(null), account(true, OTHER), RECEIVABLE],
    ] as const) {
      const error = await bankSnapshot(client as never, payments, account_, id).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject(refusal);
      expect(JSON.stringify(error)).toContain("payments.0.bankAccountId");
    }
  });
});

describe("GET /receivable/options passthrough (SA-CBA-06, rev 2)", () => {
  it("returns the master bank accounts as { id, bankName, accountDetails }; an older master without the field yields []", async () => {
    const db = { $queryRaw: vi.fn(async () => [{ require_approval: true }]) };
    const bankAccounts = [{ id: ACCOUNT, bankName: "ธนาคารออมสิน", accountDetails: "Acc 1" }];
    const reference = { customers: [], companyCurrency: "THB", numbering: { configured: true } };
    const master = { receivableReference: vi.fn(async () => ({ ...reference, bankAccounts })) };
    expect((await options(db as never, master as never, undefined, "r1")).bankAccounts).toEqual(bankAccounts);
    // Extra fields from a rev 1 master (bankCode) are not passed on.
    master.receivableReference.mockResolvedValueOnce({ ...reference, bankAccounts: [{ ...bankAccounts[0], bankCode: "OTHER" }] } as never);
    expect((await options(db as never, master as never, undefined, "r1")).bankAccounts).toEqual(bankAccounts);
    master.receivableReference.mockResolvedValueOnce(reference as never);
    expect((await options(db as never, master as never, undefined, "r1")).bankAccounts).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { zodFieldErrors } from "../../src/common/errors";
import { planBankAccounts, resolveBankSnapshot, toCompanyBankAccount, toPaymentOption, type BankAccountRow } from "../../src/company-profile/bank-accounts";
import { bankAccountsInputSchema, saveCompanyProfileBodySchema } from "../../src/company-profile/company-profile.schemas";

/** company-bank-accounts testing.md UT-CBA-B01, B03, B04, B06 — rev 2 (owner 2026-12-10: free-typed bank name). Pure. */

const ID1 = "0190a6f1-0000-7000-8000-000000000001";
const ID2 = "0190a6f1-0000-7000-8000-000000000002";
const ID3 = "0190a6f1-0000-7000-8000-000000000003";
const entry = (bankName: string, accountDetails = "", id: string | null = null, showOnInvoice = false) => ({ id, bankName, accountDetails, showOnInvoice });
const errors = (value: unknown) => {
  const parsed = bankAccountsInputSchema.safeParse(value);
  return parsed.success ? [] : zodFieldErrors(parsed.error).map((error) => ({ ...error, path: `bankAccounts.${error.path}`.replace(/\.\(root\)$/, "") }));
};

describe("UT-CBA-B03 mappers (rev 2)", () => {
  it("profile view keeps showOnInvoice; the payment option does not; no bankCode anywhere", () => {
    const row: BankAccountRow = { id: ID1, position: 1, bankName: "HSBC HK", accountDetails: "Acc 9", showOnInvoice: true };
    expect(toCompanyBankAccount(row)).toEqual({ id: ID1, position: 1, bankName: "HSBC HK", accountDetails: "Acc 9", showOnInvoice: true });
    expect(toPaymentOption(row)).toEqual({ id: ID1, bankName: "HSBC HK", accountDetails: "Acc 9" });
  });
});

describe("UT-CBA-B01 bankAccounts input schema (rev 2)", () => {
  it("absent is allowed (list unchanged); [] is allowed", () => {
    const body = { name: "Co", taxId: "", contactName: "C", phone: { country: "TH", e164: "+66812345678" }, email: "a@b.co", website: "", address: "1", address2: "", roadStreet: "",
      countryCode: "TH", state: "BKK", city: "", postcode: "10110", currencyCode: "THB", bankDetails: "", showBankDetailsOnInvoice: false, expectedVersion: 1 };
    expect(saveCompanyProfileBodySchema.parse(body).bankAccounts).toBeUndefined();
    expect(saveCompanyProfileBodySchema.parse({ ...body, bankAccounts: [] }).bankAccounts).toEqual([]);
    // bankDetails / showBankDetailsOnInvoice stay required (SA-CBA-09).
    const { bankDetails: _omit, ...withoutDetails } = body;
    expect(saveCompanyProfileBodySchema.safeParse(withoutDetails).success).toBe(false);
  });

  it("strict entries; id uuid or null; name trimmed; details normalized (CRLF → LF, trailing trim)", () => {
    expect(bankAccountsInputSchema.parse([entry("  Kasikornbank ", "Acc 1\r\nBranch  \r\n", ID1)])).toEqual([entry("Kasikornbank", "Acc 1\nBranch", ID1)]);
    expect(errors([{ ...entry("K"), extra: 1 }])).toEqual([expect.objectContaining({ code: "unrecognized_keys" })]);
    expect(errors([{ ...entry("K"), id: "x" }]).map((error) => error.path)).toEqual(["bankAccounts.0.id"]);
    expect(errors([{ bankName: "K", accountDetails: "", showOnInvoice: false }]).map((error) => error.path)).toEqual(["bankAccounts.0.id"]);
    // The rev 1 field is refused (strict), not silently ignored.
    expect(errors([{ id: null, bankCode: "KBANK", bankName: "K", showOnInvoice: false }])).toEqual([expect.objectContaining({ code: "unrecognized_keys" })]);
  });

  it("bankName: required after trim, ≤ 100 characters, any free text", () => {
    expect(errors([entry("")])).toEqual([{ path: "bankAccounts.0.bankName", code: "required" }]);
    expect(errors([entry("   \t ")])).toEqual([{ path: "bankAccounts.0.bankName", code: "required" }]);
    expect(errors([{ id: null, accountDetails: "", showOnInvoice: false }]).map((error) => error.path)).toEqual(["bankAccounts.0.bankName"]);
    expect(errors([entry("x".repeat(100))])).toEqual([]);
    expect(errors([entry(` ${"x".repeat(100)} `)])).toEqual([]);
    expect(errors([entry("x".repeat(101))])).toEqual([{ path: "bankAccounts.0.bankName", code: "too_long" }]);
    expect(errors([entry("ธนาคารกสิกรไทย"), entry("Bank of Tokyo")])).toEqual([]);
  });

  it("accountDetails optional (absent or blank → \"\"), ≤ 1,000 after normalization", () => {
    expect(bankAccountsInputSchema.parse([{ id: null, bankName: "Other", showOnInvoice: false }])).toEqual([entry("Other", "")]);
    expect(errors([entry("Other", "  \r\n ")])).toEqual([]);
    expect(errors([entry("SCB", `${"x".repeat(1000)}   \r\n`)])).toEqual([]);
    expect(errors([entry("SCB", "x".repeat(1001))])).toEqual([{ path: "bankAccounts.0.accountDetails", code: "too_long" }]);
  });

  it("0–20 entries; duplicate ids; same name (case-insensitive) with identical details (the later entry)", () => {
    expect(errors(Array.from({ length: 20 }, (_, index) => entry("BBL", `Acc ${index}`)))).toEqual([]);
    expect(errors(Array.from({ length: 21 }, (_, index) => entry("BBL", `Acc ${index}`)))).toEqual([{ path: "bankAccounts", code: "too_many" }]);
    expect(errors([entry("BBL", "A", ID1), entry("SCB", "B", ID1.toUpperCase())])).toEqual([{ path: "bankAccounts.1.id", code: "duplicate" }]);
    expect(errors([entry("Bangkok Bank", "A\r\n"), entry(" bangkok BANK ", "A")])).toEqual([{ path: "bankAccounts.1.accountDetails", code: "duplicate" }]);
    expect(errors([entry("Bangkok Bank"), entry("BANGKOK BANK")])).toEqual([{ path: "bankAccounts.1.accountDetails", code: "duplicate" }]);
    // Same bank twice is allowed when the details differ; different names with the same details too.
    expect(errors([entry("BBL", "A"), entry("BBL", "B"), entry("BBL", ""), entry("SCB", "A")])).toEqual([]);
  });
});

describe("UT-CBA-B04 list planner (rev 2)", () => {
  const stored: BankAccountRow[] = [
    { id: ID1, position: 1, bankName: "Bangkok Bank", accountDetails: "A", showOnInvoice: false },
    { id: ID2, position: 2, bankName: "Siam Commercial Bank", accountDetails: "B", showOnInvoice: true },
  ];
  let seq = 0;
  const newId = () => `0190a6f1-0000-7000-9000-${String(++seq).padStart(12, "0")}`;

  it("create / update changed only / soft-delete omitted / reorder", () => {
    const plan = planBankAccounts([entry("Siam Commercial Bank", "B", ID2, true), entry("Krungthai", "C"), entry("Bangkok Bank", "A", ID1)], stored, newId);
    expect(plan.errors).toEqual([]);
    expect(plan.updates).toEqual([{ ...entry("Siam Commercial Bank", "B", ID2, true), position: 1 }, { ...entry("Bangkok Bank", "A", ID1), position: 3 }]);
    expect(plan.creates).toEqual([{ ...entry("Krungthai", "C"), id: expect.stringMatching(/^0190a6f1/), position: 2 }]);
    expect(plan.deleteIds).toEqual([]);
    const unchanged = planBankAccounts([entry("Bangkok Bank", "A", ID1), entry("Siam Commercial Bank", "B", ID2, true)], stored);
    expect(unchanged).toEqual({ errors: [], creates: [], updates: [], deleteIds: [] });
    expect(planBankAccounts([entry("Siam Commercial Bank", "B2", ID2, true)], stored)).toMatchObject({ updates: [{ id: ID2, position: 1, accountDetails: "B2" }], deleteIds: [ID1] });
    expect(planBankAccounts([], stored).deleteIds).toEqual([ID1, ID2]);
  });

  it("a renamed bank (even a case-only change) is an update", () => {
    expect(planBankAccounts([entry("BANGKOK BANK", "A", ID1), entry("Siam Commercial Bank", "B", ID2, true)], stored).updates)
      .toEqual([{ ...entry("BANGKOK BANK", "A", ID1), position: 1 }]);
  });

  it("an id that is not active → invalid_reference", () => {
    expect(planBankAccounts([entry("Bangkok Bank", "A", ID3)], stored).errors).toEqual([{ path: "bankAccounts.0.id", code: "invalid_reference" }]);
  });
});

describe("UT-CBA-B06 payment snapshot resolver (rev 2: bankName = the stored bank_name)", () => {
  const account = (deleted: boolean, bankName = "Kasikornbank") => ({ id: ID1, bankName, accountDetails: "Acc 1", deletedAt: deleted ? new Date() : null });
  const stored = { bankAccountId: ID1, bankName: "KBank (old)", bankAccountDetails: "Acc 0 (old)" };

  it("active → a fresh snapshot (even when the same id is stored)", () => {
    expect(resolveBankSnapshot(account(false), stored)).toEqual({ bankAccountId: ID1, bankName: "Kasikornbank", bankAccountDetails: "Acc 1" });
    expect(resolveBankSnapshot(account(false, "ธนาคารออมสิน"), null)).toEqual({ bankAccountId: ID1, bankName: "ธนาคารออมสิน", bankAccountDetails: "Acc 1" });
  });

  it("deleted + the stored id → the stored snapshot; deleted + another id / missing → null", () => {
    expect(resolveBankSnapshot(account(true), stored)).toEqual({ bankAccountId: ID1, bankName: "KBank (old)", bankAccountDetails: "Acc 0 (old)" });
    expect(resolveBankSnapshot(account(true), { ...stored, bankAccountId: ID2 })).toBeNull();
    expect(resolveBankSnapshot(account(true), { bankAccountId: null, bankName: "KBank", bankAccountDetails: null })).toBeNull();
    expect(resolveBankSnapshot(account(true), null)).toBeNull();
    expect(resolveBankSnapshot(null, stored)).toBeNull();
  });
});

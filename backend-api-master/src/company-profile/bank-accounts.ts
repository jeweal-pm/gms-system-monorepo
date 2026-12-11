import { uuidV7 } from "@gms/storage";
import type { FieldError } from "../common/errors";
import type { Tx } from "../common/persistence";
import type { prisma } from "../database/prisma-client";
import { Prisma } from "../generated/prisma/client";

/**
 * company-bank-accounts SA rev 1 / ADR-0067 (SA-CBA-01…08), rev 2 (owner 2026-12-10: free-typed bank name): the Company
 * Profile bank account list, its pure list planner and the payment snapshot resolver shared by Payable (and mirrored by
 * inventory Receivable). Account details are never logged (ids and counts only).
 */
export const BANK_ACCOUNTS_MAX = 20;
export const ACCOUNT_DETAILS_MAX_CHARS = 1_000;
export const BANK_NAME_MAX_CHARS = 100;
const PROFILE_ID = 1;

/** Stored row fields the planner and the mappers need. */
export type BankAccountRow = { id: string; position: number; bankName: string; accountDetails: string; showOnInvoice: boolean };

/** `companyProfile.save` entry after the Zod schema (name trimmed, details normalized). */
export type BankAccountInput = { id: string | null; bankName: string; accountDetails: string; showOnInvoice: boolean };

/** Contract `CompanyBankAccount` (Company Profile view / edit). */
export type CompanyBankAccount = BankAccountRow;

/** Contract `PaymentBankAccountOption` (Payable / Receivable picker); no `showOnInvoice`, no audit fields. */
export type PaymentBankAccountOption = { id: string; bankName: string; accountDetails: string };

export function toCompanyBankAccount(row: BankAccountRow): CompanyBankAccount {
  return { id: row.id, position: row.position, bankName: row.bankName, accountDetails: row.accountDetails, showOnInvoice: row.showOnInvoice };
}

export function toPaymentOption(row: Pick<BankAccountRow, "id" | "bankName" | "accountDetails">): PaymentBankAccountOption {
  return { id: row.id, bankName: row.bankName, accountDetails: row.accountDetails };
}

const ACTIVE_SELECT = { id: true, position: true, bankName: true, accountDetails: true, showOnInvoice: true } as const;
/** Columns a payment reference reads by id (incl. soft-deleted rows). */
export const PAYMENT_ACCOUNT_SELECT = { id: true, bankName: true, accountDetails: true, deletedAt: true } as const;

/** Active accounts in `(position, id)` order: ONE indexed statement (`company_bank_account_active_idx`), ≤ 20 rows. */
export function activeBankAccounts(client: Tx | typeof prisma): Promise<BankAccountRow[]> {
  return client.companyBankAccount.findMany({
    where: { companyProfileId: PROFILE_ID, deletedAt: null },
    orderBy: [{ position: "asc" }, { id: "asc" }],
    take: BANK_ACCOUNTS_MAX,
    select: ACTIVE_SELECT,
  });
}

export type BankAccountPlan = {
  errors: FieldError[];
  creates: (BankAccountInput & { id: string; position: number })[];
  updates: (BankAccountInput & { id: string; position: number })[];
  deleteIds: string[];
};

/**
 * Pure list diff (SA-CBA-04, UT-CBA-B04) against the active rows read under the profile lock: `id: null` → create (uuidV7),
 * a listed id → update only when position / name / details / flag changed, an omitted active id → soft delete. Refusal:
 * id not active → `bankAccounts.N.id` / `invalid_reference`. (Name / details limits and duplicates are refused earlier by
 * the Zod schema.)
 */
export function planBankAccounts(input: readonly BankAccountInput[], active: readonly BankAccountRow[], newId: () => string = uuidV7): BankAccountPlan {
  const stored = new Map(active.map((row) => [row.id.toLowerCase(), row]));
  const errors: FieldError[] = [];
  const creates: BankAccountPlan["creates"] = [];
  const updates: BankAccountPlan["updates"] = [];
  const kept = new Set<string>();
  input.forEach((entry, index) => {
    const position = index + 1;
    const current = entry.id === null ? undefined : stored.get(entry.id.toLowerCase());
    if (entry.id !== null && !current) {
      errors.push({ path: `bankAccounts.${index}.id`, code: "invalid_reference" });
      return;
    }
    if (!current) {
      creates.push({ ...entry, id: newId(), position });
      return;
    }
    kept.add(current.id.toLowerCase());
    if (current.position !== position || current.bankName !== entry.bankName || current.accountDetails !== entry.accountDetails || current.showOnInvoice !== entry.showOnInvoice) {
      updates.push({ ...entry, id: current.id, position });
    }
  });
  const deleteIds = active.filter((row) => !kept.has(row.id.toLowerCase())).map((row) => row.id);
  return { errors, creates, updates, deleteIds };
}

/**
 * Applies a plan in the save transaction (profile row already locked by the version-guarded update), set-based: one
 * soft-delete statement, ONE `UPDATE … FROM (VALUES …)` for every changed row and one `createMany` — at most three
 * statements whatever the list size (no per-row query). Positions carry no unique index, so rewriting them is safe.
 * The deprecated `bank_code` is cleared on every rewritten row and never written on new ones (rev 2).
 */
export async function applyBankAccountPlan(tx: Tx, plan: BankAccountPlan, actorId: string, now: Date): Promise<void> {
  if (plan.deleteIds.length > 0) {
    await tx.companyBankAccount.updateMany({ where: { id: { in: plan.deleteIds }, deletedAt: null }, data: { deletedAt: now, deletedBy: actorId, updatedAt: now, updatedBy: actorId } });
  }
  if (plan.updates.length > 0) {
    const values = plan.updates.map((row) => Prisma.sql`(${row.id}::uuid, ${row.position}::smallint, ${row.bankName}::varchar, ${row.accountDetails}::varchar, ${row.showOnInvoice}::boolean)`);
    // TIMESTAMP(3) columns hold UTC wall-clock time (as Prisma writes them).
    await tx.$executeRaw(Prisma.sql`
      UPDATE "partner"."company_bank_account" AS a
      SET "position" = v.position, "bank_name" = v.bank_name, "bank_code" = NULL, "account_details" = v.account_details, "show_on_invoice" = v.show_on_invoice,
        "updated_at" = (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC'), "updated_by" = ${actorId}
      FROM (VALUES ${Prisma.join(values)}) AS v(id, position, bank_name, account_details, show_on_invoice)
      WHERE a."id" = v.id AND a."deleted_at" IS NULL`);
  }
  if (plan.creates.length > 0) {
    await tx.companyBankAccount.createMany({
      data: plan.creates.map((row) => ({
        id: row.id, companyProfileId: PROFILE_ID, position: row.position, bankName: row.bankName, accountDetails: row.accountDetails, showOnInvoice: row.showOnInvoice,
        createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId,
      })),
    });
  }
}

/** One account read by id (incl. soft-deleted) for a payment reference. */
export type PaymentAccountRow = { id: string; bankName: string; accountDetails: string; deletedAt: Date | null };
/** The BANK_TRANSFER reference already stored on the document being updated (null on create / legacy rows). */
export type StoredBankReference = { bankAccountId: string | null; bankName: string | null; bankAccountDetails: string | null };
export type PaymentBankSnapshot = { bankAccountId: string; bankName: string; bankAccountDetails: string };

/**
 * SA-CBA-08 (UT-CBA-B06): an active account → a fresh snapshot (`bankName` = the stored `bank_name`); a deleted account
 * equal to the id already stored on this document → the stored snapshot (kept, not refreshed); a missing account, or a
 * deleted one that is not stored → null (caller refuses `payments.N.bankAccountId` / `invalid_reference`).
 */
export function resolveBankSnapshot(account: PaymentAccountRow | null, stored: StoredBankReference | null): PaymentBankSnapshot | null {
  if (!account) return null;
  if (account.deletedAt === null) return { bankAccountId: account.id, bankName: account.bankName.slice(0, BANK_NAME_MAX_CHARS), bankAccountDetails: account.accountDetails };
  if (stored?.bankAccountId && stored.bankAccountId.toLowerCase() === account.id.toLowerCase() && stored.bankName !== null && stored.bankAccountDetails !== null) {
    return { bankAccountId: account.id, bankName: stored.bankName, bankAccountDetails: stored.bankAccountDetails };
  }
  return null;
}

import { add, dec, div, max, sub, toFixed, ZERO, type Dec } from "@/features/quotation/lib/decimal";
import { formatMoneyText, todayIso } from "@/features/quotation/lib/format";
import { slipNameOf } from "./slip";

/**
 * receivable FE-RC-002 (Q-RC-23): the domain-neutral settlement rules shared by Payable (paid to a vendor against
 * Purchases) and Receivable (received from a customer against Sales). Pure functions only; money is a decimal string and
 * every sum goes through the bigint decimal helpers (never floats). Converted (company-currency) amounts come from the
 * server; the client never converts with a rate. Words that name the domain come from a `SettlementLabels` object; this
 * module imports no domain client (`masterTrpc`, `inventory-client`).
 */

export const REMARK_MAX = 250;
export const NOTE_MAX = 200;
export const REF_MAX = 100;
export const SETTLEMENT_NOTE_MAX = 250;
export const SETTLEMENT_MAX_LINES = 50;

// ---------- labels ----------

/** Every domain word of the shared settlement UI (Payable: "Paid" / vendor / Purchase; Receivable: "Received" / customer / Sale). */
export type SettlementLabels = {
  /** DOM id prefix (`payable-row-…`, `payable-BANK_TRANSFER-…`). */
  idPrefix: string;
  /** Form field of the party ("vendorId" / "customerId"). */
  partyField: string;
  /** Form field of a row's amount ("paidAmount" / "receivedAmount"). */
  amountField: string;
  /** Amount column / message word: "Paid" / "Received". */
  amount: string;
  /** Table head of the document column ("Purchase No." / "Sale No."). */
  documentNo: string;
  /** Table caption ("Purchases paid"). */
  tableCaption: string;
  /** Balance sub text while something is still open ("left to pay" / "left to receive"). */
  balanceLeft: string;
  emptyTable: string;
  lockedNotice: string;
  dialogTitle: string;
  searchPlaceholder: string;
  loadError: string;
  emptyText: string;
  filteredEmptyText: string;
  messages: { party: string; noLines: string; amount: string; amountOver: (outstanding: string) => string };
};

// ---------- methods ----------

export type PaymentMethod = "BANK_TRANSFER" | "CASH" | "CARD" | "OTHER";
export const PAYMENT_METHODS: readonly PaymentMethod[] = ["BANK_TRANSFER", "CASH", "CARD", "OTHER"];
export const METHOD_LABELS: Record<PaymentMethod, string> = {
  BANK_TRANSFER: "Bank / Mobile Transfer",
  CASH: "Cash",
  CARD: "Credit / Debit Card",
  OTHER: "Other",
};

export type SlipRef = { fileId: string; name: string; sizeBytes: number; url: string };

/** One payment method block; `typed` = the user typed the amount (it no longer follows the Grand Total). */
export type PaymentRow = {
  method: PaymentMethod;
  amount: string;
  typed: boolean;
  /** company-bank-accounts SA-CBA-07: the chosen Company Profile bank account ("" = none chosen). */
  bankAccountId: string;
  /** The stored bank text (server snapshot, or a legacy free-text bank): shown read-only, never sent. */
  bankName: string;
  /** Date & Time of a bank transfer: yyyy-mm-dd and HH:mm (Asia/Bangkok). */
  paidDate: string;
  paidTime: string;
  slip: SlipRef | null;
  note: string;
};

/**
 * The payment inputs of both contracts (Payable SA rev 2, Receivable SA rev 1): one per method. company-bank-accounts
 * SA revision 1 (breaking): BANK_TRANSFER sends `bankAccountId`; the server writes the `bankName` snapshot.
 */
export type SettlementPaymentInput =
  | { method: "BANK_TRANSFER"; amount: string; bankAccountId: string; paidAt: string; slipFileId: string | null }
  | { method: "CASH"; amount: string }
  | { method: "CARD"; amount: string; note: string }
  | { method: "OTHER"; amount: string; note: string };

/** A saved payment of either contract. */
export type SettlementSavedPayment = {
  position: number;
  method: PaymentMethod;
  amount: string;
  bankName: string | null;
  /** company-bank-accounts: null on legacy free-text rows (optional until every reader sends it). */
  bankAccountId?: string | null;
  bankAccountDetails?: string | null;
  paidAt: string | null;
  note: string;
  slip: { fileId: string; contentType: string; sizeBytes: number; url: string } | null;
};

/** A table row in domain-neutral names (`documentId` = purchase / sale id, `amount` = Paid / Received). */
export type SettlementRow = {
  key: string;
  documentId: string;
  docNo: string;
  docDate: string;
  dueDate: string;
  currency: string;
  rate: string;
  /** Company currency: what is still open before this document (amount cap). */
  outstanding: string;
  /** Document currency, for the "1,200.00 USD @ 34.00" line. */
  outstandingDoc: string;
  amount: string;
  remark: string;
};

/** A row of the Outstanding dialog (both contracts; the id field differs and is read with `rowId`). */
export type SettlementOutstandingRow = {
  docNo: string;
  docDate: string;
  dueDate: string;
  ref: string;
  currency: string;
  rate: string;
  grandTotalDoc: string;
  outstandingDoc: string;
  grandTotal: string;
  outstanding: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
const BANGKOK_OFFSET_MINUTES = 7 * 60;

/** "now" in Asia/Bangkok as yyyy-mm-dd / HH:mm (Date & Time default). */
export function bangkokNow(now: Date = new Date()): { date: string; time: string } {
  const at = new Date(now.getTime() + BANGKOK_OFFSET_MINUTES * 60_000);
  return { date: `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`, time: `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}` };
}

/** Date + time (Asia/Bangkok) → ISO date-time with offset, as the contracts ask. */
export const toPaidAtIso = (date: string, time: string) => `${date}T${time}:00+07:00`;

/** ISO date-time → Asia/Bangkok date / time parts. */
export function fromPaidAtIso(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? { date: "", time: "" } : bangkokNow(at);
}

export function emptyPayment(method: PaymentMethod, now: Date = new Date()): PaymentRow {
  const { date, time } = method === "BANK_TRANSFER" ? bangkokNow(now) : { date: "", time: "" };
  return { method, amount: "0.00", typed: false, bankAccountId: "", bankName: "", paidDate: date, paidTime: time, slip: null, note: "" };
}

export { todayIso };

let keySeq = 0;
/** A client-only row key (`pa-…` / `rc-…`). */
export const newRowKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(keySeq++).toString(36)}`;

export const addedToastText = (count: number, dialogTitle: string) => `Added ${count} document${count === 1 ? "" : "s"} from ${dialogTitle}`;

// ---------- display helpers ----------

/** 2 dp with thousands separators (all settlement messages). */
export const money = (value: string | Dec) => formatMoneyText(typeof value === "string" ? toFixed(dec(value)) : toFixed(value), 2);

/** Rate text: 2 dp at least, trailing zeros beyond 2 dp trimmed ("34.00", "35.25", "35.125"). */
export function rateText(rate: string): string {
  const fixed = toFixed(dec(rate), 6);
  const [whole, fraction = ""] = fixed.split(".");
  const trimmed = fraction.replace(/0+$/, "").padEnd(2, "0");
  return `${Number(whole).toLocaleString("en-US")}.${trimmed}`;
}

/** The secondary line of a foreign document: "1,200.00 USD @ 34.00"; null in the company currency. */
export function originalCurrencyText(amountDoc: string, currency: string, rate: string, companyCurrency: string): string | null {
  if (!currency || !companyCurrency || currency === companyCurrency) return null;
  return `${money(amountDoc)} ${currency} @ ${rateText(rate)}`;
}

/** Days past the due date (0 when not overdue). */
export function overdueDays(dueDate: string, today: string = todayIso()): number {
  if (!dueDate) return 0;
  const due = Date.parse(`${dueDate.slice(0, 10)}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(due) || Number.isNaN(now)) return 0;
  return Math.max(0, Math.round((now - due) / 86_400_000));
}

/** Display only: the original-currency outstanding of a saved line (company ÷ rate, 2 dp). */
export function outstandingDocOf(outstanding: string, rate: string): string {
  const r = dec(rate);
  if (r <= ZERO) return outstanding;
  return toFixed(div(dec(outstanding), r));
}

// ---------- totals ----------

type Amounts = { outstanding: string; amount: string };
export const rowBalanceOf = (row: Amounts): Dec => sub(dec(row.outstanding), dec(row.amount));

export type SettlementTotals = { outstanding: Dec; amount: Dec; balance: Dec };
export function settlementTotals(rows: readonly Amounts[]): SettlementTotals {
  const outstanding = add(...rows.map((row) => dec(row.outstanding)));
  const amount = add(...rows.map((row) => dec(row.amount)));
  return { outstanding, amount, balance: sub(outstanding, amount) };
}

export const amountsTotal = (amounts: readonly string[]): Dec => add(...amounts.map((value) => dec(value)));

/** One method that was never typed follows the Grand Total. */
export const followsGrandTotal = (payments: readonly Pick<PaymentRow, "typed">[]) => payments.length === 1 && !payments[0]!.typed;

/** The amounts as shown and saved: a following method carries the Grand Total. */
export function effectivePayments(payments: readonly PaymentRow[], grandTotal: Dec): PaymentRow[] {
  return followsGrandTotal(payments) ? [{ ...payments[0]!, amount: toFixed(grandTotal) }] : [...payments];
}

export const methodsTotal = (payments: readonly Pick<PaymentRow, "amount">[]): Dec => add(...payments.map((payment) => dec(payment.amount)));

/** Payment Methods open once the Grand Total is more than 0. */
export const methodsLocked = (grandTotal: Dec) => grandTotal <= ZERO;

export const FOLLOW_HELPER = "One method follows the Grand Total by itself. With two or more, type each amount or use Fill.";
export const TYPED_HELPER = "You typed this amount, so it no longer follows the Grand Total. The two must match before you save.";
export const MANY_METHODS_HINT = "Type the amounts or use Fill on a method.";

/** Helper text under the methods. */
export function methodsHelper(payments: readonly PaymentRow[]): string {
  return payments.length === 1 && payments[0]!.typed ? TYPED_HELPER : FOLLOW_HELPER;
}

export type SplitStatus =
  | { kind: "none" }
  | { kind: "short" | "over"; difference: string; methodsTotal: string; grandTotal: string; /** 0–1 share for the bar. */ ratio: number };

/** R-03: Σ methods vs Grand Total (shown when they differ and the Grand Total is above 0). */
export function splitStatus(payments: readonly PaymentRow[], grandTotal: Dec): SplitStatus {
  if (grandTotal <= ZERO) return { kind: "none" };
  const total = methodsTotal(effectivePayments(payments, grandTotal));
  if (total === grandTotal) return { kind: "none" };
  const short = total < grandTotal;
  const difference = short ? sub(grandTotal, total) : sub(total, grandTotal);
  const ratio = short ? Math.max(0, Number((total * BigInt(1000)) / grandTotal) / 1000) : 1;
  return { kind: short ? "short" : "over", difference: toFixed(difference), methodsTotal: toFixed(total), grandTotal: toFixed(grandTotal), ratio };
}

export type SplitText = { lead: string; body: string; action: { label: string; kind: "add" | "use-grand-total" } | null; hint: string };

/** Exact texts of designs 15 (short) and 20 (over) with the domain's amount word; 2+ methods show the "Type the amounts…" hint. */
export function splitText(status: Exclude<SplitStatus, { kind: "none" }>, payments: readonly PaymentRow[], amountWord: string): SplitText {
  const d = money(status.difference);
  const single = payments.length === 1 ? payments[0]! : null;
  if (status.kind === "short") {
    return {
      lead: d,
      body: ` still to split. ${amountWord} in the table is ${d} more than the payment methods.`,
      action: single ? { label: `Add ${d} to ${METHOD_LABELS[single.method]}`, kind: "add" } : null,
      hint: single ? `or lower ${amountWord} in the table` : MANY_METHODS_HINT,
    };
  }
  const z = money(status.grandTotal);
  return {
    lead: d,
    body: ` more than the Grand Total. The payment methods add up to ${money(status.methodsTotal)}, the Grand Total is ${z}.`,
    action: single ? { label: `Use the Grand Total (${z})`, kind: "use-grand-total" } : null,
    hint: single ? `or raise ${amountWord} in the table` : MANY_METHODS_HINT,
  };
}

export const balanceToast = (kind: "short" | "over", difference: string) =>
  `Can't save. Payment methods are ${money(difference)} ${kind === "short" ? "short of" : "over"} the Grand Total.`;

// ---------- method edits ----------

export const unusedMethods = (payments: readonly Pick<PaymentRow, "method">[]): PaymentMethod[] => PAYMENT_METHODS.filter((method) => !payments.some((payment) => payment.method === method));

/** Add method: the following amount is fixed at its current value; the new method starts at 0.00. */
export function addMethod(payments: readonly PaymentRow[], method: PaymentMethod, grandTotal: Dec): PaymentRow[] {
  if (payments.some((payment) => payment.method === method)) return [...payments];
  return [...effectivePayments(payments, grandTotal), emptyPayment(method)];
}

/**
 * company-bank-accounts Q-CBA-09: a new Bank method (no account, no stored text) takes the only company account when
 * exactly one exists; otherwise nothing is chosen (there is no default account, D-02).
 */
export function preselectBankAccount(payments: readonly PaymentRow[], accountIds: readonly string[]): PaymentRow[] {
  if (accountIds.length !== 1) return [...payments];
  return payments.map((payment) => (payment.method === "BANK_TRANSFER" && !payment.bankAccountId && !payment.bankName.trim() ? { ...payment, bankAccountId: accountIds[0]! } : payment));
}

/** Remove: back to one method, it follows the Grand Total again. */
export function removeMethod(payments: readonly PaymentRow[], method: PaymentMethod): PaymentRow[] {
  const rest = payments.filter((payment) => payment.method !== method);
  return rest.length === 1 ? [{ ...rest[0]!, typed: false }] : rest;
}

/** The user typed an amount: it stops following. */
export const typeAmount = (payments: readonly PaymentRow[], method: PaymentMethod, amount: string): PaymentRow[] =>
  payments.map((payment) => (payment.method === method ? { ...payment, amount, typed: true } : payment));

/** Fill: this method + the remaining difference, never below 0. */
export function fillMethod(payments: readonly PaymentRow[], method: PaymentMethod, grandTotal: Dec): PaymentRow[] {
  const current = effectivePayments(payments, grandTotal);
  const rest = sub(grandTotal, methodsTotal(current));
  return current.map((payment) => (payment.method === method ? { ...payment, amount: toFixed(max(ZERO, add(dec(payment.amount), rest))), typed: true } : payment));
}

/** "Add {d} to {method}" (short) and "Use the Grand Total ({Z})" (over) on a single method. */
export function applySplitAction(payments: readonly PaymentRow[], kind: "add" | "use-grand-total", grandTotal: Dec): PaymentRow[] {
  return kind === "add" ? fillMethod(payments, payments[0]!.method, grandTotal) : payments.map((payment, index) => (index === 0 ? { ...payment, amount: toFixed(grandTotal), typed: true } : payment));
}

// ---------- validation (S-01…S-09) ----------

export const PAYMENT_MESSAGES = {
  docDate: "Choose the document date.",
  bank: "Choose a bank account.",
  paidAt: "Enter the date and time.",
  describe: "Describe the payment.",
  noteLong: `Keep it to ${NOTE_MAX} characters or fewer.`,
  remarkLong: `Keep the remark to ${REMARK_MAX} characters or fewer.`,
  duplicateMethod: "Each method can be used once.",
} as const;

/** company-bank-accounts error-handling: the chosen account was removed (server `payments.N.bankAccountId` invalid_reference). */
export const BANK_ACCOUNT_REMOVED = "This bank account is no longer available. Choose a bank account.";

export type FieldIssue = { name: string; message: string };
export type SettlementValidation = { issues: FieldIssue[]; balance: { kind: "short" | "over"; difference: string } | null };
export type SettlementValues = { docDate: string; partyId: string; lines: readonly (Amounts & { remark: string })[]; payments: readonly PaymentRow[] };

const positive = (value: string) => /^\d+(\.\d{1,2})?$/.test(value.trim()) && dec(value) > ZERO;

/**
 * `bankAccountIds`: the accounts the Bank select offers now (company-bank-accounts). When known, a chosen id that is no
 * longer offered (removed account) must be chosen again; null while the options are not loaded (the server checks).
 */
export function validateSettlement(
  values: SettlementValues,
  labels: Pick<SettlementLabels, "partyField" | "amountField" | "messages">,
  bankAccountIds: ReadonlySet<string> | null = null,
): SettlementValidation {
  const issues: FieldIssue[] = [];
  if (!values.docDate) issues.push({ name: "docDate", message: PAYMENT_MESSAGES.docDate });
  if (!values.partyId) issues.push({ name: labels.partyField, message: labels.messages.party });
  if (values.lines.length === 0) issues.push({ name: "lines", message: labels.messages.noLines });
  values.lines.forEach((row, index) => {
    const name = `lines.${index}.${labels.amountField}`;
    if (!positive(row.amount)) issues.push({ name, message: labels.messages.amount });
    else if (dec(row.amount) > dec(row.outstanding)) issues.push({ name, message: labels.messages.amountOver(row.outstanding) });
    if (row.remark.trim().length > REMARK_MAX) issues.push({ name: `lines.${index}.remark`, message: PAYMENT_MESSAGES.remarkLong });
  });
  const grandTotal = amountsTotal(values.lines.map((row) => row.amount));
  const payments = effectivePayments(values.payments, grandTotal);
  const seen = new Set<PaymentMethod>();
  payments.forEach((payment, index) => {
    if (seen.has(payment.method)) issues.push({ name: `payments.${index}.method`, message: PAYMENT_MESSAGES.duplicateMethod });
    seen.add(payment.method);
    // S-09: a method left at 0 is dropped on save, so its fields are not checked.
    if (dec(payment.amount) <= ZERO) return;
    if (payment.method === "BANK_TRANSFER") {
      const accountId = payment.bankAccountId ?? "";
      if (!accountId || (bankAccountIds && !bankAccountIds.has(accountId))) issues.push({ name: `payments.${index}.bankAccountId`, message: PAYMENT_MESSAGES.bank });
      if (!payment.paidDate || !/^\d{2}:\d{2}$/.test(payment.paidTime)) issues.push({ name: `payments.${index}.paidAt`, message: PAYMENT_MESSAGES.paidAt });
    }
    if (payment.method === "OTHER") {
      const note = payment.note.trim();
      if (!note) issues.push({ name: `payments.${index}.note`, message: PAYMENT_MESSAGES.describe });
      else if (note.length > NOTE_MAX) issues.push({ name: `payments.${index}.note`, message: PAYMENT_MESSAGES.noteLong });
    }
    if (payment.method === "CARD" && payment.note.trim().length > NOTE_MAX) issues.push({ name: `payments.${index}.note`, message: PAYMENT_MESSAGES.noteLong });
  });
  const split = splitStatus(values.payments, grandTotal);
  return { issues, balance: split.kind === "none" ? null : { kind: split.kind, difference: split.difference } };
}

/** The failed-Save toast: the balance toast alone, else "Can't save. N thing(s) to fix." (balance counted as one). */
export function invalidToast(result: SettlementValidation): string {
  if (result.issues.length === 0 && result.balance) return balanceToast(result.balance.kind, result.balance.difference);
  const count = result.issues.length + (result.balance ? 1 : 0);
  return `Can't save. ${count} ${count === 1 ? "thing" : "things"} to fix.`;
}

/**
 * The form-error key of the split (balance) problem. INV-20261204-001 P-2: it must not be `payments`, because the
 * resolver nests `payments.N.bankName` under `payments` and an issue on `payments` itself replaced those field errors
 * (the toast counted "Enter the bank." but the field never showed it).
 */
export const BALANCE_ERROR_KEY = "paymentSplit";

/** A validation result → zod issues (resolver schema): field issues on their paths, the balance on `BALANCE_ERROR_KEY`. */
export function addSettlementIssues(result: SettlementValidation, addIssue: (issue: { code: "custom"; path: (string | number)[]; message: string }) => void) {
  for (const issue of result.issues) addIssue({ code: "custom", path: issue.name.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part)), message: issue.message });
  if (result.balance) addIssue({ code: "custom", path: [BALANCE_ERROR_KEY], message: balanceToast(result.balance.kind, result.balance.difference) });
}

// ---------- input / output mapping ----------

/** Form methods → contract payments: methods at 0 dropped, decimal strings at 2 dp, one entry per method. */
export function toPaymentInputs(payments: readonly PaymentRow[], grandTotal: Dec): SettlementPaymentInput[] {
  const result: SettlementPaymentInput[] = [];
  for (const payment of effectivePayments(payments, grandTotal)) {
    const amount = toFixed(dec(payment.amount));
    if (dec(amount) <= ZERO || result.some((entry) => entry.method === payment.method)) continue;
    if (payment.method === "BANK_TRANSFER") result.push({ method: "BANK_TRANSFER", amount, bankAccountId: payment.bankAccountId, paidAt: toPaidAtIso(payment.paidDate, payment.paidTime), slipFileId: payment.slip?.fileId ?? null });
    else if (payment.method === "CASH") result.push({ method: "CASH", amount });
    else result.push({ method: payment.method, amount, note: payment.note.trim() });
  }
  return result;
}

/** Saved payments → form methods (as saved; all typed when there are several). */
export function fromSavedPayments(payments: readonly SettlementSavedPayment[]): PaymentRow[] {
  return [...payments]
    .sort((a, b) => a.position - b.position)
    .map((payment) => {
      const at = fromPaidAtIso(payment.paidAt);
      return {
        method: payment.method,
        amount: toFixed(dec(payment.amount)),
        typed: payments.length > 1,
        // A legacy free-text row has no account: the select starts empty and shows "Previously entered".
        bankAccountId: payment.bankAccountId ?? "",
        bankName: payment.bankName ?? "",
        paidDate: at.date,
        paidTime: at.time,
        slip: payment.slip ? { fileId: payment.slip.fileId, name: slipNameOf(payment.slip.fileId, payment.slip.contentType), sizeBytes: payment.slip.sizeBytes, url: payment.slip.url } : null,
        note: payment.note,
      };
    });
}

/** "441 KB" / "1.2 MB". */
export function fileSizeText(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** View: "{Bank} · yyyy-mm-dd HH:mm". */
export const bankLine = (payment: Pick<PaymentRow, "bankName" | "paidDate" | "paidTime">) => [payment.bankName.trim(), [payment.paidDate, payment.paidTime].filter(Boolean).join(" ")].filter(Boolean).join(" · ");

/** Success toast of a Save that settled the document (approval off): "{docNo} saved · {GT} {CUR} {verb} {party}." */
export const settledToast = (docNo: string, grandTotal: string, currency: string, verbPhrase: string, party: string) => `${docNo} saved · ${money(grandTotal)} ${currency} ${verbPhrase} ${party}.`;

/** The confirm when a party change would clear the table. */
export const partyChangeConfirm = (party: string, documents: string) => ({
  title: `Change ${party}?`,
  body: `The ${documents} in the table will be removed.`,
  cancelLabel: `Keep ${party}`,
  confirmLabel: `Change ${party}`,
  confirmVariant: "primary" as const,
});

// ---------- dialog filters (P-01) ----------

export const SEARCH_MAX = 100;
export const RANGE_MAX_DAYS = 366;
export const RANGE_ERROR = `Choose a Doc Date range of up to ${RANGE_MAX_DAYS} days, Start before Due.`;
export const OUTSTANDING_PAGE_SIZE = 50;

export type OutstandingSort = "docDate" | "dueDate" | "docNo" | "grandTotal" | "outstanding";
export type OutstandingFilters = { q: string; from: string; to: string; sort: OutstandingSort; dir: "asc" | "desc" };
export const DEFAULT_FILTERS: OutstandingFilters = { q: "", from: "", to: "", sort: "docDate", dir: "desc" };

/** Start → Due: both optional; when both are set, Start ≤ Due and at most 366 days apart. */
export function rangeError(from: string, to: string): string | null {
  if (!from || !to) return null;
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  return Number.isNaN(days) || days < 0 || days > RANGE_MAX_DAYS ? RANGE_ERROR : null;
}

/** The shared outstanding query fields (party / own-document keys are added by the domain); null while the range is invalid. */
export function outstandingQuery(filters: OutstandingFilters): { q?: string; from?: string; to?: string; sort: OutstandingSort; dir: "asc" | "desc"; limit: number } | null {
  if (rangeError(filters.from, filters.to)) return null;
  const q = filters.q.trim().slice(0, SEARCH_MAX);
  return {
    ...(q ? { q } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    sort: filters.sort,
    dir: filters.dir,
    limit: OUTSTANDING_PAGE_SIZE,
  };
}

/** Same column flips; a new column starts descending for dates and amounts, ascending for the number. */
export function nextSort(filters: OutstandingFilters, sort: OutstandingSort): OutstandingFilters {
  if (filters.sort === sort) return { ...filters, sort, dir: filters.dir === "asc" ? "desc" : "asc" };
  return { ...filters, sort, dir: sort === "docNo" ? "asc" : "desc" };
}

/** Loaded rows minus those on the form, each document once. */
export function visibleRows<R>(pages: readonly { items: readonly R[] }[] | undefined, excluded: ReadonlySet<string>, rowId: (row: R) => string): R[] {
  const seen = new Set<string>();
  const rows: R[] = [];
  for (const page of pages ?? []) {
    for (const row of page.items) {
      const id = rowId(row);
      if (excluded.has(id) || seen.has(id)) continue;
      seen.add(id);
      rows.push(row);
    }
  }
  return rows;
}

import { Prisma } from "../generated/prisma/client";

/**
 * payable SA rev 2 (SA-PA-05/06/07, ADR-0061 D3/D4): rate, conversion, the exact-settle rule, the balance rule and the
 * purchase counter plan. Decimal arithmetic only (`Prisma.Decimal` = decimal.js), never floats.
 */
export type Dec = Prisma.Decimal;
export const Dec = Prisma.Decimal;
const ZERO = new Dec(0);

/** Half-up to 2 decimals (positive amounts; PostgreSQL `round(numeric, 2)` rounds the same way). */
export function round2(value: Dec): Dec {
  return value.toDecimalPlaces(2, Dec.ROUND_HALF_UP);
}

/**
 * Line rate (SA-PA-05): 1 when the purchase currency is the payable (company) currency, else the purchase's own
 * `exchange_rate` (company units per 1 purchase unit). null = a foreign purchase without a rate (`rate_missing`).
 */
export function lineRate(purchaseCurrency: string, payableCurrency: string, exchangeRate: Dec | null): Dec | null {
  if (purchaseCurrency === payableCurrency) return new Dec(1);
  if (exchangeRate === null || exchangeRate.lte(0)) return null;
  return exchangeRate;
}

/** Company value of a purchase-currency amount: `round_half_up(doc × rate, 2)`. */
export function toCompany(doc: Dec, rate: Dec): Dec {
  return round2(doc.times(rate));
}

export type SettleResult =
  | { ok: true; paidAmountDoc: Dec }
  | { ok: false; code: "exceeds_outstanding"; outstanding: Dec }
  | { ok: false; code: "too_small" };

/**
 * The per-line settle rule (SA-PA-06), under the purchase lock:
 * - `availCompany = round_half_up(availDoc × rate, 2)`; paid > availCompany → `exceeds_outstanding {outstanding}`;
 * - paid = availCompany → `paidAmountDoc = availDoc` (exact settlement, no residual cents);
 * - else `paidAmountDoc = round_half_up(paid ÷ rate, 2)`, which must be > 0 (`too_small`) and ≤ availDoc.
 */
export function settleLine(paidAmount: Dec, rate: Dec, availDoc: Dec): SettleResult {
  const avail = availDoc.lt(0) ? ZERO : availDoc;
  const availCompany = toCompany(avail, rate);
  if (paidAmount.gt(availCompany)) return { ok: false, code: "exceeds_outstanding", outstanding: availCompany };
  if (paidAmount.eq(availCompany)) {
    if (avail.lte(0)) return { ok: false, code: "exceeds_outstanding", outstanding: availCompany };
    return { ok: true, paidAmountDoc: avail };
  }
  const doc = rate.eq(1) ? round2(paidAmount) : round2(paidAmount.div(rate));
  if (doc.lte(0)) return { ok: false, code: "too_small" };
  if (doc.gt(avail)) return { ok: false, code: "exceeds_outstanding", outstanding: availCompany };
  return { ok: true, paidAmountDoc: doc };
}

/** Balance rule (SA-PA-07): Σ payments vs Σ lines at 2 dp; null when equal, else `short` / `over` with the absolute difference. */
export function balanceOf(lineAmounts: readonly string[], paymentAmounts: readonly string[]): { code: "short" | "over"; difference: string } | null {
  const lines = lineAmounts.reduce((sum, value) => sum.plus(value), ZERO);
  const payments = paymentAmounts.reduce((sum, value) => sum.plus(value), ZERO);
  const diff = round2(payments).minus(round2(lines));
  if (diff.eq(0)) return null;
  return { code: diff.lt(0) ? "short" : "over", difference: diff.abs().toFixed(2) };
}

// ---------------------------------------------------------------------------------------------------------------
// Counter plan (SA-PA-03, architecture "State and counters"): which purchase counter a payable state holds.

export type Holding = "reserved" | "paid" | null;

/** DRAFT, REJECTED and deleted hold nothing; PENDING_APPROVAL / REVISION_REQUESTED reserve; APPROVED (reviewed or auto) has paid. */
export function holdingOf(status: string, deleted = false): Holding {
  if (deleted) return null;
  if (status === "PENDING_APPROVAL" || status === "REVISION_REQUESTED") return "reserved";
  if (status === "APPROVED") return "paid";
  return null;
}

export type LineAmount = { purchaseId: string; paidAmountDoc: Dec };
export type CounterDeltas = { reserved: Map<string, Dec>; paid: Map<string, Dec> };

/**
 * Per-purchase deltas of a transition from (`before`, old lines) to (`after`, new lines): the old holding is removed and
 * the new one added, so every transition (create, update of DRAFT / REVISION / auto-approved, submit, approve, reject,
 * revise, delete) is one rule. Zero deltas are dropped.
 */
export function counterDeltas(before: Holding, oldLines: readonly LineAmount[], after: Holding, newLines: readonly LineAmount[]): CounterDeltas {
  const deltas: CounterDeltas = { reserved: new Map(), paid: new Map() };
  const add = (holding: Holding, lines: readonly LineAmount[], sign: 1 | -1) => {
    if (holding === null) return;
    const target = deltas[holding];
    for (const line of lines) target.set(line.purchaseId, (target.get(line.purchaseId) ?? ZERO).plus(line.paidAmountDoc.times(sign)));
  };
  add(before, oldLines, -1);
  add(after, newLines, 1);
  for (const map of [deltas.reserved, deltas.paid]) {
    for (const [id, value] of map) if (value.eq(0)) map.delete(id);
  }
  return deltas;
}

/** Σ of a holding's own line amounts per purchase (the amount an edit adds back to the outstanding). */
export function ownHolding(holding: Holding, lines: readonly LineAmount[]): Map<string, Dec> {
  const own = new Map<string, Dec>();
  if (holding === null) return own;
  for (const line of lines) own.set(line.purchaseId, (own.get(line.purchaseId) ?? ZERO).plus(line.paidAmountDoc));
  return own;
}

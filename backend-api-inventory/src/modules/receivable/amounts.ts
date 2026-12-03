import { Prisma } from "../../platform/db";

/**
 * receivable SA rev 1 (SA-RC-03/05/06/07, ADR-0062 D3/D4): rate, conversion, the exact-settle rule, the balance rule and the
 * Sale counter plan. Same logic as `backend-api-master/src/payable/payable.amounts.ts` (copied — no cross-service import;
 * UT-RC-B03 keeps the two in parity with the same vectors). Decimal arithmetic only (`Prisma.Decimal`), never floats.
 */
export type Dec = Prisma.Decimal;
export const Dec = Prisma.Decimal;
const ZERO = new Dec(0);

/** Half-up to 2 decimals (positive amounts; PostgreSQL `round(numeric, 2)` rounds the same way). */
export function round2(value: Dec): Dec {
  return value.toDecimalPlaces(2, Dec.ROUND_HALF_UP);
}

/**
 * Line rate (SA-RC-05): 1 when the sale currency is the receivable (company) currency, else the Sale's own Selling Rate
 * `exchange_rate` (company units per 1 sale unit). null = a foreign Sale without a rate (`rate_missing`).
 */
export function lineRate(saleCurrency: string, receivableCurrency: string, exchangeRate: Dec | null): Dec | null {
  if (saleCurrency === receivableCurrency) return new Dec(1);
  if (exchangeRate === null || exchangeRate.lte(0)) return null;
  return exchangeRate;
}

/** Company value of a sale-currency amount: `round_half_up(doc × rate, 2)`. */
export function toCompany(doc: Dec, rate: Dec): Dec {
  return round2(doc.times(rate));
}

export type SettleResult =
  | { ok: true; receivedAmountDoc: Dec }
  | { ok: false; code: "exceeds_outstanding"; outstanding: Dec }
  | { ok: false; code: "too_small" };

/**
 * The per-line settle rule (SA-RC-06), under the Sale lock:
 * - `availCompany = round_half_up(availDoc × rate, 2)`; received > availCompany → `exceeds_outstanding {outstanding}`;
 * - received = availCompany → `receivedAmountDoc = availDoc` (exact settlement, no residual cents);
 * - else `receivedAmountDoc = round_half_up(received ÷ rate, 2)`, which must be > 0 (`too_small`) and ≤ availDoc.
 */
export function settleLine(receivedAmount: Dec, rate: Dec, availDoc: Dec): SettleResult {
  const avail = availDoc.lt(0) ? ZERO : availDoc;
  const availCompany = toCompany(avail, rate);
  if (receivedAmount.gt(availCompany)) return { ok: false, code: "exceeds_outstanding", outstanding: availCompany };
  if (receivedAmount.eq(availCompany)) {
    if (avail.lte(0)) return { ok: false, code: "exceeds_outstanding", outstanding: availCompany };
    return { ok: true, receivedAmountDoc: avail };
  }
  const doc = rate.eq(1) ? round2(receivedAmount) : round2(receivedAmount.div(rate));
  if (doc.lte(0)) return { ok: false, code: "too_small" };
  if (doc.gt(avail)) return { ok: false, code: "exceeds_outstanding", outstanding: availCompany };
  return { ok: true, receivedAmountDoc: doc };
}

/** Balance rule (SA-RC-07): Σ payments vs Σ lines at 2 dp; null when equal, else `short` / `over` with the absolute difference. */
export function balanceOf(lineAmounts: readonly string[], paymentAmounts: readonly string[]): { code: "short" | "over"; difference: string } | null {
  const lines = lineAmounts.reduce((sum, value) => sum.plus(value), ZERO);
  const payments = paymentAmounts.reduce((sum, value) => sum.plus(value), ZERO);
  const diff = round2(payments).minus(round2(lines));
  if (diff.eq(0)) return null;
  return { code: diff.lt(0) ? "short" : "over", difference: diff.abs().toFixed(2) };
}

// ---------------------------------------------------------------------------------------------------------------
// Counter plan (SA-RC-03, architecture "State and counters"): which Sale counter a receivable state holds.

export type Holding = "reserved" | "received" | null;

/** DRAFT, REJECTED and deleted hold nothing; PENDING_APPROVAL / REVISION_REQUESTED reserve; APPROVED (reviewed or auto) has received. */
export function holdingOf(status: string, deleted = false): Holding {
  if (deleted) return null;
  if (status === "PENDING_APPROVAL" || status === "REVISION_REQUESTED") return "reserved";
  if (status === "APPROVED") return "received";
  return null;
}

export type LineAmount = { saleId: string; receivedAmountDoc: Dec };
export type CounterDeltas = { reserved: Map<string, Dec>; received: Map<string, Dec> };

/**
 * Per-Sale deltas of a transition from (`before`, old lines) to (`after`, new lines): the old holding is removed and the new
 * one added, so every transition (create, update of DRAFT / REVISION / auto-approved, submit, approve, reject, revise,
 * delete) is one rule. Zero deltas are dropped.
 */
export function counterDeltas(before: Holding, oldLines: readonly LineAmount[], after: Holding, newLines: readonly LineAmount[]): CounterDeltas {
  const deltas: CounterDeltas = { reserved: new Map(), received: new Map() };
  const add = (holding: Holding, lines: readonly LineAmount[], sign: 1 | -1) => {
    if (holding === null) return;
    const target = deltas[holding];
    for (const line of lines) target.set(line.saleId, (target.get(line.saleId) ?? ZERO).plus(line.receivedAmountDoc.times(sign)));
  };
  add(before, oldLines, -1);
  add(after, newLines, 1);
  for (const map of [deltas.reserved, deltas.received]) {
    for (const [id, value] of map) if (value.eq(0)) map.delete(id);
  }
  return deltas;
}

/** Σ of a holding's own line amounts per Sale (the amount an edit adds back to the outstanding). */
export function ownHolding(holding: Holding, lines: readonly LineAmount[]): Map<string, Dec> {
  const own = new Map<string, Dec>();
  if (holding === null) return own;
  for (const line of lines) own.set(line.saleId, (own.get(line.saleId) ?? ZERO).plus(line.receivedAmountDoc));
  return own;
}

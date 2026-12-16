import type { CurrencyOptionItem } from "@/features/quotation/lib/currency";
import type { ConfirmRequest } from "@/features/quotation/components/use-confirm";
import { dec, div, mul, toFixed, type Dec } from "@/features/quotation/lib/decimal";

/**
 * INV-20261214-002 (owner 2026-12-15: recalculate automatically, no question): money on a customer document follows its
 * currency. Rates are "1 {code} = rate {company currency}" (Setup › Currency Selling Rate); the company currency is 1.
 */
export type RateBook = { baseCode: string | null; items: readonly CurrencyOptionItem[] };
export type DocumentCurrency = { currency: string; exchangeRate: string };

const positive = (value: string | null | undefined): Dec | null => {
  if (!value) return null;
  const rate = dec(value);
  return rate > dec(0) ? rate : null;
};

/**
 * Company-currency value of 1 unit of `code`; the document's own currency uses the document's own rate (the one it will be
 * saved with). `null` when it is not known (no rate yet, or the currency list has not arrived).
 */
export function rateOf(code: string | null | undefined, book: RateBook | undefined, document?: DocumentCurrency): Dec | null {
  if (!code) return null;
  if (book?.baseCode && code === book.baseCode) return dec(1);
  if (document && code === document.currency) {
    const own = positive(document.exchangeRate);
    if (own) return own;
  }
  return positive(book?.items.find((item) => item.code === code)?.sellingRate);
}

/** `value` in the `from` currency → the `to` currency (2 dp, half up). Empty or unconvertible values stay as they are. */
export function convertMoney(value: string, from: Dec | null, to: Dec | null): string {
  if (value.trim() === "" || from === null || to === null || from === to) return value;
  return toFixed(div(mul(dec(value), from), to), 2);
}

/**
 * A picked lot's price (own stock: Sale Price in the company currency; Memo Stock: the memo's price in its currency) as the
 * document's starting unit price. "" when the lot has no price or a rate is not known yet. Always editable.
 */
export function lotPriceIn(item: { salePrice?: string | null; saleCurrency?: string | null }, document: DocumentCurrency, book: RateBook | undefined): string {
  if (!item.salePrice || !item.saleCurrency || dec(item.salePrice) <= dec(0)) return "";
  if (item.saleCurrency === document.currency) return toFixed(dec(item.salePrice), 2);
  const from = rateOf(item.saleCurrency, book, document);
  const to = rateOf(document.currency, book, document);
  return from && to ? convertMoney(item.salePrice, from, to) : "";
}

type MoneyLine = { unitPrice: string; discountType: string; discountValue: string };
export type DocumentMoney<L extends MoneyLine = MoneyLine> = {
  lines: L[];
  discount?: { enabled: boolean; type: string; value: string };
  serviceCharges?: { chargeId: string; amount: string }[];
  labor?: { enabled: boolean; work: string; basis: string; qty: string; rate: string };
};

/**
 * Every amount typed or picked in the document currency, moved to another currency: unit prices, amount discounts (line and
 * document; percentages stay), service charges and the labor rate. Returns only the parts that change, or `null` when the
 * rates are not known (the numbers then stay as they are).
 */
export function convertDocumentMoney<L extends MoneyLine>(values: DocumentMoney<L>, from: Dec | null, to: Dec | null): Partial<DocumentMoney<L>> | null {
  if (from === null || to === null || from === to) return null;
  const money = (value: string) => convertMoney(value, from, to);
  const patch: Partial<DocumentMoney<L>> = {};
  const lines = values.lines.map((line) => {
    const unitPrice = money(line.unitPrice);
    const discountValue = line.discountType === "AMOUNT" ? money(line.discountValue) : line.discountValue;
    return unitPrice === line.unitPrice && discountValue === line.discountValue ? line : { ...line, unitPrice, discountValue };
  });
  if (lines.some((line, index) => line !== values.lines[index])) patch.lines = lines;
  if (values.discount?.type === "AMOUNT" && money(values.discount.value) !== values.discount.value) patch.discount = { ...values.discount, value: money(values.discount.value) };
  const charges = values.serviceCharges?.map((charge) => (money(charge.amount) === charge.amount ? charge : { ...charge, amount: money(charge.amount) }));
  if (charges && values.serviceCharges && charges.some((charge, index) => charge !== values.serviceCharges![index])) patch.serviceCharges = charges;
  if (values.labor && money(values.labor.rate) !== values.labor.rate) patch.labor = { ...values.labor, rate: money(values.labor.rate) };
  return Object.keys(patch).length > 0 ? patch : null;
}

/** INV-20261214-002 (owner 2026-12-15): asked when the currency changes on a document that already has money in it. */
export function recalculateConfirm(from: string, to: string): ConfirmRequest {
  return {
    title: "Recalculate prices?",
    body: `Prices on this document are in ${from}. Recalculate them in ${to} at the new exchange rate? Cancel keeps ${from}.`,
    cancelLabel: "Cancel",
    confirmLabel: "Recalculate",
    confirmVariant: "primary",
  };
}

/**
 * Resolves once the confirm dialog has closed and painted: header values put back while the modal is still open could leave
 * the header grid laid out at zero width in Chrome (owner screenshot 2026-12-15, Sale "Keep currency").
 */
export function afterDialogClose(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") return void setTimeout(resolve, 0);
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

/** Rows a currency change takes off a document (rows picked from a source in the old currency). */
export type CurrencyBoundRows<L> = {
  count: (lines: readonly L[]) => number;
  /** The lines without those rows, or `null` when there are none. */
  clear: (lines: readonly L[]) => L[] | null;
  /** "This removes the 2 rows taken from …" for the question. */
  removal: (count: number) => string;
};

/**
 * What a currency change does to a document: rows bound to the old currency go, and the money left on it moves from the
 * `previous` to the `next` currency. `patch` is `null` when nothing changes (then no question is asked).
 */
export function currencyChangePatch<L extends MoneyLine>(
  values: DocumentMoney<L>,
  previous: DocumentCurrency,
  next: DocumentCurrency,
  book: RateBook | undefined,
  bound?: CurrencyBoundRows<L>,
): { removed: number; recalculated: boolean; patch: Partial<DocumentMoney<L>> | null } {
  const removed = bound?.count(values.lines) ?? 0;
  const lines = (removed > 0 ? bound?.clear(values.lines) : null) ?? values.lines;
  const from = previous.currency ? rateOf(previous.currency, book, previous) : null;
  const to = rateOf(next.currency, book, next);
  const money = previous.currency && previous.currency !== next.currency ? convertDocumentMoney({ ...values, lines }, from, to) : null;
  const patch: Partial<DocumentMoney<L>> = { ...(removed > 0 ? { lines } : {}), ...(money ?? {}) };
  return { removed, recalculated: money !== null, patch: Object.keys(patch).length > 0 ? patch : null };
}

/** The question for a currency change that removes rows and/or recalculates prices (vendor documents, owner 2026-12-16). */
export function currencyChangeConfirm(removal: string, recalculate: { from: string; to: string } | null): ConfirmRequest {
  if (!recalculate) return { title: "Change the currency?", body: removal, cancelLabel: "Cancel", confirmLabel: "Change currency" };
  const request = recalculateConfirm(recalculate.from, recalculate.to);
  if (!removal) return request;
  const prices = `Prices are in ${recalculate.from}. Recalculate them in ${recalculate.to} at the new exchange rate? Cancel keeps ${recalculate.from}.`;
  return { ...request, body: `${removal} ${prices}` };
}

import { z } from "zod";
import { cardHeaderSchema, cardRowSchema, optionsSchema, totalsSchema, txnSchema } from "@/features/stock-card/types";

/**
 * stock-value FE-SV-005 (SA revision 1 api-contract, ADR-0057): response schemas of `/api/inventory/v1/stock-value`.
 * Cards, header and transaction rows are the Stock Card shapes plus the value fields. Money is a decimal string the UI only
 * formats; unknown keys are dropped and the open enums (`priceSource`, `priceUnit`) stay strings so a value added by a newer
 * server still renders.
 */
const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const nullableDecimal = decimal.nullable().optional().transform((value) => value ?? null);
const nullableText = z.string().nullable().optional().transform((value) => value ?? null);
const text = z.string().nullable().optional().transform((value) => value ?? "");

export const priceRefSchema = z
  .object({ docId: text, docNo: text, docDate: text })
  .nullable()
  .optional()
  .transform((value) => value ?? null);
export type PriceRef = z.output<typeof priceRefSchema>;

/** The value fields shared by list rows, the header, transaction rows and the detail totals. */
export const valuedShape = {
  price: nullableDecimal,
  priceUnit: nullableText,
  priceSource: z.string().nullable().optional().transform((value) => value ?? "NONE"),
  priceSourceLabel: nullableText,
  priceRef: priceRefSchema,
  amount: nullableDecimal,
  profitLoss: nullableDecimal,
};

/**
 * stock-value SA rev 6 (D-R6-5, FE-SV-601): the still-reserved part of a list row, the header and the list totals; its value
 * (`reservedValue`, at the Reserve price) is already inside `amount`. Additive: an older server without them reads as none reserved.
 */
export const reservedShape = {
  reservedPcs: z.number().int().optional().transform((value) => value ?? 0),
  reservedWeightCt: decimal.optional().transform((value) => value ?? "0.000"),
  reservedValue: decimal.optional().transform((value) => value ?? "0.00"),
};
export type Reserved = { reservedPcs: number; reservedWeightCt: string; reservedValue: string };

/**
 * INV-20261204-002 E-5: the stock-value contract names the price unit `unit` (CT / PCS); Aging Stock names it `priceUnit`.
 * The Stock Value schemas read either key and give the UI one `priceUnit`.
 */
const unitWire = { unit: nullableText };
function withUnit<T extends { priceUnit: string | null; unit: string | null }>({ unit, ...rest }: T): Omit<T, "unit"> {
  return { ...rest, priceUnit: rest.priceUnit ?? unit } as Omit<T, "unit">;
}

export { optionsSchema };
export type StockValueOptions = z.infer<typeof optionsSchema>;

export const valueRowSchema = cardRowSchema.extend({ ...valuedShape, ...reservedShape, ...unitWire }).transform(withUnit);
export type ValueRow = z.output<typeof valueRowSchema>;

export const valueTotalsSchema = z.object({
  balancePcs: z.number().int(),
  balanceWeightCt: decimal,
  amount: decimal,
  profitLoss: nullableDecimal,
  pricedCards: z.number().int().min(0),
  unpricedCards: z.number().int().min(0),
  noCostCards: z.number().int().min(0),
  ...reservedShape,
});
export type ValueTotals = z.output<typeof valueTotalsSchema>;

export const valueCardsPageSchema = z.object({
  items: z.array(valueRowSchema),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  mode: z.enum(["CURRENT", "RANGE"]),
  asOf: z.string().nullable(),
  totals: valueTotalsSchema,
});
export type ValueCardsPage = z.output<typeof valueCardsPageSchema>;

export const valueHeaderSchema = cardHeaderSchema.extend({ ...valuedShape, ...reservedShape, ...unitWire }).transform(withUnit);
export type ValueHeader = z.output<typeof valueHeaderSchema>;

export const valueTxnSchema = txnSchema.extend({ ...valuedShape, ...unitWire }).transform(withUnit);
export type ValueTxn = z.output<typeof valueTxnSchema>;

export const valueTxnTotalsSchema = totalsSchema.extend({ ...valuedShape, ...unitWire }).transform(withUnit);
export type ValueTxnTotals = z.output<typeof valueTxnTotalsSchema>;

/** The card's valuation sent beside the transaction totals (`valuation`: price, unit, source, label, last-sale reference). */
const valuationSchema = z
  .object({ price: nullableDecimal, priceUnit: nullableText, priceSource: valuedShape.priceSource, priceSourceLabel: nullableText, priceRef: priceRefSchema, ...unitWire })
  .transform(withUnit);

/**
 * Owner amendment (sale rev 2, 2026-12-18) "Total row No price": the server sends the Total row's price in `valuation`, not in
 * `totals`. The page reads it into `totals` (a server that does send a totals price keeps its own).
 */
export const valueTransactionsPageSchema = z
  .object({
    items: z.array(valueTxnSchema),
    total: z.number().int().min(0),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    opening: z.object({ pcs: z.number().int(), weightCt: decimal, amount: nullableDecimal, profitLoss: nullableDecimal }),
    totals: valueTxnTotalsSchema,
    valuation: valuationSchema.nullable().optional(),
  })
  .transform(({ valuation, ...page }) =>
    valuation && page.totals.price === null
      ? {
          ...page,
          totals: {
            ...page.totals,
            price: valuation.price,
            priceUnit: page.totals.priceUnit ?? valuation.priceUnit,
            priceSource: valuation.priceSource,
            priceSourceLabel: valuation.priceSourceLabel,
            priceRef: valuation.priceRef,
          },
        }
      : page,
  );
export type ValueTransactionsPage = z.output<typeof valueTransactionsPageSchema>;

/** The price fields every valued record carries. */
export type Valued = Pick<ValueRow, "price" | "priceUnit" | "priceSource" | "priceSourceLabel" | "priceRef" | "amount" | "profitLoss">;

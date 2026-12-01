import { z } from "zod";
import { cardRowSchema, optionsSchema } from "@/features/stock-card/types";
import { valuedShape } from "@/features/stock-value/types";

/**
 * aging-stock FE-AG-005 (SA revision 1 api-contract, ADR-0061): response schemas of `/api/inventory/v1/aging-stock`.
 * Stone attributes, location and lot are Stock Card's; price, source, reference and amount are Stock Value's. Decimals stay
 * strings the UI only formats; unknown keys are dropped and the open enums (`agingStartKind`, `priceSource`, `priceUnit`)
 * stay strings so a value added by a newer server still renders.
 */
const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const text = z.string().nullable().optional().transform((value) => value ?? "");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/);

export { optionsSchema };
export type AgingStockOptions = z.infer<typeof optionsSchema>;

const stoneAndPlace = cardRowSchema.pick({ stoneCode: true, stone: true, shape: true, size: true, color: true, clarity: true, cutting: true, quality: true, location: true, lot: true });

export const agingRowSchema = stoneAndPlace.extend({
  stockUuid: z.string().min(1),
  stockId: z.string(),
  /** Always present in SA rev 1; an empty id renders Load no. as plain text. */
  loadId: text,
  loadDate: text,
  loadNo: text,
  account: text,
  agingStartDate: isoDate,
  agingStartKind: text,
  agingRestarted: z.boolean().optional().default(false),
  agingDays: z.number().int().min(0),
  balancePcs: z.number().int(),
  balanceWeightCt: decimal,
  price: valuedShape.price,
  priceUnit: valuedShape.priceUnit,
  priceSource: valuedShape.priceSource,
  priceRef: valuedShape.priceRef,
  amount: valuedShape.amount,
});
export type AgingRow = z.output<typeof agingRowSchema>;

export const agingPageSchema = z.object({
  items: z.array(agingRowSchema),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  asOf: z.string(),
});
export type AgingPage = z.output<typeof agingPageSchema>;

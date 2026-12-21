"use client";

import { cx } from "@/components/ui/button";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { pickerSub } from "@/features/trade-document/picker-ui";
import { moneyText, NO_VALUE, priceCaption, priceTooltip, profitTone, reservedCaption, reservedTooltip, unitLabel } from "../model";
import type { PriceRef, Reserved } from "../types";

/**
 * Value cells of Stock Value (FE-SV-003): Price with its source caption, Unit, Amount and Profit/Loss. The server's decimal
 * strings are only formatted with the Decimal Setup places; nothing is added or multiplied here.
 */

/** "—" with an accessible name, so a missing value is announced and not read as a dash. */
export function Dash() {
  return (
    <span title="No value">
      <span aria-hidden>{NO_VALUE}</span>
      <span className="sr-only">No value</span>
    </span>
  );
}

type PriceProps = {
  price: string | null;
  source: string;
  label: string | null;
  priceRef: PriceRef;
  /** Customize view "Price source" off: the number only (the tooltip stays). */
  showCaption?: boolean;
};

/** The current unit price and, under it, where it comes from ("Price list" / "Last sale" / "Mixed" / "No price"). */
export function PriceBlock({ price, source, label, priceRef, showCaption = true }: PriceProps) {
  const nf = useNumberFormat();
  const caption = priceCaption(source, label);
  return (
    <div title={priceTooltip(source, priceRef)} className="text-right">
      <div>{price === null ? <Dash /> : nf.money(price)}</div>
      {showCaption && caption && <div className={cx(pickerSub, "whitespace-nowrap")}>{caption}</div>}
    </div>
  );
}

export function UnitText({ unit }: { unit: string | null }) {
  return <>{unitLabel(unit)}</>;
}

export function AmountText({ value }: { value: string | null }) {
  const nf = useNumberFormat();
  return value === null ? <Dash /> : <>{moneyText(value, nf.money)}</>;
}

/**
 * stock-value SA rev 6 (FE-SV-601): the line under Amount when stones are still reserved, "incl. reserved 2 pcs at Reserve
 * price", with the reserved value on hover. Nothing renders when nothing is reserved.
 */
export function ReservedNote({ part, unit, className }: { part: Reserved; unit: string | null; className?: string }) {
  const nf = useNumberFormat();
  const caption = reservedCaption(part, unit, nf.weightPlaces);
  if (!caption) return null;
  return (
    <div title={reservedTooltip(part, nf.weightPlaces, nf.money)} className={cx(pickerSub, "whitespace-nowrap", className)}>
      {caption}
    </div>
  );
}

/** Profit/Loss: a loss is red with its minus sign, a profit is green; zero and no value use the normal colour. */
export function ProfitLossText({ value }: { value: string | null }) {
  const nf = useNumberFormat();
  if (value === null) return <Dash />;
  const tone = profitTone(value);
  return <span className={cx(tone === "negative" && "text-gms-danger", tone === "positive" && "text-gms-success-text")}>{nf.money(value)}</span>;
}

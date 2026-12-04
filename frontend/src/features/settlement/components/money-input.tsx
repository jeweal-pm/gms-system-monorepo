"use client";

import { useState, type InputHTMLAttributes } from "react";
import { cx } from "@/features/quotation/components/ui";
import { dec, ZERO } from "@/features/quotation/lib/decimal";
import { sanitizeDecimal } from "@/features/quotation/lib/number";
import { money } from "../form";

/**
 * INV-20261204-001 P-1: the text a focused money box starts with. A zero amount ("0", "0.00", "") starts empty, so a
 * click anywhere in the box and typing "100" gives 100, never "1000.00"; any other amount stays as typed.
 */
export const focusText = (value: string): string => (dec(value) === ZERO ? "" : value);

/**
 * A company-currency amount (form-guidelines): decimal keyboard, right-aligned, only non-numeric characters blocked,
 * up to 2 dp; shown with 2 dp and thousands separators when not focused. The value stays a plain decimal string.
 * Focusing a zero amount empties the box (P-1); leaving it untouched keeps the value as it was.
 */
export function MoneyInput({
  value,
  onValueChange,
  invalid,
  suffix,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onValueChange: (value: string) => void; invalid?: boolean; suffix?: string }) {
  const [focused, setFocused] = useState(false);
  /** The text while focused and not yet typed into (null = show the value). */
  const [draft, setDraft] = useState<string | null>(null);
  const shown = focused ? (draft ?? value) : value === "" ? "" : money(value);
  return (
    <span className="relative block w-full">
      <input
        {...props}
        inputMode="decimal"
        autoComplete="off"
        value={shown}
        aria-invalid={invalid || undefined}
        onFocus={(event) => {
          setFocused(true);
          setDraft(focusText(value) === "" ? "" : null);
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          setDraft(null);
          props.onBlur?.(event);
        }}
        onChange={(event) => {
          setDraft(null);
          onValueChange(sanitizeDecimal(event.target.value, 2));
        }}
        className={cx(
          "h-10 w-full rounded-gms-md border border-gms-border bg-gms-surface px-3 text-right text-sm text-gms-text tabular-nums outline-none focus:border-gms-primary focus:ring-2 focus:ring-gms-primary/20 disabled:cursor-not-allowed disabled:bg-gms-field-disabled",
          invalid && "border-[#DF1016] bg-[#FDECEC]",
          suffix && "pr-14",
          className,
        )}
      />
      {suffix && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-gms-text-secondary">{suffix}</span>}
    </span>
  );
}

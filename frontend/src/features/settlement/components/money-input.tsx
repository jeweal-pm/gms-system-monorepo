"use client";

import { useState, type InputHTMLAttributes } from "react";
import { cx } from "@/features/quotation/components/ui";
import { sanitizeDecimal } from "@/features/quotation/lib/number";
import { money } from "../form";

/**
 * A company-currency amount (form-guidelines): decimal keyboard, right-aligned, only non-numeric characters blocked,
 * up to 2 dp; shown with 2 dp and thousands separators when not focused. The value stays a plain decimal string.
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
  const shown = focused ? value : value === "" ? "" : money(value);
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
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          props.onBlur?.(event);
        }}
        onChange={(event) => onValueChange(sanitizeDecimal(event.target.value, 2))}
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

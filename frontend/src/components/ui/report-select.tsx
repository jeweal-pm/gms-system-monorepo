import { ChevronDown } from "lucide-react";
import type { ReactNode, SelectHTMLAttributes } from "react";
import { cx, focusRing } from "./button";
import { SelectPopup } from "./select-popup";

/**
 * Report toolbar dropdown (owner 2026-12-14): a native select styled like the Vendor / Customer button — 36 px, padding 8,
 * 14 px text, our 16 px chevron 8 from the right edge instead of the browser arrow; tinted text when a filter is applied.
 */
export function ReportSelect({ active, className, children, ...props }: Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & { active?: boolean; children?: ReactNode }) {
  return (
    <span className="relative inline-flex shrink-0">
      <select
        {...props}
        className={cx(
          "h-9 max-w-[220px] cursor-pointer appearance-none truncate rounded-gms-md border border-gms-border bg-white py-0 pr-8 pl-2 text-sm leading-5 transition-colors hover:border-[#1C252E]",
          active ? "text-gms-primary" : "text-gms-text",
          focusRing,
          className,
        )}
      >
        {children}
      </select>
      <SelectPopup />
      <ChevronDown size={16} aria-hidden className={cx("pointer-events-none absolute top-1/2 right-2 -translate-y-1/2", active ? "text-gms-primary" : "text-gms-text")} />
    </span>
  );
}

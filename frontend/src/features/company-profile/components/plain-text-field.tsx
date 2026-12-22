"use client";

import type { Ref, TextareaHTMLAttributes } from "react";
import { cx } from "@/components/ui/button";
import { fieldFocusClass, readOnlyControlClass } from "@/components/ui/outlined-field";
import { useDocText } from "@/i18n/doc-text";

type PlainTextFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> & {
  id: string;
  /** The section title labels the box (UI revision 3 has no field label). */
  labelledBy: string;
  /** Extra description id (e.g. a section description), read before any error. */
  describedBy?: string;
  error?: string;
  ref?: Ref<HTMLTextAreaElement>;
};

/**
 * Terms and Conditions, formerly Company Bank Details (UI revision 3 R3-07, SA-CP-13), and bank account details: a plain multi-line text box with a vertical
 * resize handle. The value is text only; it is never rendered as HTML.
 */
export function PlainTextField({ id, labelledBy, describedBy, error, readOnly, className, ref, placeholder, ...props }: PlainTextFieldProps) {
  const errorId = `${id}-error`;
  const tx = useDocText();
  const description = [describedBy, error ? errorId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <textarea
        ref={ref}
        id={id}
        aria-labelledby={labelledBy}
        aria-invalid={error ? true : undefined}
        aria-describedby={description}
        readOnly={readOnly}
        disabled={readOnly}
        placeholder={placeholder === undefined ? undefined : tx(placeholder)}
        rows={5}
        className={cx(
          "block min-h-[120px] w-full resize-y rounded-gms-md border px-4 py-3 text-gms-body text-gms-text placeholder:text-gms-text-placeholder transition-colors",
          error ? "border-gms-danger bg-gms-danger-subtle" : readOnly ? "border-gms-border bg-gms-field-disabled" : "border-gms-border bg-gms-surface hover:border-gms-text-placeholder",
          readOnly && readOnlyControlClass,
          fieldFocusClass,
        )}
        {...props}
      />
      {error && (
        <p id={errorId} className="mt-1 pl-4 text-gms-label italic text-gms-danger">
          {tx(error)}
        </p>
      )}
    </div>
  );
}

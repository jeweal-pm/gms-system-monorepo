"use client";

import { useFormContext, useWatch } from "react-hook-form";
import { useDocumentKind } from "../../document-kind";
import type { QuotationFormValues } from "../../schema";
import { useDocText } from "@/i18n/doc-text";

/** Wording comes from the document kind (Quotation, Memo Receive); memo-out passes its own. */
export function DocumentNote({
  placeholder = "",
  hint,
  max,
}: { placeholder?: string; hint?: string; max?: number }) {
  const { register, control } = useFormContext<QuotationFormValues>();
  const note = useWatch({ control, name: "documentNote" });
  const kind = useDocumentKind().documentNote;
  const noteMax = max ?? kind.max;
  const tx = useDocText();

  return (
    <div className="min-w-0 flex-[1_1_280px]">
      <h2 className="mb-4 text-sm font-medium text-[#1C252E]">{tx("Document Note")}</h2>
      <textarea
        rows={4}
        maxLength={noteMax}
        placeholder={tx(placeholder)}
        className="w-full resize-none rounded-lg border border-[#E3E6EA] px-3 py-2.5 text-sm text-[#1C252E] outline-none placeholder:text-[#A9B1B9] focus:border-[#0E5E63] focus:ring-2 focus:ring-[#0E5E63]/15 disabled:bg-[#F6F7F8]"
        {...register("documentNote")}
      />
      <div className="mt-1 flex justify-between text-xs text-[#6B7480]">
        <span>{tx(hint ?? kind.hint)}</span>
        <span>
          {note.length} / {noteMax}
        </span>
      </div>
    </div>
  );
}

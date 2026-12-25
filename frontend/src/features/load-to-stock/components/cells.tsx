"use client";

import { MessageSquare } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, cx } from "@/features/quotation/components/ui";
import type { StoneAttrs } from "../types";
import { headCase } from "@/features/trade-document/table-row";
import { SortIcon } from "@/components/ui/sort-icon";
import { useDocText } from "@/i18n/doc-text";
import type { PickerSortProps, PickerSortValue } from "@/features/trade-document/picker-ui";

const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" ");
const num = (value: string | number | null | undefined) => (value === null || value === undefined || String(value).trim() === "" ? null : Number(value));

/** Owner 2026-12-24: the sort values of the Load / Item table columns (by header title), shared by both tables. */
export function loadSortAccessors<T>(read: (row: T) => { attrs: StoneAttrs; location: string | null | undefined; pcs: string | number; weightCt: string; price: string | number; amount: string | number }): Record<string, (row: T) => PickerSortValue> {
  return {
    "Stone Code": (row) => joined(read(row).attrs.stoneCode, read(row).attrs.lot),
    Location: (row) => read(row).location,
    Stone: (row) => joined(read(row).attrs.stone, read(row).attrs.shape, read(row).attrs.size),
    "Color · Clarity": (row) => joined(read(row).attrs.color, read(row).attrs.clarity, read(row).attrs.cutting, read(row).attrs.quality),
    "Cer Type": (row) => joined(read(row).attrs.cerType, read(row).attrs.cerNo),
    Pcs: (row) => num(read(row).pcs),
    "Weight (cts)": (row) => num(read(row).weightCt),
    Price: (row) => num(read(row).price),
    Amount: (row) => num(read(row).amount),
  };
}

/** Shared cells of the Item table, the picker and the Load table (Purchase table look, DV-12 header case). */

/** A header cell; with `sort` it is a sort button with the sort glyph (owner 2026-12-24), else a plain label. */
export function HeaderCell({ title, sub, right, className, sort }: { title: string; sub?: string; right?: boolean; className?: string; sort?: PickerSortProps }) {
  const tx = useDocText();
  const label = (
    <span className="leading-tight">
      <span className="block">{tx(headCase(title))}</span>
      {sub && <span className="block text-[length:calc(11px+var(--gms-text-step))] font-normal text-[#6B7480]">{tx(headCase(sub))}</span>}
    </span>
  );
  return (
    // Owner 2026-11-30: headings stay on one line (56 px header); the table already scrolls sideways.
    <th scope="col" aria-sort={sort ? (sort.direction === "asc" ? "ascending" : sort.direction === "desc" ? "descending" : "none") : undefined} className={cx("whitespace-nowrap px-3 py-3 font-medium", right && "text-right", className)}>
      {sort ? (
        <button type="button" aria-label={`Sort by ${tx(headCase(title))}`} onClick={sort.onSort} className={cx("inline-flex cursor-pointer items-center gap-1.5 rounded font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary", right && "flex-row-reverse text-right")}>
          {label}
          <SortIcon direction={sort.direction} className="shrink-0" />
        </button>
      ) : (
        <span className={cx("inline-flex items-center gap-1.5", right && "flex-row-reverse")}>{label}</span>
      )}
    </th>
  );
}

/** "Auto" until the Stock ID is issued (DV-07, ADR-0052 D5), then the issued ID. */
export function StockIdBadge({ stockId }: { stockId: string | null | undefined }) {
  const tx = useDocText();
  return <span className="inline-flex items-center rounded bg-[#FFD88A]/60 px-1.5 py-0.5 font-mono text-xs text-[#8A5A00]">{stockId || tx("Auto")}</span>;
}

export function StoneCodeCell({ code, label, stockId, lot, note }: { code: string; label: string; stockId: string | null | undefined; lot?: string; note?: ReactNode }) {
  const tx = useDocText();
  return (
    <>
      <div className="font-medium">{code || "—"}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#6B7480]">
        <span>{tx(label)}</span>
        <StockIdBadge stockId={stockId} />
        {lot && <Badge variant="lot">{lot}</Badge>}
      </div>
      {note && (
        <div className="mt-1 flex items-center gap-1.5 text-xs text-[#6B7480]">
          <MessageSquare aria-hidden className="size-3" /> {typeof note === "string" ? tx(note) : note}
        </div>
      )}
    </>
  );
}

export function StoneCell({ attrs }: { attrs: Pick<StoneAttrs, "stone" | "shape" | "size"> }) {
  return (
    <>
      <div className="font-medium">{attrs.stone || "—"}</div>
      <div className="mt-1 text-xs text-[#6B7480]">{[attrs.shape, attrs.size].filter(Boolean).join(" · ")}</div>
    </>
  );
}

export function GradeCell({ attrs }: { attrs: Pick<StoneAttrs, "color" | "clarity" | "cutting" | "quality"> }) {
  return (
    <>
      <div>{[attrs.color, attrs.clarity].filter(Boolean).join(" · ") || "—"}</div>
      <div className="mt-1 text-xs text-[#6B7480]">{[attrs.cutting, attrs.quality].filter(Boolean).join(" · ")}</div>
    </>
  );
}

export function CerCell({ attrs }: { attrs: Pick<StoneAttrs, "cerType" | "cerNo"> }) {
  const tx = useDocText();
  if (!attrs.cerType && !attrs.cerNo) return <span className="text-xs text-[#6B7480]">{tx("No certificate")}</span>;
  return (
    <>
      {attrs.cerType && <Badge>{attrs.cerType}</Badge>}
      <div className="mt-1 text-xs text-[#6B7480]">{attrs.cerNo}</div>
    </>
  );
}

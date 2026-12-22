"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { DaybookIcon, SummaryValueIcon } from "@/components/ui/rail-icons";
import { daybookLoadError, daybookState, DocumentDaybook, type DaybookDot } from "@/features/trade-document/document-api";
import { useApprovalSetting } from "@/features/trade-document/approval-flow";
import { DAYBOOK } from "@/features/trade-document/daybook/model";
import { useDaybook as useDaybookFilters } from "@/features/trade-document/daybook/use-daybook";
import { flowDot } from "@/features/trade-document/flow-status";
import { useDaybook, useDaybookCounts } from "../../api";
import type { QuotationTotals } from "../../lib/calculate";
import { SummaryValue } from "../summary/SummaryValue";
import { cx, IconButton, SidePanel } from "../ui";
import { useDocText } from "@/i18n/doc-text";

export type RailPanel = "daybook" | "summary" | null;

const RAIL_ITEMS = [
  { id: "daybook" as const, label: "Daybook", icon: DaybookIcon },
  { id: "summary" as const, label: "Summary Value", icon: SummaryValueIcon },
];

/**
 * The 40 px rail column at the Item card's right edge (daybook-filters FE-DB-003). `panels` limits the buttons
 * (Payable / Receivable: Daybook only). Closing a panel from inside it returns focus to its rail button.
 */
/**
 * `docked` (owner design 2026-12-11): with the row editor open the icons sit right against the table in a 32 px column (no
 * gap on the table side); the editor's border follows 24 px further on, on the same white card (ItemEditorDock).
 */
export function RailButtons({ active, onChange, panels, docked }: { active: RailPanel; onChange: (panel: RailPanel) => void; panels?: readonly Exclude<RailPanel, null>[]; docked?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const last = useRef<RailPanel>(active);
  useEffect(() => {
    const previous = last.current;
    last.current = active;
    if (!previous || active) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || !focused.isConnected) rootRef.current?.querySelector<HTMLButtonElement>(`[data-rail="${previous}"]`)?.focus();
  }, [active]);
  const tx = useDocText();
  const items = panels ? RAIL_ITEMS.filter((item) => panels.includes(item.id)) : RAIL_ITEMS;
  return (
    <div ref={rootRef} data-tip-side="left" className={cx("flex shrink-0 flex-col items-center gap-2 pt-4", docked ? "-ml-4 w-8" : "w-10")}>
      {items.map(({ id, label, icon: Icon }) => (
        <IconButton
          key={id}
          label={tx(label)}
          data-rail={id}
          aria-pressed={active === id}
          onClick={() => onChange(active === id ? null : id)}
          className={cx(active === id && "bg-[#E6F1F1] text-[#0E5E63]")}
        >
          <Icon className="size-4" />
        </IconButton>
      ))}
    </div>
  );
}

/**
 * The rail's panel content: Summary Value in a side panel, or the document's Daybook (its own header, filters and
 * close button). Rendered inside `RailPanelSlot`, which gives the Daybook its close action.
 */
export function RailPanelView({
  panel,
  totals,
  currency,
  onClose,
  daybook,
}: {
  panel: Exclude<RailPanel, null>;
  totals: QuotationTotals;
  currency: string;
  onClose: () => void;
  /** The document's daybook list; defaults to quotations (Memo Receive and memo out pass their own). */
  daybook?: ReactNode;
}) {
  if (panel === "summary") {
    return (
      <SidePanel title="Summary Value" subtitle="Combined value derived from the data." onClose={onClose} className="min-h-0 flex-1 xl:shadow-none">
        <div className="px-5 py-2">
          <SummaryValue totals={totals} currency={currency} />
        </div>
      </SidePanel>
    );
  }
  return <>{daybook ?? <DaybookList />}</>;
}

/** FE-AS-012: Quotation uses the shared ADR-0050 dots (Draft grey, Pending / Revise orange, Approved green, Rejected red). */
export const quotationDot = (status: string, requireApproval?: boolean): DaybookDot => flowDot(status, requireApproval);

/** Quotations with the Daybook filters, without cancelled ones (owner 2026-10-26, Q-QT-06). */
function DaybookList() {
  const { requireApproval } = useApprovalSetting("quotation");
  const filters = useDaybookFilters(DAYBOOK.quotation, requireApproval);
  const daybook = useDaybook(filters);
  const counts = useDaybookCounts(filters);
  return (
    <DocumentDaybook
      plural="quotations"
      href={(id) => `/pre-sale/quotation/${id}`}
      requireApproval={requireApproval}
      daybook={filters}
      counts={counts}
      state={daybookState(daybook, (error) => daybookLoadError(error, "quotations"), (item) => String(item.customerName ?? ""))}
    />
  );
}

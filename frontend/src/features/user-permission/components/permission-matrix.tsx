"use client";

import { ChevronDown } from "lucide-react";
import { Fragment, useRef, type ReactNode } from "react";
import { MATRIX_ACTIONS, type CatalogNode } from "../api";
import { aggregateState, applicableKeys, editableKeys, leafNodes, toggleCells, type PermissionValues } from "../permission-utils";
import { cx, focusRing } from "@/components/ui/button";
import { DisabledCheckbox, TriStateCheckbox } from "@/components/ui/checkbox";
import { useStickyGroups } from "@/features/trade-document/use-sticky-groups";
import { useDocText } from "@/i18n/doc-text";

type PermissionMatrixProps = {
  /** Visible (search/filter-applied) catalog tree. */
  nodes: readonly CatalogNode[];
  values: PermissionValues;
  /** Omit for a read-only matrix (view mode or locked Super Admin). */
  onChange?: (values: PermissionValues) => void;
  collapsed: ReadonlySet<string>;
  onToggleGroup: (id: string) => void;
  /** While searching, matching groups are always expanded. */
  forceExpand: boolean;
  /** ID of the Super Admin lock banner, linked to every locked cell. */
  lockedDescriptionId?: string;
  /** DA-02: keys the signed-in user may change; other cells are disabled. Null/undefined = all. */
  grantable?: ReadonlySet<string> | null;
};

const cellBorder = "border-b border-gms-border";
/**
 * Owner 2026-10-21: the page scrolls, so the header row and Select All (under the 42 px header row)
 * always stick below the compact Personal Information summary (24 px gap + 72 px bar = 96 px). The table
 * therefore has no scrolling wrapper (one would capture the sticky rows); when it is wider than the card,
 * the card grows and the page column scrolls sideways instead.
 * Each sticky layer tucks 1 px under the one above (95 = 96 - 1, 136 = 95 + 42 - 1; header z-20 over
 * Select All z-10) so sub-pixel rounding at browser zoom never opens a seam that rows show through.
 */
const stickyHeader = "sticky top-[95px] z-20";
const stickySelectAll = "sticky top-[136px] z-10 bg-gms-surface-muted";
/** Owner 2026-12-15: an open group row sticks under Select All (136 + 42 - 1) while its sub-menus scroll by. */
const STICKY_GROUP = { top: 177, head: "tr[data-select-all]" } as const;
/** Action headings shrink to the label size while the card is narrower than 880 px (e.g. drawer open at 1366 px). */
const actionHeadText = "text-gms-label @min-[880px]:text-gms-body";
/** Below 720 px (iPad mini portrait) menu names wrap instead of being cut, with smaller indents (owner 2026-10-21). */
const narrowLabel = "truncate @max-[720px]:whitespace-normal";

/**
 * C-13 PermissionMatrix v2 (rev2-01..03): 8 action columns (APPROVE hidden, owner 2026-11-10), "Select All",
 * section headings, group rows with "N sub-menus" and a chevron, and leaf
 * rows. Section/group/Select All states are derived from the visible leaf
 * cells and are never sent as grants. Non-applicable cells render "—".
 * Every action implies VIEW (view-dependency.md, toggleCells). Row keys are kind-prefixed:
 * section `purchase` and leaf `purchase` share a catalog key.
 */
export function PermissionMatrix({ nodes, values, onChange, collapsed, onToggleGroup, forceExpand, lockedDescriptionId, grantable }: PermissionMatrixProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const tx = useDocText();
  useStickyGroups(wrapRef, STICKY_GROUP);

  /** One row of cells aggregating the leaves under `scope`. */
  function cells(label: string, scope: readonly CatalogNode[], className?: string) {
    return MATRIX_ACTIONS.map((action) => {
      const keys = applicableKeys(scope, action);
      const state = aggregateState(keys, values);
      const editable = editableKeys(keys, grantable);
      const name = `${tx(label)} ${tx(action)}`;
      return (
        <td key={action} className={cx("h-full text-center align-middle", className)}>
          {state === null ? (
            <>
              <span aria-hidden className="text-gms-text-placeholder">—</span>
              <span className="sr-only">{tx(`${name}: not applicable`)}</span>
            </>
          ) : onChange && editable.length > 0 ? (
            <TriStateCheckbox
              label={name}
              state={aggregateState(editable, values) ?? state}
              onToggle={() => onChange(toggleCells(editable, values, leafNodes(scope)))}
            />
          ) : (
            <DisabledCheckbox label={name} state={state} describedBy={lockedDescriptionId} />
          )}
        </td>
      );
    });
  }

  function leafRow(node: CatalogNode, nested: boolean) {
    return (
      <tr key={`leaf:${node.id}`} data-group-head={nested ? undefined : ""} className={nested ? "bg-gms-surface" : "bg-gms-surface-muted"}>
        <th
          scope="row"
          className={cx(
            "text-left",
            cellBorder,
            nested
              ? "h-[42px] pl-[75px] font-normal text-gms-text-secondary @max-[720px]:pl-12"
              : "h-[50px] pl-[50px] font-semibold text-gms-text @max-[720px]:pl-8",
          )}
        >
          <span className={cx("block", narrowLabel)}>{tx(node.label)}</span>
        </th>
        {cells(node.label, [node], cellBorder)}
      </tr>
    );
  }

  function groupRows(node: CatalogNode) {
    const isCollapsed = !forceExpand && collapsed.has(node.id);
    const count = node.children.length;
    return (
      <Fragment key={`group:${node.id}`}>
        {/* A group, a section and a top-level leaf each start a new group for the sticky row (useStickyGroups). */}
        <tr data-group-head="" data-group-open={isCollapsed || count === 0 ? undefined : ""} className="bg-gms-surface-muted">
          <th scope="row" className={cx("h-[50px] pl-[22px] text-left font-semibold text-gms-text", cellBorder)}>
            <div className="flex min-w-0 items-center">
              <button
                type="button"
                aria-expanded={!isCollapsed}
                aria-label={tx(`${isCollapsed ? "Expand" : "Collapse"} ${node.label}`)}
                onClick={() => onToggleGroup(node.id)}
                className={cx("mr-2 shrink-0 rounded-gms-sm p-0.5 text-gms-text", focusRing)}
              >
                <ChevronDown size={18} aria-hidden className={cx("transition-transform", isCollapsed && "-rotate-90")} />
              </button>
              <span className={narrowLabel}>{tx(node.label)}</span>
              <span className="ml-4 shrink-0 text-gms-label font-normal text-gms-text @max-[720px]:hidden">{tx(`${count} sub-menu${count === 1 ? "" : "s"}`)}</span>
            </div>
          </th>
          {cells(node.label, [node], cellBorder)}
        </tr>
        {!isCollapsed && node.children.map((child) => leafRow(child, true))}
      </Fragment>
    );
  }

  function nodeRows(node: CatalogNode): ReactNode {
    if (node.kind === "leaf") return leafRow(node, false);
    if (node.kind === "group") return groupRows(node);
    return (
      <Fragment key={`section:${node.id}`}>
        <tr data-group-head="" className="bg-gms-surface">
          {/* Labels are rendered as delivered by the catalog (SETUP… in caps, "Memo" in title case per design). */}
          <th scope="rowgroup" colSpan={MATRIX_ACTIONS.length + 1} className={cx("h-[42px] pl-4 text-left font-semibold text-gms-primary", cellBorder)}>
            {tx(node.label)}
          </th>
        </tr>
        {node.children.map((child) => (child.kind === "group" ? groupRows(child) : leafRow(child, false)))}
      </Fragment>
    );
  }

  return (
    // The table is its own scroll area (both directions, owner 2026-10-17): the page stays still and the
    // header row sticks to the top of the table.
    // Sticky rows need no scrolling ancestor below the page, so the wrapper only scrolls sideways when the
    // card is narrower than the table (it then loses the sticky header).
    <div ref={wrapRef}>
      {/* 640 px minimum (was 960, 880, 680) so the table fits an iPad mini in portrait (owner 2026-10-21) and a 1366 px
          PC window with the drawer pushing it; below 720 px the Menu column gives the action columns more room. */}
      <table className="w-full min-w-[640px] table-fixed border-separate border-spacing-0 text-gms-body text-gms-text">
        <colgroup>
          <col className="w-[28%] @max-[720px]:w-[24%]" />
          {MATRIX_ACTIONS.map((action) => <col key={action} />)}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={cx(stickyHeader, "h-[42px] border-b border-gms-border bg-gms-page pl-3 text-left text-gms-body font-medium uppercase")}>
              {tx("Menu")}
            </th>
            {MATRIX_ACTIONS.map((action) => (
              <th key={action} scope="col" className={cx(stickyHeader, actionHeadText, "h-[42px] border-b border-gms-border bg-gms-page text-center font-medium")}>
                {tx(action)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr data-select-all="" className="bg-gms-surface-muted">
            <th scope="row" className={cx("h-[42px] pl-[46px] text-left font-semibold", cellBorder, stickySelectAll)}>{tx("Select All")}</th>
            {cells("Select All", nodes, cx(cellBorder, stickySelectAll))}
          </tr>
          {nodes.map((node) => nodeRows(node))}
        </tbody>
      </table>
    </div>
  );
}

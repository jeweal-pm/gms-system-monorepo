"use client";

import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { useDocText } from "@/i18n/doc-text";
import { cx, focusRing } from "./button";

/** One switchable column as the Customize view lists it. */
export type CustomizeViewColumn<K extends string = string> = { key: K; label: string };

/**
 * One row of the Customize view: the label on the left, the teal switch on the right, about 35 px high (design 392).
 * A locked column keeps its greyed label and a light switch that cannot be turned off.
 */
export function ColumnSwitch({ id, label, checked, locked = false, onToggle }: { id: string; label: string; checked: boolean; locked?: boolean; onToggle?: () => void }) {
  const t = useTranslations("customizeView");
  // i18n FE-I18N-004: column names stay English data (view prefs, tests); the panel shows them in the chosen language.
  const tx = useDocText();
  return (
    <li className="flex h-[35px] items-center justify-between gap-4">
      <span id={`${id}-label`} className={cx("truncate text-gms-body", locked ? "text-gms-text-placeholder" : "text-gms-text")}>{tx(label)}</span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-disabled={locked || undefined}
        title={locked ? t("alwaysShown") : undefined}
        onClick={() => {
          if (!locked) onToggle?.();
        }}
        className={cx(
          "relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-gms-primary" : "bg-gms-text-placeholder",
          locked && "cursor-not-allowed opacity-40",
          focusRing,
        )}
      >
        <span className={cx("inline-block h-[18px] w-[18px] rounded-full bg-gms-surface transition-transform", checked ? "translate-x-[19px]" : "translate-x-[3px]")} />
      </button>
    </li>
  );
}

export type CustomizeViewPanelShellProps<K extends string> = {
  open: boolean;
  onClose: () => void;
  /** Toolbar button that gets focus back on close. */
  returnFocus: RefObject<HTMLButtonElement | null>;
  /** Always-shown columns, greyed with a light switch. */
  locked: readonly string[];
  shown: readonly CustomizeViewColumn<K>[];
  hidden: readonly CustomizeViewColumn<K>[];
  onToggle: (key: K, show: boolean) => void;
  onHideAll: () => void;
  onShowAll: () => void;
};

/**
 * Customize view (owner 2026-12-11, design 392): a non-modal panel docked at the right of the report content
 * (see CustomizeViewLayout). It does not dim or cover the page: from lg up it sits beside the filters and the table,
 * sticky at the top of the tab's scroll area with its list scrolling inside; below lg it floats over the right edge
 * with a shadow only. Focus moves to ✕ on open; ✕ or Escape inside the panel closes it and focus returns to the
 * toolbar button. "Hidden in table" appears only while some column is hidden.
 */
export function CustomizeViewPanelShell<K extends string>({ open, onClose, returnFocus, locked, shown, hidden, onToggle, onHideAll, onShowAll }: CustomizeViewPanelShellProps<K>) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const titleId = useId();
  const t = useTranslations("customizeView");
  const common = useTranslations("common");

  useEffect(() => {
    if (open && !wasOpen.current) closeRef.current?.focus();
    else if (!open && wasOpen.current) returnFocus.current?.focus();
    wasOpen.current = open;
  }, [open, returnFocus]);

  if (!open) return null;

  const link = cx("rounded px-1 text-[length:calc(13px+var(--gms-text-step))] leading-5 font-medium text-gms-primary disabled:cursor-not-allowed disabled:opacity-40", focusRing);
  const heading = "text-[length:calc(13px+var(--gms-text-step))] leading-5 text-gms-text-secondary";

  return (
    <aside
      aria-labelledby={titleId}
      data-customize-view
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className={cx(
        "fixed inset-y-0 right-0 z-40 w-[min(440px,var(--app-vw))] bg-gms-surface text-gms-text shadow-gms-overlay print:hidden",
        "lg:static lg:z-auto lg:w-[min(440px,40%)] lg:shrink-0 lg:self-stretch lg:border-l lg:border-gms-table-head lg:shadow-none",
      )}
    >
      <div className="flex h-full flex-col overflow-y-auto px-6 py-5 lg:sticky lg:top-0 lg:h-auto lg:max-h-[calc(var(--app-vh)-6rem)]">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-[length:calc(16px+var(--gms-text-step))] leading-6 font-medium text-gms-text">{t("title")}</h2>
          <button ref={closeRef} type="button" aria-label={common("close")} onClick={onClose} className={cx("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gms-surface-sunken text-gms-text", focusRing)}>
            <X size={18} aria-hidden />
          </button>
        </div>
        <section aria-labelledby={`${titleId}-shown`}>
          <div className="flex items-center justify-between pb-1">
            <h3 id={`${titleId}-shown`} className={heading}>{t("shown")}</h3>
            <button type="button" className={link} disabled={shown.length === 0} onClick={onHideAll}>{t("hideAll")}</button>
          </div>
          <ul>
            {locked.map((label, index) => <ColumnSwitch key={label} id={`${titleId}-locked-${index}`} label={label} checked locked />)}
            {shown.map((column) => <ColumnSwitch key={column.key} id={`${titleId}-${column.key}`} label={column.label} checked onToggle={() => onToggle(column.key, false)} />)}
          </ul>
        </section>
        {hidden.length > 0 && (
          <section aria-labelledby={`${titleId}-hidden`} className="mt-3 border-t border-gms-table-head pt-3">
            <div className="flex items-center justify-between pb-1">
              <h3 id={`${titleId}-hidden`} className={heading}>{t("hidden")}</h3>
              <button type="button" className={link} onClick={onShowAll}>{t("showAll")}</button>
            </div>
            <ul>
              {hidden.map((column) => <ColumnSwitch key={column.key} id={`${titleId}-${column.key}`} label={column.label} checked={false} onToggle={() => onToggle(column.key, true)} />)}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}

/**
 * Report body with a docked Customize view (design 392): the filters, table and pager keep the left column and narrow
 * while the panel is open; the page title and KPI cards stay outside, full width. No backdrop, no overlay from lg up.
 */
export function CustomizeViewLayout({ panel, children }: { panel: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-start">
      <div className="min-w-0 flex-1 space-y-4">{children}</div>
      {panel}
    </div>
  );
}

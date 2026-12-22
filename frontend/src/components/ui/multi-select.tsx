"use client";

import { useTranslations } from "next-intl";
import { useDocText } from "@/i18n/doc-text";
import { Check, ChevronDown, X } from "lucide-react";
import { useId, useState, type KeyboardEvent, type Ref } from "react";
import { cx } from "./button";
import { FieldShell, fieldBoxClass } from "./outlined-field";

export type MultiSelectOption = { id: string; label: string };

type MultiSelectProps = {
  id: string;
  label: string;
  options: readonly MultiSelectOption[];
  /** Trigger text while nothing is selected (user-permission: "Select location"; stone-master Shape: "+ Add size"). */
  placeholder?: string;
  /** List text when the options failed to load / are empty (defaults: the Location wording). */
  loadErrorText?: string;
  emptyText?: string;
  value: string[];
  onChange: (value: string[]) => void;
  onBlur: () => void;
  error?: string;
  required?: boolean;
  readOnly?: boolean;
  status?: "loading" | "error" | "ready";
  comboboxRef?: Ref<HTMLDivElement>;
};

/**
 * C-12: select-only combobox with a multi-select listbox (WAI-ARIA APG).
 * Keys: ArrowUp/ArrowDown/Home/End move, Enter/Space toggle, Escape closes,
 * Backspace removes the last chip. Chips outside the combobox have their own
 * remove buttons.
 */
export function MultiSelect({ id, label, options, value, onChange, onBlur, error, required, readOnly, status = "ready", comboboxRef, placeholder: placeholderText, loadErrorText: loadErrorProp, emptyText: emptyProp }: MultiSelectProps) {
  const t = useTranslations("multiSelect");
  const common = useTranslations("common");
  const tx = useDocText();
  const placeholder = placeholderText === undefined ? t("placeholder") : tx(placeholderText);
  const loadErrorText = loadErrorProp === undefined ? t("loadError") : tx(loadErrorProp);
  const emptyText = emptyProp === undefined ? t("empty") : tx(emptyProp);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const selected = value.map((entry) => options.find((option) => option.id === entry) ?? { id: entry, label: entry });
  const hasOptions = status === "ready" && options.length > 0;
  const optionId = (index: number) => `${listId}-option-${index}`;

  function toggle(optionIdValue: string) {
    onChange(value.includes(optionIdValue) ? value.filter((entry) => entry !== optionIdValue) : [...value, optionIdValue]);
  }

  function openList() {
    if (readOnly) return;
    setActiveIndex(0);
    setOpen(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (readOnly) return;
    const last = options.length - 1;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) openList();
        else setActiveIndex((index) => Math.min(index + 1, last));
        break;
      case "ArrowUp":
        event.preventDefault();
        if (!open) openList();
        else setActiveIndex((index) => Math.max(index - 1, 0));
        break;
      case "Home":
        if (open) { event.preventDefault(); setActiveIndex(0); }
        break;
      case "End":
        if (open) { event.preventDefault(); setActiveIndex(Math.max(last, 0)); }
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (!open) openList();
        else if (hasOptions && options[activeIndex]) toggle(options[activeIndex].id);
        break;
      case "Escape":
        if (open) { event.preventDefault(); setOpen(false); }
        break;
      case "Backspace":
        if (value.length > 0) { event.preventDefault(); onChange(value.slice(0, -1)); }
        break;
    }
  }

  return (
    <FieldShell id={id} label={label} required={required} error={error} labelAsText readOnly={readOnly}>
      <div
        className={cx(
          // Grows downward as chips wrap (owner 2026-11-10): 52 px minimum (one chip row: 28 + 2 × 11 + 2 border),
          // never a fixed height, so a second row can't overflow up into the notch label.
          fieldBoxClass({ invalid: Boolean(error), readOnly }).replace("h-[52px]", "min-h-[52px]"),
          "relative flex items-center gap-2 py-[11px] pl-4 pr-3",
          !readOnly && "cursor-pointer focus-within:border-gms-primary focus-within:ring-2 focus-within:ring-gms-primary/20",
        )}
        onClick={() => {
          if (open) setOpen(false);
          else openList();
          document.getElementById(id)?.focus();
        }}
      >
        {selected.length > 0 && (
          <ul aria-label={t("selected", { label })} className="flex min-w-0 flex-wrap gap-1.5">
            {selected.map((option) => (
              <li key={option.id} className="inline-flex h-7 items-center gap-1.5 rounded-gms-sm bg-gms-surface-sunken pl-2 pr-1.5 text-gms-label text-gms-text">
                {option.label}
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={t("remove", { label: option.label })}
                    onClick={(event) => {
                      event.stopPropagation();
                      onChange(value.filter((entry) => entry !== option.id));
                    }}
                    className="rounded-gms-sm p-0.5 text-gms-text-secondary hover:text-gms-text focus-visible:outline-2 focus-visible:outline-gms-primary"
                  >
                    <X size={12} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div
          ref={comboboxRef}
          id={id}
          role="combobox"
          // Read-only (view mode) is not focusable, like the disabled text fields (owner 2026-10-16).
          tabIndex={readOnly ? -1 : 0}
          aria-disabled={readOnly || undefined}
          aria-labelledby={`${id}-label`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && hasOptions ? optionId(activeIndex) : undefined}
          aria-required={required || undefined}
          aria-readonly={readOnly || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            setOpen(false);
            onBlur();
          }}
          className="flex h-full min-w-0 flex-1 items-center justify-end outline-none"
        >
          {selected.length === 0 && <span className="mr-auto text-gms-text-placeholder">{placeholder}</span>}
          <ChevronDown size={18} className={cx("shrink-0 text-gms-text-secondary transition-transform", open && "rotate-180")} aria-hidden />
        </div>
        <ul
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          aria-labelledby={`${id}-label`}
          hidden={!open}
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-auto rounded-gms-md border border-gms-border bg-gms-surface py-1 shadow-gms-overlay"
        >
          {status === "loading" && <li className="px-4 py-2 text-gms-body text-gms-text-secondary">{common("loading")}</li>}
          {status === "error" && <li className="px-4 py-2 text-gms-body text-gms-danger">{loadErrorText}</li>}
          {status === "ready" && options.length === 0 && <li className="px-4 py-2 text-gms-body text-gms-text-secondary">{emptyText}</li>}
          {hasOptions &&
            options.map((option, index) => {
              const isSelected = value.includes(option.id);
              return (
                <li
                  key={option.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggle(option.id);
                  }}
                  className={cx(
                    "flex cursor-pointer items-center gap-2 px-4 py-2 text-gms-body text-gms-text",
                    index === activeIndex && "bg-gms-surface-sunken",
                  )}
                >
                  <span className="inline-flex w-4 justify-center text-gms-primary">{isSelected && <Check size={14} aria-hidden />}</span>
                  {option.label}
                </li>
              );
            })}
        </ul>
      </div>
    </FieldShell>
  );
}

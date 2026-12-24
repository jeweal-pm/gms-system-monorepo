"use client";

// Primitive เฉพาะ feature นี้ — ถ้าโปรเจกต์มี design system กลางอยู่แล้ว ให้เปลี่ยนไปใช้ของกลางแทน
import { DateInput, isBeforeDate, type DateInputProps } from "@/components/ui/date-input";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cssRect, pageZoom, viewportHeight } from "@/lib/viewport";
import { useController, useFormContext, useWatch, type FieldValues, type Path } from "react-hook-form";
import { sanitizeDecimal } from "../lib/number";
import { DUE_BEFORE_DOC_MESSAGE } from "../schema";
import { useDocText } from "@/i18n/doc-text";

export const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

type ButtonVariant = "primary" | "secondary" | "dark" | "danger" | "danger-outline" | "ghost";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-[#006A70] text-white hover:bg-[#00585D] disabled:bg-[#7AB2B5] disabled:text-[#A3C9CC]",
  secondary: "border border-[#EDEDED] bg-white text-[#1C252E] hover:bg-[#F6F7F8] disabled:border-transparent disabled:bg-[#F8F8F8] disabled:text-[#A2A39E]",
  dark: "bg-[#1C252E] text-white hover:bg-black",
  danger: "bg-[#E5484D] text-white hover:bg-[#CE3B40] disabled:bg-[#F8F8F8] disabled:text-[#A9A9A9]",
  "danger-outline": "border border-[#E5484D] bg-white text-[#E5484D] hover:bg-[#FFF1F1]",
  ghost: "text-[#1C252E] hover:bg-[#F3F4F5]",
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed",
        size === "md" ? "h-9 px-5 text-sm" : "h-8 px-3 text-[length:calc(13px+var(--gms-text-step))]",
        buttonVariants[variant],
        className,
      )}
      {...props}
    />
  );
}

export function IconButton({ className, label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex size-8 items-center justify-center rounded-lg text-[#1C252E] hover:bg-[#F3F4F5] disabled:cursor-not-allowed disabled:text-[#B5BCC3]",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Owner 2026-11-16: a Field showing an error tells the control inside it, so every required text, number, date,
 * dropdown or autocomplete box turns red with its label and message (before, only controls given `aria-invalid` by
 * hand did). A control's own `aria-invalid` / `invalid` still wins.
 */
const FieldInvalidContext = createContext(false);

/** `aria-invalid` for a control: its own value, else its Field's error state. */
function useFieldInvalid(own: boolean | "true" | "false" | "grammar" | "spelling" | undefined): true | undefined {
  const fromField = useContext(FieldInvalidContext);
  if (own !== undefined) return own === true || own === "true" ? true : undefined;
  return fromField || undefined;
}

export function Field({
  label,
  required,
  error,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  // FE-I18N-004: validation messages stay English in the form state; shown in the chosen language.
  const tx = useDocText();
  // Same label as the shared FieldShell (owner 2026-10-23/2026-10-29): transparent above the field's top border,
  // the control's own fill from the border line (8 px) down — read from the control (invalid / disabled /
  // read-only), so no colored strip or patch shows around the label in any state.
  return (
    <label className={cx("group/field relative block min-w-0", className)}>
      <span
        title={label}
        className={cx(
          "absolute -top-2 left-3 z-10 max-w-[calc(100%-1.5rem)] truncate px-1 text-gms-label font-medium leading-4",
          error ? "text-gms-danger" : "text-gms-text",
          "bg-[linear-gradient(to_bottom,transparent_8px,var(--color-gms-surface)_8px)]",
          "group-has-[[aria-invalid=true]]/field:bg-[linear-gradient(to_bottom,transparent_8px,var(--color-gms-danger-subtle)_8px)]",
          "group-has-[:disabled]/field:bg-[linear-gradient(to_bottom,transparent_8px,var(--color-gms-field-disabled)_8px)]",
          "group-has-[input:read-only]/field:bg-[linear-gradient(to_bottom,transparent_8px,var(--color-gms-field-disabled)_8px)]",
          "group-has-[[aria-readonly=true]]/field:bg-[linear-gradient(to_bottom,transparent_8px,var(--color-gms-field-disabled)_8px)]",
          // Owner 2026-11-10: on focus the 2 px ring would cross the label; the fill starts at 5 px while focused.
          "group-focus-within/field:bg-[linear-gradient(to_bottom,transparent_5px,var(--color-gms-surface)_5px)]",
          "group-focus-within/field:group-has-[[aria-invalid=true]]/field:bg-[linear-gradient(to_bottom,transparent_5px,var(--color-gms-danger-subtle)_5px)]",
          "group-focus-within/field:group-has-[input:read-only]/field:bg-[linear-gradient(to_bottom,transparent_5px,var(--color-gms-field-disabled)_5px)]",
          "group-focus-within/field:group-has-[[aria-readonly=true]]/field:bg-[linear-gradient(to_bottom,transparent_5px,var(--color-gms-field-disabled)_5px)]",
        )}
      >
        {label}
        {required && <span className="text-gms-danger"> *</span>}
      </span>
      <FieldInvalidContext.Provider value={Boolean(error)}>{children}</FieldInvalidContext.Provider>
      {error && <span className="mt-1 block pl-4 text-gms-label italic text-gms-danger">{tx(error)}</span>}
    </label>
  );
}

/** Shared field colors (fieldBoxClass / fieldFocusClass in components/ui/outlined-field.tsx); sizes stay as designed. */
const controlClass = cx(
  "w-full border border-gms-border bg-gms-surface text-gms-text transition-colors placeholder:text-gms-text-placeholder hover:border-gms-text-placeholder",
  "outline-none focus:border-gms-primary focus:ring-2 focus:ring-gms-primary/20",
  "disabled:cursor-not-allowed disabled:bg-gms-field-disabled disabled:text-gms-checkbox-readonly disabled:hover:border-gms-border",
  // Error look of the shared fields (fieldBoxClass): red border, light red fill; the Field label reads the same state.
  // Owner 2026-11-16: it stays red while focused (the primary focus colour no longer covers the error).
  "aria-[invalid=true]:border-gms-danger aria-[invalid=true]:bg-gms-danger-subtle aria-[invalid=true]:focus:border-gms-danger aria-[invalid=true]:focus:ring-gms-danger/20",
);
/**
 * Read-only look for inputs only: a <button> always matches :read-only, so this must not be in controlClass
 * (it made every enabled dropdown look disabled grey).
 */
/**
 * View mode (owner 2026-11-30): set by the read-only row panel and the "<Doc> Details" card. Empty values read as "-"
 * (numbers as "0") instead of a blank or an edit hint.
 */
const ViewModeContext = createContext(false);
/** QA 2026-11-30 (TC-13): field size — 52 px / radius 12 / padding 16 in forms; 48 px / radius 8 in compact panels. */
const controlSize = (compact?: boolean) => (compact ? "h-12 rounded-gms-md px-3 text-sm" : "h-[52px] rounded-[12px] px-4 text-sm");
export const ViewModeProvider = ViewModeContext.Provider;
export const useViewMode = () => useContext(ViewModeContext);
/** The text an empty field shows in view mode. */
export const viewEmpty = (inputMode?: string) => (inputMode === "decimal" || inputMode === "numeric" ? "0" : "-");

const readOnlyInputClass = "read-only:cursor-default read-only:bg-gms-field-disabled read-only:hover:border-gms-border read-only:focus:border-gms-border read-only:focus:ring-0";

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { compact?: boolean }>(
  function TextInput({ className, compact, ...props }, ref) {
    const invalid = useFieldInvalid(props["aria-invalid"]);
    const view = useViewMode();
    const tx = useDocText();
    return <input ref={ref} className={cx(controlClass, readOnlyInputClass, controlSize(compact), className)} {...props} placeholder={view ? viewEmpty(props.inputMode) : props.placeholder && tx(props.placeholder)} aria-invalid={invalid} />;
  },
);

/**
 * ช่องตัวเลข: กรองตัวอักษรออกก่อนส่งให้ react-hook-form (ห้ามกรอกตัวอักษร)
 * @param decimals จำนวนทศนิยมสูงสุด (0 = จำนวนเต็ม)
 */
export const NumberInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { compact?: boolean; decimals?: number; suffix?: string }>(
  function NumberInput({ decimals = 2, onChange, onKeyDown, className, suffix, ...props }, ref) {
    const inner = useRef<HTMLInputElement | null>(null);
    const view = useViewMode();
    const tx = useDocText();
    const setRef = (el: HTMLInputElement | null) => {
      inner.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    };
    // Owner 2026-12-01: number fields carry ↑ / ↓ arrows inside the box (and the arrow keys step too).
    const step = (direction: 1 | -1) => {
      const el = inner.current;
      if (!el || el.disabled || el.readOnly) return;
      const next = stepNumber(el.value, direction, { decimals, step: props.step, min: props.min, max: props.max });
      if (next === el.value) return;
      setValue(el, next);
    };
    return (
      <div className="group/number relative w-full">
        <TextInput
          ref={setRef}
          inputMode={decimals === 0 ? "numeric" : "decimal"}
          autoComplete="off"
          // Owner 2026-12-15: a one-character unit (%) needs only 56 px on the right (arrows + unit); the 80 px kept for a
          // currency code left no room for the typed digits in the narrow Tax % box.
          // Owner 2026-12-17: a read-only / view box never shows the arrows, so it keeps only the normal padding and a narrow
          // table cell still has room for the number (Load / Merge result Pcs).
          // Owner 2026-12-17: a 2–3 letter unit (currency code) needs 68 px (arrows 36 + code + gap), not 80, so amounts in
          // narrow boxes (Summary Value Other Charge) stay visible.
          className={cx("peer text-right tabular-nums", suffix ? (suffix.length <= 1 ? "pr-14" : suffix.length <= 3 ? "pr-[68px]" : "pr-20") : props.readOnly || view ? "pr-3" : "pr-9", className)}
          onChange={(e) => {
            const clean = sanitizeDecimal(e.target.value, decimals);
            if (clean !== e.target.value) e.target.value = clean;
            onChange?.(e);
          }}
          onKeyDown={(e) => {
            onKeyDown?.(e);
            if (e.defaultPrevented || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
            e.preventDefault();
            step(e.key === "ArrowUp" ? 1 : -1);
          }}
          {...props}
        />
        {/* Owner 2026-10-27: the unit (%, currency code) sits inside the box, left of the arrows. Owner 2026-12-17: no clear
            button (ⓧ) — the arrows are the field's only actions. */}
        {suffix && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-9 flex items-center text-sm text-[#6B7480]">{suffix}</span>}
        {/* Owner 2026-12-16 (item 16): the arrows show only while the user works with the field — hovering or focused. */}
        {!view && (
          <span
            data-number-stepper
            className="invisible absolute inset-y-0 right-2 flex flex-col items-center justify-center group-focus-within/number:visible group-hover/number:visible peer-disabled:hidden peer-read-only:hidden"
          >
            <button type="button" tabIndex={-1} aria-label={tx("Increase")} onMouseDown={(e) => e.preventDefault()} onClick={() => step(1)} className="flex h-4 w-5 items-center justify-center rounded text-[#637381] hover:bg-[#F3F4F5] hover:text-[#1C252E]">
              <ChevronUp className="size-3.5" />
            </button>
            <button type="button" tabIndex={-1} aria-label={tx("Decrease")} onMouseDown={(e) => e.preventDefault()} onClick={() => step(-1)} className="flex h-4 w-5 items-center justify-center rounded text-[#637381] hover:bg-[#F3F4F5] hover:text-[#1C252E]">
              <ChevronDown className="size-3.5" />
            </button>
          </span>
        )}
      </div>
    );
  },
);

/** Sets an input's value through the native setter so React (and react-hook-form) see a normal input change. */
function setValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const places = (text: string) => (text.includes(".") ? text.split(".")[1].length : 0);
const asNumber = (value: unknown) => (value === undefined || value === "" || value === "any" ? undefined : Number(value));
/** One arrow step of a number field: +/- step (1 by default), clamped to min (0 by default) / max, at most `decimals` places. */
export function stepNumber(current: string, direction: 1 | -1, limits: { decimals: number; step?: unknown; min?: unknown; max?: unknown }): string {
  const stepBy = asNumber(limits.step) || 1;
  const min = asNumber(limits.min) ?? 0;
  const max = asNumber(limits.max);
  const value = current.replace(/,/g, "");
  const base = value === "" || Number.isNaN(Number(value)) ? 0 : Number(value);
  let next = base + direction * stepBy;
  if (next < min) next = min;
  if (max !== undefined && next > max) next = max;
  const digits = Math.min(limits.decimals, Math.max(places(value), places(String(stepBy))));
  return next.toFixed(digits);
}

/** กล่องสีเทาแสดงค่าอย่างเดียว (กรอกไม่ได้) */
export function ReadonlyBox({ value, placeholder = "—", compact }: { value?: string; placeholder?: string; compact?: boolean }) {
  const view = useViewMode();
  const tx = useDocText();
  if (view) placeholder = "-";
  return (
    <div
      aria-readonly="true"
      className={cx(
        "flex w-full cursor-not-allowed items-center border border-gms-border bg-gms-field-disabled",
        // Same size as the inputs beside it (owner 2026-11-30, QA TC-13).
        controlSize(compact),
        value ? "text-gms-text" : "text-gms-text-placeholder",
      )}
    >
      <span className="truncate">{value || tx(placeholder)}</span>
    </div>
  );
}

export type Option = { value: string; label: string };

/** Dropdown แบบ custom (ตามดีไซน์) — keyboard: ↑ ↓ Enter Esc */
export function SelectMenu({
  value,
  onChange,
  options,
  placeholder = "Select",
  disabled,
  compact,
  invalid,
  className,
  onOpen,
  portal,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly Option[];
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  invalid?: boolean;
  className?: string;
  /** Called each time the list opens (e.g. to fetch the latest options). */
  onOpen?: () => void;
  /**
   * Render the list on document.body, fixed under the button (or above it when the window has less room below), so a
   * scrolling or clipped container such as a table never hides it. Closes when anything scrolls behind it.
   */
  portal?: boolean;
}) {
  const view = useViewMode();
  const tx = useDocText();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const listId = useId();
  const selected = options.find((o) => o.value === value);
  const isInvalid = useFieldInvalid(invalid);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !portal) return undefined;
    const button = rootRef.current;
    if (!button) return undefined;
    // In the page's CSS pixels (0.8 zoom at 1024–1279 px, lib/viewport).
    const zoom = pageZoom();
    setPlace(menuPlace(cssRect(button.getBoundingClientRect(), zoom), viewportHeight(zoom)));
    const onScroll = (e: Event) => {
      if (!listRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, portal]);

  const openMenu = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
    onOpen?.();
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Escape") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return openMenu();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + options.length) % options.length);
    }
    if ((e.key === "Enter" || e.key === " ") && open) {
      e.preventDefault();
      choose(active);
    }
  };

  return (
    <div ref={rootRef} className={cx("relative", className)}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        aria-invalid={isInvalid}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={cx(
          controlClass,
          "flex items-center justify-between gap-2 text-left",
          controlSize(compact),
          open && !isInvalid && "border-gms-primary ring-2 ring-gms-primary/20",
          isInvalid && "border-gms-danger bg-gms-danger-subtle",
          isInvalid && open && "ring-2 ring-gms-danger/20",
        )}
      >
        <span className={cx("truncate", !selected && !view && "text-gms-text-placeholder")}>{selected?.label ?? (view ? "-" : tx(placeholder))}</span>
        <ChevronDown className={cx("size-4 shrink-0 transition-transform", open && "rotate-180", disabled ? "text-gms-checkbox-readonly" : "text-gms-text")} />
      </button>
      {open && (!portal || place) && (() => {
        const list = (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          // อยู่ใน <label> ของ Field: กันไม่ให้ label ส่ง click กลับไปเปิด dropdown ซ้ำ
          onClick={(e) => e.preventDefault()}
          style={portal && place ? { position: "fixed", left: place.left, width: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight } : undefined}
          data-placement={portal ? place?.placement : undefined}
          className={cx(
            "max-h-64 overflow-y-auto rounded-gms-lg border border-gms-border bg-gms-surface py-2 shadow-gms-overlay",
            portal ? "z-[60]" : "absolute right-0 left-0 z-30 mt-2",
          )}
        >
          {options.length === 0 && <li className="px-5 py-2.5 text-sm text-gms-text-placeholder">{tx("No options")}</li>}
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
              className={cx(
                "flex cursor-pointer items-center justify-between gap-2 px-5 py-2.5 text-[length:calc(15px+var(--gms-text-step))] text-gms-text",
                i === active && "bg-gms-surface-sunken",
                o.value === value && "font-medium",
              )}
            >
              <span className="truncate">{o.label}</span>
              {o.value === value && <Check className="size-4 shrink-0 text-gms-primary" />}
            </li>
          ))}
        </ul>
        );
        return portal ? createPortal(list, document.body) : list;
      })()}
    </div>
  );
}

/** A portalled SelectMenu list: below the button, or above it when the window has less room below. */
export type MenuPlace = { placement: "below" | "above"; left: number; width: number; top?: number; bottom?: number; maxHeight: number };
const MENU_GAP = 8;
const MENU_MAX_HEIGHT = 256;

export function menuPlace(rect: Pick<DOMRect, "top" | "bottom" | "left" | "width">, viewportHeight: number): MenuPlace {
  const below = viewportHeight - rect.bottom - MENU_GAP * 2;
  const above = rect.top - MENU_GAP * 2;
  if (below >= MENU_MAX_HEIGHT || below >= above) {
    return { placement: "below", left: rect.left, width: rect.width, top: rect.bottom + MENU_GAP, maxHeight: Math.max(0, Math.min(MENU_MAX_HEIGHT, below)) };
  }
  return { placement: "above", left: rect.left, width: rect.width, bottom: viewportHeight - rect.top + MENU_GAP, maxHeight: Math.min(MENU_MAX_HEIGHT, above) };
}

/** Rows shown at once; typing narrows the rest. */
const AUTOCOMPLETE_VISIBLE_MAX = 100;

/** Suggestions for typed text: every option until the user types, then those containing it (any case). */
export function autocompleteMatches(options: readonly Option[], query: string | null): readonly Option[] {
  const needle = (query ?? "").trim().toLowerCase();
  return needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options;
}

/**
 * Text field with suggestions, styled like SelectMenu (owner 2026-11-02, Stone Code): type freely or pick a
 * suggestion. Opening it lists every option; typing filters them (contains, any case).
 */
export function AutocompleteInput({
  value,
  onChange,
  options,
  placeholder = "Select",
  disabled,
  readOnly,
  compact,
  invalid,
  maxLength,
  onOpen,
  className,
}: {
  value: string;
  /** Called with typed text and with a chosen suggestion. */
  onChange: (value: string) => void;
  options: readonly Option[];
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  compact?: boolean;
  invalid?: boolean;
  maxLength?: number;
  /** Called each time the list opens (e.g. to fetch the latest options). */
  onOpen?: () => void;
  className?: string;
}) {
  const view = useViewMode();
  const tx = useDocText();
  const [open, setOpen] = useState(false);
  /** null = list everything (just opened); text = filter by what was typed. */
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const inactive = disabled || readOnly;
  const isInvalid = useFieldInvalid(invalid);

  const matches = autocompleteMatches(options, query);
  const visible = matches.slice(0, AUTOCOMPLETE_VISIBLE_MAX);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const openList = () => {
    if (inactive || open) return;
    setQuery(null);
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
    onOpen?.();
  };
  const choose = (option: Option | undefined) => {
    if (option) onChange(option.value);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return openList();
      const step = e.key === "ArrowDown" ? 1 : -1;
      if (visible.length > 0) setActive((i) => (i + step + visible.length) % visible.length);
    }
    if (e.key === "Enter" && open) {
      e.preventDefault();
      choose(visible[active]);
    }
  };

  return (
    <div ref={rootRef} className={cx("relative", className)}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-invalid={isInvalid}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        placeholder={view ? "-" : tx(placeholder)}
        value={value}
        onClick={openList}
        onChange={(e) => {
          onChange(e.target.value);
          setQuery(e.target.value);
          setActive(0);
          if (!open) {
            setOpen(true);
            onOpen?.();
          }
        }}
        onKeyDown={onKeyDown}
        className={cx(
          controlClass,
          readOnlyInputClass,
          controlSize(compact),
          "pr-10",
          open && (isInvalid ? "ring-2 ring-gms-danger/20" : "border-gms-primary ring-2 ring-gms-primary/20"),
        )}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        disabled={inactive}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (open) return setOpen(false);
          inputRef.current?.focus();
          openList();
        }}
        className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center disabled:cursor-not-allowed"
      >
        <ChevronDown className={cx("size-4 shrink-0 transition-transform", open && "rotate-180", inactive ? "text-gms-checkbox-readonly" : "text-gms-text")} />
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          // อยู่ใน <label> ของ Field: กันไม่ให้ label ส่ง click กลับไปเปิดซ้ำ
          onClick={(e) => e.preventDefault()}
          className="absolute right-0 left-0 z-30 mt-2 max-h-64 overflow-y-auto rounded-gms-lg border border-gms-border bg-gms-surface py-2 shadow-gms-overlay"
        >
          {visible.length === 0 && <li className="px-5 py-2.5 text-sm text-gms-text-placeholder">{tx("No matches")}</li>}
          {visible.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(o)}
              className={cx(
                "flex cursor-pointer items-center justify-between gap-2 px-5 py-2.5 text-[length:calc(15px+var(--gms-text-step))] text-gms-text",
                i === active && "bg-gms-surface-sunken",
                o.value === value && "font-medium",
              )}
            >
              <span className="truncate">{o.label}</span>
              {o.value === value && <Check className="size-4 shrink-0 text-gms-primary" />}
            </li>
          ))}
          {matches.length > visible.length && (
            <li aria-hidden className="border-t border-gms-border px-5 py-2 text-xs text-gms-text-placeholder italic">
              {tx(`Showing ${visible.length} of ${matches.length} — keep typing to narrow`)}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * English dd/mm/yyyy date field bound to react-hook-form by name (value stays ISO). `notBefore` names the date it
 * may not precede (Due Date → Doc Date, owner 2026-10-29): earlier days are greyed out in the calendar, and a typed
 * earlier date shows the error at once, not only on Save; it clears when either date is fixed.
 */
export function FormDateInput<T extends FieldValues = FieldValues>({ name, compact, notBefore }: { name: Path<T>; compact?: boolean; notBefore?: Path<T> }) {
  const { control, setError, clearErrors } = useFormContext<T>();
  const { field: { ref, ...field }, fieldState } = useController({ control, name });
  const watched = useWatch({ control, name: notBefore ?? name }) as string | undefined;
  const min = notBefore ? (watched ?? "") : "";
  const value = (field.value as string | undefined) ?? "";
  const errorMessage = fieldState.error?.message;
  const invalid = useFieldInvalid(fieldState.error ? true : undefined);
  useEffect(() => {
    if (!notBefore) return;
    if (isBeforeDate(value, min)) {
      if (errorMessage !== DUE_BEFORE_DOC_MESSAGE) setError(name, { type: "before_doc_date", message: DUE_BEFORE_DOC_MESSAGE });
    } else if (errorMessage === DUE_BEFORE_DOC_MESSAGE) {
      clearErrors(name);
    }
  }, [notBefore, min, value, errorMessage, name, setError, clearErrors]);
  return (
    <DateInput
      ref={ref}
      name={field.name}
      value={value}
      min={min || undefined}
      onChange={field.onChange}
      onBlur={field.onBlur}
      aria-invalid={invalid}
      className={cx(controlClass, readOnlyInputClass, controlSize(compact))}
    />
  );
}

/**
 * The same date control as FormDateInput (dd/mm/yyyy, calendar icon, field look) for pages that keep their own form
 * state instead of react-hook-form (stock-adjustment).
 */
export const DateBox = forwardRef<HTMLInputElement, DateInputProps & { compact?: boolean }>(function DateBox({ compact, className, ...props }, ref) {
  const invalid = useFieldInvalid(props["aria-invalid"]);
  return <DateInput ref={ref} {...props} aria-invalid={invalid} className={cx(controlClass, readOnlyInputClass, controlSize(compact), className)} />;
});

/** SelectMenu ที่ผูกกับ react-hook-form ผ่าน name */
export function FormSelect<T extends FieldValues = FieldValues>({
  name,
  onValueChange,
  ...props
}: Omit<Parameters<typeof SelectMenu>[0], "value" | "onChange"> & { name: Path<T>; onValueChange?: (value: string) => void }) {
  const { control } = useFormContext<T>();
  const { field, fieldState } = useController({ control, name });
  return (
    <SelectMenu
      {...props}
      invalid={props.invalid ?? (fieldState.error ? true : undefined)}
      value={(field.value as string | undefined) ?? ""}
      onChange={(v) => {
        field.onChange(v);
        onValueChange?.(v);
      }}
    />
  );
}

export function Checkbox({ label, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) {
  return (
    <label className={cx("inline-flex cursor-pointer items-center gap-3 text-[length:calc(15px+var(--gms-text-step))] text-[#1C252E]", className)}>
      <input type="checkbox" className="size-5 cursor-pointer rounded border-[#D5DADF] accent-[#0E5E63] disabled:cursor-not-allowed" {...props} />
      {label}
    </label>
  );
}

/**
 * `lot` (owner 2026-12-11): no badge any more — plain IBM Plex Sans Thai 14 px / 20 px, weight 500, #1C252E, the same as
 * the Lot in the From Stock picker (`PickerLotText`). Used by every transaction item table.
 */
export function Badge({ children, variant = "neutral" }: { children: ReactNode; variant?: "neutral" | "lot" }) {
  if (variant === "lot") return <span className="font-sans text-sm leading-5 font-medium text-[#1C252E]">{children}</span>;
  return (
    <span
      className={cx(
        "inline-flex items-center rounded px-1.5 py-0.5 text-xs bg-[#EEF0F2] font-medium text-[#1C252E]",
      )}
    >
      {children}
    </span>
  );
}

export function SidePanel({
  title,
  subtitle,
  onClose,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const tx = useDocText();
  return (
    <section className={cx("flex flex-col overflow-hidden rounded-2xl border border-[#E3E6EA] bg-white shadow-xl", className)}>
      <header className="flex items-start justify-between border-b border-[#E3E6EA] px-5 py-5">
        <div>
          <h2 className="text-lg font-medium text-[#1C252E]">{tx(title)}</h2>
          {subtitle && <p className="mt-1 text-sm text-[#6B7480]">{tx(subtitle)}</p>}
        </div>
        <IconButton label={tx("Close")} onClick={onClose} className="rounded-full bg-[#F6F7F8]">
          <X className="size-4" />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

/** Page-level toast (setToast pages): the shared Toast Kit toast, shown in the shell's stack (components/ui/toast). */
export { Toast } from "@/components/ui/toast";

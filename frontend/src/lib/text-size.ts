/** Text size (owner 2026-12-24): a per-computer choice kept in localStorage; no backend. */
export const TEXT_SIZES = ["small", "medium", "large"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const DEFAULT_TEXT_SIZE: TextSize = "small";
export const TEXT_SIZE_STORAGE_KEY = "gms.textSize";

export function isTextSize(value: unknown): value is TextSize {
  return typeof value === "string" && (TEXT_SIZES as readonly string[]).includes(value);
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // storage blocked
  }
}

/** The saved size; a missing, invalid or unreadable value is Small. */
export function readTextSize(storage: StorageLike | null = defaultStorage()): TextSize {
  try {
    const value = storage?.getItem(TEXT_SIZE_STORAGE_KEY);
    return isTextSize(value) ? value : DEFAULT_TEXT_SIZE;
  } catch {
    return DEFAULT_TEXT_SIZE;
  }
}

/** Saves the size (best effort) and sets html[data-text-size]. */
export function saveTextSize(size: TextSize, storage: StorageLike | null = defaultStorage(), root?: HTMLElement | null): void {
  try {
    storage?.setItem(TEXT_SIZE_STORAGE_KEY, size);
  } catch {
    /* storage full or blocked: the size still applies for this visit */
  }
  const target = root ?? (typeof document === "undefined" ? null : document.documentElement);
  target?.setAttribute("data-text-size", size);
}

/** Inline script for the root layout: sets the attribute before first paint so there is no flash. */
export const TEXT_SIZE_INIT_SCRIPT = `try{var s=localStorage.getItem(${JSON.stringify(TEXT_SIZE_STORAGE_KEY)});document.documentElement.setAttribute("data-text-size",s==="medium"||s==="large"?s:"small")}catch(e){document.documentElement.setAttribute("data-text-size","small")}`;

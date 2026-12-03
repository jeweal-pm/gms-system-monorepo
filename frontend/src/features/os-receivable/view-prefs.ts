/**
 * O/S Receivable Customize view (FE-OR-009, Q-OR-15): which optional parts of the table are shown, kept per browser.
 * Document, Customer, Due date, Amount and Balance are always shown. Storage failures never break the page: the in-memory
 * copy keeps the visit consistent (same rule as the Aging Stock / Stock Card view stores).
 */
export const VIEW_COLUMNS = [
  { key: "date", label: "Date" },
  { key: "lines", label: "Line summary" },
  { key: "received", label: "Received" },
  { key: "status", label: "Status" },
] as const;
export type ViewColumn = (typeof VIEW_COLUMNS)[number]["key"];
export type ViewPrefs = { hidden: ViewColumn[] };

/** Always shown, greyed in the panel. */
export const LOCKED_COLUMNS = ["Document", "Customer", "Due date", "Amount", "Balance"] as const;

export const VIEW_STORAGE_KEY = "gms.os-receivable.view.v1";
export const DEFAULT_VIEW: ViewPrefs = Object.freeze({ hidden: [] }) as ViewPrefs;

const VIEW_KEYS: ReadonlySet<string> = new Set(VIEW_COLUMNS.map((column) => column.key));
const orderColumns = (keys: readonly ViewColumn[]) => VIEW_COLUMNS.map((column) => column.key).filter((key) => keys.includes(key));

/** Stored JSON → prefs. Unknown keys are dropped and anything malformed gives the defaults. */
export function parseViewPrefs(raw: string | null): ViewPrefs {
  if (!raw) return DEFAULT_VIEW;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return DEFAULT_VIEW;
    const { hidden } = value as { hidden?: unknown };
    const keys = Array.isArray(hidden) ? hidden.filter((key): key is ViewColumn => typeof key === "string" && VIEW_KEYS.has(key)) : [];
    return { hidden: orderColumns([...new Set(keys)]) };
  } catch {
    return DEFAULT_VIEW;
  }
}

export const serializeViewPrefs = (prefs: ViewPrefs) => JSON.stringify({ hidden: prefs.hidden });
export const isShown = (prefs: ViewPrefs, key: ViewColumn) => !prefs.hidden.includes(key);

export function setColumnShown(prefs: ViewPrefs, key: ViewColumn, shown: boolean): ViewPrefs {
  return { hidden: shown ? prefs.hidden.filter((entry) => entry !== key) : orderColumns([...prefs.hidden, key]) };
}

export const hideAllColumns = (): ViewPrefs => ({ hidden: VIEW_COLUMNS.map((column) => column.key) });
export const showAllColumns = (): ViewPrefs => ({ hidden: [] });

export function viewLists(prefs: ViewPrefs) {
  return {
    shown: VIEW_COLUMNS.filter((column) => !prefs.hidden.includes(column.key)),
    hidden: VIEW_COLUMNS.filter((column) => prefs.hidden.includes(column.key)),
  };
}

/** Per-browser storage with a memory fallback. `read` returns a stable object until the stored text changes. */
export function createViewStore(storage: () => Pick<Storage, "getItem" | "setItem"> | undefined) {
  let memory: string | null = null;
  let cachedRaw: string | null | undefined;
  let cached: ViewPrefs = DEFAULT_VIEW;
  const listeners = new Set<() => void>();
  const readRaw = () => {
    try {
      const stored = storage()?.getItem(VIEW_STORAGE_KEY);
      if (stored !== null && stored !== undefined) return stored;
    } catch {
      // Storage blocked: the in-memory copy keeps this visit consistent.
    }
    return memory;
  };
  return {
    read(): ViewPrefs {
      const raw = readRaw();
      if (raw !== cachedRaw) {
        cachedRaw = raw;
        cached = parseViewPrefs(raw);
      }
      return cached;
    },
    write(prefs: ViewPrefs) {
      memory = serializeViewPrefs(prefs);
      try {
        storage()?.setItem(VIEW_STORAGE_KEY, memory);
      } catch {
        // Not persisted; the memory copy is used until the page reloads.
      }
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

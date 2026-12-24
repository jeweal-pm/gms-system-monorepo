/**
 * FE-EP-002 settings model (ui-spec "Settings model", "Persistence", Q-EP-03/05): a print target's column and
 * INCLUDE options with their defaults, the settings reducer (Select all / Reset / toggles / paper) and the per user,
 * per target persistence in localStorage. ROWS is never stored.
 */

export type Variant = "document" | "report" | "fixed";
export type Paper = "A4" | "LETTER";
export type Orientation = "portrait" | "landscape";

/** `group` / `name`: the two parts of a grouped label ("Balance" + "Pcs"), so each part can be translated. */
export type ColumnOption = { key: string; label: string; on: boolean; locked?: boolean; group?: string; name?: string };
export type IncludeOption = { key: string; label: string; description: string; on: boolean };

export type TargetDef = {
  /** Print target key (= printContext target, persistence key). */
  id: string;
  variant: Variant;
  columns: readonly ColumnOption[];
  include: readonly IncludeOption[];
  orientation?: Orientation;
};

export type ExportSettings = {
  columns: readonly string[];
  include: readonly string[];
  paper: Paper;
  orientation: Orientation;
};

export function defaultSettings(target: TargetDef): ExportSettings {
  return {
    columns: target.columns.filter((column) => column.on || column.locked).map((column) => column.key),
    include: target.include.filter((option) => option.on).map((option) => option.key),
    paper: "A4",
    orientation: target.orientation ?? "portrait",
  };
}

export type SettingsAction =
  | { type: "column"; key: string }
  | { type: "include"; key: string }
  | { type: "selectAll" }
  | { type: "reset" }
  | { type: "paper"; paper: Paper }
  | { type: "orientation"; orientation: Orientation };

/** Keeps the target's order; a locked column can't be unticked. */
export function settingsReducer(target: TargetDef, state: ExportSettings, action: SettingsAction): ExportSettings {
  switch (action.type) {
    case "column": {
      const column = target.columns.find((option) => option.key === action.key);
      if (!column || column.locked) return state;
      const on = new Set(state.columns);
      if (on.has(action.key)) on.delete(action.key);
      else on.add(action.key);
      return { ...state, columns: target.columns.filter((option) => on.has(option.key)).map((option) => option.key) };
    }
    case "include": {
      if (!target.include.some((option) => option.key === action.key)) return state;
      const on = new Set(state.include);
      if (on.has(action.key)) on.delete(action.key);
      else on.add(action.key);
      return { ...state, include: target.include.filter((option) => on.has(option.key)).map((option) => option.key) };
    }
    case "selectAll":
      return { ...state, columns: target.columns.map((option) => option.key) };
    case "reset":
      return { ...defaultSettings(target), paper: state.paper, orientation: state.orientation };
    case "paper":
      return { ...state, paper: action.paper };
    case "orientation":
      return { ...state, orientation: action.orientation };
  }
}

/** "11 of 13" (the COLUMNS counter, also part of the legend for screen readers). */
export const columnCounter = (target: TargetDef, settings: ExportSettings) => `${settings.columns.length} of ${target.columns.length}`;

/**
 * INCLUDE options that apply now: `disabled` options (e.g. Terms & conditions without Company Profile terms) are unticked and
 * left out of the effective set, whatever was remembered.
 */
export function effectiveInclude(settings: ExportSettings, disabled: Readonly<Record<string, string>> = {}): Set<string> {
  return new Set(settings.include.filter((key) => !disabled[key]));
}

// ---- persistence (Q-EP-03) ----

export const storageKey = (userId: string, targetId: string) => `gms.export-print.v1.${userId}.${targetId}`;

export type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

/** A stored value → settings for the target: unknown keys dropped, locked columns kept, anything corrupt → defaults. */
export function sanitizeSettings(target: TargetDef, raw: unknown): ExportSettings {
  const fallback = defaultSettings(target);
  if (typeof raw !== "object" || raw === null) return fallback;
  const value = raw as Partial<Record<keyof ExportSettings, unknown>>;
  const keys = (list: unknown) => (Array.isArray(list) ? new Set(list.filter((key): key is string => typeof key === "string")) : null);
  const columns = keys(value.columns);
  const include = keys(value.include);
  return {
    columns: columns ? target.columns.filter((option) => option.locked || columns.has(option.key)).map((option) => option.key) : fallback.columns,
    include: include ? target.include.filter((option) => include.has(option.key)).map((option) => option.key) : fallback.include,
    paper: value.paper === "A4" || value.paper === "LETTER" ? value.paper : fallback.paper,
    orientation: value.orientation === "portrait" || value.orientation === "landscape" ? value.orientation : fallback.orientation,
  };
}

export function loadSettings(storage: (() => SettingsStorage | undefined) | undefined, userId: string | null | undefined, target: TargetDef): ExportSettings {
  if (!userId || !storage) return defaultSettings(target);
  try {
    const text = storage()?.getItem(storageKey(userId, target.id));
    return text ? sanitizeSettings(target, JSON.parse(text)) : defaultSettings(target);
  } catch {
    return defaultSettings(target);
  }
}

export function saveSettings(storage: (() => SettingsStorage | undefined) | undefined, userId: string | null | undefined, target: TargetDef, settings: ExportSettings): void {
  if (!userId || !storage) return;
  try {
    const { columns, include, paper, orientation } = settings;
    storage()?.setItem(storageKey(userId, target.id), JSON.stringify({ columns, include, paper, orientation }));
  } catch {
    // Blocked storage: settings live for this open only.
  }
}

export const browserStorage = (): SettingsStorage | undefined => (typeof window === "undefined" ? undefined : window.localStorage);

"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useDocumentAccess } from "../document-api";
import {
  countsInput,
  DEFAULT_FILTERS,
  listFields,
  selectionReducer,
  type DaybookConfig,
  type DaybookCountsInput,
  type DaybookFilters,
  type DaybookListFields,
  type SelectionAction,
} from "./model";

/**
 * daybook-filters S-05: the Daybook's filters and selection per page type, held in memory above the panel. They
 * survive closing / reopening the panel, a row editor, and opening another document of the same page; a reload or a
 * new browser tab starts from the defaults. Nothing goes to the URL or to storage.
 */
type Entry = { filters: DaybookFilters; selected: readonly string[] };
const INITIAL: Entry = { filters: DEFAULT_FILTERS, selected: [] };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();

export const daybookStore = {
  get: (key: string): Entry => entries.get(key) ?? INITIAL,
  set(key: string, next: Entry) {
    entries.set(key, next);
    listeners.forEach((listener) => listener());
  },
  /** Any filter change clears the selection (S-05). */
  setFilters(key: string, patch: Partial<DaybookFilters>) {
    const current = daybookStore.get(key);
    daybookStore.set(key, { filters: { ...current.filters, ...patch }, selected: [] });
  },
  dispatch(key: string, action: SelectionAction) {
    const current = daybookStore.get(key);
    const selected = selectionReducer(current.selected, action);
    if (selected !== current.selected) daybookStore.set(key, { ...current, selected });
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Tests only. */
  reset() {
    entries.clear();
  },
};

export type DaybookController = {
  config: DaybookConfig;
  /** The type's approval setting; unknown counts as ON. */
  requireApproval: boolean;
  filters: DaybookFilters;
  setFilters: (patch: Partial<DaybookFilters>) => void;
  selected: readonly string[];
  dispatch: (action: SelectionAction) => void;
  /** `<doc>.list` filter fields. */
  fields: DaybookListFields;
  /** `daybookCounts` input. */
  countsInput: DaybookCountsInput;
  /** False when every chip is off: the list is not asked and the panel shows the empty state. */
  enabled: boolean;
  /** `<leaf>:PRINT` (S-08); the server checks again. */
  canPrint: boolean;
};

/** Builds a controller from plain values (the hook below; tests). */
export function daybookController(
  config: DaybookConfig,
  entry: Entry,
  options: { requireApproval?: boolean; canPrint: boolean; now?: Date; setFilters?: (patch: Partial<DaybookFilters>) => void; dispatch?: (action: SelectionAction) => void },
): DaybookController {
  const requireApproval = options.requireApproval ?? true;
  const fields = listFields(entry.filters, config.partyKey, requireApproval, options.now);
  return {
    config,
    requireApproval,
    filters: entry.filters,
    setFilters: options.setFilters ?? ((patch) => daybookStore.setFilters(config.key, patch)),
    selected: entry.selected,
    dispatch: options.dispatch ?? ((action) => daybookStore.dispatch(config.key, action)),
    fields,
    countsInput: countsInput(entry.filters, config.partyKey, options.now),
    enabled: !fields.statuses || fields.statuses.length > 0,
    canPrint: options.canPrint,
  };
}

export function useDaybook(config: DaybookConfig, requireApproval: boolean | undefined): DaybookController {
  const entry = useSyncExternalStore(daybookStore.subscribe, () => daybookStore.get(config.key), () => INITIAL);
  const access = useDocumentAccess(config.leaf);
  const canPrint = Boolean(access?.print);
  return useMemo(() => daybookController(config, entry, { requireApproval, canPrint }), [config, entry, requireApproval, canPrint]);
}

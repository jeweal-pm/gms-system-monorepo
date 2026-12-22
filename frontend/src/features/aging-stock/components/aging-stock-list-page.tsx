"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pager } from "@/features/memo-outstanding-vendor/components/parts";
import { useDebouncedSearch } from "@/features/partner/hooks";
import { useExportPrint } from "@/features/export-print/components/use-export-print";
import type { ExportJob } from "@/features/export-print/model/job";
import { stamp } from "@/features/export-print/model/format";
import { exportOutputSchema, exportQuery, flatJob } from "@/features/export-print/targets/reports";
import { inventoryRequest } from "@/lib/inventory-client";
import { agingStockReport } from "@/features/export-print/targets/reports/stock-reports";
import { toQuery } from "../model";
import { DateRange, EmptyCard, ErrorBanner, LocationSelect, SearchBox, TableSkeleton, ToolIcons } from "@/features/stock-card/components/parts";
import { isPermissionDenied, loadErrorMessage, useAgingStockAccess, useAgingStockOptions, useAgingStockRows, useRefreshAgingStock } from "../api";
import {
  activeListSort,
  clearFilters,
  hasFilters,
  NO_ACCESS,
  pageToClamp,
  parseListState,
  printFilters,
  SEARCH_PLACEHOLDER,
  stateToSearch,
  toggleSort,
  withFilters,
  type ListState,
} from "../model";
import type { AgingRow } from "../types";
import { createViewStore, DEFAULT_VIEW, type ViewPrefs } from "../view-prefs";
import { AgingStockTable } from "./aging-stock-table";
import { CustomizeViewLayout } from "@/components/ui/customize-view";
import { AgingStockViewPanel } from "./view-panel";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";
import { useDocText } from "@/i18n/doc-text";
import { REPORT_CARD, REPORT_PAGE } from "@/features/trade-document/table-row";

const message = "p-10 text-gms-body text-gms-text-secondary";

/** One store per browser tab; blocked storage falls back to memory. */
let viewStore: ReturnType<typeof createViewStore> | undefined;
const store = () => (viewStore ??= createViewStore(() => (typeof window === "undefined" ? undefined : window.localStorage)));
const serverView = () => DEFAULT_VIEW;

/** `/report/aging-stock`: needs aging-stock VIEW (the server checks every call). */
export function AgingStockListPage() {
  const access = useAgingStockAccess();
  const tx = useDocText();
  if (!access) return <ReportListSkeleton />;
  if (!access.view) return <p className={message}>{tx(NO_ACCESS)}</p>;
  return <AgingStockList canPrint={access.print} canExcel={access.excel} canOpenLoad={access.loadView} />;
}

function AgingStockList({ canPrint, canExcel, canOpenLoad }: { canPrint: boolean; canExcel: boolean; canOpenLoad: boolean }) {
  const router = useRouter();
  const tx = useDocText();
  const pathname = usePathname();
  const params = useSearchParams();
  const state = useMemo(() => parseListState(params), [params]);
  const search = stateToSearch(state);
  const navigate = (next: ListState) => {
    const query = stateToSearch(next);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  // Search waits 300 ms after typing; the URL keeps the applied text.
  const [query, setQuery] = useState(state.q);
  const debounced = useDebouncedSearch(query);
  const latest = useRef({ state, navigate });
  useEffect(() => {
    latest.current = { state, navigate };
  });
  useEffect(() => {
    const current = latest.current;
    if (debounced !== current.state.q.trim()) current.navigate(withFilters(current.state, { q: debounced }));
  }, [debounced]);

  const prefs = useSyncExternalStore(store().subscribe, store().read, serverView);
  const setPrefs = (next: ViewPrefs) => store().write(next);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const customizeRef = useRef<HTMLButtonElement>(null);

  const page = useAgingStockRows(state, true);
  const options = useAgingStockOptions(true);
  const refreshAll = useRefreshAgingStock();
  const [refreshing, setRefreshing] = useState(false);
  const rows = useMemo(() => page.data?.items ?? [], [page.data]);
  const total = page.data?.total ?? 0;

  // A filter can leave fewer pages than the URL asks for: back to page 1 (URL replaced).
  const clamp = page.data ? pageToClamp(state.page, page.data.total, state.pageSize) : null;
  useEffect(() => {
    if (clamp !== null) latest.current.navigate({ ...latest.current.state, page: clamp });
  }, [clamp]);

  // Ticked rows belong to the list they were ticked on; another page or filter starts empty.
  const [selection, setSelection] = useState<{ scope: string; rows: ReadonlyMap<string, AgingRow> }>({ scope: search, rows: new Map() });
  const selected = useMemo(() => (selection.scope === search ? selection.rows : new Map<string, AgingRow>()), [selection, search]);
  const selectedKeys = useMemo(() => new Set(selected.keys()), [selected]);
  const toggle = (row: AgingRow) => {
    const next = new Map(selected);
    if (next.has(row.stockUuid)) next.delete(row.stockUuid);
    else next.set(row.stockUuid, row);
    setSelection({ scope: search, rows: next });
  };
  const togglePage = (checked: boolean) => setSelection({ scope: search, rows: checked ? new Map(rows.map((row) => [row.stockUuid, row])) : new Map() });

  // export-print FE-EP-008 / 010: Print opens Export / Print; Excel downloads the rows (S-11).
  const exporter = useExportPrint();
  const exportJob = (): ExportJob => flatJob(agingStockReport(), { selected: rows.filter((row) => selectedKeys.has(row.stockUuid)), page: rows, total: page.data?.total ?? null, fetchAll: (limit, signal) => inventoryRequest("/aging-stock/rows/export", { query: exportQuery(toQuery(state), limit), schema: exportOutputSchema, signal }).then((out) => out.rows as AgingRow[]) }, { filters: printFilters(state), asOf: page.data?.asOf ?? null, fileName: `aging-stock-${stamp(new Date())}` }) as ExportJob;
  const print = () => exporter.openPrint(exportJob());
  const excel = canExcel ? { onExcel: () => void exporter.exportExcel(exportJob()), busy: exporter.excelBusy, disabled: rows.length === 0 } : undefined;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };
  const resetFilters = () => {
    setQuery("");
    navigate(clearFilters(state));
  };

  if (isPermissionDenied(page.error) || isPermissionDenied(options.error)) return <p className={message}>{tx(NO_ACCESS)}</p>;

  const loadFailed = page.isError && !page.data;

  return (
    <div className={REPORT_PAGE}>
      <h1 className="text-gms-title font-medium text-gms-text-heading print:hidden">{tx("Aging Stock")}</h1>
      <CustomizeViewLayout panel={<AgingStockViewPanel open={customizeOpen} prefs={prefs} onChange={setPrefs} onClose={() => setCustomizeOpen(false)} returnFocus={customizeRef} />}>
        <div className={`${REPORT_CARD} print:hidden`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap items-start gap-2.5">
              <SearchBox value={query} onChange={setQuery} placeholder={SEARCH_PLACEHOLDER} label={SEARCH_PLACEHOLDER} />
              <LocationSelect value={state.location} locations={options.data?.locations} loading={options.isPending} onChange={(location) => navigate(withFilters(state, { location }))} />
              <DateRange from={state.from} to={state.to} onFrom={(from) => navigate(withFilters(state, { from }))} onTo={(to) => navigate(withFilters(state, { to }))} label="Load date" />
            </div>
            <ToolIcons
              customizeRef={customizeRef}
              customizeOpen={customizeOpen}
              onCustomize={() => setCustomizeOpen(true)}
              canPrint={canPrint}
              printDisabled={rows.length === 0}
              printLabel={selected.size > 0 ? "Print selected rows" : "Print current page"}
              onPrint={print}
              excel={excel}
              refreshing={refreshing}
              onRefresh={() => void refresh()}
            />
          </div>

          {loadFailed ? (
            <ErrorBanner message={loadErrorMessage(page.error)} onRetry={() => void refresh()} />
          ) : page.isPending ? (
            <TableSkeleton label="Loading aging stock" />
          ) : total === 0 ? (
            hasFilters(state) ? <EmptyCard message="No stock matches these filters." onClear={resetFilters} /> : <EmptyCard message="No stock to show." />
          ) : (
            <>
              <AgingStockTable
                rows={rows}
                page={state.page}
                pageSize={state.pageSize}
                prefs={prefs}
                sort={activeListSort(state)}
                onSort={(key) => navigate(toggleSort(state, activeListSort(state), key))}
                selected={selectedKeys}
                onToggle={toggle}
                onTogglePage={togglePage}
                canOpenLoad={canOpenLoad}
              />
              <Pager page={state.page} pageSize={state.pageSize} total={total} onPage={(next) => navigate({ ...state, page: next })} onPageSize={(pageSize) => navigate({ ...state, pageSize, page: 1 })} />
            </>
          )}
        </div>
      </CustomizeViewLayout>
      {exporter.element}
    </div>
  );
}

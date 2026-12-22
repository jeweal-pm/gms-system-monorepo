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
import { stockCardListReport } from "@/features/export-print/targets/reports/stock-reports";
import { toQuery } from "../model";
import { isPermissionDenied, loadErrorMessage, useRefreshStockCard, useStockCardAccess, useStockCardOptions, useStockCards } from "../api";
import {
  activeListSort,
  clearFilters,
  filterSummary,
  hasFilters,
  NO_ACCESS,
  pageToClamp,
  parseListState,
  stateToSearch,
  stockCardHref,
  toggleSort,
  withFilters,
  type ListState,
} from "../model";
import type { CardRow } from "../types";
import { createViewStore, DEFAULT_VIEW, rememberListSearch, type ViewPrefs } from "../view-prefs";
import { DateRange, EmptyCard, ErrorBanner, LocationSelect, SearchBox, TableSkeleton, ToolIcons } from "./parts";
import { StockCardTable } from "./stock-card-table";
import { CustomizeViewLayout } from "@/components/ui/customize-view";
import { StockCardViewPanel } from "./view-panel";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";
import { useDocText } from "@/i18n/doc-text";
import { REPORT_CARD, REPORT_PAGE } from "@/features/trade-document/table-row";

const message = "p-10 text-gms-body text-gms-text-secondary";

/** One store per browser tab; blocked storage falls back to memory. */
let viewStore: ReturnType<typeof createViewStore> | undefined;
const store = () => (viewStore ??= createViewStore(() => (typeof window === "undefined" ? undefined : window.localStorage)));
const serverView = () => DEFAULT_VIEW;

/** `/report/stock-movement/stock-card`: needs stock-card VIEW (the server checks every call). */
export function StockCardListPage() {
  const access = useStockCardAccess();
  const tx = useDocText();
  if (!access) return <ReportListSkeleton />;
  if (!access.view) return <p className={message}>{tx(NO_ACCESS)}</p>;
  return <StockCardList canPrint={access.print} canExcel={access.excel} />;
}

function StockCardList({ canPrint, canExcel }: { canPrint: boolean; canExcel: boolean }) {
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

  // "‹ Stock Card" on a detail page returns to these filters.
  useEffect(() => {
    rememberListSearch(search, window.sessionStorage);
  }, [search]);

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

  const cards = useStockCards(state, true);
  const options = useStockCardOptions(true);
  const refreshAll = useRefreshStockCard();
  const [refreshing, setRefreshing] = useState(false);
  const rows = useMemo(() => cards.data?.items ?? [], [cards.data]);
  const total = cards.data?.total ?? 0;

  // A filter can leave fewer pages than the URL asks for: back to page 1 (URL replaced).
  const clamp = cards.data ? pageToClamp(state.page, cards.data.total, state.pageSize) : null;
  useEffect(() => {
    if (clamp !== null) latest.current.navigate({ ...latest.current.state, page: clamp });
  }, [clamp]);

  // Ticked rows belong to the list they were ticked on; another page or filter starts empty (Q-SC-09).
  const [selection, setSelection] = useState<{ scope: string; rows: ReadonlyMap<string, CardRow> }>({ scope: search, rows: new Map() });
  const selected = useMemo(() => (selection.scope === search ? selection.rows : new Map<string, CardRow>()), [selection, search]);
  const selectedKeys = useMemo(() => new Set(selected.keys()), [selected]);
  const toggle = (row: CardRow) => {
    const next = new Map(selected);
    if (next.has(row.cardKey)) next.delete(row.cardKey);
    else next.set(row.cardKey, row);
    setSelection({ scope: search, rows: next });
  };

  // export-print FE-EP-008 / 010: Print opens Export / Print; Excel downloads the rows (S-11).
  const exporter = useExportPrint();
  const exportJob = (): ExportJob => flatJob(stockCardListReport(), { selected: rows.filter((row) => selectedKeys.has(row.cardKey)), page: rows, total: cards.data?.total ?? null, fetchAll: (limit, signal) => inventoryRequest("/stock-card/cards/export", { query: exportQuery(toQuery(state), limit), schema: exportOutputSchema, signal }).then((out) => out.rows as CardRow[]) }, { filters: filterSummary(state), asOf: cards.data?.asOf ?? null, fileName: `stock-card-${stamp(new Date())}` }) as ExportJob;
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

  if (isPermissionDenied(cards.error)) return <p className={message}>{tx(NO_ACCESS)}</p>;

  const loadFailed = cards.isError && !cards.data;

  return (
    <div className={REPORT_PAGE}>
      <h1 className="text-gms-title font-medium text-gms-text-heading print:hidden">{tx("Stock Card")}</h1>
      <CustomizeViewLayout panel={<StockCardViewPanel open={customizeOpen} prefs={prefs} onChange={setPrefs} onClose={() => setCustomizeOpen(false)} returnFocus={customizeRef} />}>
        <div className={`${REPORT_CARD} print:hidden`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap items-start gap-2.5">
              <SearchBox value={query} onChange={setQuery} placeholder="Search stone code, lot, vendor or stock ID" label="Search stone code, lot, vendor or stock ID" />
              <LocationSelect value={state.location} locations={options.data?.locations} loading={options.isPending} onChange={(location) => navigate(withFilters(state, { location }))} />
              <DateRange from={state.from} to={state.to} onFrom={(from) => navigate(withFilters(state, { from }))} onTo={(to) => navigate(withFilters(state, { to }))} label="Date range" />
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
            <ErrorBanner message={loadErrorMessage(cards.error)} onRetry={() => void refresh()} />
          ) : cards.isPending ? (
            <TableSkeleton label="Loading stock card" />
          ) : total === 0 ? (
            hasFilters(state) ? <EmptyCard message="No stock matches these filters." onClear={resetFilters} /> : <EmptyCard message="No stock to show." />
          ) : (
            <>
              <StockCardTable
                rows={rows}
                page={state.page}
                pageSize={state.pageSize}
                prefs={prefs}
                sort={activeListSort(state)}
                onSort={(key) => navigate(toggleSort(state, activeListSort(state), key))}
                selected={selectedKeys}
                onToggle={toggle}
                onOpen={(cardKey) => router.push(stockCardHref(cardKey))}
              />
              <Pager page={state.page} pageSize={state.pageSize} total={total} onPage={(page) => navigate({ ...state, page })} onPageSize={(pageSize) => navigate({ ...state, pageSize, page: 1 })} />
            </>
          )}
        </div>
      </CustomizeViewLayout>
      {exporter.element}
    </div>
  );
}

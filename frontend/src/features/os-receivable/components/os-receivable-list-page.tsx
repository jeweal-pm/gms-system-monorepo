"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { Pager } from "@/features/memo-outstanding-vendor/components/parts";
import { useExportPrint } from "@/features/export-print/components/use-export-print";
import type { ExportJob } from "@/features/export-print/model/job";
import { stamp } from "@/features/export-print/model/format";
import { exportOutputSchema, flatJob } from "@/features/export-print/targets/reports";
import { OS_RECEIVABLE, osSettlementReport, type SettlementRow } from "@/features/export-print/targets/reports/os-settlement";
import { inventoryRequest } from "@/lib/inventory-client";
import { exportQuery } from "@/features/export-print/targets/reports";
import { toQuery } from "../model";
import { useDebouncedSearch } from "@/features/partner/hooks";
import { EmptyCard, ErrorBanner, SearchBox, TableSkeleton, ToolIcons } from "@/features/stock-card/components/parts";
import { isPermissionDenied, loadErrorMessage, rangeFieldError, useOsReceivableAccess, useOsReceivableOptions, useOsReceivableRows, useRefreshOsReceivable, useSaleReceivables } from "../api";
import {
  activeSort,
  appliedRange,
  bangkokToday,
  clearFilters,
  EMPTY_FILTERED_TEXT,
  EMPTY_TEXT,
  hasFilters,
  NO_ACCESS,
  PAGE_TITLE,
  pageToClamp,
  parseListState,
  printFilters,
  rangeProblem,
  SEARCH_PLACEHOLDER,
  stateToSearch,
  toggleSort,
  withSelectedCustomers,
  withFilters,
  type ListState,
} from "../model";
import type { OsReceivableRow } from "../types";
import { createViewStore, DEFAULT_VIEW, type ViewPrefs } from "../view-prefs";
import { CustomerFilter, DueDateRange, StatusSelect } from "./filters";
import { SettleNowButton } from "@/features/settlement/components/settle-now-button";
import { ItemSelectionBar } from "@/features/trade-document/item-selection-bar";
import { PrintExcel } from "@/features/memo-outstanding-vendor/components/filter-bar";
import { RECEIVABLE_HREF } from "@/features/receivable/form";
import { OsReceivableTable } from "./os-receivable-table";
import { CustomizeViewLayout } from "@/components/ui/customize-view";
import { OsReceivableViewPanel } from "./view-panel";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";
import { useDocText } from "@/i18n/doc-text";
import { REPORT_CARD, REPORT_PAGE } from "@/features/trade-document/table-row";

const message = "p-10 text-gms-body text-gms-text-secondary";

/** One store per browser tab; blocked storage falls back to memory. */
let viewStore: ReturnType<typeof createViewStore> | undefined;
const store = () => (viewStore ??= createViewStore(() => (typeof window === "undefined" ? undefined : window.localStorage)));
const serverView = () => DEFAULT_VIEW;
/** Asia/Bangkok "today" for the presets; "" on the server so the first client render matches (no preset pressed). */
const noSubscribe = () => () => {};
const serverToday = () => "";

/** `/account/account-outstanding/receivable`: needs outstanding-receivable VIEW (the server checks every call). */
export function OsReceivableListPage() {
  const access = useOsReceivableAccess();
  const tx = useDocText();
  if (!access) return <ReportListSkeleton />;
  if (!access.view) return <p className={message}>{tx(NO_ACCESS)}</p>;
  return <OsReceivableList canPrint={access.print} canExcel={access.excel} canOpenSale={access.saleView} canOpenReceivable={access.receivableView} />;
}

function OsReceivableList({ canPrint, canExcel, canOpenSale, canOpenReceivable }: { canPrint: boolean; canExcel: boolean; canOpenSale: boolean; canOpenReceivable: boolean }) {
  const router = useRouter();
  const tx = useDocText();
  const pathname = usePathname();
  const params = useSearchParams();
  const nf = useNumberFormat();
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

  // While the date range shows a problem, no request is sent; the previous list stays (error-handling).
  const problem = rangeProblem(state.dueFrom, state.dueTo);
  const range = appliedRange(state);
  const today = useSyncExternalStore(noSubscribe, bangkokToday, serverToday);
  const page = useOsReceivableRows(state, problem === null);
  const options = useOsReceivableOptions(range, true);
  // Selected customers missing from another range's options stay listed (their last known entry) so they can be cleared.
  const [known, setKnown] = useState<{ data: typeof options.data; map: ReadonlyMap<string, NonNullable<typeof options.data>["customers"][number]> }>({ data: undefined, map: new Map() });
  if (options.data && options.data !== known.data) setKnown({ data: options.data, map: new Map([...known.map, ...options.data.customers.map((entry) => [entry.id, entry] as const)]) });
  const customersList = useMemo(() => withSelectedCustomers(options.data?.customers, state.customerIds, known.map), [options.data, state.customerIds, known.map]);
  const refreshAll = useRefreshOsReceivable();
  const [refreshing, setRefreshing] = useState(false);
  const rows = useMemo(() => page.data?.items ?? [], [page.data]);
  const total = page.data?.total ?? 0;
  const summary = page.data?.summary;

  // A filter can leave fewer pages than the URL asks for: back to page 1 (URL replaced).
  const clamp = page.data ? pageToClamp(state.page, page.data.total, state.pageSize) : null;
  useEffect(() => {
    if (clamp !== null) latest.current.navigate({ ...latest.current.state, page: clamp });
  }, [clamp]);

  // Ticked and opened rows belong to the list they were made on; another page or filter starts empty.
  const [selection, setSelection] = useState<{ scope: string; rows: ReadonlyMap<string, OsReceivableRow> }>({ scope: search, rows: new Map() });
  const selected = useMemo(() => (selection.scope === search ? selection.rows : new Map<string, OsReceivableRow>()), [selection, search]);
  const selectedKeys = useMemo(() => new Set(selected.keys()), [selected]);
  const toggle = (row: OsReceivableRow) => {
    const next = new Map(selected);
    if (next.has(row.saleId)) next.delete(row.saleId);
    else next.set(row.saleId, row);
    setSelection({ scope: search, rows: next });
  };
  const togglePage = (checked: boolean) => setSelection({ scope: search, rows: checked ? new Map(rows.map((row) => [row.saleId, row])) : new Map() });

  const [opened, setOpened] = useState<{ scope: string; ids: ReadonlySet<string> }>({ scope: search, ids: new Set() });
  const openIds = useMemo(() => (opened.scope === search ? opened.ids : new Set<string>()), [opened, search]);
  const toggleOpen = (saleId: string) => {
    const next = new Set(openIds);
    if (next.has(saleId)) next.delete(saleId);
    else next.add(saleId);
    setOpened({ scope: search, ids: next });
  };
  const openOnPage = rows.filter((row) => openIds.has(row.saleId)).map((row) => row.saleId);
  const history = useSaleReceivables(openOnPage);

  // export-print FE-EP-008 / 010: Print opens Export / Print (selected / page / all that match); Excel downloads.
  const exporter = useExportPrint();
  const toSettlement = (row: typeof rows[number]): SettlementRow => ({
    ...row,
    partyCode: row.customerCode,
    partyName: row.customerName,
    settled: row.received,
    history: openIds.has(row.saleId) ? history.data?.get(row.saleId)?.receivables.map((item) => ({ docNo: item.docNo, docDate: item.docDate, remark: item.remark, amount: item.receivedAmount, status: item.status })) : undefined,
  });
  const exportJob = (): ExportJob => {
    const companyCurrency = page.data?.summary.companyCurrency ?? options.data?.companyCurrency ?? null;
    const report = osSettlementReport(OS_RECEIVABLE, companyCurrency);
    const chosen = selected.size > 0 ? rows.filter((row) => selectedKeys.has(row.saleId)) : [];
    const totals = page.data?.summary;
    return flatJob(
      { ...report, hasCards: Boolean(totals) },
      { selected: chosen.map(toSettlement), page: rows.map(toSettlement), total: page.data?.total ?? null, fetchAll: (limit, signal) => inventoryRequest("/os-receivable/rows/export", { query: exportQuery(toQuery(state), limit), schema: exportOutputSchema, signal }).then((out) => (out.rows as OsReceivableRow[]).map(toSettlement)) },
      {
        filters: printFilters(state, customersList),
        cards: totals
          ? [
              { title: "Not settled", value: String(totals.counts.notSettled) },
              { title: "Overdue", value: String(totals.counts.overdue) },
              { title: "Due in 7 days", value: String(totals.counts.dueIn7Days) },
              { title: `Balance${totals.companyCurrency ? ` (${totals.companyCurrency})` : ""}`, value: nf.money(totals.totals.balance), tint: true },
            ]
          : null,
        asOf: totals?.asOf ?? null,
        fileName: `${OS_RECEIVABLE.id}-${stamp(new Date())}`,
      },
    ) as ExportJob;
  };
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

  let content;
  if (loadFailed) content = <ErrorBanner message={loadErrorMessage(page.error)} onRetry={() => void refresh()} />;
  else if (!page.data && problem) content = <EmptyCard message={problem} onClear={resetFilters} />;
  else if (page.isPending) content = <TableSkeleton label="Loading O/S Receivable" />;
  else if (total === 0) content = hasFilters(state) ? <EmptyCard message={EMPTY_FILTERED_TEXT} onClear={resetFilters} /> : <EmptyCard message={EMPTY_TEXT} />;
  else
    content = (
      <>
        {page.isError && <ErrorBanner message={loadErrorMessage(page.error)} onRetry={() => void refresh()} />}
        <OsReceivableTable
          rows={rows}
          page={state.page}
          pageSize={state.pageSize}
          prefs={prefs}
          sort={activeSort(state)}
          onSort={(key) => navigate(toggleSort(state, key))}
          selected={selectedKeys}
          onToggle={toggle}
          onTogglePage={togglePage}
          summary={summary}
          canOpenSale={canOpenSale}
          canOpenReceivable={canOpenReceivable}
          isOpen={(saleId) => openIds.has(saleId)}
          onToggleOpen={toggleOpen}
          receivables={history.data}
          receivablesLoading={history.isFetching}
          receivablesError={history.isError}
          onRetryReceivables={() => void history.refetch()}
          money={nf.money}
        />
        <Pager page={state.page} pageSize={state.pageSize} total={total} onPage={(next) => navigate({ ...state, page: next })} onPageSize={(pageSize) => navigate({ ...state, pageSize, page: 1 })} />
      </>
    );

  return (
    <div className={REPORT_PAGE}>
      <h1 className="text-gms-title font-medium text-gms-text-heading print:hidden">{tx(PAGE_TITLE)}</h1>
      <CustomizeViewLayout panel={<OsReceivableViewPanel open={customizeOpen} prefs={prefs} onChange={setPrefs} onClose={() => setCustomizeOpen(false)} returnFocus={customizeRef} />}>
        <div className={`${REPORT_CARD} print:hidden`}>
          {selected.size > 0 ? (
            // Owner 2026-12-16: ticked rows turn the filter row into the selection bar — n selected · Select all n matching ⇄
            // Deselect all n matching · Print · Excel · Receive Now · ✕.
            <ItemSelectionBar
              inline
              count={selected.size}
              total={rows.length}
              allSelected={rows.length > 0 && rows.every((row) => selected.has(row.saleId))}
              onSelectAll={() => togglePage(true)}
              onClear={() => togglePage(false)}
              labels={{ selectAll: `Select all ${rows.length} matching`, clear: `Deselect all ${rows.length} matching`, allCount: `${selected.size} selected` }}
              actions={
                <>
                  <PrintExcel canPrint={canPrint} printDisabled={false} onPrint={print} printLabel="Print selected rows" excel={excel} />
                  <span className="ml-2 inline-flex">
                    {canOpenReceivable && (
                      <SettleNowButton
                        rows={[...selected.values()]}
                        partyKey="customerId"
                        partyOf={(row) => row.customerId}
                        idOf={(row) => row.saleId}
                        settled={(row) => row.status === "SETTLED"}
                        noRate={(row) => row.amount === null}
                        href={RECEIVABLE_HREF}
                        copy={{ label: "Receive Now", party: "customer", documents: "sales", settledLabel: "Received" }}
                      />
                    )}
                  </span>
                </>
              }
            />
          ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap items-start gap-2">
              <SearchBox value={query} onChange={setQuery} placeholder={SEARCH_PLACEHOLDER} label={SEARCH_PLACEHOLDER} />
              <StatusSelect value={state.status} counts={summary?.counts} ranged={range !== null} onChange={(status) => navigate(withFilters(state, { status }))} />
              <CustomerFilter
                customers={customersList}
                loading={options.isPending}
                failed={options.isError}
                onRetry={() => void options.refetch()}
                selected={state.customerIds}
                onChange={(customerIds) => navigate(withFilters(state, { customerIds }))}
              />
              <DueDateRange dueFrom={state.dueFrom} dueTo={state.dueTo} today={today} serverProblem={rangeFieldError(page.error)} onChange={(patch) => navigate(withFilters(state, patch))} />
            </div>
            <div className="flex items-center gap-3">
              <ToolIcons
                customizeRef={customizeRef}
                customizeOpen={customizeOpen}
                onCustomize={() => setCustomizeOpen(true)}
                canPrint={canPrint}
                printDisabled={rows.length === 0}
                printLabel="Print current page"
                onPrint={print}
                excel={excel}
                refreshing={refreshing}
                onRefresh={() => void refresh()}
              />
            </div>
          </div>
          )}
          {content}
        </div>
      </CustomizeViewLayout>
      {exporter.element}
    </div>
  );
}

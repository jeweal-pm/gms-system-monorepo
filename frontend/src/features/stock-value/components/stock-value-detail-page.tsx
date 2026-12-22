"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { DateRange, EmptyCard, ErrorBanner, SearchBox, TableSkeleton, ToolIcons } from "@/features/stock-card/components/parts";
import { StockCardHeaderBlock, StockCardHeaderSkeleton } from "@/features/stock-card/components/stock-card-header";
import { Pager } from "@/features/memo-outstanding-vendor/components/parts";
import { useDebouncedSearch } from "@/features/partner/hooks";
import { useExportPrint } from "@/features/export-print/components/use-export-print";
import type { ExportJob } from "@/features/export-print/model/job";
import { stamp } from "@/features/export-print/model/format";
import { exportOutputSchema, exportQuery, flatJob } from "@/features/export-print/targets/reports";
import { inventoryRequest } from "@/lib/inventory-client";
import { stockValueDetailReport } from "@/features/export-print/targets/reports/stock-reports";
import { toQuery } from "../model";
import type { ValueTxn } from "../types";
import { isCardMissing, isPermissionDenied, loadErrorMessage, useStockValueAccess, useStockValueHeader, useStockValueTransactions } from "../api";
import {
  activeTxnSort,
  CARD_KEY_PATTERN,
  CARD_MISSING,
  cardName,
  clearFilters,
  filterSummary,
  hasFilters,
  NO_ACCESS,
  pageToClamp,
  parseTxnState,
  stateToSearch,
  toggleSort,
  TXN_ERROR,
  withFilters,
  type TxnState,
} from "../model";
import { BackLink } from "./back-link";
import { StockValueTransactionsTable } from "./stock-value-transactions-table";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";
import { useDocText } from "@/i18n/doc-text";
import { REPORT_CARD, REPORT_PAGE } from "@/features/trade-document/table-row";

const message = "p-10 text-gms-body text-gms-text-secondary";
const SEARCH_TEXT = "Search document no., stock ID or account";

/** `/report/stock-movement/stock-value/[cardKey]`: needs stock-value VIEW (the server checks every call). */
export function StockValueDetailPage({ cardKey }: { cardKey: string }) {
  const access = useStockValueAccess();
  const tx = useDocText();
  if (!access) return <ReportListSkeleton />;
  if (!access.view) return <p className={message}>{tx(NO_ACCESS)}</p>;
  // A malformed key is the same "no longer exists" as an unknown one; no request is sent for it.
  if (!CARD_KEY_PATTERN.test(cardKey)) return <CardMissing />;
  return <StockValueDetail cardKey={cardKey} canPrint={access.print} canExcel={access.excel} />;
}

function CardMissing() {
  const tx = useDocText();
  return (
    <div className="space-y-3 p-10">
      <p role="alert" className="text-gms-body text-gms-text-secondary">
        {tx(CARD_MISSING)}
      </p>
      <BackLink label="Back to Stock Value" />
    </div>
  );
}

function StockValueDetail({ cardKey, canPrint, canExcel }: { cardKey: string; canPrint: boolean; canExcel: boolean }) {
  const router = useRouter();
  const tx = useDocText();
  const pathname = usePathname();
  const params = useSearchParams();
  const state = useMemo(() => parseTxnState(params), [params]);
  const navigate = (next: TxnState) => {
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

  const header = useStockValueHeader(cardKey, true);
  const txn = useStockValueTransactions(cardKey, state, true);
  const rows = useMemo(() => txn.data?.items ?? [], [txn.data]);
  const total = txn.data?.total ?? 0;

  const clamp = txn.data ? pageToClamp(state.page, txn.data.total, state.pageSize) : null;
  useEffect(() => {
    if (clamp !== null) latest.current.navigate({ ...latest.current.state, page: clamp });
  }, [clamp]);

  // export-print FE-EP-008 / 010: Print opens Export / Print; Excel downloads the rows (S-11).
  const exporter = useExportPrint();
  const exportJob = (): ExportJob => flatJob(stockValueDetailReport(header.data!), { selected: [], page: rows, total: txn.data?.total ?? null, fetchAll: (limit, signal) => inventoryRequest(`/stock-value/cards/${encodeURIComponent(cardKey)}/transactions/export`, { query: exportQuery(toQuery(state), limit), schema: exportOutputSchema, signal }).then((out) => out.rows as ValueTxn[]) }, { filters: filterSummary(state), fileName: `stock-value-${stamp(new Date())}` }) as ExportJob;
  const print = () => exporter.openPrint(exportJob());
  const excel = canExcel ? { onExcel: () => void exporter.exportExcel(exportJob()), busy: exporter.excelBusy, disabled: rows.length === 0 || !header.data } : undefined;
  const retry = () => {
    void header.refetch();
    void txn.refetch();
  };
  const resetFilters = () => {
    setQuery("");
    navigate(clearFilters(state));
  };

  if (isPermissionDenied(header.error) || isPermissionDenied(txn.error)) return <p className={message}>{tx(NO_ACCESS)}</p>;
  if (isCardMissing(header.error) || isCardMissing(txn.error)) return <CardMissing />;

  const head = header.data;
  const headerFailed = header.isError && !head;
  const txnFailed = txn.isError && !txn.data;

  return (
    <div className={REPORT_PAGE}>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <BackLink />
          <span aria-hidden className="text-gms-text-muted">
            /
          </span>
          <h1 className="min-w-0 truncate text-gms-title font-medium text-gms-text-heading">{head ? cardName(head) : tx("Stock Value")}</h1>
        </div>
        <ToolIcons canPrint={canPrint} printDisabled={rows.length === 0 || !head} printLabel="Print current page" onPrint={print} excel={excel} />
      </div>

      <div className={`${REPORT_CARD} print:hidden`}>
        {head ? (
          <StockCardHeaderBlock header={head} label="Stock value card" />
        ) : headerFailed ? (
          <ErrorBanner message={loadErrorMessage(header.error)} onRetry={retry} />
        ) : (
          <StockCardHeaderSkeleton />
        )}

        <div className="flex flex-wrap items-start gap-2.5">
          <SearchBox value={query} onChange={setQuery} placeholder={SEARCH_TEXT} label={SEARCH_TEXT} />
          <DateRange from={state.from} to={state.to} onFrom={(from) => navigate(withFilters(state, { from }))} onTo={(to) => navigate(withFilters(state, { to }))} label="Date range" />
        </div>

        {txnFailed ? (
          <ErrorBanner message={loadErrorMessage(txn.error, TXN_ERROR)} onRetry={retry} />
        ) : txn.isPending ? (
          <TableSkeleton label="Loading transactions" />
        ) : total === 0 ? (
          hasFilters(state) ? <EmptyCard message="No transactions in this period." onClear={resetFilters} /> : <EmptyCard message="No transactions." />
        ) : (
          <>
            <StockValueTransactionsTable
              rows={rows}
              totals={txn.data!.totals}
              page={state.page}
              pageSize={state.pageSize}
              sort={activeTxnSort(state)}
              onSort={(key) => navigate(toggleSort(state, activeTxnSort(state), key))}
            />
            <Pager page={state.page} pageSize={state.pageSize} total={total} onPage={(page) => navigate({ ...state, page })} onPageSize={(pageSize) => navigate({ ...state, pageSize, page: 1 })} />
          </>
        )}
      </div>

      {exporter.element}
    </div>
  );
}

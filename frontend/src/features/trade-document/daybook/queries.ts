import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { retryTransient } from "@/lib/trpc-error";
import { DOC_STATUSES, type DaybookCounts, type DaybookCountsInput, type DocStatus } from "./model";

/**
 * daybook-filters FE-DB-004 (api-contract R-2): the status counts of the Daybook (period + party, ignoring statuses /
 * sort / search). Master: `<router>.daybookCounts`; inventory: `GET /<path>/daybook-counts`. Query keys live under each
 * document's own key so the existing list invalidations refresh the counts too (S-12).
 */
export const daybookCountsOptions = { staleTime: 15_000, retry: retryTransient };

const count = z.number().int().nonnegative();
export const daybookCountsSchema = z.object({
  counts: z.object(Object.fromEntries(DOC_STATUSES.map((status) => [status, count])) as Record<DocStatus, typeof count>),
  total: count,
});

export type CountsQuery = { data?: DaybookCounts; isError: boolean };

type CountsProcedure = { useQuery: (input: DaybookCountsInput, options: typeof daybookCountsOptions) => CountsQuery };

/**
 * `masterTrpc.<router>.daybookCounts` (BE-DBK-003). Typed through the contract so the frontend compiles before and
 * after the backend procedure lands; the tRPC proxy resolves the path at run time.
 */
export function masterDaybookCounts(router: unknown): CountsProcedure {
  return (router as { daybookCounts: CountsProcedure }).daybookCounts;
}

/**
 * `GET /<path>/daybook-counts` through a module's own call (inventory, BE-DBK-006). The key sits under the module's
 * key, so the module's existing `invalidateQueries({ queryKey: <module>.all })` refreshes the counts too.
 */
export function useInventoryDaybookCounts(
  moduleKey: readonly unknown[],
  fetchCounts: (input: DaybookCountsInput) => Promise<DaybookCounts>,
  daybook: { countsInput: DaybookCountsInput },
): CountsQuery {
  return useQuery({ queryKey: [...moduleKey, "daybook-counts", daybook.countsInput], queryFn: () => fetchCounts(daybook.countsInput), ...daybookCountsOptions });
}

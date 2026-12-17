"use client";

import { useMemo } from "react";
import { masterTrpc } from "@/lib/master-trpc";
import { retryTransient } from "@/lib/trpc-error";
import type { RateBook } from "./document-currency";

/** Setup › Currency rates (the same cached query the document header reads); `undefined` until they arrive. */
export function useRateBook(): RateBook | undefined {
  const query = masterTrpc.currency.options.useQuery(undefined, { staleTime: 60_000, retry: retryTransient });
  return useMemo(() => (query.data ? { baseCode: query.data.baseCode, items: query.data.items } : undefined), [query.data]);
}

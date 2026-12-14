"use client";

import { Suspense } from "react";
import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { AgingStockListPage } from "@/features/aging-stock/components/aging-stock-list-page";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Report" }, { label: "Aging Stock" }];

/** aging-stock UI rev 1 (ADR-0061, FE-AG-009): Home › Report › Aging Stock (formerly Closing Stock). */
export default function AgingStockRoute() {
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      {/* Filters live in the URL search params, read on the client. */}
      <Suspense fallback={<ReportListSkeleton />}>
        <AgingStockListPage />
      </Suspense>
    </TabPage>
  );
}

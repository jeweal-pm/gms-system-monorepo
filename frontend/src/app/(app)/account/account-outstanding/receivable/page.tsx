"use client";

import { Suspense } from "react";
import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { OsReceivableListPage } from "@/features/os-receivable/components/os-receivable-list-page";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Account Outstanding" }, { label: "O/S Receivable" }];

/** os-receivable UI rev 1 (ADR-0063, FE-OR-010): Home › Account Outstanding › O/S Receivable. */
export default function OsReceivableRoute() {
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      {/* Filters live in the URL search params, read on the client. */}
      <Suspense fallback={<ReportListSkeleton />}>
        <OsReceivableListPage />
      </Suspense>
    </TabPage>
  );
}

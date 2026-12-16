"use client";

import { Suspense } from "react";
import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { OsPayableListPage } from "@/features/os-payable/components/os-payable-list-page";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Account Outstanding" }, { label: "O/S Payable" }];

/** os-payable UI rev 1 (ADR-0064, FE-OP-011): Home › Account Outstanding › O/S Payable. */
export default function OsPayableRoute() {
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      {/* Filters live in the URL search params, read on the client. */}
      <Suspense fallback={<ReportListSkeleton />}>
        <OsPayableListPage />
      </Suspense>
    </TabPage>
  );
}

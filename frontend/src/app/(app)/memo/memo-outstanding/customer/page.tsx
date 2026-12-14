"use client";

import { Suspense } from "react";
import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { MemoOutstandingCustomerPage } from "@/features/memo-outstanding-customer/page";
import { ReportListSkeleton } from "@/components/ui/page-skeleton";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Memo" }, { label: "Customer" }];

/** memo-outstanding-customer UI rev 1 (ADR-0039): Home › Memo › Customer (owner 2026-12-14: no "From"). */
export default function MemoOutstandingCustomerRoute() {
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      {/* Filters live in the URL search params, read on the client. */}
      <Suspense fallback={<ReportListSkeleton />}>
        <MemoOutstandingCustomerPage />
      </Suspense>
    </TabPage>
  );
}

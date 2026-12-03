"use client";

import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { ReceivablePage } from "@/features/receivable/components/ReceivablePage";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Account" }, { label: "Receivable" }];

/** Account › Receivable, a new receivable (receivable UI rev 1, FE-RC-001). */
export default function ReceivableRoutePage() {
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      <ReceivablePage />
    </TabPage>
  );
}

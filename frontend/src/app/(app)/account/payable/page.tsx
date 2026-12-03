"use client";

import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { PayablePage } from "@/features/payable/components/PayablePage";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Account" }, { label: "Payable" }];

/** Account › Payable, a new payable (payable UI rev 2, FE-PA-001). */
export default function PayableRoutePage() {
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      <PayablePage />
    </TabPage>
  );
}

"use client";

import { use } from "react";
import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { EditPayablePage } from "@/features/payable/components/PayablePage";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Account" }, { label: "Payable", href: "/account/payable" }];

/** Account › Payable, a saved payable (payable UI rev 2, FE-PA-001). */
export default function PayableDetailRoutePage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = use(params);
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      <EditPayablePage id={id} />
    </TabPage>
  );
}

"use client";

import { use } from "react";
import { TabPage } from "@/features/home/tabs/tab-host";
import type { Breadcrumb } from "@/features/home/navigation";
import { EditReceivablePage } from "@/features/receivable/components/ReceivablePage";

const breadcrumbs: Breadcrumb[] = [{ label: "Home", href: "/" }, { label: "Account" }, { label: "Receivable", href: "/account/receivable" }];

/** Account › Receivable, a saved receivable (receivable UI rev 1, FE-RC-001). */
export default function ReceivableDetailRoutePage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = use(params);
  return (
    <TabPage breadcrumbs={breadcrumbs}>
      <EditReceivablePage id={id} />
    </TabPage>
  );
}

"use client";

import type { ComponentProps } from "react";
import { PaymentMethodsPanel as SharedPaymentMethodsPanel } from "@/features/settlement/components/payment-methods-panel";
import { PAYABLE_LABELS } from "../form";
import { slipUrl, uploadSlip as payableUploadSlip } from "../api";

type Props = Omit<ComponentProps<typeof SharedPaymentMethodsPanel>, "labels" | "slipUrl">;

/** R-01…R-06 (payable UI rev 2) on the shared settlement panel (receivable FE-RC-002): payable labels and slip route. */
export function PaymentMethodsPanel({ uploadSlip, ...props }: Props) {
  return <SharedPaymentMethodsPanel {...props} labels={PAYABLE_LABELS} uploadSlip={uploadSlip ?? payableUploadSlip} slipUrl={slipUrl} />;
}

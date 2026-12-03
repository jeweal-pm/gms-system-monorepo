"use client";

import type { ComponentProps } from "react";
import { SlipAttachment as SharedSlipAttachment } from "@/features/settlement/components/slip-attachment";
import { slipUrl, uploadSlip } from "../api";

/**
 * R-06 Attach Slip (FE-PA-008) on the shared settlement component (receivable FE-RC-002): the payable slip route
 * `/api/v1/payable/slips` is the default upload / URL.
 */
export function SlipAttachment({ upload = uploadSlip, slipUrl: url = slipUrl, ...props }: ComponentProps<typeof SharedSlipAttachment>) {
  return <SharedSlipAttachment {...props} upload={upload} slipUrl={url} />;
}

export { SlipChip, SlipPreview } from "@/features/settlement/components/slip-attachment";

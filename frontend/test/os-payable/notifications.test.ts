import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { invalidateForNotification } from "@/features/notifications/api";
import { osPayableKeys } from "@/features/os-payable/api";
import { emptyListState } from "@/features/os-payable/model";

/** UT-OP-11 (FE-OP-010, Q-OP-24): payable / purchase notifications refresh O/S Payable; other documents and existing keys unchanged. */
function setup() {
  const queryClient = new QueryClient();
  const spy = vi.spyOn(queryClient, "invalidateQueries");
  const keys = () => spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey));
  return { queryClient, spy, keys };
}
const report = JSON.stringify(osPayableKeys.all);

describe("UT-OP-11 notification refresh", () => {
  it.each(["document.approved", "document.rejected", "document.revision_requested", "document.submitted"])("payable %s invalidates the O/S Payable root", async (type) => {
    const { queryClient, keys } = setup();
    await invalidateForNotification(queryClient, { type, documentType: "payable" } as never);
    expect(keys()).toEqual(expect.arrayContaining(['[["approval"]]', '[["payable"]]', report]));
  });

  it("purchase changes invalidate it too (plus the existing purchase keys)", async () => {
    const { queryClient, keys } = setup();
    await invalidateForNotification(queryClient, { type: "document.approved", documentType: "purchase" } as never);
    expect(keys()).toEqual(expect.arrayContaining(['[["approval"]]', '[["purchase"]]', report]));
  });

  it("other documents leave the report alone; a cached report page is marked stale by a payable event", async () => {
    const { queryClient, keys } = setup();
    await invalidateForNotification(queryClient, { type: "document.approved", documentType: "quotation" } as never);
    await invalidateForNotification(queryClient, { type: "document.approved", documentType: "receivable" } as never);
    expect(keys()).not.toContain(report);
    queryClient.setQueryData(osPayableKeys.rows(emptyListState()), { items: [] });
    await invalidateForNotification(queryClient, { type: "document.rejected", documentType: "payable" } as never);
    expect(queryClient.getQueryState(osPayableKeys.rows(emptyListState()))?.isInvalidated).toBe(true);
  });
});

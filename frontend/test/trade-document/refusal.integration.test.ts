import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createFormControl } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saleCalls } from "@/features/sale/api";
import { useDocumentFlow, type DocumentFlowState } from "@/features/trade-document/approval-flow";
import type { DocFlow, DocumentApprovalType } from "@/features/trade-document/flow-status";
import { refusalToast, showStoredCopy, type DocumentToast } from "@/features/trade-document/refusal";
import { authTrpc, createAuthTrpcClient } from "@/lib/auth-trpc";
import { createMasterTrpcClient, masterTrpc } from "@/lib/master-trpc";

/**
 * IT-INV-20261204-002-E2 / E-6: a Save refused because the document is now in use, through the real clients (master tRPC
 * link for Purchase, inventory REST for Sale) against a controlled server, the shared flow hook and the page's refusal
 * handling on a real react-hook-form store. Expected: the refusal message names the using document by type and number and
 * stays on screen; the form holds the stored values again (not the unsaved edit) and the page is in view mode.
 */

vi.mock("next/navigation", () => ({ usePathname: () => "/sale/sale", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

const ID = "11111111-1111-4111-8111-111111111111";
type Reply = { status: number; body: unknown };
let reply: Reply = { status: 200, body: {} };
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/master/trpc/")) {
      const paths = new URL(url, "http://localhost").pathname.replace("/api/master/trpc/", "").split(",");
      return new Response(JSON.stringify(paths.map(() => reply.body)), { status: reply.status, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const masterFail = (domainCode: string, details: Record<string, unknown>): Reply => ({
  status: 409,
  body: { error: { message: domainCode, code: -32000, data: { code: "CONFLICT", httpStatus: 409, domainCode, details } } },
});
const inventoryFail = (code: string, details: Record<string, unknown>): Reply => ({ status: 409, body: { error: { code, message: code, requestId: "r", details } } });

type Values = { ref: string; documentNote: string };
const STORED: Values = { ref: "MT-2026-12-04-E2E", documentNote: "" };
const approvedUsed = (docNo: string): DocFlow => ({ status: "APPROVED", autoApproved: true, revisionCount: 0, canEdit: false, canDelete: false, canSubmit: false, usedBy: { docNo }, review: null });

/** The page's refusal wiring (as DocumentForm / Load to Stock / Payable / Receivable): sticky toast + stored copy + view. */
function page(type: DocumentApprovalType, docNo: string, flow: DocFlow) {
  const form = createFormControl<Values>({ defaultValues: STORED });
  const view = { mode: "edit" as "edit" | "view", toast: null as DocumentToast, reloaded: [] as string[] };
  let state: DocumentFlowState | undefined;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(getQueryKey(masterTrpc.approvalSetting.list, undefined, "query"), { items: [{ type, requireApproval: false, available: true, version: 1, updatedAt: "", updatedByName: null, waiting: null }] });
  function Probe() {
    state = useDocumentFlow({
      type,
      saved: { id: ID, docNo, version: 3 },
      flow,
      deleted: false,
      access: { add: true, edit: true, delete: true },
      editing: true,
      dirty: true,
      busy: false,
      submit: async () => undefined,
      confirm: async () => true,
      toast: (message) => (view.toast = refusalToast(message)),
      reload: async (message) => {
        view.reloaded.push(message);
        showStoredCopy(STORED, form, () => (view.mode = "view"));
      },
      onError: () => undefined,
    });
    return null;
  }
  const authProps = { client: createAuthTrpcClient(), queryClient } as ComponentProps<typeof authTrpc.Provider>;
  const masterProps = { client: createMasterTrpcClient(), queryClient } as ComponentProps<typeof masterTrpc.Provider>;
  renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient }, createElement(authTrpc.Provider, authProps, createElement(masterTrpc.Provider, masterProps, createElement(Probe)))));
  // The user edits Ref in tab 1 before pressing Save (the stored copy stays the form's default values).
  form.reset({ ...STORED, ref: "MT-2026-12-04-E2E-edited" }, { keepDefaultValues: true });
  return { form, view, state: () => state! };
}

describe("IT-E2-01 Purchase Save refused: PURCHASE_IN_USE (Load to Stock made in another tab)", () => {
  it("keeps the message, names Load to Stock, and shows the stored Ref read-only", async () => {
    const p = page("purchase", "PU-3", approvedUsed("Load to Stock"));
    expect(p.form.getValues("ref")).toBe("MT-2026-12-04-E2E-edited");
    reply = masterFail("PURCHASE_IN_USE", { usedBy: "Load to Stock" });
    const error = await createMasterTrpcClient().purchase.update.mutate({ id: ID, expectedVersion: 3 } as never).catch((e: unknown) => e);
    expect(await p.state().handleError(error, "save")).toBe(true);
    expect(p.view.toast).toEqual({ message: "PU-3 can't be changed: its items are used in Load to Stock.", sticky: true });
    expect(p.view.reloaded).toHaveLength(1);
    expect(p.view.mode).toBe("view");
    expect(p.form.getValues()).toEqual(STORED);
    expect(p.state().statusNote).toEqual({ text: "Used in Load to Stock · Read-only", tone: "muted" });
  });

  it("a payable names the type with its number", async () => {
    const p = page("purchase", "PU-3", approvedUsed("PA-2"));
    reply = masterFail("PURCHASE_IN_USE", { usedBy: "PA-2" });
    const error = await createMasterTrpcClient().purchase.update.mutate({ id: ID, expectedVersion: 3 } as never).catch((e: unknown) => e);
    await p.state().handleError(error, "save");
    expect(p.view.toast?.message).toBe("PU-3 can't be changed: its items are used in Payable PA-2.");
    expect(p.state().statusNote?.text).toBe("Used in Payable PA-2 · Read-only");
    expect(p.form.getValues("ref")).toBe(STORED.ref);
  });
});

describe("IT-E2-02 Sale Save refused: SALE_IN_USE (Receivable made in another tab)", () => {
  it("names Receivable 6, keeps the message, and shows the stored Ref read-only", async () => {
    const p = page("sale", "5", approvedUsed("6"));
    reply = inventoryFail("SALE_IN_USE", { usedBy: "6" });
    const error = await saleCalls({ renew: async () => false }).update(ID, { expectedVersion: 3 } as never).catch((e: unknown) => e);
    expect(await p.state().handleError(error, "save")).toBe(true);
    expect(p.view.toast).toEqual({ message: "5 can't be changed: its items are used in Receivable 6.", sticky: true });
    expect(p.view.mode).toBe("view");
    expect(p.form.getValues()).toEqual(STORED);
    expect(p.state().statusNote?.text).toBe("Used in Receivable 6 · Read-only");
  });
});

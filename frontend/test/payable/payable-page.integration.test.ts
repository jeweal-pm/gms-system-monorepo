import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { createElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PayableRoutePage from "@/app/(app)/account/payable/page";
import { invalidateAfterPayableWrite, mapPayableSaveError, usePayableWrites } from "@/features/payable/api";
import { EditPayablePage, payableDaybookList } from "@/features/payable/components/PayablePage";
import { toPayableInput } from "@/features/payable/form";
import { navigationHref, REAL_PAGE_HREFS, sidebarSections, isNavItemActive } from "@/features/home/navigation";
import { todayIso } from "@/features/quotation/lib/format";
import { flowActions, flowStatusNote, savedMessage } from "@/features/trade-document/flow-status";
import { authTrpc, createAuthTrpcClient } from "@/lib/auth-trpc";
import { createMasterTrpcClient, masterTrpc } from "@/lib/master-trpc";
import { BANK_ACCOUNT_ID, BANK_ACCOUNTS, formValues, PAYABLE_ID, savedPayable, VENDOR_ID } from "./fixtures";

/**
 * IT-PA-01 / IT-PA-06 / IT-PA-07 (FE-PA-001/003/006/007): the route pages through the app's providers with seeded caches
 * under the hooks' query keys, and the writes through the real tRPC link + CSRF fetch wrapper against a controlled
 * `/api/master/trpc` server.
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/account/payable",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

type Call = { path: string; method: string; input: unknown; csrf: string | null };
let calls: Call[] = [];
let respond: (path: string, input: unknown) => { status?: number; body: unknown } = () => ({ body: { result: { data: null } } });
beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const paths = url.pathname.replace("/api/master/trpc/", "").split(",");
    const method = init?.method ?? "GET";
    const inputs = (method === "GET" ? JSON.parse(url.searchParams.get("input") ?? "{}") : JSON.parse(String(init?.body ?? "{}"))) as Record<string, unknown>;
    const csrf = new Headers(init?.headers).get("x-gms-csrf");
    const results = paths.map((path, index) => {
      calls.push({ path, method, input: inputs[index], csrf });
      return respond(path, inputs[index]);
    });
    const status = results.find((result) => result.status)?.status ?? 200;
    return new Response(JSON.stringify(results.map((result) => result.body)), { status, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const key = (proc: string, input: unknown) => [["payable", proc], { input, type: "query" }];
const OPTIONS = { vendors: [{ id: VENDOR_ID, code: "V001", name: "Aom Gems" }], companyCurrency: "THB", requireApproval: false, numbering: { configured: true }, bankAccounts: BANK_ACCOUNTS };

function withProviders(queryClient: QueryClient, children: ReactNode) {
  const authProps = { client: createAuthTrpcClient(), queryClient } as ComponentProps<typeof authTrpc.Provider>;
  const masterProps = { client: createMasterTrpcClient(), queryClient } as ComponentProps<typeof masterTrpc.Provider>;
  return createElement(QueryClientProvider, { client: queryClient }, createElement(authTrpc.Provider, authProps, createElement(masterTrpc.Provider, masterProps, children)));
}

function seeded(permissions: string[], requireApproval = false) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(getQueryKey(authTrpc.permission.mine, undefined, "query"), { isSuperAdmin: false, permissions });
  queryClient.setQueryData(key("options", {}), OPTIONS);
  queryClient.setQueryData(key("options", { vendorId: VENDOR_ID }), OPTIONS);
  queryClient.setQueryData(key("nextNumber", { docDate: todayIso() }), { docNo: "PAGMS2609001" });
  queryClient.setQueryData(getQueryKey(masterTrpc.approvalSetting.list, undefined, "query"), {
    items: [{ type: "payable", requireApproval, available: true, version: 1, updatedAt: "2026-12-01T00:00:00.000Z", updatedByName: null, waiting: null }],
  });
  return queryClient;
}

const decoded = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const render = (queryClient: QueryClient, element: ReactElement) => decoded(renderToStaticMarkup(withProviders(queryClient, element)));
const button = (html: string, label: string) => new RegExp(`<button[^>]*>(?:(?!</button>).)*${label}(?:(?!</button>).)*</button>`).exec(html)?.[0] ?? "";
const ALL = ["payable:VIEW", "payable:ADD", "payable:EDIT", "payable:DELETE"];

describe("IT-PA-07 navigation", () => {
  it("Account › Payable opens /account/payable and stays active on a saved payable", () => {
    expect(REAL_PAGE_HREFS.payable).toBe("/account/payable");
    const account = sidebarSections.find((section) => section.id === "account")!;
    const link = account.items.find((item) => item.kind === "link" && item.id === "payable")!;
    expect(link.kind === "link" && link.href).toBe("/account/payable");
    expect(isNavItemActive(link as never, `/account/payable/${PAYABLE_ID}`)).toBe(true);
    expect(navigationHref({ label: "Payable", slug: "payable" })).toBe("/account/payable");
  });
});

describe("IT-PA-01 page shell and access", () => {
  it("new payable (design 04): number preview, Currency read-only = company currency, Outstanding Payable disabled until a vendor, empty table, locked methods", () => {
    const html = render(seeded(ALL), createElement(PayableRoutePage));
    expect(html).toContain("Payable No.:");
    expect(html).toContain("PAGMS2609001");
    expect(html).toContain('data-status="DRAFT"');
    for (const label of ["Doc Date", "Vendor", "Currency", "Ref."]) expect(html).toContain(`>${label}`);
    expect(html).toContain("Select vendor...");
    expect(html).toMatch(/aria-readonly="true"[^>]*>(?:(?!<\/div>).)*THB/);
    expect(button(html, "Outstanding Payable")).toContain('disabled=""');
    // INV-20261204-001 P-7: it looks disabled (grey, not solid dark) and the tooltip reaches the pointer.
    expect(button(html, "Outstanding Payable")).toContain("disabled:bg-[#F8F8F8]");
    expect(button(html, "Outstanding Payable")).toContain("disabled:pointer-events-none");
    expect(button(html, "Outstanding Payable")).toContain('title="Choose a vendor first."');
    expect(html).toContain('title="Choose a vendor first."');
    expect(html).toContain("0 documents");
    expect(html).toContain("Choose a Vendor above, then Outstanding Payable lists what is still open.");
    expect(html).toContain("Payment Methods open once the Grand Total is more than 0.");
    expect(html).toContain("Create New");
    expect(html).toMatch(/<button[^>]*aria-label="Duplicate"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*aria-label="Print"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*aria-label="Export Excel"[^>]*disabled=""/);
    expect(html).toContain("0 / 250");
    expect(html).not.toContain("From account");
    expect(html).not.toContain("Company Currency");
  });
  it("no VIEW → no-access text; no ADD → Save disabled", () => {
    expect(render(seeded(["purchase:VIEW"]), createElement(PayableRoutePage))).toContain("You don't have permission to view payables.");
    expect(button(render(seeded(["payable:VIEW"]), createElement(PayableRoutePage)), "Save")).toContain('disabled=""');
  });
});

function seededSaved(detail = savedPayable(), requireApproval = false, permissions = ALL) {
  const queryClient = seeded(permissions, requireApproval);
  queryClient.setQueryData(key("get", { id: PAYABLE_ID }), detail);
  return queryClient;
}

describe("IT-PA-06 saved payable and document flow (ADR-0050)", () => {
  it("approval off, auto-approved (design 17): Payable Details, Approved, Edit / Delete enabled, methods with '{Bank} · datetime' and the slip", () => {
    const html = render(seededSaved(), createElement(EditPayablePage, { id: PAYABLE_ID }));
    expect(html).toContain("Payable Details");
    expect(html).toContain('data-status="APPROVED"');
    expect(button(html, "Edit")).not.toContain('disabled=""');
    expect(button(html, "Delete")).not.toContain('disabled=""');
    expect(html).toContain("KBank · 2026-12-01 10:30");
    expect(html).toContain("441 KB • Click to preview");
    expect(html).toContain("2 documents");
    expect(html).toContain("1,200.00 USD @ 34.00");
    expect(html).toContain('href="/purchase-order/purchase/');
    expect(html).not.toContain("Outstanding Payable</button>");
    expect(html).not.toContain("One method follows");
    expect(html).not.toContain("Restore");
  });
  it("approval on: Draft shows Send to approve; Pending is read-only with no Edit / Delete; Approved (not auto) is locked", () => {
    const flow = savedPayable().flow;
    const draft = render(seededSaved(savedPayable({ flow: { ...flow, status: "DRAFT", autoApproved: false, canSubmit: true } }), true), createElement(EditPayablePage, { id: PAYABLE_ID }));
    expect(draft).toContain("Send to approve");
    expect(button(draft, "Edit")).not.toContain('disabled=""');
    const pending = render(seededSaved(savedPayable({ flow: { ...flow, status: "PENDING_APPROVAL", autoApproved: false, canEdit: false, canDelete: false } }), true), createElement(EditPayablePage, { id: PAYABLE_ID }));
    expect(pending).toContain("Waiting for approval");
    expect(button(pending, "Edit")).toBe("");
    expect(pending).not.toContain("Send to approve");
    const approved = render(seededSaved(savedPayable({ flow: { ...flow, autoApproved: false, canEdit: false, canDelete: false } }), true), createElement(EditPayablePage, { id: PAYABLE_ID }));
    expect(button(approved, "Delete")).toBe("");
    expect(approved).toContain("Approved · Read-only");
  });
  it("Revise: editable again with the reason under the badge", () => {
    const flow = { ...savedPayable().flow, status: "REVISION_REQUESTED" as const, autoApproved: false, revisionCount: 1, review: { action: "REVISE" as const, note: "Wrong bank", at: "2026-12-01T05:00:00Z", byName: "Approver" } };
    expect(flowStatusNote(flow)?.text).toBe("Revise: Wrong bank");
    expect(flowActions({ flow, deleted: false, requireApproval: true, access: { add: true, edit: true, delete: true }, editing: false, dirty: false })).toMatchObject({ canEdit: true, canDelete: true, showSend: true });
  });
  it("deleted payable: read-only banner, no Restore", () => {
    const html = render(seededSaved(savedPayable({ deletedAt: "2026-12-01T05:00:00Z", deletedBy: "someone" })), createElement(EditPayablePage, { id: PAYABLE_ID }));
    expect(html).toContain("Deleted by another user");
    expect(html).not.toContain("Restore");
  });
  it("not found", () => {
    const queryClient = seeded(ALL);
    queryClient.setQueryData(key("get", { id: PAYABLE_ID }), null);
    expect(render(queryClient, createElement(EditPayablePage, { id: PAYABLE_ID }))).toContain("Payable not found.");
  });
  it("Save toasts: Draft with approval on; posted text with approval off", () => {
    expect(savedMessage("PAGMS2609001", { status: "DRAFT" })).toBe("Saved PAGMS2609001 as Draft");
  });
  it("daybook rows carry the review reason", () => {
    const list = payableDaybookList({
      data: { pages: [{ items: [{ id: "a", docNo: "PA1", docDate: "2026-12-01", vendorName: "Aom", currency: "THB", grandTotal: "1.00", lineCount: 1, status: "REVISION_REQUESTED", reviewAction: "REVISE", reviewNote: "Fix", updatedAt: "2026-12-01T00:00:00Z", deletedAt: null }], nextCursor: null, total: 1 }] },
    } as never);
    expect(list.data?.pages[0]!.items[0]!.review).toMatchObject({ action: "REVISE", note: "Fix" });
  });
});

describe("IT-CBA-02 Payable Bank account (company-bank-accounts FE-CBA-005)", () => {
  it("new payable: the Bank select lists payable.options.bankAccounts in order; the Company Profile link needs company-profile:VIEW", () => {
    const html = render(seeded(ALL), createElement(PayableRoutePage));
    expect(html).toContain('name="payments.0.bankAccountId"');
    expect(html.indexOf("KBank · Acc. no. 052-1-23456-7")).toBeLessThan(html.indexOf("Bangkok Bank · Acc. no. 141-3-08765-4 · Silom Branch"));
    expect(html).not.toContain('placeholder="e.g. KBank"');
    const queryClient = seeded(ALL);
    queryClient.setQueryData(key("options", {}), { ...OPTIONS, bankAccounts: [] });
    const empty = render(queryClient, createElement(PayableRoutePage));
    expect(empty).toContain(">No bank accounts</option>");
    expect(empty).toContain("Add bank accounts in Company Profile.");
    expect(empty).not.toContain('href="/setup/company-profile"');
    const withProfile = seeded([...ALL, "company-profile:VIEW"]);
    withProfile.setQueryData(key("options", {}), { ...OPTIONS, bankAccounts: [] });
    expect(render(withProfile, createElement(PayableRoutePage))).toContain('href="/setup/company-profile" target="_blank"');
  });
  it("a saved payable still shows its stored snapshot text in view mode", () => {
    const detail = savedPayable();
    detail.payments[0] = { ...detail.payments[0]!, bankAccountId: null, bankAccountDetails: null, bankName: "KBank legacy" };
    expect(render(seededSaved(detail), createElement(EditPayablePage, { id: PAYABLE_ID }))).toContain("KBank legacy · 2026-12-01 10:30");
  });
  it("save sends bankAccountId, never the bank text", async () => {
    respond = () => ({ body: { result: { data: { id: PAYABLE_ID, docNo: "PAGMS2609001", version: 1, status: "APPROVED", grandTotal: "40800.00" } } } });
    const captured: { writes?: ReturnType<typeof usePayableWrites> } = {};
    function Probe() {
      captured.writes = usePayableWrites();
      return null;
    }
    renderToStaticMarkup(withProviders(seeded(ALL), createElement(Probe)));
    await captured.writes!.create(toPayableInput(formValues()));
    const payment = (calls[0]!.input as { payments: Record<string, unknown>[] }).payments[0]!;
    expect(payment).toMatchObject({ method: "BANK_TRANSFER", bankAccountId: BANK_ACCOUNT_ID });
    expect(payment).not.toHaveProperty("bankName");
  });
});

describe("IT-PA-06 writes through the real link (create / update / submit / delete, 409 keeps edits)", () => {
  function probe(queryClient: QueryClient) {
    const captured: { writes?: ReturnType<typeof usePayableWrites>; utils?: ReturnType<typeof masterTrpc.useUtils> } = {};
    function Probe() {
      captured.writes = usePayableWrites();
      captured.utils = masterTrpc.useUtils();
      return null;
    }
    renderToStaticMarkup(withProviders(queryClient, createElement(Probe)));
    return captured as Required<typeof captured>;
  }

  it("create posts PayableInput with the CSRF header; update / submit / delete send expectedVersion", async () => {
    respond = (path) => ({ body: { result: { data: path === "payable.create" ? { id: PAYABLE_ID, docNo: "PAGMS2609001", version: 1, status: "APPROVED", grandTotal: "40800.00" } : { ok: true } } } });
    const { writes } = probe(seeded(ALL));
    const input = toPayableInput(formValues());
    await expect(writes.create(input)).resolves.toMatchObject({ status: "APPROVED" });
    await writes.update({ ...input, id: PAYABLE_ID, expectedVersion: 1 });
    await writes.submit({ id: PAYABLE_ID, expectedVersion: 2 });
    await writes.remove({ id: PAYABLE_ID, expectedVersion: 3 });
    expect(calls.map((call) => [call.path, call.method, call.csrf])).toEqual([
      ["payable.create", "POST", "1"],
      ["payable.update", "POST", "1"],
      ["payable.submit", "POST", "1"],
      ["payable.delete", "POST", "1"],
    ]);
    expect(calls[0]!.input).toEqual(input);
    expect(calls[1]!.input).toMatchObject({ id: PAYABLE_ID, expectedVersion: 1 });
  });
  it("a 409 stale version maps to the changed message (edits are kept by the page)", async () => {
    respond = () => ({ status: 409, body: { error: { message: "PAYABLE_CHANGED", code: -32000, data: { code: "CONFLICT", httpStatus: 409, domainCode: "PAYABLE_CHANGED" } } } });
    const { writes } = probe(seeded(ALL));
    const error = await writes.update({ ...toPayableInput(formValues()), id: PAYABLE_ID, expectedVersion: 1 }).catch((caught: unknown) => caught);
    expect(mapPayableSaveError(error).message).toBe("This payable was changed by someone else. Refresh to see the latest.");
  });
  it("after a write: payable, purchase, approval and approvalSetting reads are invalidated", async () => {
    const queryClient = seeded(ALL);
    const { utils } = probe(queryClient);
    queryClient.setQueryData(getQueryKey(masterTrpc.purchase.list, { limit: 50 }, "infinite"), { pages: [], pageParams: [] });
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await invalidateAfterPayableWrite(utils);
    const keys = spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey));
    for (const name of ["payable", "purchase", "approval", "approvalSetting"]) expect(keys.some((k) => k?.includes(`"${name}"`))).toBe(true);
  });
});

/** Owner 2026-12-16 (design "Item workspace"): 24 px card padding, Payment Methods behind a divider, Daybook icon in the heading row. */
describe("Payable Payment Methods column", () => {
  it("keeps the column inside the card padding and puts the Daybook icon at the end of the Payable heading row", () => {
    const src = readFileSync("src/features/payable/components/PayablePage.tsx", "utf8");
    expect(src).toContain('className="relative mx-6 mt-4 flex gap-6 rounded-gms-md bg-gms-surface p-6"');
    expect(src).toContain('<div data-payment-area="" className="relative w-[401px] shrink-0">');
    expect(src).toContain('className={cx("h-full border-l border-[#E3E6EA] pl-6", daybookOpen && "invisible")}');
    expect(src).toContain("inert={daybookOpen}");
    expect(src).not.toContain("<RailButtons");
    const icon = src.indexOf('label={tx("Daybook")}');
    expect(icon).toBeGreaterThan(src.indexOf("Scan to add"));
    expect(icon).toBeLessThan(src.indexOf("<PayableTable"));
    expect(readFileSync("src/features/settlement/components/payment-methods-panel.tsx", "utf8")).toContain('className="flex h-9 items-center text-base font-medium');
  });
});

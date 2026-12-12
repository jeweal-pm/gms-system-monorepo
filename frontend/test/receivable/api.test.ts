import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import {
  INVENTORY_UNREACHABLE,
  invalidateReceivable,
  mapReceivableSaveError,
  RECEIVABLE_CHANGED_MESSAGE,
  receivableCalls,
  receivableKeys,
  receivableLoadError,
  receivableSlipUrl,
  uploadReceivableSlip,
} from "@/features/receivable/api";
import { SlipUploadError } from "@/features/settlement/slip";
import { InventoryApiError } from "@/lib/inventory-client";
import { toReceivableInput } from "@/features/receivable/form";
import { BANK_ACCOUNT_ID, BANK_ACCOUNTS, formValues, RECEIVABLE_ID, savedReceivable, tableRow, uuid } from "./fixtures";

/** UT-RC-02 (FE-RC-003/008): REST paths, query keys, input mapping and error mapping against a controlled fetch. */

type Sent = { url: string; method: string; body: unknown; csrf: string | null };

function client(answer: (url: string) => { status?: number; body: unknown }) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    sent.push({ url, method: init?.method ?? "GET", body: init?.body instanceof FormData ? init.body : init?.body ? JSON.parse(String(init.body)) : undefined, csrf: new Headers(init?.headers).get("x-gms-csrf") });
    const { status = 200, body } = answer(url);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return { calls: receivableCalls({ fetch: fetch as typeof globalThis.fetch, renew: async () => false }), sent };
}

const WRITE = { id: RECEIVABLE_ID, version: 4, status: "APPROVED", grandTotal: "40800.00" };
const fieldError = (code: string, fieldErrors: unknown[], status = 409) => new InventoryApiError(status, code, code, "r1", { fieldErrors });

describe("IT-CBA-03 bank account errors (company-bank-accounts)", () => {
  it("removed account → field error + refetch flag; VALIDATION required → 'Choose a bank account.'", () => {
    const removed = mapReceivableSaveError(fieldError("RECEIVABLE_REFERENCE_INVALID", [{ path: "payments.0.bankAccountId", code: "invalid_reference" }]));
    expect(removed).toMatchObject({ fieldErrors: [{ name: "payments.0.bankAccountId", message: "Choose a bank account." }], bankAccount: true });
    expect(mapReceivableSaveError(fieldError("VALIDATION_ERROR", [{ path: "payments.0.bankAccountId", code: "required" }], 400)).fieldErrors).toEqual([{ name: "payments.0.bankAccountId", message: "Choose a bank account." }]);
  });
});

describe("IT-CBA-03 receivable bank accounts (company-bank-accounts FE-CBA-006)", () => {
  it("options carry bankAccounts; get keeps bankAccountId / details (null on legacy rows); create sends bankAccountId", async () => {
    const legacy = savedReceivable();
    const { calls, sent } = client((url) => {
      if (url.includes("/options")) return { body: { customers: [], companyCurrency: "THB", requireApproval: false, numbering: { configured: true }, bankAccounts: BANK_ACCOUNTS } };
      if (url.endsWith(RECEIVABLE_ID)) return { body: { ...legacy, payments: legacy.payments.map((payment) => Object.fromEntries(Object.entries(payment).filter(([field]) => !field.startsWith("bankAccount")))) } };
      return { status: 200, body: WRITE };
    });
    expect((await calls.options()).bankAccounts).toEqual(BANK_ACCOUNTS);
    const detail = await calls.get(RECEIVABLE_ID);
    expect(detail.payments.map((payment) => [payment.bankName, payment.bankAccountId, payment.bankAccountDetails])).toEqual([["KBank", null, null], [null, null, null]]);
    const input = toReceivableInput(formValues());
    await calls.create(input);
    expect(sent.at(-1)!.body).toMatchObject({ payments: [{ method: "BANK_TRANSFER", bankAccountId: BANK_ACCOUNT_ID }] });
    expect(JSON.stringify(sent.at(-1)!.body)).not.toContain("bankName");
  });
});

describe("UT-RC-02 routes", () => {
  it("reads: options, next-number, outstanding (contract query), list, get", async () => {
    const { calls, sent } = client((url) => {
      if (url.includes("/options")) return { body: { customers: [{ id: "c", code: "C001", name: "Siam", active: true }], companyCurrency: "THB", requireApproval: false, numbering: { configured: true } } };
      if (url.includes("/next-number")) return { body: { docNo: "REGMS2609001" } };
      if (url.includes("/outstanding")) return { body: { items: [], nextCursor: null, total: 0 } };
      if (url.endsWith(RECEIVABLE_ID)) return { body: savedReceivable() };
      return { body: { items: [], nextCursor: null, total: 0 } };
    });
    const options = await calls.options("c");
    expect(options.companyCurrency).toBe("THB");
    // company-bank-accounts: an older server without `bankAccounts` reads as no accounts.
    expect(options.bankAccounts).toEqual([]);
    expect((await calls.nextNumber("2026-12-02")).docNo).toBe("REGMS2609001");
    await calls.outstanding({ customerId: "c", q: "SL", sort: "docDate", dir: "desc", receivableId: RECEIVABLE_ID, limit: 50 }, "cur");
    await calls.list();
    const detail = await calls.get(RECEIVABLE_ID);
    expect(detail.lines).toHaveLength(2);
    expect(sent.map((call) => call.url)).toEqual([
      "/api/inventory/v1/receivable/options?customerId=c",
      "/api/inventory/v1/receivable/next-number?docDate=2026-12-02",
      `/api/inventory/v1/receivable/outstanding?customerId=c&q=SL&sort=docDate&dir=desc&receivableId=${RECEIVABLE_ID}&limit=50&cursor=cur`,
      "/api/inventory/v1/receivable?limit=50",
      `/api/inventory/v1/receivable/${RECEIVABLE_ID}`,
    ]);
  });
  it("writes: POST / PUT / submit / approve / request-revision / reject / delete with CSRF and expectedVersion", async () => {
    const { calls, sent } = client(() => ({ status: 200, body: WRITE }));
    const input = { docDate: "2026-12-02", customerId: "c", ref: "", documentNote: "", lines: [{ saleId: "s", receivedAmount: "1.00", remark: "" }], payments: [{ method: "CASH" as const, amount: "1.00" }] };
    await calls.create(input);
    await calls.update(RECEIVABLE_ID, { ...input, expectedVersion: 3 });
    await calls.submit(RECEIVABLE_ID, 3);
    await calls.approve(RECEIVABLE_ID, 3);
    await calls.requestRevision(RECEIVABLE_ID, 3, "fix");
    await calls.reject(RECEIVABLE_ID, 3, "no");
    await calls.remove(RECEIVABLE_ID, 3);
    const base = `/api/inventory/v1/receivable/${RECEIVABLE_ID}`;
    expect(sent.map((call) => [call.method, call.url, call.body])).toEqual([
      ["POST", "/api/inventory/v1/receivable", input],
      ["PUT", base, { ...input, expectedVersion: 3 }],
      ["POST", `${base}/submit`, { expectedVersion: 3 }],
      ["POST", `${base}/approve`, { expectedVersion: 3 }],
      ["POST", `${base}/request-revision`, { expectedVersion: 3, note: "fix" }],
      ["POST", `${base}/reject`, { expectedVersion: 3, reason: "no" }],
      ["POST", `${base}/delete`, { expectedVersion: 3 }],
    ]);
    expect(sent.every((call) => call.csrf === "1")).toBe(true);
  });
  it("query keys live under the inventory root; a write refreshes receivable, sale and the inventory approval views", async () => {
    expect(receivableKeys.get("x")).toEqual(["inventory", "receivable", "get", "x"]);
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await invalidateReceivable(queryClient);
    expect(spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))).toEqual([
      '["inventory","receivable"]',
      '["inventory","sale"]',
      '["inventory","approval"]',
      '["inventory","approval-settings"]',
    ]);
  });
});

describe("UT-RC-02 slip (FE-RC-008)", () => {
  it("multipart `file` to /receivable/slips → id; URL on the inventory base", async () => {
    const { calls, sent } = client(() => ({ status: 201, body: { id: "f1" } }));
    const file = new File(["x"], "slip.png", { type: "image/png" });
    expect(await uploadReceivableSlip(file, calls)).toBe("f1");
    expect(sent[0]!.url).toBe("/api/inventory/v1/receivable/slips");
    expect((sent[0]!.body as FormData).get("file")).toBeInstanceOf(File);
    expect(receivableSlipUrl("f1")).toBe("/api/inventory/v1/receivable/slips/f1");
  });
  it("type / size refused inline before any call; server refusals mapped", async () => {
    const { calls, sent } = client(() => ({ status: 415, body: { error: { code: "PHOTO_TYPE_INVALID", message: "x" } } }));
    await expect(uploadReceivableSlip(new File(["x"], "a.pdf", { type: "application/pdf" }), calls)).rejects.toMatchObject({ inline: true, message: "Use a JPEG or PNG up to 5 MB." });
    expect(sent).toHaveLength(0);
    const refused = await uploadReceivableSlip(new File(["x"], "a.png", { type: "image/png" }), calls).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(SlipUploadError);
    expect((refused as SlipUploadError).inline).toBe(true);
  });
});

describe("UT-RC-02 error mapping (error-handling.md)", () => {
  const values = formValues({ lines: [tableRow(), tableRow({ key: "r2", saleId: uuid(2), docNo: "SLGMS2609002" })] });
  it("EXCEEDS_OUTSTANDING: row message with the new outstanding (params kept by the inventory client)", () => {
    const outcome = mapReceivableSaveError(fieldError("RECEIVABLE_EXCEEDS_OUTSTANDING", [{ path: "lines.1.receivedAmount", code: "exceeds", params: { outstanding: "1200.5" } }]), values);
    expect(outcome.fieldErrors).toEqual([{ name: "lines.1.receivedAmount", message: "SLGMS2609002 now has 1,200.50 outstanding." }]);
    expect(outcome.outstanding?.get(1)).toBe("1200.5");
  });
  it("REFERENCE_INVALID on a sale row / customer; balance short / over", () => {
    expect(mapReceivableSaveError(fieldError("RECEIVABLE_REFERENCE_INVALID", [{ path: "lines.0.saleId", code: "sync_pending" }], 422), values).message).toBe("SLGMS2609001 can no longer be received.");
    expect(mapReceivableSaveError(fieldError("RECEIVABLE_REFERENCE_INVALID", [{ path: "customerId", code: "inactive" }], 422), values).fieldErrors).toEqual([{ name: "customerId", message: "Choose again" }]);
    const balance = mapReceivableSaveError(fieldError("VALIDATION_ERROR", [{ path: "payments", code: "short", params: { difference: "10800" } }], 400), values);
    expect(balance).toMatchObject({ balance: "short", message: "Can't save. Payment methods are 10,800.00 short of the Grand Total." });
  });
  it("changed / deleted / unavailable / unknown", () => {
    expect(mapReceivableSaveError(new InventoryApiError(409, "RECEIVABLE_CHANGED", "x")).message).toBe(RECEIVABLE_CHANGED_MESSAGE);
    expect(mapReceivableSaveError(new InventoryApiError(409, "RECEIVABLE_DELETED", "x")).deleted).toBe(true);
    expect(mapReceivableSaveError(new InventoryApiError(0, "NETWORK_ERROR", "x")).message).toBe(INVENTORY_UNREACHABLE);
    expect(mapReceivableSaveError(new InventoryApiError(503, "MASTER_UNAVAILABLE", "x")).message).toBe("The server is busy. Your changes are kept; try again in a moment.");
    expect(mapReceivableSaveError(new Error("x")).message).toBe("Couldn't save. Try again.");
    expect(receivableLoadError(new InventoryApiError(404, "RECEIVABLE_NOT_FOUND", "x"))).toBe("Receivable not found.");
    expect(receivableLoadError(new InventoryApiError(403, "PERMISSION_DENIED", "x"))).toBe("You don't have permission to view receivables.");
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  mapPayableSaveError,
  PAYABLE_CHANGED_MESSAGE,
  payableLoadError,
  slipFileError,
  SLIP_INVALID,
  SLIP_MAX_BYTES,
  slipUrl,
  SlipUploadError,
  uploadSlip,
} from "@/features/payable/api";
import { mapFlowError } from "@/features/trade-document/flow-status";
import { gatewayError } from "../partner/helpers";
import { formValues, tableRow } from "./fixtures";

/** UT-PA-05 (FE-PA-002/006/008): error mapping, slip route; input mapping is in form.test.ts. */

const err = (domainCode: string, fieldErrors?: { path: string; code: string; params?: Record<string, string> }[], httpStatus = 409) =>
  gatewayError({ domainCode, fieldErrors: fieldErrors as never, httpStatus });

const values = formValues({ lines: [tableRow({ docNo: "PUGMS2609001" }), tableRow({ key: "r2", docNo: "PUGMS2609002" })] });

describe("IT-CBA-02 bank account errors (company-bank-accounts)", () => {
  it("removed account → field error 'Choose a bank account.', options refetch flag; VALIDATION required → same message", () => {
    const removed = mapPayableSaveError(err("PAYABLE_REFERENCE_INVALID", [{ path: "payments.0.bankAccountId", code: "invalid_reference" }]));
    expect(removed).toMatchObject({ fieldErrors: [{ name: "payments.0.bankAccountId", message: "Choose a bank account." }], bankAccount: true });
    expect(removed.message).toBe("This bank account is no longer available. Choose a bank account.");
    expect(mapPayableSaveError(err("VALIDATION_ERROR", [{ path: "payments.0.bankAccountId", code: "required" }], 400)).fieldErrors).toEqual([{ name: "payments.0.bankAccountId", message: "Choose a bank account." }]);
  });
});

describe("UT-PA-05 save error mapping", () => {
  it("PAYABLE_EXCEEDS_OUTSTANDING: every row red with its new outstanding; outstanding cells updated", () => {
    const outcome = mapPayableSaveError(
      err("PAYABLE_EXCEEDS_OUTSTANDING", [
        { path: "lines.0.paidAmount", code: "exceeds_outstanding", params: { outstanding: "12000.00" } },
        { path: "lines.1.paidAmount", code: "exceeds_outstanding", params: { outstanding: "500.5" } },
      ]),
      values,
    );
    expect(outcome.fieldErrors).toEqual([
      { name: "lines.0.paidAmount", message: "PUGMS2609001 now has 12,000.00 outstanding." },
      { name: "lines.1.paidAmount", message: "PUGMS2609002 now has 500.50 outstanding." },
    ]);
    expect([...outcome.outstanding!.entries()]).toEqual([[0, "12000.00"], [1, "500.5"]]);
    expect(outcome.message).toBe("PUGMS2609001 now has 12,000.00 outstanding.");
  });
  it("PAYABLE_REFERENCE_INVALID on a purchase: '{PU} can no longer be paid.'", () => {
    const outcome = mapPayableSaveError(err("PAYABLE_REFERENCE_INVALID", [{ path: "lines.1.purchaseId", code: "invalid_reference" }], 422), values);
    expect(outcome.fieldErrors).toEqual([{ name: "lines.1.paidAmount", message: "PUGMS2609002 can no longer be paid." }]);
  });
  it("server balance short / over → its toast and the red panel", () => {
    const short = mapPayableSaveError(err("VALIDATION_ERROR", [{ path: "payments", code: "short", params: { difference: "10800.00" } }], 400));
    expect(short).toMatchObject({ balance: "short", message: "Can't save. Payment methods are 10,800.00 short of the Grand Total." });
    const over = mapPayableSaveError(err("VALIDATION_ERROR", [{ path: "payments", code: "over", params: { difference: "10000.00" } }], 400));
    expect(over).toMatchObject({ balance: "over", message: "Can't save. Payment methods are 10,000.00 over the Grand Total." });
  });
  it("validation field errors, duplicate method, too_small", () => {
    const outcome = mapPayableSaveError(
      err("VALIDATION_ERROR", [
        { path: "payments.1.method", code: "duplicate" },
        { path: "lines.0.paidAmount", code: "too_small" },
      ], 400),
    );
    expect(outcome.fieldErrors).toEqual([
      { name: "payments.1.method", message: "Each method can be used once." },
      { name: "lines.0.paidAmount", message: "Amount too small for the purchase currency" },
    ]);
    expect(outcome.message).toBe("Can't save. 2 things to fix.");
  });
  it("stale version, deleted, slip invalid, busy", () => {
    expect(mapPayableSaveError(err("PAYABLE_CHANGED")).message).toBe(PAYABLE_CHANGED_MESSAGE);
    expect(mapPayableSaveError(err("PAYABLE_DELETED"))).toMatchObject({ deleted: true });
    expect(mapPayableSaveError(err("PAYABLE_SLIP_INVALID", undefined, 400)).message).toBe("Attach a JPEG or PNG up to 5 MB.");
    expect(mapPayableSaveError(err("PARTNER_UNAVAILABLE", undefined, 503)).message).toMatch(/kept/);
  });
  it("ADR-0050 codes go through mapFlowError with the PAYABLE prefix", () => {
    expect(mapFlowError(err("PAYABLE_STATUS_INVALID"), "payable", "PAGMS2609001", "save")?.message).toBe("PAGMS2609001 can't be changed in its current status.");
    expect(mapFlowError(err("PAYABLE_APPROVAL_OFF"), "payable", undefined, "submit")).toMatchObject({ message: "Approval is now off for Payable. Save to approve it.", settingChanged: true });
    expect(mapFlowError(err("PAYABLE_REVISE_LIMIT"), "payable", "PAGMS2609001", "submit")?.refetch).toBe(true);
  });
  it("load errors", () => {
    expect(payableLoadError(err("PAYABLE_NOT_FOUND", undefined, 404))).toBe("Payable not found.");
    expect(payableLoadError(err("PERMISSION_DENIED", undefined, 403))).toBe("You don't have permission to view payables.");
  });
});

const file = (type: string, size: number, name = "slip.jpg") => ({ type, size, name }) as unknown as File;

describe("UT-PA-05 slip route (FE-PA-008)", () => {
  it("client check: JPEG / PNG up to 5 MB", () => {
    expect(slipFileError(file("image/jpeg", SLIP_MAX_BYTES))).toBeNull();
    expect(slipFileError(file("image/png", 1))).toBeNull();
    expect(slipFileError(file("image/jpeg", SLIP_MAX_BYTES + 1))).toBe(SLIP_INVALID);
    expect(slipFileError(file("application/pdf", 10))).toBe(SLIP_INVALID);
  });
  it("posts the raw body with the CSRF header and returns the file id", async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ fileId: "f-1" }), { status: 201 }));
    await expect(uploadSlip(file("image/png", 10), send as never)).resolves.toBe("f-1");
    const [route, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(route).toBe("/api/v1/payable/slips");
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin" });
    expect(new Headers(init.headers).get("x-gms-csrf")).toBe("1");
    expect(new Headers(init.headers).get("content-type")).toBe("image/png");
    expect(slipUrl("f 1")).toBe("/api/v1/payable/slips/f%201");
  });
  it("type / size errors are inline (no request); a 400 / 413 is inline; other failures are a toast", async () => {
    const send = vi.fn();
    await expect(uploadSlip(file("image/gif", 10), send as never)).rejects.toMatchObject({ message: SLIP_INVALID, inline: true });
    expect(send).not.toHaveBeenCalled();
    await expect(uploadSlip(file("image/png", 10), (async () => new Response("", { status: 413 })) as never)).rejects.toMatchObject({ inline: true });
    const failure = uploadSlip(file("image/png", 10), (async () => new Response("", { status: 500 })) as never);
    await expect(failure).rejects.toBeInstanceOf(SlipUploadError);
    await expect(failure).rejects.toMatchObject({ message: "Couldn't upload the slip.", inline: false });
  });
});

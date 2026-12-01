import { describe, expect, it } from "vitest";
import { appEntryDecision, canActivateLicense, resolveAppEntry, shouldStartInitialSessionCheck } from "@/features/auth/license-session-state";

describe("license session gate state", () => {
  it("starts one initial session check only after the hook finishes its initial load", () => {
    expect(shouldStartInitialSessionCheck(true, false, false)).toBe(false);
    expect(shouldStartInitialSessionCheck(false, false, false)).toBe(true);
    // A refetch may toggle isPending again when there is no cached session; the latch prevents a loop.
    expect(shouldStartInitialSessionCheck(true, false, true)).toBe(false);
    expect(shouldStartInitialSessionCheck(false, false, true)).toBe(false);
    expect(shouldStartInitialSessionCheck(false, true, false)).toBe(false);
  });

  it("enters GMS only after refresh reports a usable domain session", () => {
    expect(appEntryDecision("ready")).toBe("ready");
    expect(appEntryDecision("unavailable", "VALID")).toBe("retry");
  });

  it("keeps restricted license states outside the app and enables activation only for REQUIRED", () => {
    expect(appEntryDecision("license-required")).toBe("restricted");
    for (const state of ["REQUIRED", "EXPIRED", "REVOKED", "UNVERIFIABLE"] as const) {
      expect(appEntryDecision("unauthorized", state)).toBe("restricted");
    }
    expect(canActivateLicense("REQUIRED")).toBe(true);
    expect(canActivateLicense("EXPIRED")).toBe(false);
    expect(canActivateLicense("REVOKED")).toBe(false);
    expect(canActivateLicense("UNVERIFIABLE")).toBe(false);
  });

  it("treats an eligible license with a refused refresh as an invalid session, independently of permissions", () => {
    for (const state of ["VALID", "EXPIRING", "GRACE"] as const) {
      expect(appEntryDecision("unauthorized", state)).toBe("sign-in");
    }
  });

  it("keeps the session-check retryable when the license state is not available", () => {
    expect(appEntryDecision("unauthorized")).toBe("retry");
  });

  it("routes the login result using the existing license status and keeps status errors outside the app", async () => {
    await expect(resolveAppEntry("ready", async () => "REQUIRED")).resolves.toBe("ready");
    await expect(resolveAppEntry("unauthorized", async () => "REQUIRED")).resolves.toBe("restricted");
    await expect(resolveAppEntry("unauthorized", async () => "VALID")).resolves.toBe("sign-in");
    await expect(resolveAppEntry("unauthorized", async () => { throw new Error("status unavailable"); })).resolves.toBe("retry");
    await expect(resolveAppEntry("unavailable", async () => "VALID")).resolves.toBe("retry");
  });
});

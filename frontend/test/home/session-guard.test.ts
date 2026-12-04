import { describe, expect, it } from "vitest";
import { isSessionVerificationUnavailable, MAX_MISSING_SESSION_RECHECKS, sessionView, shouldRetryMissingSessionCheck } from "@/features/home/app-shell";

const base = { hasSession: false, hasLastSession: false, failed: false, unauthorized: false, isPending: false, isChecked: true };

/** INV-20261102-001: only a completed "no session" answer signs the user out; a refused check never does. */
describe("UT-SHELL-S1 session guard", () => {
  it("waits for this page's fresh check, then shows the page or the login redirect", () => {
    expect(sessionView({ ...base, isPending: true })).toBe("loading");
    expect(sessionView({ ...base, hasSession: true, isChecked: false })).toBe("loading");
    expect(sessionView({ ...base, hasSession: true })).toBe("ready");
    expect(sessionView(base)).toBe("signed-out");
  });

  it("a failed check (429 / 5xx) keeps the last session on screen, or shows a retry notice — never the login page", () => {
    expect(sessionView({ ...base, failed: true, hasLastSession: true })).toBe("ready");
    expect(sessionView({ ...base, failed: true, hasLastSession: true, isChecked: false })).toBe("ready");
    expect(sessionView({ ...base, failed: true })).toBe("retry");
  });

  it("keeps the authenticated shell mounted while a focus-triggered session check is pending", () => {
    expect(sessionView({ ...base, isPending: true, hasLastSession: true })).toBe("ready");
    expect(sessionView({ ...base, isPending: true, hasSession: true, hasLastSession: true })).toBe("ready");
  });

  it("an explicit unauthorized session check signs out instead of retaining stale account state", () => {
    expect(sessionView({ ...base, failed: true, unauthorized: true, hasLastSession: true })).toBe("signed-out");
    expect(sessionView({ ...base, failed: true, unauthorized: true, hasSession: true, hasLastSession: true })).toBe("signed-out");
  });

  it("confirms a null snapshot before signing out a shell that already had a session", () => {
    expect(sessionView({ ...base, hasLastSession: true })).toBe("ready");
    expect(sessionView({ ...base, hasLastSession: true, isPending: true })).toBe("ready");
    expect(sessionView({ ...base, hasLastSession: true, missingSessionConfirmed: true })).toBe("signed-out");
    expect(sessionView({ ...base, hasLastSession: true, failed: true, unauthorized: true })).toBe("signed-out");
  });

  it("caps automatic retries when a fresh session check is unavailable", () => {
    expect(shouldRetryMissingSessionCheck(0)).toBe(true);
    expect(shouldRetryMissingSessionCheck(MAX_MISSING_SESSION_RECHECKS - 1)).toBe(true);
    expect(shouldRetryMissingSessionCheck(MAX_MISSING_SESSION_RECHECKS)).toBe(false);
  });

  it("activates the session verification fallback only for the exhausted session", () => {
    const unavailableCheck = { sessionId: "session-1", result: "unavailable" as const };
    expect(isSessionVerificationUnavailable("session-1", unavailableCheck, MAX_MISSING_SESSION_RECHECKS - 1)).toBe(false);
    expect(isSessionVerificationUnavailable("session-1", unavailableCheck, MAX_MISSING_SESSION_RECHECKS)).toBe(true);
    expect(isSessionVerificationUnavailable("session-2", unavailableCheck, MAX_MISSING_SESSION_RECHECKS)).toBe(false);
  });
});

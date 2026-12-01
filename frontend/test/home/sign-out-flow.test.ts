import { describe, expect, it, vi } from "vitest";
import { finishSignOut, shouldRedirectSignedOut } from "@/features/home/sign-out-flow";

describe("sign-out flow", () => {
  it("does not race the explicit logout redirect with the session guard", () => {
    expect(shouldRedirectSignedOut("signed-out", true)).toBe(false);
    expect(shouldRedirectSignedOut("signed-out", false)).toBe(true);
    expect(shouldRedirectSignedOut("ready", false)).toBe(false);
  });

  it("closes streams, revokes, clears local state, and redirects in that order", async () => {
    const order: string[] = [];
    await finishSignOut({
      stopStreams: () => order.push("stop-streams"),
      revokeSession: async () => order.push("revoke-session"),
      clearLocalState: () => order.push("clear-local-state"),
      redirectToLogin: () => order.push("redirect"),
    });
    expect(order).toEqual(["stop-streams", "revoke-session", "clear-local-state", "redirect"]);
  });

  it("still clears local state and redirects if the session service cannot revoke", async () => {
    const clearLocalState = vi.fn();
    const redirectToLogin = vi.fn();
    await finishSignOut({
      stopStreams: vi.fn(),
      revokeSession: async () => { throw new Error("network unavailable"); },
      clearLocalState,
      redirectToLogin,
    });
    expect(clearLocalState).toHaveBeenCalledOnce();
    expect(redirectToLogin).toHaveBeenCalledOnce();
  });
});

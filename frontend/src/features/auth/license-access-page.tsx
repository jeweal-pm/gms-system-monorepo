"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { AuthLayout } from "./auth-layout";
import { authClient } from "@/lib/auth-client";
import { authTrpc } from "@/lib/auth-trpc";
import { renewAccessResult } from "@/lib/domain-trpc-fetch";
import { clearAccountCache } from "@/lib/session-cache";
import { canActivateLicense } from "./license-session-state";

function licenseMessage(state?: string) {
  switch (state) {
    case "REQUIRED": return "A license is required to continue. Enter an issued license key to activate this account.";
    case "EXPIRED": return "This account’s license has expired. Contact your administrator for help.";
    case "REVOKED": return "This account’s license is no longer active. Contact your administrator for help.";
    case "UNVERIFIABLE": return "We couldn’t verify this account’s license right now. Try again in a moment.";
    default: return "We couldn’t verify this account’s license right now. Try again in a moment.";
  }
}

function activationError(error: unknown): string {
  const data = typeof error === "object" && error !== null ? (error as { data?: { domainCode?: string }; shape?: { data?: { domainCode?: string } } }) : {};
  const code = data.data?.domainCode ?? data.shape?.data?.domainCode;
  if (code === "INVALID_KEY") return "That license key wasn’t accepted. Check it and try again.";
  if (code === "ALREADY_ACTIVATED") return "This license key has already been activated.";
  if (code === "TOO_MANY_ATTEMPTS") return "Too many attempts. Wait a moment before trying again.";
  return "We couldn’t activate the license right now. Try again in a moment.";
}

export function LicenseAccessPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const authUtils = authTrpc.useUtils();
  const session = authClient.useSession();
  const status = authTrpc.license.status.useQuery(undefined, { retry: false, staleTime: 0 });
  const activation = authTrpc.license.activate.useMutation();
  const [licenseKey, setLicenseKey] = useState("");
  const [message, setMessage] = useState("");
  const [eligibleCheck, setEligibleCheck] = useState<"idle" | "unavailable">("idle");

  async function signOutToLogin(reason?: "session" | "license") {
    await authClient.signOut().catch(() => undefined);
    clearAccountCache(queryClient);
    router.replace(reason ? `/login?reason=${reason}` : "/login");
    router.refresh();
  }

  function resolveEligibleState() {
    void renewAccessResult(fetch, false).then((result) => {
      if (result === "ready") {
        clearAccountCache(queryClient);
        router.replace("/");
        router.refresh();
      } else if (result === "unauthorized") {
        // Activation uses the existing Better Auth session; a fresh sign-in creates a new refresh family.
        setMessage("License is active. Please sign in again to start a secure GMS session.");
        void signOutToLogin("license");
      } else {
        setEligibleCheck("unavailable");
        setMessage("We couldn’t start your secure session. Try again in a moment.");
      }
    });
  }

  useEffect(() => {
    if (session.isPending) return;
    if (!session.data) {
      router.replace("/login");
      return;
    }
  }, [router, session.data, session.isPending]);

  useEffect(() => {
    const state = status.data?.state;
    if ((state === "VALID" || state === "EXPIRING" || state === "GRACE") && eligibleCheck === "idle") void resolveEligibleState();
    // The page only runs this after the status query returns an eligible state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibleCheck, status.data?.state]);

  async function submitActivation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    try {
      await activation.mutateAsync({ licenseKey });
      setLicenseKey("");
      await authUtils.license.status.invalidate();
      setMessage("License activated. Checking your secure session…");
    } catch (error) {
      setMessage(activationError(error));
    }
  }

  const state = status.data?.state;
  const eligibleState = state === "VALID" || state === "EXPIRING" || state === "GRACE";
  const loading = session.isPending || status.isPending || (eligibleState && eligibleCheck === "idle");
  const showActivation = canActivateLicense(state);

  return (
    <AuthLayout title="License access">
      <div className="space-y-5" aria-live="polite">
        {loading ? (
          <p role="status" className="text-gms-body text-gms-text-secondary">Checking your license and secure session…</p>
        ) : status.isError ? (
          <div className="space-y-4">
            <p role="alert" className="text-gms-body text-gms-danger">{message || licenseMessage("UNVERIFIABLE")}</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => void status.refetch()} className="min-h-11 rounded-gms-md bg-gms-primary px-5 text-gms-body-strong text-white">Try again</button>
              <button type="button" onClick={() => void signOutToLogin()} className="min-h-11 rounded-gms-md px-5 text-gms-body text-gms-text-secondary">Sign out</button>
            </div>
          </div>
        ) : (
          <>
            <p role="status" className="text-gms-body text-gms-text-secondary">{message || licenseMessage(state)}</p>
            {showActivation && (
              <form onSubmit={submitActivation} className="space-y-3">
                <label htmlFor="license-key" className="block text-gms-label font-medium text-gms-text">License key</label>
                <input
                  id="license-key"
                  name="licenseKey"
                  autoComplete="off"
                  value={licenseKey}
                  onChange={(event) => setLicenseKey(event.target.value)}
                  maxLength={128}
                  required
                  className="h-12 w-full rounded-gms-md border border-gms-border bg-gms-surface px-3 text-gms-body text-gms-text outline-none focus:border-gms-primary focus:ring-2 focus:ring-gms-primary/20"
                />
                <button disabled={activation.isPending} type="submit" className="min-h-11 w-full rounded-gms-md bg-gms-primary px-5 text-gms-body-strong text-white disabled:cursor-wait disabled:opacity-60">
                  {activation.isPending ? "Activating…" : "Activate license"}
                </button>
              </form>
            )}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => {
                  setMessage("");
                  if (eligibleState && eligibleCheck === "unavailable") setEligibleCheck("idle");
                  else void status.refetch();
                }}
                className="min-h-11 rounded-gms-md border border-gms-border px-5 text-gms-body text-gms-text"
              >
                {eligibleState && eligibleCheck === "unavailable" ? "Try again" : "Check again"}
              </button>
              <button type="button" onClick={() => void signOutToLogin()} className="min-h-11 rounded-gms-md px-5 text-gms-body text-gms-text-secondary">Sign out</button>
            </div>
          </>
        )}
      </div>
    </AuthLayout>
  );
}

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { authTrpc } from "@/lib/auth-trpc";
import { AUTH_REFRESH_UNAUTHORIZED_EVENT, renewAccessResult } from "@/lib/domain-trpc-fetch";
import { clearAccountCache } from "@/lib/session-cache";
import { stopNotificationStreams } from "@/features/notifications/stream";
import { appEntryDecision, initialSessionDecision, shouldResolveInitialDomainEntry, shouldStartInitialSessionCheck } from "./license-session-state";

type GateView = "checking" | "ready" | "restricted" | "retry" | "signed-out";

function isUnauthenticated(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { data?: { httpStatus?: number; code?: string }; shape?: { data?: { httpStatus?: number; code?: string } } };
  return candidate.data?.httpStatus === 401 || candidate.shape?.data?.httpStatus === 401 ||
    candidate.data?.code === "UNAUTHORIZED" || candidate.shape?.data?.code === "UNAUTHORIZED";
}

/** Holds the protected shell until the domain cookie is usable; this does not read or change role grants. */
export function DomainSessionGate({ children }: Readonly<{ children: React.ReactNode }>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const authUtils = authTrpc.useUtils();
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();
  const [view, setView] = useState<GateView>("checking");
  const [sessionCheckDone, setSessionCheckDone] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const resolving = useRef(false);
  const sessionCheckStarted = useRef(false);
  const hasEntered = useRef(false);

  const finishSession = useCallback(async () => {
    stopNotificationStreams();
    await authClient.signOut().catch(() => undefined);
    clearAccountCache(queryClient);
    setView("signed-out");
    router.replace("/login?reason=session");
    router.refresh();
  }, [queryClient, router]);

  const resolveUnauthorized = useCallback(async () => {
    if (resolving.current) return;
    resolving.current = true;
    setView("checking");
    try {
      const license = await authUtils.license.status.fetch();
      const decision = appEntryDecision("unauthorized", license.state);
      if (decision === "restricted") {
        setView("restricted");
        router.replace("/license");
        router.refresh();
      } else if (decision === "sign-in") {
        await finishSession();
      } else {
        setView("retry");
      }
    } catch (error) {
      if (isUnauthenticated(error)) await finishSession();
      else setView("retry");
    } finally {
      resolving.current = false;
    }
  }, [authUtils, finishSession, router]);

  useEffect(() => {
    const onUnauthorizedRefresh = () => { void resolveUnauthorized(); };
    window.addEventListener(AUTH_REFRESH_UNAUTHORIZED_EVENT, onUnauthorizedRefresh);
    return () => window.removeEventListener(AUTH_REFRESH_UNAUTHORIZED_EVENT, onUnauthorizedRefresh);
  }, [resolveUnauthorized]);

  useEffect(() => {
    if (!shouldStartInitialSessionCheck(isPending, sessionCheckDone, sessionCheckStarted.current)) return;
    // Refetch toggles the pending state when there is no cached session. Keep this as a one-shot
    // check so that pending-state changes cannot cancel completion and start an endless refetch loop.
    sessionCheckStarted.current = true;
    void refetch().catch(() => undefined).finally(() => setSessionCheckDone(true));
  }, [isPending, refetch, sessionCheckDone]);

  useEffect(() => {
    if (!shouldResolveInitialDomainEntry(hasEntered.current, isPending, sessionCheckDone)) return;
    let cancelled = false;
    void (async () => {
      setView("checking");
      const sessionDecision = initialSessionDecision(Boolean(session), sessionError);
      if (sessionDecision === "retry") {
        setView("retry");
        return;
      }
      if (sessionDecision === "signed-out") {
        await finishSession();
        return;
      }
      const readiness = await renewAccessResult(fetch, false);
      if (cancelled) return;
      if (readiness === "ready") {
        hasEntered.current = true;
        setView("ready");
      }
      else if (readiness === "license-required" || readiness === "unauthorized") await resolveUnauthorized();
      else setView("retry");
    })();
    return () => { cancelled = true; };
  }, [attempt, finishSession, isPending, resolveUnauthorized, session, sessionCheckDone, sessionError]);

  function retrySessionCheck() {
    setView("checking");
    void refetch().finally(() => setAttempt((value) => value + 1));
  }

  if (view === "ready") return children;
  if (view === "retry") {
    return (
      <main role="alert" className="flex min-h-screen items-center justify-center bg-gms-surface p-6 text-center">
        <div className="max-w-md space-y-4">
          <h1 className="text-gms-heading font-semibold text-gms-text">We couldn’t check your secure session.</h1>
          <p className="text-gms-body text-gms-text-secondary">Your GMS pages are paused until the session can be checked.</p>
          <button type="button" onClick={retrySessionCheck} className="min-h-11 rounded-gms-md bg-gms-primary px-5 text-gms-body-strong text-white">Try again</button>
        </div>
      </main>
    );
  }
  if (view === "restricted" || view === "signed-out") return null;
  return (
    <main role="status" className="flex min-h-screen items-center justify-center bg-gms-surface p-6 text-center text-gms-body text-gms-text-secondary">
      Checking your secure session…
    </main>
  );
}

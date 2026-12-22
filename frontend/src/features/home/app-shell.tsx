"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { ScreenSizeGuard } from "@/components/ui/screen-size-guard";
import { useCallback, useEffect, useRef, useState } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { DecimalSetupProvider } from "@/features/decimal-setup/number-format-provider";
import { authClient } from "@/lib/auth-client";
import { clearAccountCache } from "@/lib/session-cache";
import { Breadcrumbs } from "./breadcrumbs";
import { contextNavFor } from "./navigation";
import { Sidebar } from "./sidebar";
import { SidebarContextPanel } from "./sidebar-context-panel";
import { SidebarRail, type SidebarFocusRequest } from "./sidebar-rail";
import { TabBar } from "./tabs/tab-bar";
import { forgetTabsOnSignOut, TabPanels, TabsProvider, useTabs } from "./tabs/tab-host";
import { Topbar, topbarIconButton } from "./topbar";
import { resetSidebarPreference, useIsNarrowScreen, useSidebarCollapsed } from "./use-sidebar-collapsed";
import { stopNotificationStreams } from "@/features/notifications/stream";
import { finishSignOut, shouldRedirectSignedOut } from "./sign-out-flow";
import { isUnauthenticatedSessionError } from "@/features/auth/license-session-state";
import { ShellApprovePanel } from "@/features/approve-center/components/ApprovePanel";
import { APPROVE_HREF } from "@/features/approve-center/menus";

export type { Breadcrumb } from "./navigation";

/** A refused session check (429 / 5xx / network) is retried after this delay instead of signing out. */
export const SESSION_RETRY_MS = 5_000;
export const MAX_MISSING_SESSION_RECHECKS = 3;

export function shouldRetryMissingSessionCheck(attempts: number): boolean {
  return attempts < MAX_MISSING_SESSION_RECHECKS;
}

export type SessionView = "loading" | "ready" | "retry" | "signed-out";
type MissingSessionCheck = { sessionId: string; result: "present" | "absent" | "unavailable" };

export function isSessionVerificationUnavailable(lastSessionId: string | undefined, check: MissingSessionCheck | null, attempts: number): boolean {
  return Boolean(lastSessionId && check?.sessionId === lastSessionId && check.result === "unavailable" && !shouldRetryMissingSessionCheck(attempts));
}

/**
 * What the shell shows (INV-20261102-001). Only a completed check that says "no session" signs the user out. A check
 * that failed (rate limited, server down) keeps the last known session on screen, so unsaved work stays; with no known
 * session yet it shows a retry notice instead of the login page.
 */
export function sessionView(state: { hasSession: boolean; hasLastSession: boolean; failed: boolean; unauthorized?: boolean; isPending: boolean; isChecked: boolean; missingSessionConfirmed?: boolean }): SessionView {
  if (state.unauthorized) return "signed-out";
  if (state.hasLastSession && (state.isPending || state.failed)) return "ready";
  // A single successful null snapshot can be transient during hydration/cache updates; confirm it before revoking.
  if (state.hasLastSession && !state.hasSession && !state.missingSessionConfirmed) return "ready";
  // The shared store can hold a stale result from another page, so wait for this mount's fresh check.
  if (state.isPending || !state.isChecked) return "loading";
  if (state.hasSession) return "ready";
  return state.failed ? "retry" : "signed-out";
}

/** The Approve landing and its menu pages: the shell draws the Approve panel on all of them. */
export const isApprovePath = (pathname: string) => pathname === APPROVE_HREF || pathname.startsWith(`${APPROVE_HREF}/`);

const sidebarContainerId = "app-sidebar";

/**
 * Authenticated application shell (C-01, FE-UP-017): Sidebar + Topbar (tab bar) + breadcrumbs + content.
 * app-shell-tabs (ADR-0037): rendered once by the `(app)` route-group layout; pages hand their content and
 * breadcrumbs over with `<TabPage>` and stay alive in their tabs. A signed-in shell stays mounted while a
 * focus-triggered session check is pending, avoiding a loading-screen flash that would replace open tabs.
 */
type AuthSessionQuery = ReturnType<typeof authClient.useSession>;

export function AppShell({ children, authSession }: Readonly<{ children: React.ReactNode; authSession: AuthSessionQuery }>) {
  const router = useRouter();
  const t = useTranslations("shell");
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const { data: currentSession, isPending, error: sessionError, refetch } = authSession;
  // Use the exact Better Auth result that let DomainSessionGate mount the shell; do not start a competing session read.
  const isSessionChecked = true;
  // The last session this shell saw; kept while a session check fails (INV-20261102-001).
  const [lastSession, setLastSession] = useState(currentSession);
  const [missingSessionCheck, setMissingSessionCheck] = useState<MissingSessionCheck | null>(null);
  const missingSessionConfirmed = Boolean(lastSession && !currentSession && missingSessionCheck?.sessionId === lastSession.session.id && missingSessionCheck.result === "absent");
  const missingSessionCheckInFlight = useRef<string | null>(null);
  const missingSessionCheckAttempts = useRef({ sessionId: "", count: 0 });
  const signOutStarted = useRef(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  if (currentSession && currentSession !== lastSession) setLastSession(currentSession);
  const view = sessionView({
    hasSession: Boolean(currentSession),
    hasLastSession: Boolean(lastSession),
    failed: Boolean(sessionError),
    unauthorized: isUnauthenticatedSessionError(sessionError),
    isPending,
    isChecked: isSessionChecked,
    missingSessionConfirmed,
  });
  const session = currentSession ?? (view === "ready" ? lastSession : null);
  const sessionVerificationUnavailable = isSessionVerificationUnavailable(
    lastSession?.session.id,
    missingSessionCheck,
    missingSessionCheckAttempts.current.count,
  );

  // Do not revoke a previously authenticated session from one transient `null` snapshot. Confirm it with a fresh
  // Better Auth request; preserve an explicit 401 as authoritative and retain the shell on transient request errors.
  useEffect(() => {
    if (currentSession || signOutStarted.current) {
      return;
    }
    if (!lastSession || isPending || sessionError || missingSessionCheckInFlight.current) return;
    const sessionId = lastSession.session.id;
    if (missingSessionCheck?.sessionId === sessionId) return;
    if (missingSessionCheckAttempts.current.sessionId !== sessionId) missingSessionCheckAttempts.current = { sessionId, count: 0 };
    if (!shouldRetryMissingSessionCheck(missingSessionCheckAttempts.current.count)) return;
    missingSessionCheckInFlight.current = sessionId;
    void authClient.getSession({ query: { disableCookieCache: true } }).then(({ data, error }) => {
      if (signOutStarted.current) return;
      if (data) {
        setLastSession(data);
        setMissingSessionCheck({ sessionId, result: "present" });
      } else if (error) {
        const result = isUnauthenticatedSessionError(error) ? "absent" : "unavailable";
        if (result === "unavailable") missingSessionCheckAttempts.current.count += 1;
        setMissingSessionCheck({ sessionId, result });
      } else {
        setMissingSessionCheck({ sessionId, result: "absent" });
      }
    }).catch((error: unknown) => {
      if (signOutStarted.current) return;
      const result = isUnauthenticatedSessionError(error) ? "absent" : "unavailable";
      if (result === "unavailable") missingSessionCheckAttempts.current.count += 1;
      setMissingSessionCheck({ sessionId, result });
    }).finally(() => {
      if (missingSessionCheckInFlight.current === sessionId) missingSessionCheckInFlight.current = null;
    });
  }, [currentSession, isPending, lastSession, missingSessionCheck, sessionError]);

  useEffect(() => {
    if (!lastSession || missingSessionCheck?.sessionId !== lastSession.session.id || missingSessionCheck.result !== "unavailable" || !shouldRetryMissingSessionCheck(missingSessionCheckAttempts.current.count)) return;
    const timer = setTimeout(() => setMissingSessionCheck((current) => current?.sessionId === lastSession.session.id ? null : current), SESSION_RETRY_MS);
    return () => clearTimeout(timer);
  }, [lastSession, missingSessionCheck]);
  // FE-NAV-003: expanded sidebar or collapsed rail at ≥ md (server/hydration render: expanded).
  const [isSidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsed();
  const [animateSidebarWidth, setAnimateSidebarWidth] = useState(false);
  // Context routes (Setup › Master Code) add the secondary context panel beside the main sidebar. Owner 2026-12-15: the
  // main sidebar keeps its own state there (open stays open, no auto-collapse to the rail); the panel sits next to it.
  const contextNav = contextNavFor(pathname);
  // Owner 2026-11-12: below `lg` the sidebar starts as the icon rail on every page; expanding opens the full sidebar
  // over the content for this page only (the stored preference is for wide screens and is not changed).
  const isNarrow = useIsNarrowScreen();
  const [narrowExpandedFor, setNarrowExpandedFor] = useState<string | null>(null);
  // Owner 2026-12-14: the overlaid sidebar slides out before it is replaced by the rail.
  const [drawerClosing, setDrawerClosing] = useState(false);
  const drawerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (drawerTimer.current) clearTimeout(drawerTimer.current);
  }, []);
  const closeNarrowDrawer = useCallback(() => {
    if (drawerTimer.current) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setNarrowExpandedFor(null);
      return;
    }
    setDrawerClosing(true);
    drawerTimer.current = setTimeout(() => {
      drawerTimer.current = null;
      setDrawerClosing(false);
      setNarrowExpandedFor(null);
    }, DRAWER_OUT_MS);
  }, []);
  const isNarrowExpanded = isNarrow && narrowExpandedFor === pathname;
  const showRail = isNarrow ? !isNarrowExpanded : isSidebarCollapsed;
  const showContextPanel = Boolean(contextNav) && !isNarrow;
  const focusRequestRef = useRef<SidebarFocusRequest | null>(null);
  const takeFocusRequest = useCallback(() => {
    const request = focusRequestRef.current;
    focusRequestRef.current = null;
    return request;
  }, []);

  useEffect(() => {
    if (!shouldRedirectSignedOut(view, signOutStarted.current)) return;
    signOutStarted.current = true;
    setIsSigningOut(true);
    void finishSignOut({
      stopStreams: stopNotificationStreams,
      revokeSession: () => authClient.signOut(),
      clearLocalState: () => {
        if (lastSession) forgetTabsOnSignOut(lastSession.user.id);
        resetSidebarPreference();
        clearAccountCache(queryClient);
      },
      redirectToLogin: () => router.replace("/login?reason=session"),
    });
  }, [lastSession, queryClient, router, view]);

  // A refused check is retried quietly; the page stays as it is.
  useEffect(() => {
    if (!sessionError) return;
    const timer = setTimeout(() => void refetch(), SESSION_RETRY_MS);
    return () => clearTimeout(timer);
  }, [refetch, sessionError]);

  async function handleSignOut() {
    if (signOutStarted.current) return;
    signOutStarted.current = true;
    setIsSigningOut(true);
    await finishSignOut({
      // ADR-0049: close streams before revoking the session so they cannot reconnect with a dead session.
      stopStreams: stopNotificationStreams,
      revokeSession: () => authClient.signOut(),
      // Owner 2026-11-11: after sign-out the tab bar is empty and the sidebar is back to its default (open).
      clearLocalState: () => {
        if (session) forgetTabsOnSignOut(session.user.id);
        resetSidebarPreference();
        clearAccountCache(queryClient);
      },
      // The session hook changes to signed-out during revoke. Keep the shell stable until this single redirect.
      redirectToLogin: () => router.replace("/login"),
    });
  }

  function handleRetrySessionVerification() {
    if (!lastSession || missingSessionCheckInFlight.current) return;
    missingSessionCheckAttempts.current = { sessionId: lastSession.session.id, count: 0 };
    setMissingSessionCheck(null);
  }

  // The toggle sits in a different place in each state (rail: its own top row; full sidebar: the logo row), so after a
  // switch focus is moved to the new one.
  const focusToggleRef = useRef(false);
  useEffect(() => {
    if (!focusToggleRef.current) return;
    focusToggleRef.current = false;
    document.getElementById(sidebarContainerId)?.querySelector<HTMLElement>("[data-sidebar-toggle]")?.focus();
  }, [showRail]);

  /** Owner 2026-11-11: expand / collapse from the panel-icon toggle. */
  function toggleSidebar() {
    focusToggleRef.current = true;
    switchSidebar(!showRail, null);
  }

  function switchSidebar(collapsed: boolean, request: SidebarFocusRequest | null) {
    focusRequestRef.current = request;
    if (isNarrow) {
      if (collapsed) closeNarrowDrawer();
      else setNarrowExpandedFor(pathname);
      return;
    }
    setAnimateSidebarWidth(true);
    setSidebarCollapsed(collapsed);
  }

  // The overlaid sidebar (narrow screens) closes with Escape, like other overlays; focus returns to the toggle.
  useEffect(() => {
    if (!isNarrowExpanded) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      focusToggleRef.current = true;
      closeNarrowDrawer();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isNarrowExpanded, closeNarrowDrawer]);

  // A signed-in shell is never swapped for the skeleton again (that would drop every open tab).
  if (!session) {
    if (isSigningOut) {
      return <div role="status" className="flex h-[var(--app-vh)] items-center justify-center bg-gms-surface text-gms-body text-gms-text-secondary">Signing out…</div>;
    }
    if (view === "retry") {
      return (
        <div role="status" className="flex h-[var(--app-vh)] items-center justify-center bg-gms-surface p-6 text-center text-gms-body text-gms-text-secondary">
          {t("sessionRetry")}
        </div>
      );
    }
    return view === "signed-out" ? null : <AppShellSkeleton />;
  }

  return (
    // Owner 2026-11-11 ("content scrolls into empty space"): `relative` contains absolutely placed descendants such as
    // sr-only labels deep in long tables, which otherwise made the whole document taller than the screen; `overflow-clip`
    // (unlike hidden) can't be scrolled by scrollIntoView / focus either.
    <div className="relative flex h-[var(--app-vh)] overflow-clip bg-gms-surface">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-gms-md bg-gms-surface px-3 py-2 text-gms-body text-gms-text shadow-gms-overlay focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
        inert={sessionVerificationUnavailable || undefined}
        aria-hidden={sessionVerificationUnavailable || undefined}
      >
        {t("skipToContent")}
      </a>
      {/* Only one of sidebar / rail is rendered, so landmarks and focus order stay single. The width
          animates 150 ms after a user toggle only (not on the hydration switch), none with reduced motion.
          Owner 2026-11-12: below `lg` (1024 px) the rail is always shown (no hamburger drawer); expanding there lays the
          full sidebar over the content with a backdrop, while a rail-wide spacer keeps the page where it was. */}
      {isNarrowExpanded && (
        <>
          <div aria-hidden className="w-gms-rail shrink-0" />
          <div aria-hidden data-sidebar-backdrop className={`fixed inset-0 z-30 bg-black/30 ${drawerClosing ? "gms-scrim-out" : "gms-scrim-in"}`} onClick={closeNarrowDrawer} />
        </>
      )}
      <aside
        id={sidebarContainerId}
        inert={sessionVerificationUnavailable || undefined}
        aria-hidden={sessionVerificationUnavailable || undefined}
        className={`gms-unzoom h-[var(--app-vh)] shrink-0 overflow-hidden ${
          isNarrowExpanded
            ? `fixed inset-y-0 left-0 z-40 w-gms-sidebar max-w-[calc(var(--app-vw)*0.85)] shadow-gms-overlay ${drawerClosing ? "gms-drawer-out" : "gms-drawer-in"}`
            : showRail
              ? showContextPanel
                ? "w-[calc(var(--spacing-gms-rail)+var(--spacing-gms-sidebar))]"
                : "w-gms-rail"
              : showContextPanel
                ? "w-[calc(var(--spacing-gms-sidebar)*2)]"
                : "w-gms-sidebar"
        } ${
          // Owner 2026-12-14 (shadcn admin reference): 200 ms linear width change, for the user's toggle only. Owner
          // 2026-12-15 (flicker): it ends with that change, so moving between pages (the context panel coming or going)
          // never animates the width and reflows the page frame by frame.
          animateSidebarWidth ? "transition-[width] duration-200 ease-linear motion-reduce:transition-none" : ""
        }`}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget) setAnimateSidebarWidth(false);
        }}
      >
        {showRail ? (
          <div className="flex h-full">
            {/* Owner design 2026-11-11: on the rail the toggle is the rail's first item, above a short divider and the logo. */}
            <SidebarRail
              pathname={pathname}
              takeFocusRequest={takeFocusRequest}
              onExpand={(request) => switchSidebar(false, request)}
              toggle={<SidebarToggleButton expanded={false} controlsId={sidebarContainerId} onToggle={toggleSidebar} />}
            />
            {/* The context panel needs a wide screen; on narrow screens its pages are one expand away. */}
            {showContextPanel && contextNav && <SidebarContextPanel nav={contextNav} pathname={pathname} />}
          </div>
        ) : (
          <div className="flex h-full">
            {/* Owner design 2026-11-11: on the full sidebar it sits at the right of the GMS logo; the menu starts at the top. */}
            <Sidebar
              pathname={pathname}
              collapse={{ takeFocusRequest }}
              onNavigate={isNarrow ? () => setNarrowExpandedFor(null) : undefined}
              headerAction={<SidebarToggleButton expanded controlsId={sidebarContainerId} onToggle={toggleSidebar} />}
            />
            {/* Owner 2026-12-15: Master Code's secondary sidebar opens next to the (still open) main sidebar. */}
            {showContextPanel && contextNav && <SidebarContextPanel nav={contextNav} pathname={pathname} />}
          </div>
        )}
      </aside>

      {/* Approve design sources 01/02 (owner 2026-12-14): the Approve panel runs full height beside the sidebar, with the
          tab bar, top bar and breadcrumbs to its right. Shown from lg on every Approve page (the panel hides itself below), including the /approve landing while it opens a
          menu, so the loading skeleton keeps the panel (owner 2026-12-16). */}
      {isApprovePath(pathname) && <ShellApprovePanel pathname={pathname} />}

      {/* decimal-setup FE-DEC-102: one website-wide number format for every tab (signed-in shell only). */}
      <DecimalSetupProvider>
        <ToastProvider>
          <TabsProvider key={session.user.id} userId={session.user.id}>
            <div
              className="flex min-w-0 flex-1 flex-col"
              inert={sessionVerificationUnavailable || undefined}
              aria-hidden={sessionVerificationUnavailable || undefined}
            >
              <Topbar
                tabs={<ShellTabBar />}
                user={{ name: session.user.name, username: session.user.username ?? "" }}
                onSignOut={handleSignOut}
              />
              <ShellBreadcrumbs />
              {/* Each tab scrolls inside its own pane (TabPanels), so it keeps its scroll position. */}
              <main id="main-content" tabIndex={-1} className="relative min-h-0 flex-1 overflow-clip outline-none">
                <TabPanels>{children}</TabPanels>
              </main>
              {/* Owner 2026-12-11: phones are not supported on any page; transaction / report pages also need ≥ 1024 px
                  (iPad upright: rotate). */}
              <ScreenSizeGuard />
            </div>
          </TabsProvider>
        </ToastProvider>
      </DecimalSetupProvider>
      {sessionVerificationUnavailable && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-gms-surface p-4" role="alertdialog" aria-modal="true" aria-labelledby="session-verification-title" aria-describedby="session-verification-description">
          <div className="w-full max-w-md rounded-gms-lg border border-gms-border bg-gms-surface p-6 shadow-gms-overlay">
            <h1 id="session-verification-title" className="text-gms-heading font-semibold text-gms-text">We couldn&apos;t verify your session</h1>
            <p id="session-verification-description" className="mt-2 text-gms-body text-gms-text-secondary">
              Your session is still being checked. Try again when your connection is available.
            </p>
            <button autoFocus type="button" onClick={handleRetrySessionVerification} className="mt-5 min-h-11 rounded-gms-md bg-gms-primary px-5 text-gms-body-strong text-gms-on-primary">
              Try again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Owner 2026-12-14: the overlaid sidebar grows / shrinks between rail and full width (globals.css gms-drawer-in / -out). */
export const DRAWER_OUT_MS = 200;

/** The owner's panel icon (2026-11-11 SVG), 18 × 18 px in #1C252E (owner 2026-11-11). */
export const SIDEBAR_TOGGLE_ICON_SIZE = 18;

export function SidebarPanelIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden width={SIDEBAR_TOGGLE_ICON_SIZE} height={SIDEBAR_TOGGLE_ICON_SIZE} viewBox="0 0 16 16" fill="none" className={className}>
      <path
        d="M6 2V14M6 2H3.33333C2.59695 2 2 2.59695 2 3.33333V12.6667C2 13.403 2.59695 14 3.33333 14H6M6 2H12.6667C13.403 2 14 2.59695 14 3.33333V12.6667C14 13.403 13.403 14 12.6667 14H6"
        stroke="currentColor"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Expand / collapse the sidebar (rail ⇄ full sidebar). */
export function SidebarToggleButton({ expanded, controlsId, onToggle }: { expanded: boolean; controlsId: string; onToggle: () => void }) {
  const t = useTranslations("shell");
  const label = expanded ? t("collapseSidebar") : t("expandSidebar");
  return (
    <button type="button" data-sidebar-toggle aria-label={label} title={label} aria-expanded={expanded} aria-controls={controlsId} onClick={onToggle} className={topbarIconButton}>
      <SidebarPanelIcon className="text-[#1C252E]" />
    </button>
  );
}

function ShellTabBar() {
  const tabs = useTabs();
  if (!tabs) return null;
  return <TabBar tabs={tabs.tabs} activeId={tabs.activeId} onSelect={tabs.select} onClose={tabs.close} onCloseAll={tabs.closeAll} />;
}

/** Source 01: the active page's breadcrumbs sit in their own row under the tab bar. */
function ShellBreadcrumbs() {
  const breadcrumbs = useTabs()?.breadcrumbs ?? [];
  return (
    // Owner 2026-11-13: the breadcrumb row sits on the page colour (#F9F9F9), not white.
    // Owner design 2026-11-30: the breadcrumb bar is 36px, padding 8 / 24.
    <div className="flex h-9 shrink-0 items-center bg-gms-page px-4 py-2 md:px-6">
      {breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
    </div>
  );
}

function AppShellSkeleton() {
  const t = useTranslations("shell");
  return (
    <div className="relative flex h-[var(--app-vh)] overflow-clip bg-gms-surface" aria-busy="true" aria-label={t("loadingApplication")}>
      <aside className="gms-unzoom hidden w-gms-sidebar shrink-0 flex-col gap-[15px] border-r border-gms-border bg-gms-surface-muted px-[14px] py-4 lg:flex">
        <div className="h-9 w-[131px] animate-pulse rounded-gms-sm bg-gms-surface-sunken" />
        <div className="mt-4 space-y-4 px-2.5">
          {Array.from({ length: 14 }, (_, index) => (
            <div key={index} className="h-3 animate-pulse rounded-gms-sm bg-gms-surface-sunken" style={{ width: `${48 + (index % 3) * 14}%` }} />
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-gms-topbar shrink-0 items-center justify-between border-b border-gms-border-header px-4 md:px-6">
          <div className="h-3 w-40 animate-pulse rounded-gms-sm bg-gms-surface-sunken" />
          <div className="size-[30px] animate-pulse rounded-full bg-gms-surface-sunken" />
        </header>
        <main className="flex-1 p-6 md:p-12">
          <div className="mx-auto max-w-[1035px]">
            <div className="mb-3 h-5 w-32 animate-pulse rounded-gms-sm bg-gms-surface-sunken" />
            <div className="mb-7 h-3 w-48 animate-pulse rounded-gms-sm bg-gms-surface-sunken" />
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="h-36 animate-pulse rounded-gms-lg border border-gms-border bg-gms-surface-muted" />
              ))}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

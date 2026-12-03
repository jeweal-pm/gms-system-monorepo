"use client";

import { AppShell } from "@/features/home/app-shell";
import { DomainSessionGate } from "@/features/auth/domain-session-gate";

/**
 * app-shell-tabs (ADR-0037): every signed-in page shares one App Shell, so its tabs keep their pages
 * alive across navigations. The login page stays outside this group.
 */
export function AppLayoutClient({ children }: Readonly<{ children: React.ReactNode }>) {
  return <DomainSessionGate>{(sessionQuery) => <AppShell authSession={sessionQuery}>{children}</AppShell>}</DomainSessionGate>;
}

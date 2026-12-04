import type { AccessRefreshResult } from "@/lib/domain-trpc-fetch";

export type LicenseAccessState = "VALID" | "EXPIRING" | "GRACE" | "EXPIRED" | "REVOKED" | "REQUIRED" | "UNVERIFIABLE";
export type AppEntryDecision = "ready" | "restricted" | "sign-in" | "retry";

export type InitialSessionDecision = "continue" | "confirm" | "signed-out" | "retry";

/** Show the ended-session reason only when this flow observed a previously established session. */
export function sessionLoginPath(sessionHadEnded: boolean): string {
  return sessionHadEnded ? "/login?reason=session" : "/login";
}

export function isUnauthenticatedSessionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { status?: unknown; data?: { httpStatus?: unknown; code?: unknown }; shape?: { data?: { httpStatus?: unknown; code?: unknown } } };
  return candidate.status === 401 || candidate.data?.httpStatus === 401 || candidate.shape?.data?.httpStatus === 401 ||
    candidate.data?.code === "UNAUTHORIZED" || candidate.data?.code === "UNAUTHENTICATED" ||
    candidate.shape?.data?.code === "UNAUTHORIZED" || candidate.shape?.data?.code === "UNAUTHENTICATED";
}

/** A missing session after a failed check is not proof that the user has signed out. */
export function initialSessionDecision(hasSession: boolean, error: unknown, confirmedMissing = false): InitialSessionDecision {
  if (hasSession) return "continue";
  if (error === null || error === undefined) return confirmedMissing ? "signed-out" : "confirm";
  return isUnauthenticatedSessionError(error) ? "signed-out" : "retry";
}

/** Better Auth owns its initial session fetch; resolve app entry when that request settles. */
export function shouldResolveInitialDomainEntry(hasEntered: boolean, isPending: boolean): boolean {
  return !hasEntered && !isPending;
}

const eligibleStates = new Set<LicenseAccessState>(["VALID", "EXPIRING", "GRACE"]);

/** Decide app entry without consulting or changing the user's GMS role/permission grants. */
export function appEntryDecision(refresh: AccessRefreshResult, licenseState?: LicenseAccessState): AppEntryDecision {
  if (refresh === "ready") return "ready";
  if (refresh === "license-required") return "restricted";
  if (refresh === "unavailable" || !licenseState) return "retry";
  return eligibleStates.has(licenseState) ? "sign-in" : "restricted";
}

export function canActivateLicense(state?: LicenseAccessState): boolean {
  return state === "REQUIRED";
}

export async function resolveAppEntry(
  refresh: AccessRefreshResult,
  readLicenseState: () => Promise<LicenseAccessState>,
): Promise<AppEntryDecision> {
  if (refresh !== "unauthorized") return appEntryDecision(refresh);
  try {
    return appEntryDecision(refresh, await readLicenseState());
  } catch {
    return "retry";
  }
}

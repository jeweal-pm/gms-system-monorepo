import type { AccessRefreshResult } from "@/lib/domain-trpc-fetch";

export type LicenseAccessState = "VALID" | "EXPIRING" | "GRACE" | "EXPIRED" | "REVOKED" | "REQUIRED" | "UNVERIFIABLE";
export type AppEntryDecision = "ready" | "restricted" | "sign-in" | "retry";

/** The parent gate owns the single fresh Better Auth check before mounting the app shell. */
export function shouldStartInitialSessionCheck(isPending: boolean, completed: boolean, started: boolean): boolean {
  return !isPending && !completed && !started;
}

export type InitialSessionDecision = "continue" | "signed-out" | "retry";

export function isUnauthenticatedSessionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { status?: unknown; data?: { httpStatus?: unknown; code?: unknown }; shape?: { data?: { httpStatus?: unknown; code?: unknown } } };
  return candidate.status === 401 || candidate.data?.httpStatus === 401 || candidate.shape?.data?.httpStatus === 401 ||
    candidate.data?.code === "UNAUTHORIZED" || candidate.data?.code === "UNAUTHENTICATED" ||
    candidate.shape?.data?.code === "UNAUTHORIZED" || candidate.shape?.data?.code === "UNAUTHENTICATED";
}

/** A missing session after a failed check is not proof that the user has signed out. */
export function initialSessionDecision(hasSession: boolean, error: unknown): InitialSessionDecision {
  if (hasSession) return "continue";
  if (error === null || error === undefined) return "signed-out";
  return isUnauthenticatedSessionError(error) ? "signed-out" : "retry";
}

/** Once the app shell has entered, focus/session refreshes must not run the entry gate again. */
export function shouldResolveInitialDomainEntry(hasEntered: boolean, isPending: boolean, sessionCheckDone: boolean): boolean {
  return !hasEntered && !isPending && sessionCheckDone;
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

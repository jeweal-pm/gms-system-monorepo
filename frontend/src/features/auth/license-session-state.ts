import type { AccessRefreshResult } from "@/lib/domain-trpc-fetch";

export type LicenseAccessState = "VALID" | "EXPIRING" | "GRACE" | "EXPIRED" | "REVOKED" | "REQUIRED" | "UNVERIFIABLE";
export type AppEntryDecision = "ready" | "restricted" | "sign-in" | "retry";

/** The parent gate owns the single fresh Better Auth check before mounting the app shell. */
export function shouldStartInitialSessionCheck(isPending: boolean, completed: boolean, started: boolean): boolean {
  return !isPending && !completed && !started;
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

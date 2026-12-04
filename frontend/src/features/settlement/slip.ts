/**
 * receivable FE-RC-002: the slip rules shared by Payable and Receivable (one JPEG / PNG ≤ 5 MB on the Bank method).
 * Each domain supplies its own upload call and URL (master `/api/v1/payable/slips`, inventory `/receivable/slips`).
 */

export const SLIP_TYPES = ["image/jpeg", "image/png"] as const;
export const SLIP_MAX_BYTES = 5 * 1024 * 1024;
export const SLIP_INVALID = "Use a JPEG or PNG up to 5 MB.";
export const SLIP_UPLOAD_FAILED = "Couldn't upload the slip.";

/** Thrown by a domain's slip upload; `inline` = show under the slip (type / size), else a toast. */
export class SlipUploadError extends Error {
  constructor(message: string, readonly inline = false) {
    super(message);
  }
}

/** Client check before the upload: one JPEG / PNG ≤ 5 MB; null when fine. */
export const slipFileError = (file: Pick<File, "type" | "size">): string | null =>
  (SLIP_TYPES as readonly string[]).includes(file.type) && file.size > 0 && file.size <= SLIP_MAX_BYTES ? null : SLIP_INVALID;

/** The domain side of a slip: upload a file (→ its id) and the URL that serves it. */
export type SlipAdapter = { upload: (file: File) => Promise<string>; url: (fileId: string) => string };

/**
 * INV-20261204-001 P-6: the stored slip keeps no original file name (the server names it by its storage key), so the
 * name chosen at upload is remembered here per file id and shown again after Save / reload in this browser tab.
 * Bounded (last SLIP_NAMES_MAX names); sessionStorage is optional (private mode / blocked storage → memory only).
 */
export const SLIP_NAMES_MAX = 50;
const SLIP_NAMES_KEY = "gms.settlement.slipNames";
const NAME_MAX = 255;
let slipNames: Map<string, string> | null = null;

function names(): Map<string, string> {
  if (slipNames) return slipNames;
  slipNames = new Map();
  try {
    const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(SLIP_NAMES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      for (const entry of parsed.slice(-SLIP_NAMES_MAX)) {
        if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string") slipNames.set(entry[0], entry[1].slice(0, NAME_MAX));
      }
    }
  } catch {
    // Unreadable storage: names live in memory only.
  }
  return slipNames;
}

/** Remember the chosen file name of an uploaded slip. */
export function rememberSlipName(fileId: string, name: string) {
  const trimmed = name.trim().slice(0, NAME_MAX);
  if (!fileId || !trimmed) return;
  const map = names();
  map.delete(fileId);
  map.set(fileId, trimmed);
  while (map.size > SLIP_NAMES_MAX) map.delete(map.keys().next().value as string);
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SLIP_NAMES_KEY, JSON.stringify([...map]));
  } catch {
    // Storage full or blocked: keep the in-memory name.
  }
}

/** A saved slip's name: the remembered upload name, else "slip.png" / "slip.jpg". */
export const slipNameOf = (fileId: string, contentType: string): string => names().get(fileId) ?? (contentType === "image/png" ? "slip.png" : "slip.jpg");

/** Tests: forget the remembered names. */
export function resetSlipNames() {
  slipNames = null;
}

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

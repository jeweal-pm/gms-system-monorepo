import { URL_REVOKE_MS } from "../model/limits";

/**
 * FE-EP-001 print helper (ui-spec S-05, SA deltas "use getBlob() + own iframe"): the PDF goes into a hidden
 * same-origin iframe through an object URL and the iframe's print() opens the browser print dialog (printer or "Save
 * as PDF"). Fallback: a new tab; when that is blocked the caller offers Download PDF. Object URLs are revoked after 60 s.
 */

export type PrintOutcome = "printed" | "tab" | "blocked";

export type PrintEnv = {
  document: Document;
  open: (url: string) => Window | null;
  createUrl: (blob: Blob) => string;
  revokeUrl: (url: string) => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
};

export const browserPrintEnv = (): PrintEnv => ({
  document: window.document,
  open: (url) => window.open(url, "_blank", "noopener"),
  createUrl: (blob) => URL.createObjectURL(blob),
  revokeUrl: (url) => URL.revokeObjectURL(url),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
});

export function printPdf(blob: Blob, env: PrintEnv = browserPrintEnv()): Promise<PrintOutcome> {
  const url = env.createUrl(blob);
  const cleanup = (frame?: HTMLIFrameElement) =>
    env.setTimeout(() => {
      env.revokeUrl(url);
      frame?.remove();
    }, URL_REVOKE_MS);
  const fallback = (frame?: HTMLIFrameElement): PrintOutcome => {
    frame?.remove();
    const tab = env.open(url);
    cleanup();
    return tab ? "tab" : "blocked";
  };
  return new Promise((resolve) => {
    let frame: HTMLIFrameElement;
    try {
      frame = env.document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.setAttribute("tabindex", "-1");
      frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
      frame.onload = () => {
        try {
          const target = frame.contentWindow;
          if (!target) throw new Error("no frame window");
          target.focus();
          target.print();
          cleanup(frame);
          resolve("printed");
        } catch {
          resolve(fallback(frame));
        }
      };
      frame.src = url;
      env.document.body.appendChild(frame);
    } catch {
      resolve(fallback());
    }
  });
}

/** Download PDF (toast action) or the Excel file: a temporary link with the file name. */
export function downloadBlob(blob: Blob, fileName: string, env: Pick<PrintEnv, "document" | "createUrl" | "revokeUrl" | "setTimeout"> = browserPrintEnv()) {
  const url = env.createUrl(blob);
  const link = env.document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  env.document.body.appendChild(link);
  link.click();
  link.remove();
  env.setTimeout(() => env.revokeUrl(url), URL_REVOKE_MS);
}

/** ASCII-safe file name: "QT2610001.pdf", "purchase-outstanding-20261207.xlsx". */
export function safeFileName(base: string, extension: "pdf" | "xlsx"): string {
  const clean = base.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 80);
  return `${clean || "export"}.${extension}`;
}

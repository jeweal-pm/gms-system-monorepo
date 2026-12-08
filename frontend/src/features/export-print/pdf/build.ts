import type { PrintDoc } from "../model/doc";
import { plannedPages, toDefinition, type Images } from "./definition";
import type { PdfEngine } from "./engine";

/**
 * Builds the PDF and checks pdfmake laid it out on the pages the paging model planned (so Carried / Brought forward
 * and "(continued)" rows sit where they belong). When pdfmake needed more pages, the usable height is lowered and the
 * document built again, at most five times.
 */
export const FITS = [1, 0.94, 0.88, 0.8, 0.7] as const;

export type BuiltPdf = { bytes: Uint8Array; pages: number; fit: number };

export async function buildPdf(engine: PdfEngine, doc: PrintDoc, images: Images, signal?: AbortSignal): Promise<BuiltPdf> {
  let last: BuiltPdf | null = null;
  for (const fit of FITS) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const counter = { pages: 0 };
    const bytes = await engine.createPdf(toDefinition(doc, images, counter, fit)).getBuffer();
    last = { bytes, pages: Math.max(1, counter.pages), fit };
    if (last.pages <= plannedPages(doc, fit)) return last;
  }
  return last!;
}

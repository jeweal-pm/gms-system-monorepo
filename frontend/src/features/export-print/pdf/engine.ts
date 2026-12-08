/**
 * FE-EP-001 lazy loaders (ADR-0066 point 3, SA-EP-03/04): pdfmake and the IBM Plex Sans Thai WOFF files load only on
 * the first preview / print (dynamic `import()`, one promise per session). The bundled Roboto font file is never imported;
 * fonts come same-origin from `/fonts/ibm-plex-sans-thai/` and pdfmake may fetch no URL at all.
 */

export type PdfDefinition = Record<string, unknown>;
export type PdfEngine = { createPdf(definition: PdfDefinition): { getBuffer(): Promise<Uint8Array> } };

export const FONT_DIR = "/fonts/ibm-plex-sans-thai";
export const FONT_FILES = {
  regular: "IBMPlexSansThai-Regular.woff",
  medium: "IBMPlexSansThai-Medium.woff",
  semibold: "IBMPlexSansThai-SemiBold.woff",
} as const;

/** pdfmake families: Medium is its own family (pdfmake has normal / bold / italics only); bold = SemiBold. */
export const FONT_FAMILIES = {
  Plex: { normal: FONT_FILES.regular, bold: FONT_FILES.semibold, italics: FONT_FILES.regular, bolditalics: FONT_FILES.semibold },
  PlexMedium: { normal: FONT_FILES.medium, bold: FONT_FILES.semibold, italics: FONT_FILES.medium, bolditalics: FONT_FILES.semibold },
};

export function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let start = 0; start < view.length; start += 0x8000) binary += String.fromCharCode(...view.subarray(start, start + 0x8000));
  return btoa(binary);
}

/** The three font files as base64, fetched same-origin. */
export async function loadFontFiles(fetchFn: typeof fetch = fetch): Promise<Record<string, string>> {
  const entries = await Promise.all(
    Object.values(FONT_FILES).map(async (name) => {
      const response = await fetchFn(`${FONT_DIR}/${name}`, { credentials: "same-origin" });
      if (!response.ok) throw new Error(`font ${response.status}`);
      return [name, toBase64(await response.arrayBuffer())] as const;
    }),
  );
  return Object.fromEntries(entries);
}

let engine: Promise<PdfEngine> | null = null;

export function loadPdfEngine(): Promise<PdfEngine> {
  if (!engine) {
    engine = (async () => {
      const [module, fonts] = await Promise.all([import("pdfmake/build/pdfmake"), loadFontFiles()]);
      const pdfmake = module.default;
      pdfmake.setUrlAccessPolicy(() => false);
      pdfmake.addVirtualFileSystem(fonts);
      pdfmake.setFonts(FONT_FAMILIES);
      return pdfmake;
    })().catch((error: unknown) => {
      engine = null;
      throw error;
    });
  }
  return engine;
}

/** Builds the PDF bytes; `pageCount` is read from the footer callback pdfmake calls on every page. */
export async function renderPdf(pdf: PdfEngine, definition: PdfDefinition, counter: { pages: number }): Promise<Uint8Array> {
  return pdf.createPdf(definition).getBuffer().then((bytes) => {
    if (counter.pages < 1) counter.pages = 1;
    return bytes;
  });
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
import pdfmake from "pdfmake";
import { FONT_FAMILIES, FONT_FILES, type PdfEngine } from "@/features/export-print/pdf/engine";

/**
 * Test engine: the node build of the same pdfmake 0.3.15 with the vendored IBM Plex Sans Thai WOFF files in its
 * virtual file system and every URL / local file access denied (as the browser loader does).
 */
let ready = false;
export function nodePdfEngine(): PdfEngine {
  if (!ready) {
    const dir = join(__dirname, "../../public/fonts/ibm-plex-sans-thai");
    for (const name of Object.values(FONT_FILES)) pdfmake.sharedVirtualfs.writeFileSync(name, readFileSync(join(dir, name)));
    pdfmake.setUrlAccessPolicy(() => false);
    pdfmake.setLocalAccessPolicy(() => false);
    pdfmake.setFonts(FONT_FAMILIES);
    ready = true;
  }
  return pdfmake;
}

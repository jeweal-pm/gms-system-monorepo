import type { XSheet } from "./sheet";

/**
 * FE-EP-010 lazy writer (DEP-EP-02, ADR-0066 point 3): `write-excel-file/browser` loads on the first Excel click only.
 */
let writer: Promise<typeof import("write-excel-file/browser").default> | null = null;

export function loadExcelWriter() {
  if (!writer) {
    writer = import("write-excel-file/browser")
      .then((module) => module.default)
      .catch((error: unknown) => {
        writer = null;
        throw error;
      });
  }
  return writer;
}

export async function sheetToBlob(sheet: XSheet): Promise<Blob> {
  const write = await loadExcelWriter();
  return write(sheet.data as never, { sheet: sheet.sheet, columns: sheet.columns }).toBlob();
}

/**
 * export-print (ADR-0066): pdfmake 0.3.15 ships no TypeScript types and @types packages are not approved. Only the
 * parts the export-print module uses are declared; document definitions stay plain objects.
 */
declare module "pdfmake/build/pdfmake" {
  type OutputDocument = { getBuffer(): Promise<Uint8Array>; getBlob(): Promise<Blob> };
  const pdfmake: {
    createPdf(definition: Record<string, unknown>, options?: Record<string, unknown>): OutputDocument;
    setUrlAccessPolicy(policy: (url: string) => boolean): void;
    addVirtualFileSystem(vfs: Record<string, string>): void;
    setFonts(fonts: Record<string, Record<string, string>>): void;
  };
  export default pdfmake;
}

declare module "pdfmake" {
  type OutputDocument = { getBuffer(): Promise<Uint8Array> };
  const pdfmake: {
    createPdf(definition: Record<string, unknown>, options?: Record<string, unknown>): OutputDocument;
    setUrlAccessPolicy(policy: (url: string) => boolean): void;
    setLocalAccessPolicy(policy: (path: string) => boolean): void;
    setFonts(fonts: Record<string, Record<string, string>>): void;
    sharedVirtualfs: { writeFileSync(name: string, content: Uint8Array): void };
  };
  export = pdfmake;
}

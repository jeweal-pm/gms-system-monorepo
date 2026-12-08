import { IMAGE_CONCURRENCY, LOGO_PX, PDF_PHOTOS_MAX, PHOTO_PX } from "../model/limits";

/**
 * FE-EP-001 image loader (ui-spec "Photos"): same-origin photos and the logo, fetched with credentials four at a time,
 * drawn to a canvas (photos 96 px JPEG q 0.8, logo 160 px PNG) and handed to pdfmake as data URLs, so pdfmake never
 * fetches. A failed photo becomes null (the "Photo" placeholder). At most 300 photos per file.
 */

export type ImageEncoder = (blob: Blob, px: number, type: "image/jpeg" | "image/png") => Promise<string>;

/** Browser encoder: decode, contain into a px × px box, encode. */
export const canvasEncoder: ImageEncoder = async (blob, px, type) => {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, px / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    if (type === "image/jpeg") {
      context.fillStyle = "#FFFFFF";
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL(type, 0.8);
  } finally {
    bitmap.close();
  }
};

/** Only same-origin relative paths are fetched (never a third-party URL). */
export const isSameOriginPath = (url: string) => url.startsWith("/") && !url.startsWith("//");

export type LoadImagesOptions = {
  logo?: string | null;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  encode?: ImageEncoder;
  concurrency?: number;
};

/** URL → data URL (or null when it couldn't be loaded). Photos beyond the cap are left as placeholders. */
export async function loadImages(urls: readonly string[], options: LoadImagesOptions = {}): Promise<Map<string, string | null>> {
  const fetchFn = options.fetch ?? fetch;
  const encode = options.encode ?? canvasEncoder;
  const result = new Map<string, string | null>();
  const queue = urls.filter((url) => url === options.logo || isSameOriginPath(url));
  let photos = 0;
  const jobs = queue.filter((url) => url === options.logo || ++photos <= PDF_PHOTOS_MAX);
  for (const url of urls) result.set(url, null);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const url = jobs[next++]!;
      if (options.signal?.aborted) return;
      try {
        const response = await fetchFn(url, { credentials: "same-origin", signal: options.signal });
        if (!response.ok) continue;
        const logo = url === options.logo;
        result.set(url, await encode(await response.blob(), logo ? LOGO_PX : PHOTO_PX, logo ? "image/png" : "image/jpeg"));
      } catch (error) {
        if (options.signal?.aborted) throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.concurrency ?? IMAGE_CONCURRENCY, jobs.length) }, worker));
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  return result;
}

export const failedCount = (images: ReadonlyMap<string, string | null>, logo?: string | null) =>
  [...images].filter(([url, data]) => data === null && url !== logo).length;

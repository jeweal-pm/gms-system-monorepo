/**
 * DEP-EP-04: in-house Code 128-B encoder (no package). Output: module widths and an SVG string with black bars,
 * no human-readable text (ui-spec "Barcode"), used by pdfmake's `svg` node and the HTML preview.
 */

/** Bar / space widths of the 107 Code 128 symbols (0…105, 106 = stop). */
export const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
] as const;

const START_B = 104;
const STOP = 106;
/** Quiet zone on each side, in modules. */
export const QUIET_MODULES = 10;

/** Code 128-B symbol values (start, data, checksum, stop); characters outside ASCII 32…126 become "?". */
export function code128Values(text: string): number[] {
  const data = [...text].map((char) => {
    const code = char.charCodeAt(0);
    return code >= 32 && code <= 126 ? code - 32 : "?".charCodeAt(0) - 32;
  });
  const checksum = data.reduce((sum, value, index) => sum + value * (index + 1), START_B) % 103;
  return [START_B, ...data, checksum, STOP];
}

/** Alternating bar / space widths in modules, starting with a bar. */
export function code128Widths(text: string): number[] {
  return code128Values(text).flatMap((value) => [...CODE128_PATTERNS[value]!].map(Number));
}

/** SVG of the barcode; `width` × `height` in the caller's units (pt for pdfmake, px for the preview). */
export function code128Svg(text: string, width = 120, height = 18): string {
  const widths = code128Widths(text);
  const modules = widths.reduce((sum, w) => sum + w, 0) + 2 * QUIET_MODULES;
  let x = QUIET_MODULES;
  const bars: string[] = [];
  widths.forEach((w, index) => {
    if (index % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${w}" height="${height}"/>`);
    x += w;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${modules} ${height}" preserveAspectRatio="none"><g fill="#000">${bars.join("")}</g></svg>`;
}

/**
 * Thai line breaking for pdfmake (ui-spec "Thai", platform spec §8.7): Thai has no spaces, so a U+200B is put
 * between two Thai words (Intl.Segmenter "th" word granularity) and pdfmake can wrap there. Latin text, numbers and
 * existing spaces are left as they are.
 */
export const ZWSP = "​";
const THAI = /[฀-๿]/;
const THAI_START = /^[฀-๿]/;
const THAI_END = /[฀-๿]$/;

type Segmenter = { segment(input: string): Iterable<{ segment: string }> };

let segmenter: Segmenter | null | undefined;
function thaiSegmenter(): Segmenter | null {
  if (segmenter === undefined) {
    const Ctor = (Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: "word" }) => Segmenter }).Segmenter;
    segmenter = Ctor ? new Ctor("th", { granularity: "word" }) : null;
  }
  return segmenter;
}

export function breakThai(text: string): string {
  if (!text || !THAI.test(text)) return text;
  const words = thaiSegmenter();
  if (!words) return text;
  let out = "";
  let previous = "";
  for (const { segment } of words.segment(text)) {
    if (previous && THAI_END.test(previous) && THAI_START.test(segment)) out += ZWSP;
    out += segment;
    previous = segment;
  }
  return out;
}

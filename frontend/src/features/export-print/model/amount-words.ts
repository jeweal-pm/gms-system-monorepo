import { roundDecimalText } from "@/lib/number-format";

/**
 * FE-EP-005 amount in words (ui-spec "Amount in words", Q-EP-12): English. THB "{words} baht and {words} satang"
 * ("… baht only" without satang); other currencies "{words} {currency name} and nn/100". Negative or non-numeric
 * amounts give null (no words are printed).
 */

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion", "quadrillion"];

function underThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`);
  if (rest) parts.push(rest < 20 ? ONES[rest]! : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? `-${ONES[rest % 10]}` : ""}`);
  return parts.join(" ");
}

/** Whole number (as digit text, any size up to the quadrillions) → words. */
export function integerWords(digits: string): string {
  const clean = digits.replace(/^0+/, "");
  if (!clean) return ONES[0]!;
  const groups: number[] = [];
  for (let end = clean.length; end > 0; end -= 3) groups.unshift(Number(clean.slice(Math.max(0, end - 3), end)));
  if (groups.length > SCALES.length) return clean;
  return groups
    .map((group, index) => {
      if (!group) return "";
      const scale = SCALES[groups.length - 1 - index];
      return scale ? `${underThousand(group)} ${scale}` : underThousand(group);
    })
    .filter(Boolean)
    .join(" ");
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const CURRENCY_NAMES: Record<string, string> = {
  USD: "US dollars",
  EUR: "euros",
  GBP: "pounds sterling",
  JPY: "yen",
  CNY: "yuan",
  HKD: "Hong Kong dollars",
  SGD: "Singapore dollars",
  CHF: "Swiss francs",
  AUD: "Australian dollars",
  INR: "rupees",
};

export function amountInWords(amount: string | number, currency: string): string | null {
  const rounded = roundDecimalText(String(amount), 2);
  if (rounded === null || rounded.startsWith("-")) return null;
  const [whole = "0", cents = "00"] = rounded.split(".");
  const code = currency.trim().toUpperCase();
  if (code === "THB") {
    const baht = `${integerWords(whole)} baht`;
    return capitalize(Number(cents) ? `${baht} and ${integerWords(cents)} satang` : `${baht} only`);
  }
  const name = CURRENCY_NAMES[code] ?? code;
  return capitalize(`${integerWords(whole)}${name ? ` ${name}` : ""} and ${cents}/100`);
}

// ---- Thai (owner 2026-12-23: a Thai-language print reads the amount in Thai) ----

const TH_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const TH_UNITS = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];

/** Up to six digits ("101" → "หนึ่งร้อยเอ็ด", "21" → "ยี่สิบเอ็ด"); "" for zero. */
function thaiGroup(digits: string): string {
  let out = "";
  let higher = false;
  for (let index = 0; index < digits.length; index += 1) {
    const digit = Number(digits[index]);
    const place = digits.length - 1 - index;
    if (digit === 0) continue;
    if (place === 1 && digit === 1) out += "สิบ";
    else if (place === 1 && digit === 2) out += "ยี่สิบ";
    else if (place === 0 && digit === 1 && higher) out += "เอ็ด";
    else out += TH_DIGITS[digit]! + TH_UNITS[place]!;
    higher = true;
  }
  return out;
}

/** Whole number in Thai words, millions repeated ("1000000000000" → "หนึ่งล้านล้าน"). */
export function thaiIntegerWords(digits: string): string {
  const clean = digits.replace(/^0+/, "");
  if (!clean) return TH_DIGITS[0]!;
  const groups: string[] = [];
  for (let end = clean.length; end > 0; end -= 6) groups.unshift(clean.slice(Math.max(0, end - 6), end));
  return groups.map((group, index) => thaiGroup(group) + (index < groups.length - 1 ? "ล้าน" : "")).join("");
}

const THAI_CURRENCY_NAMES: Record<string, string> = {
  USD: "ดอลลาร์สหรัฐ",
  EUR: "ยูโร",
  GBP: "ปอนด์สเตอร์ลิง",
  JPY: "เยน",
  CNY: "หยวน",
  HKD: "ดอลลาร์ฮ่องกง",
  SGD: "ดอลลาร์สิงคโปร์",
  CHF: "ฟรังก์สวิส",
  AUD: "ดอลลาร์ออสเตรเลีย",
  INR: "รูปี",
};

/** THB "หนึ่งพันบาทถ้วน" / "…บาทห้าสิบสตางค์"; other currencies "{words} {currency} และ nn/100". */
export function amountInThaiWords(amount: string | number, currency: string): string | null {
  const rounded = roundDecimalText(String(amount), 2);
  if (rounded === null || rounded.startsWith("-")) return null;
  const [whole = "0", cents = "00"] = rounded.split(".");
  const code = currency.trim().toUpperCase();
  if (code === "THB") {
    const satang = Number(cents);
    if (!satang) return `${thaiIntegerWords(whole)}บาทถ้วน`;
    return `${Number(whole) ? `${thaiIntegerWords(whole)}บาท` : ""}${thaiIntegerWords(cents)}สตางค์`;
  }
  const name = THAI_CURRENCY_NAMES[code] ?? code;
  return `${thaiIntegerWords(whole)}${name ? ` ${name}` : ""} และ ${cents}/100`;
}

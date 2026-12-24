import { useLocale, useTranslations } from "next-intl";
import en from "../../messages/en.json";
import { NAV_TEXT_KEYS, type NavTextKey } from "@/features/home/nav-text";

/**
 * i18n FE-I18N-003/004 (owner 2026-12-21): the document pages build much of their text in plain functions (toasts, confirm
 * requests, error mappers, status notes, column titles), and tests and logic read that English. As with the shell
 * (`nav-text`), the English stays the data and is translated only where it is shown: `tx(text)` looks the English up in the
 * `doc` messages. A message without `{…}` matches exactly; one with placeholders matches as a pattern ("Saved {docNo}"),
 * and each captured part is translated again (a status, "this memo receive"). A document name ("memo receive",
 * "Memo Receives") falls back to its `nav` menu name, then an exact text in another letter case ("stone group"). Anything
 * unknown is shown as given. English returns the text as is.
 */
export type DocTextKey = keyof typeof en.doc;
type Values = Record<string, string>;
type DocTranslate = (key: DocTextKey, values?: Values) => string;

const EXACT = new Map<string, DocTextKey>();
const PATTERNS: { key: DocTextKey; re: RegExp; names: string[]; literal: number; constrained: number }[] = [];

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Placeholders that only ever hold a number ("{n}d overdue", "Page {n}"): matched as digits, so short patterns stay exact. */
const NUMBER_VALUES = new Set(["n", "days", "first", "last"]);
/** A placeholder that only holds one document number ("From {docRef}" = "From ST-0001"), so it wins over "From {date}". */
const DOC_REF_RE = "([A-Z][A-Z0-9-]*\\d)";

for (const [key, template] of Object.entries(en.doc) as [DocTextKey, string][]) {
  if (!template.includes("{")) {
    if (!EXACT.has(template)) EXACT.set(template, key);
    continue;
  }
  const names: string[] = [];
  const source = template
    .split(/(\{\w+\})/)
    .map((part) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      if (!name) return escapeRe(part);
      names.push(name);
      if (name === "docRef") return DOC_REF_RE;
      return NUMBER_VALUES.has(name) ? "(-?[\\d,]+(?:\\.\\d+)?)" : "([\\s\\S]+?)";
    })
    .join("");
  const constrained = names.filter((name) => name === "docRef" || NUMBER_VALUES.has(name)).length;
  PATTERNS.push({ key, re: new RegExp(`^${source}$`), names, literal: template.replace(/\{\w+\}/g, "").length, constrained });
}
/** Exact text by lower case, tried last: "Print saved stone group" finds "Stone Group"; "Manual code" finds "Manual Code". */
const EXACT_LOWER = new Map<string, DocTextKey>();
for (const [text, key] of EXACT) if (!EXACT_LOWER.has(text.toLowerCase())) EXACT_LOWER.set(text.toLowerCase(), key);
// The most specific pattern first: "Saved {docNo} as Draft" before "Saved {docNo}".
// On a tie, a pattern with constrained placeholders (numbers, a document number) before a free one.
PATTERNS.sort((a, b) => b.literal - a.literal || b.constrained - a.constrained);

/** Menu names by lower case, so "memo receive" / "Memo Receives" find `nav.memoReceive`. */
const NAV_BY_LOWER = new Map(Object.entries(NAV_TEXT_KEYS).map(([english, key]) => [english.toLowerCase(), key]));

function navNoun(text: string): NavTextKey | undefined {
  const lower = text.trim().toLowerCase();
  return NAV_BY_LOWER.get(lower) ?? (lower.endsWith("s") ? NAV_BY_LOWER.get(lower.slice(0, -1)) : undefined);
}

export const TX_MAX_LENGTH = 500;

/**
 * Placeholders that hold typed or sample data ("e.g. {example}", a search text, a code) or formatted values (a quantity, a
 * money amount, a date, a document reference): shown as given, never translated.
 */
const RAW_VALUES = new Set([
  "example", "search", "code", "qty", "money", "date", "ref", "n", "days", "first", "last",
  // FE-I18N-004 (stock documents, payable / receivable): document and stock numbers, quantities, prices, currency codes,
  // location and stone descriptions, party names.
  "docNo", "docRef", "stockId", "ids", "pcs", "weight", "price", "currency", "location", "stone", "partyName",
]);

/** The plain translator behind `useDocText` (tested without React). */
export function docTextOf(t: DocTranslate, nav: (key: NavTextKey) => string): (text: string) => string {
  const tx = (text: string): string => {
    // Long text (e.g. a server message) is shown as sent: bounds the pattern matching (security review advisory 2026-12-21).
    if (!text || text.length > TX_MAX_LENGTH) return text;
    const exact = EXACT.get(text);
    if (exact) return t(exact);
    for (const pattern of PATTERNS) {
      const match = pattern.re.exec(text);
      if (!match) continue;
      const values: Values = {};
      pattern.names.forEach((name, index) => {
        const part = match[index + 1] ?? "";
        values[name] = RAW_VALUES.has(name) ? part : tx(part);
      });
      return t(pattern.key, values);
    }
    const noun = navNoun(text);
    if (noun) return nav(noun);
    const lower = EXACT_LOWER.get(text.trim().toLowerCase());
    return lower ? t(lower) : text;
  };
  return tx;
}

const same = (text: string) => text;

/** `tx(english)`: the shown text in the chosen language; English is returned unchanged. */
export function useDocText(): (text: string) => string {
  const locale = useLocale();
  const t = useTranslations("doc");
  const nav = useTranslations("nav");
  // No memo: building the closure is cheap, and callers never depend on its identity.
  return locale === "en" ? same : docTextOf((key, values) => t(key, values), (key) => nav(key));
}

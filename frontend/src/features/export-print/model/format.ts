import { formatMoney, formatNumber, formatWeight, roundDecimalText } from "@/lib/number-format";

/**
 * export-print number / date formatting (ui-spec "Numbers", conventions "Formatting"): Decimal Setup places passed
 * in as plain values (never hooks inside builders), U+2212 for negatives, "–" for empty, dates in Asia/Bangkok.
 */

export type Places = { weightPlaces: number; pricePlaces: number };

export const EMPTY = "–";
export const MINUS = "−";

const isBlank = (value: unknown) => value === null || value === undefined || value === "";

/** A display number with the U+2212 minus. */
function withMinus(text: string): string {
  return text.startsWith("-") ? `${MINUS}${text.slice(1)}` : text;
}

export function money(value: string | number | null | undefined, places: Places): string {
  if (isBlank(value)) return EMPTY;
  return withMinus(formatMoney(value as string | number, places.pricePlaces));
}

export function weight(value: string | number | null | undefined, places: Places): string {
  if (isBlank(value)) return EMPTY;
  return withMinus(formatWeight(value as string | number, places.weightPlaces));
}

/** Pieces are whole numbers. */
export function pcs(value: string | number | null | undefined): string {
  if (isBlank(value)) return EMPTY;
  return withMinus(formatNumber(value as string | number, 0));
}

/** An exchange rate keeps its own places (up to 6). */
export function rate(value: string | number | null | undefined): string {
  if (isBlank(value)) return EMPTY;
  const text = String(value);
  const fraction = text.split(".")[1]?.replace(/0+$/, "") ?? "";
  return withMinus(formatNumber(text, Math.min(Math.max(fraction.length, 2), 6)));
}

/** A decimal text → a JS number for an Excel cell (null when not a number). */
export function toNumber(value: string | number | null | undefined, places = 4): number | null {
  if (isBlank(value)) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const rounded = roundDecimalText(value, places);
  return rounded === null ? null : Number(rounded);
}

/** The Excel number format for a number of places: "#,##0" / "#,##0.00". */
export const excelFormat = (places: number) => (places > 0 ? `#,##0.${"0".repeat(places)}` : "#,##0");

/** dd/mm/yyyy from an ISO date ("2026-10-19" or a timestamp, read in Asia/Bangkok). */
export function date(value: string | null | undefined): string {
  if (!value) return EMPTY;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  return dateFormatter.format(at);
}

const dateFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", year: "numeric" });
const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Bangkok",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const timeFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** dd/mm/yyyy HH:mm in Asia/Bangkok (printed time). */
export function dateTime(at: Date | string): string {
  const value = typeof at === "string" ? new Date(at) : at;
  return Number.isNaN(value.getTime()) ? String(at) : dateTimeFormatter.format(value).replace(",", "");
}

/** HH:mm in Asia/Bangkok. */
export function time(at: string): string {
  const value = new Date(at);
  return Number.isNaN(value.getTime()) ? "" : timeFormatter.format(value);
}

/** yyyymmdd in Asia/Bangkok (file names). */
export function stamp(at: Date): string {
  const [d, m, y] = dateFormatter.format(at).split("/");
  return `${y}${m}${d}`;
}

/** "1 item" / "3 items". */
export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

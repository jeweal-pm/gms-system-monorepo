import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, LOCALES, resolveLocale } from "@/i18n/config";
import { MESSAGES } from "@/i18n/messages";

const cookieSet = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ set: cookieSet, get: () => undefined }) }));

/** i18n (owner 2026-12-18): next-intl with Thai and English, locale kept in the NEXT_LOCALE cookie. */
describe("i18n config", () => {
  it("offers English and Thai, English by default", () => {
    expect(LOCALES).toEqual(["en", "th"]);
    expect(DEFAULT_LOCALE).toBe("en");
    expect(LOCALE_COOKIE).toBe("NEXT_LOCALE");
  });

  it("only listed locales are accepted; anything else falls back to English", () => {
    expect(isLocale("th")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
    expect(resolveLocale("th")).toBe("th");
    expect(resolveLocale("../../etc/passwd")).toBe("en");
    expect(resolveLocale(undefined)).toBe("en");
  });

  it("every language has the same message keys", () => {
    const keys = (value: unknown, prefix = ""): string[] =>
      typeof value === "object" && value !== null
        ? Object.entries(value).flatMap(([key, inner]) => keys(inner, `${prefix}${key}.`))
        : [prefix.slice(0, -1)];
    const english = keys(MESSAGES.en).sort();
    for (const locale of LOCALES) expect(keys(MESSAGES[locale]).sort()).toEqual(english);
  });

  it("the app wires next-intl: plugin in next.config, provider and <html lang> in the root layout", () => {
    expect(readFileSync("next.config.ts", "utf8")).toContain('createNextIntlPlugin("./src/i18n/request.ts")');
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toContain("<html lang={locale}");
    expect(layout).toContain("<NextIntlClientProvider locale={locale} messages={messages}>");
  });
});

describe("setLocale server action", () => {
  beforeEach(() => cookieSet.mockClear());

  it("saves a listed locale in a one-year, http-only, same-site cookie", async () => {
    const { setLocale } = await import("@/i18n/actions");
    await setLocale("th");
    expect(cookieSet).toHaveBeenCalledWith("NEXT_LOCALE", "th", expect.objectContaining({ path: "/", httpOnly: true, sameSite: "lax", maxAge: 31536000 }));
  });

  it("ignores anything that is not a listed locale", async () => {
    const { setLocale } = await import("@/i18n/actions");
    await setLocale("xx" as never);
    expect(cookieSet).not.toHaveBeenCalled();
  });
});

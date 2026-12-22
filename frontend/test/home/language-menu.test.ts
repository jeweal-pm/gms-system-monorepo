import { readFileSync } from "node:fs";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LANGUAGE_FLAG_SIZE, LANGUAGES, LanguageMenu, ThFlagIcon, UsFlagIcon } from "@/features/home/language-menu";
import { topbarIconButton } from "@/features/home/topbar";
import { MESSAGES } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/i18n/actions", () => ({ setLocale: vi.fn() }));

const inLocale = (locale: Locale, element: ReactElement) =>
  // NextIntlClientProvider's props type requires `children`, so it is passed as a prop here.
  // eslint-disable-next-line react/no-children-prop
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], children: element }));

/** UT-NAV-LANG-01…03: the topbar language button with the owner's 18 px US flag (2026-11-12). */
describe("topbar language menu", () => {
  it("UT-NAV-LANG-01 the flag is the owner's 18 × 18 SVG with a per-instance clip path", () => {
    expect(LANGUAGE_FLAG_SIZE).toBe(18);
    const html = renderToStaticMarkup(createElement("div", null, createElement(UsFlagIcon), createElement(UsFlagIcon)));
    expect(html.match(/width="18"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('viewBox="0 0 18 18"');
    expect(html).toContain("#D80027");
    expect(html).toContain("#0052B4");
    const ids = [...html.matchAll(/<clipPath id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`clip-path="url(#${id})"`);
  });

  it("UT-NAV-LANG-02 the closed button names the current language and opens a menu", () => {
    const html = inLocale("en", createElement(LanguageMenu, { topbarIconButton }));
    expect(html).toContain('aria-label="Language: English"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-flag="us"');
    expect(html).not.toContain('role="menu"');
    expect(LANGUAGES.map((language) => language.code)).toEqual(["en", "th"]);
  });

  it("UT-NAV-LANG-04 (owner 2026-12-18) Thai: the button shows the Thai flag and a Thai label", () => {
    const html = inLocale("th", createElement(LanguageMenu, { topbarIconButton }));
    expect(html).toContain('aria-label="ภาษา: ไทย"');
    expect(html).toContain('data-flag="th"');
    expect(html).not.toContain('data-flag="us"');
    // Each language is named in its own language.
    expect(LANGUAGES.map((language) => language.label)).toEqual(["English", "ไทย"]);
  });

  it("UT-NAV-LANG-05 the Thai flag is an 18 px round SVG with a per-instance clip path", () => {
    const html = renderToStaticMarkup(createElement("div", null, createElement(ThFlagIcon), createElement(ThFlagIcon)));
    expect(html).toContain('viewBox="0 0 18 18"');
    expect(html).toContain("#D80027");
    expect(html).toContain("#0052B4");
    const ids = [...html.matchAll(/<clipPath id="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(2);
  });

  it("UT-NAV-LANG-03 the topbar order follows the owner design: clock, language, notifications, full screen, account", () => {
    const source = readFileSync("src/features/home/topbar.tsx", "utf8");
    const order = ["<HeaderClock />", "<LanguageMenu", "<NotificationsBell />", "<FullscreenButton />", "<AccountMenu"].map((tag) => source.indexOf(tag));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

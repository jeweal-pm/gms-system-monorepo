import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: { signIn: { username: vi.fn() } } }));
vi.mock("@/lib/auth-trpc", () => ({ authTrpc: { useUtils: () => ({ license: { status: { fetch: vi.fn() } } }) } }));

const { AuthLayout } = await import("@/features/auth/auth-layout");
const { LoginForm, WRONG_CREDENTIALS } = await import("@/features/auth/login-form");
const { credentialsSchema } = await import("@/features/auth/schemas");

const page = () =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client: new QueryClient() }, createElement(AuthLayout, { title: "Welcome back", subtitle: "Log in to your account", loginStyle: true } as Parameters<typeof AuthLayout>[0], createElement(LoginForm))),
  );

/** Owner design 2026-12-04: login page sizes, fields and messages. */
describe("UT-LOGIN-DESIGN", () => {
  it("Welcome back 28 / 700, subtitle 14 / 400, 480 px form, 40 px to the fields", () => {
    const html = page();
    expect(html).toContain('<h1 class="text-[length:calc(28px+var(--gms-text-step))] leading-9 font-bold text-[#1C252E]">Welcome back</h1>');
    expect(html).toContain("text-sm leading-5 font-normal text-gms-text-secondary\">Log in to your account</p>");
    // Owner 2026-12-04: the text fields (and the form) are 480 px wide.
    expect(html).toContain("max-w-[480px]");
    expect(html).toContain("width:min(480px, calc(var(--app-vw) - 2.5rem))");
    expect(html).toContain('<header class="mb-10">');
  });
  it("Email / Password filled 56 px fields, Remember this device 14 / 400, 56 px Log in button", () => {
    const html = page();
    expect(html).toContain(">Email</label>");
    expect(html).toContain("h-14 w-full rounded-lg border border-[#EDEDED] bg-[#F3F3F4]");
    // Design: text box 24 px high, top at 25 px (1 px border + 24 px), 6 px + border below; label 8 px from the top, 16 px in.
    expect(html).toContain("px-4 pt-6 pb-1.5 font-sans");
    // Owner 2026-12-04: typed text IBM Plex Sans Thai (font-sans) 16 / 24, 400, no letter spacing.
    expect(html).toContain("font-sans text-base leading-6 font-normal tracking-normal");
    expect(html).toContain("focus:border-[#1C252E] focus:ring-1");
    expect(html).toMatch(/text-sm leading-5 font-normal text-\[#1C252E\]"><input type="checkbox"[^>]*>Remember this device/);
    expect(html).toContain("mt-10 h-14 w-full rounded-lg bg-[#006A70] text-base font-medium text-white");
    expect(html).not.toContain("Too many login attempts");
  });
  it("messages follow the design", () => {
    const result = credentialsSchema.safeParse({ username: " ", password: "" });
    expect(result.success).toBe(false);
    const messages = result.success ? [] : result.error.issues.map((issue) => issue.message);
    expect(messages).toEqual(["Please provide your email.", "Please provide your password."]);
    expect(WRONG_CREDENTIALS).toBe("That email and password combination is incorrect.");
  });
});

describe("UT-LOGIN-DEMO no demo-account boxes (owner 2026-12-04)", () => {
  it("the page shows no 'Use Username' boxes", () => {
    expect(page()).not.toContain("Use Username");
  });
});

describe("UT-LOGIN-EMPTY fields start empty (owner 2026-12-04)", () => {
  it("INV-20261021-012: the server-rendered form posts, so credentials never go into a query string", () => {
    const html = page();
    const form = html.match(/<form[^>]*>/)?.[0] ?? "";
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/login"');
    expect(form).not.toMatch(/method="get"/i);
  });
  it("no prefilled demo email or password", () => {
    const html = page();
    expect(html).not.toContain("superadmin@demo.com");
    expect(html).not.toContain("password123");
  });
});

describe("UT-LOGIN-SESSION session notice", () => {
  it("renders the initial session message", () => {
    const html = renderToStaticMarkup(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(LoginForm, { initialMessage: "Your secure session ended. Please sign in again." })),
    );

    expect(html).toContain("Your secure session ended. Please sign in again.");
  });
});

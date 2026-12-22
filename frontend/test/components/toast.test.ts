import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { inferToastTone, TOAST_ACTION_MS, TOAST_DURATION_MS, TOAST_PLACEMENT, ToastCard, ToastMark, ToastProvider, toastDuration, type ToastItem } from "@/components/ui/toast";

/** UT-TOAST-01…07: Toast Kit (owner 2026-12-11, ERP prototype). */

const card = (toast: Partial<ToastItem>) =>
  renderToStaticMarkup(createElement(ToastCard, { toast: { id: 1, tone: "success", message: "Saved", ...toast }, onDismiss: () => {} }));

describe("Toast Kit", () => {
  it("UT-TOAST-01 near-black pill, 14 / 20 white regular text, no close button", () => {
    const html = card({ message: "Added 3 items from PU · 3 load rows created" });
    expect(html).toContain("min-h-12 rounded-gms-md bg-gms-toast py-3 text-sm leading-5 font-normal text-gms-toast-text");
    expect(html).toContain("Added 3 items from PU · 3 load rows created");
    expect(html).not.toContain("Dismiss");
    expect(readFileSync("src/app/globals.css", "utf8")).toContain("--color-gms-toast: #0e1114;");
  });

  it("UT-TOAST-02 Icon + Text tones get a 20 px disc with their glyph; Text-only has none", () => {
    const mark = (tone: ToastItem["tone"]) => renderToStaticMarkup(createElement(ToastMark, { tone }));
    for (const tone of ["success", "warning", "error", "revise", "info"] as const) {
      expect(mark(tone)).toContain(`data-mark="${tone}"`);
      expect(mark(tone)).toContain("size-5 shrink-0 items-center justify-center rounded-full");
    }
    expect(mark("warning")).toContain(">!<");
    expect(mark("info")).toContain(">i<");
    expect(mark("text")).toBe("");
    expect(card({ tone: "text", message: "Editing. Save when you are done." })).toContain("px-4") // Kit: text-only 16 px in; with an icon 12 px left / 16 px right;
  });

  it("UT-TOAST-03 errors and warnings are alerts; the rest are polite status", () => {
    expect(card({ tone: "error" })).toContain('role="alert"');
    expect(card({ tone: "warning" })).toContain('role="alert"');
    for (const tone of ["success", "info", "revise", "text"] as const) expect(card({ tone })).toContain('role="status"');
  });

  it("UT-TOAST-04 an action (Undo) sits after a divider, in bold", () => {
    expect(card({})).not.toContain("Undo");
    const html = card({ message: "Row 2 removed", action: { label: "Undo", onClick: () => {} } });
    expect(html).toContain("h-4 w-px shrink-0 bg-white/40");
    expect(html).toMatch(/font-semibold[^"]*">Undo<\/button>/);
  });

  it("UT-TOAST-05 top right 16 px below the tab bar and 24 px from the right; phones bottom centre; toasts stack (owner 2026-12-14)", () => {
    expect(TOAST_PLACEMENT).toContain("sm:right-6");
    expect(TOAST_PLACEMENT).toContain("sm:top-[calc(var(--spacing-gms-topbar)+16px)]");
    expect(TOAST_PLACEMENT).toContain("inset-x-4 bottom-6");
    expect(renderToStaticMarkup(createElement(ToastProvider, null, "page"))).toContain('aria-live="polite"');
    const source = readFileSync("src/components/ui/toast.tsx", "utf8");
    expect(source).toContain("setToasts((current) => [item, ...current].slice(0, TOAST_MAX));");
    // A nested provider (older pages) hands toasts to the shell's one, which sits outside the tab panes.
    expect(source).toContain("if (parent) return <>{children}</>;");
  });

  it("UT-TOAST-06 kit times: success 3 s, with Undo 6 s (hover pauses), warning 4 s, error 5 s, revise 3 s, info 3 s, text 2.5 s", () => {
    expect(TOAST_DURATION_MS).toEqual({ success: 3000, warning: 4000, error: 5000, revise: 3000, info: 3000, text: 2500 });
    expect(TOAST_ACTION_MS).toBe(6000);
    expect(toastDuration({ tone: "success", action: { label: "Undo", onClick: () => {} } })).toBe(6000);
    expect(toastDuration({ tone: "info", durationMs: 8000 })).toBe(8000);
    expect(readFileSync("src/components/ui/toast.tsx", "utf8")).toContain("onMouseEnter={() => onHover(true)}");
    const host = readFileSync("src/features/home/tabs/tab-host.tsx", "utf8");
    // i18n FE-I18N-002: the Undo label comes from the messages (common.undo).
    expect(host).toContain('{ label: common("undo"), onClick: undo }, { durationMs: TAB_UNDO_MS }');
  });

  it("UT-TOAST-07 the older page toast reads a tone from its text and uses the same pill", () => {
    expect(inferToastTone("Could not save the quotation.")).toBe("error");
    // Owner 2026-12-14: prompts to fill a field are warnings.
    expect(inferToastTone("Fill in the required fields to save")).toBe("warning");
    expect(inferToastTone("Pick at least one PU line to load")).toBe("warning");
    expect(inferToastTone("Choose an account")).toBe("warning");
    expect(inferToastTone("Saved as QT2611004")).toBe("success");
    expect(inferToastTone("Editing. Save when you are done.")).toBe("text");
    const source = readFileSync("src/features/quotation/components/ui.tsx", "utf8");
    expect(source).toContain('export { Toast } from "@/components/ui/toast";');
    expect(readFileSync("src/features/approve-center/components/ApproveCenterPage.tsx", "utf8")).toContain('toast.show(target.kind === "reject" ? "error" : "revise"');
  });
});

describe("Toast motion (owner 2026-12-11, like the Base UI toast example)", () => {
  it("UT-TOAST-08 starts hidden off the edge, slides in with a fade and slides out before it is removed", () => {
    const html = card({});
    expect(html).toContain("data-state=\"starting\"");
    expect(html).toContain("gms-toast pointer-events-auto");
    const source = readFileSync("src/components/ui/toast.tsx", "utf8");
    expect(source).toContain("export const TOAST_EXIT_MS = 500;");
    expect(source).toContain("window.setTimeout(() => dismissRef.current(), TOAST_EXIT_MS)");
    expect(source).toContain("window.setTimeout(() => setPhase(\"ending\"), durationMs)");
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1)");
    expect(css).toContain(".gms-toast[data-state=\"starting\"], .gms-toast[data-state=\"ending\"] { opacity: 0; transform: translateY(150%); }");
    expect(css).toContain("transform: translateY(-150%)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce) { .gms-toast { transition-property: opacity;");
  });
});

describe("UT-TOAST-08 stack (owner 2026-12-14)", () => {
  it("collapsed: newest in front, older peek 10 px lower and 5 % smaller, only 3 visible; fanned out: 8 px apart", async () => {
    const { stackLayout, TOAST_REPEAT_MS } = await import("@/components/ui/toast");
    expect(stackLayout([36, 36, 36, 36], false)).toEqual([
      { y: 0, scale: 1, opacity: 1 },
      { y: 10, scale: 0.95, opacity: 1 },
      { y: 20, scale: 0.9, opacity: 1 },
      { y: 30, scale: 0.85, opacity: 0 },
    ]);
    expect(stackLayout([36, 56, 36], true).map((at) => at.y)).toEqual([0, 44, 108]);
    expect(TOAST_REPEAT_MS).toBe(3000);
  });

  it("page toasts go to the shell stack, once per message, and clear the page state at once", () => {
    const source = readFileSync("src/components/ui/toast.tsx", "utf8").replace(/\r\n/g, "\n");
    expect(source).toContain("api.show(shown, message);\n    closeRef.current();");
    expect(source).toContain("if (sent.current === key) return;");
  });

  it("is 48 px on one line and 64 px on two (owner 2026-12-15)", async () => {
    const { TOAST_MIN_HEIGHT } = await import("@/components/ui/toast");
    expect(TOAST_MIN_HEIGHT).toBe(48);
    const html = card({});
    // min-h-12 = 48 px; py-3 + two 20 px lines = 64 px.
    expect(html).toContain("min-h-12");
    expect(html).toContain("py-3 text-sm leading-5");
  });
});

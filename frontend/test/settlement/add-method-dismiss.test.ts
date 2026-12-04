import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * INV-20261204-001 P-3: the "Add method" menu closes on Esc (focus back on the button) and on a click outside, through
 * the app's shared `useDismiss` (the O/S Receivable / Memo Outstanding menus). No DOM here: `useEffect` runs at once and
 * `document` is a listener recorder.
 */

let cleanup: (() => void) | void;
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), useEffect: (effect: () => (() => void) | void) => void (cleanup = effect()) }));

type Listener = (event: { target?: unknown; key?: string }) => void;
function fakeDocument() {
  const listeners = new Map<string, Listener>();
  return {
    listeners,
    addEventListener: (type: string, listener: Listener) => void listeners.set(type, listener),
    removeEventListener: (type: string) => void listeners.delete(type),
  };
}

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

describe("P-3 Add method menu dismiss", () => {
  const inside = { name: "menu item" };
  const triggerNode = { name: "button" };
  const setup = async (open: boolean) => {
    const doc = fakeDocument();
    vi.stubGlobal("document", doc);
    const { useDismiss: listenDismiss } = await import("@/features/memo-outstanding-vendor/components/parts");
    const onClose = vi.fn();
    const focus = vi.fn();
    const box = { current: { contains: (node: unknown) => node === inside } } as never;
    const trigger = { current: { contains: (node: unknown) => node === triggerNode, focus } } as never;
    listenDismiss(open, box, trigger, onClose);
    return { doc, onClose, focus };
  };

  it("Esc closes it and returns focus to Add method", async () => {
    const { doc, onClose, focus } = await setup(true);
    doc.listeners.get("keydown")!({ key: "a" });
    expect(onClose).not.toHaveBeenCalled();
    doc.listeners.get("keydown")!({ key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("a click outside closes it; a click on the menu or the button does not", async () => {
    const { doc, onClose } = await setup(true);
    doc.listeners.get("mousedown")!({ target: inside });
    doc.listeners.get("mousedown")!({ target: triggerNode });
    expect(onClose).not.toHaveBeenCalled();
    doc.listeners.get("mousedown")!({ target: { name: "Grand Total" } });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closed: no listeners; cleanup removes them", async () => {
    expect((await setup(false)).doc.listeners.size).toBe(0);
    const { doc } = await setup(true);
    expect(doc.listeners.size).toBe(2);
    cleanup?.();
    cleanup = undefined;
    expect(doc.listeners.size).toBe(0);
  });

  it("the Add method menu is wired to useDismiss with its menu and button refs", () => {
    const source = readFileSync(join(process.cwd(), "src/features/settlement/components/payment-methods-panel.tsx"), "utf8");
    expect(source).toContain("useDismiss(open && unused.length > 0, menuRef, triggerRef, close)");
    expect(source).toMatch(/<ul ref=\{menuRef\} role="menu"/);
    expect(source).toMatch(/ref=\{triggerRef\}\s+type="button"\s+aria-haspopup="menu"/);
  });
});

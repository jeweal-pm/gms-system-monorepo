"use client";

import { Check, Undo2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "./button";
import { useDocText } from "@/i18n/doc-text";

/**
 * Toast Kit (owner 2026-12-11, ERP prototype): two shapes — Icon + Text (success, warning, error, revise, info) and
 * Text-only — on a near-black pill, top right (16 px below the tab bar, 24 px from the right; bottom centre on phones),
 * no close button, gone by itself.
 *
 * Owner 2026-12-14: repeated actions STACK (like the MUI toast stack): the newest sits in front and older ones peek out
 * behind it; hovering the stack fans it out into a list and pauses every timer. A toast shown again while one is still
 * up stays REPEAT_MS (3 s). Every toast lives in the one shell-level provider, outside the tab panes, so switching tabs
 * never stops its timer (a page-level provider or `<Toast>` inside a hidden tab used to freeze until the tab came back).
 */
export type ToastTone = "success" | "info" | "warning" | "error" | "revise" | "text";
/** Optional text action after a divider (the kit's "Undo"). */
export type ToastAction = { label: string; onClick: () => void };
/** `durationMs` overrides the tone's time (e.g. the tab Undo toast, owner 2026-11-16). */
export type ToastItem = { id: number; tone: ToastTone; message: string; action?: ToastAction; durationMs?: number };
type ToastApi = { show: (tone: ToastTone, message: string, action?: ToastAction, options?: { durationMs?: number }) => void };

/** Kit times: Success 3 s, with Undo 6 s, Warning 4 s, Error 5 s, Revise 3 s, Info 3 s, Text-only 2.5 s. */
export const TOAST_DURATION_MS: Readonly<Record<ToastTone, number>> = { success: 3_000, warning: 4_000, error: 5_000, revise: 3_000, info: 3_000, text: 2_500 };
/** A toast with an action (Undo) stays 6 s, and hovering it pauses the timer. */
export const TOAST_ACTION_MS = 6_000;
/** Owner 2026-12-14: each toast added while others are still showing (a repeated action) stays 3 s. */
export const TOAST_REPEAT_MS = 3_000;
/** At most this many toasts are kept; the fourth and older fade out behind the stack. */
export const TOAST_MAX = 5;
export const TOAST_VISIBLE = 3;
/** Collapsed stack: each older toast peeks 10 px below and 5 % smaller; fanned out they sit 8 px apart. */
export const STACK_PEEK = 10;
export const STACK_GAP = 8;
/** Owner 2026-12-15: a one-line toast is 48 px tall (min-h-12); two lines are 64 px (2 × 20 px text + 12 px above and below). */
export const TOAST_MIN_HEIGHT = 48;

export const toastDuration = (toast: Pick<ToastItem, "tone" | "action" | "durationMs">) =>
  toast.durationMs ?? (toast.action ? TOAST_ACTION_MS : TOAST_DURATION_MS[toast.tone]);

/** Top right: 16 px below the 40 px tab bar and 24 px from the right (Toast Kit placement note); phones: bottom centre. */
export const TOAST_PLACEMENT =
  "pointer-events-none fixed inset-x-4 bottom-6 z-[70] flex justify-center sm:inset-x-auto sm:right-6 sm:bottom-auto sm:top-[calc(var(--spacing-gms-topbar)+16px)] sm:justify-end";

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>");
  return context;
}

/** Where each toast of the stack sits: collapsed (peeking) or fanned out into a list (`heights` newest first). */
export function stackLayout(heights: readonly number[], expanded: boolean): { y: number; scale: number; opacity: number }[] {
  let y = 0;
  return heights.map((height, index) => {
    const at = expanded ? { y, scale: 1, opacity: index < TOAST_MAX ? 1 : 0 } : { y: index * STACK_PEEK, scale: 1 - index * 0.05, opacity: index < TOAST_VISIBLE ? 1 : 0 };
    y += height + STACK_GAP;
    return at;
  });
}

/**
 * C-18 + Toast Kit: a stack of toasts inside a polite live region; never takes focus. A provider nested inside another
 * (older pages wrap themselves) hands everything to the outer, shell-level one.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const parent = useContext(ToastContext);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [hovered, setHovered] = useState(false);
  const nextId = useRef(1);
  const live = useRef(0);
  useEffect(() => {
    live.current = toasts.length;
  }, [toasts.length]);

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);
  const show = useCallback((tone: ToastTone, message: string, action?: ToastAction, options?: { durationMs?: number }) => {
    const id = nextId.current++;
    const repeat = live.current > 0 && options?.durationMs === undefined && !action;
    const item: ToastItem = { id, tone, message, action, durationMs: options?.durationMs ?? (repeat ? TOAST_REPEAT_MS : undefined) };
    live.current += 1;
    setToasts((current) => [item, ...current].slice(0, TOAST_MAX));
  }, []);
  const api = useMemo(() => parent ?? { show }, [parent, show]);

  if (parent) return <>{children}</>;
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" aria-atomic="false" className={TOAST_PLACEMENT}>
        <ToastStack toasts={toasts} hovered={hovered} onHover={setHovered} onDismiss={dismiss} />
      </div>
    </ToastContext.Provider>
  );
}

function ToastStack({ toasts, hovered, onHover, onDismiss }: { toasts: ToastItem[]; hovered: boolean; onHover: (value: boolean) => void; onDismiss: (id: number) => void }) {
  // Each toast's height, kept current by a ResizeObserver (it reports once on observe, then on every change).
  const [heights, setHeights] = useState<Record<number, number>>({});
  const observer = useRef<ResizeObserver | null>(null);
  const watch = (id: number) => (node: HTMLDivElement | null) => {
    if (typeof ResizeObserver === "undefined" || !node) return;
    observer.current ??= new ResizeObserver((entries) =>
      setHeights((current) => {
        let changed = false;
        const next = { ...current };
        for (const entry of entries) {
          const id = Number((entry.target as HTMLElement).dataset.toastId);
          const height = (entry.target as HTMLElement).offsetHeight;
          if (next[id] !== height) {
            next[id] = height;
            changed = true;
          }
        }
        // Unchanged heights keep the same object, so re-observing on a render does not render again.
        return changed ? next : current;
      }),
    );
    node.dataset.toastId = String(id);
    observer.current.observe(node);
    return () => observer.current?.unobserve(node);
  };
  useEffect(() => {
    if (toasts.length === 0) onHover(false);
  }, [toasts.length, onHover]);
  const layout = stackLayout(toasts.map((toast) => heights[toast.id] ?? TOAST_MIN_HEIGHT), hovered && toasts.length > 1);
  const front = heights[toasts[0]?.id] ?? TOAST_MIN_HEIGHT;
  const height = hovered && toasts.length > 1 ? layout.at(-1)!.y + (heights[toasts.at(-1)!.id] ?? TOAST_MIN_HEIGHT) : front + Math.min(toasts.length - 1, TOAST_VISIBLE - 1) * STACK_PEEK;

  return (
    <div
      data-toast-stack
      data-expanded={hovered && toasts.length > 1 ? "" : undefined}
      className="pointer-events-auto relative w-fit max-w-full"
      style={{ height: toasts.length ? height : 0, minWidth: toasts.length ? undefined : 0 }}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      {toasts.map((toast, index) => (
        <div
          key={toast.id}
          ref={watch(toast.id)}
          data-stack-index={index}
          className={cx("gms-toast-slot right-0 top-0 flex justify-end", index === 0 ? "relative" : "absolute")}
          style={{ zIndex: TOAST_MAX - index, transform: `translateY(${layout[index].y}px) scale(${layout[index].scale})`, opacity: layout[index].opacity }}
        >
          <ToastCard toast={toast} onDismiss={onDismiss} paused={hovered} />
        </div>
      ))}
    </div>
  );
}

const MARK_TONE: Record<Exclude<ToastTone, "text">, string> = {
  success: "bg-[#34C77B] text-[#0E1114]",
  warning: "bg-[#F5B53D] text-[#0E1114]",
  error: "bg-[#F2606C] text-[#0E1114]",
  revise: "bg-[#F5C842] text-[#0E1114]",
  info: "bg-[#6FA6F2] text-white",
};

/** Kit icon: a 20 px filled disc with the tone's glyph (✓, !, ×, ↺, i). Text-only toasts have none. */
export function ToastMark({ tone }: { tone: ToastTone }) {
  if (tone === "text") return null;
  return (
    <span aria-hidden data-mark={tone} className={cx("flex size-5 shrink-0 items-center justify-center rounded-full", MARK_TONE[tone])}>
      {tone === "success" && <Check size={12} strokeWidth={3} />}
      {tone === "error" && <X size={12} strokeWidth={3} />}
      {tone === "revise" && <Undo2 size={12} strokeWidth={2.75} />}
      {tone === "warning" && <span className="text-[length:calc(12px+var(--gms-text-step))] leading-none font-extrabold">!</span>}
      {tone === "info" && <span className="text-[length:calc(12px+var(--gms-text-step))] leading-none font-bold">i</span>}
    </span>
  );
}

/** Motion phases (data-state): starting → shown → ending; the exit lasts TOAST_EXIT_MS before the toast is removed. */
export type ToastPhase = "starting" | "shown" | "ending";
export const TOAST_EXIT_MS = 500;

/** Errors and warnings are alerts; the rest are polite status messages. */
const roleOf = (tone: ToastTone) => (tone === "error" || tone === "warning" ? "alert" : "status");

/**
 * The kit's pill: near-black, 8 px radius, 48 px tall on one line and 64 px on two (owner 2026-12-15), 14 px / 20 px white text, icon 20 px, 12 px in from the left; an action sits
 * after a thin divider in bold. `paused` (the stack is hovered) stops the timer; it restarts from the full time after.
 * Motion (owner 2026-12-11, CSS only): slides in from the edge while fading in, slides back out on dismiss.
 */
export function ToastView({ tone, message, action, durationMs, onDismiss, paused = false }: { tone: ToastTone; message: string; action?: ToastAction; durationMs: number; onDismiss: () => void; paused?: boolean }) {
  const [phase, setPhase] = useState<ToastPhase>("starting");
  // FE-I18N-004: `useToast().show(tone, english)` callers pass English; the pill shows it in the chosen language.
  const tx = useDocText();
  // The latest onDismiss without restarting the timer when a page re-renders with a new inline callback.
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);
  // Enter: one frame at the starting style, then the transition runs to the shown style. A hidden browser tab runs no
  // frames, so a timeout backs it up.
  useEffect(() => {
    const show = () => setPhase((current) => (current === "starting" ? "shown" : current));
    const frame = requestAnimationFrame(show);
    const fallback = window.setTimeout(show, 50);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
  }, []);
  // Exit: play the ending style, then remove.
  useEffect(() => {
    if (phase !== "ending") return undefined;
    const timer = window.setTimeout(() => dismissRef.current(), TOAST_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const close = () => setPhase("ending");
  useEffect(() => {
    if (paused || phase === "ending") return undefined;
    const timer = window.setTimeout(() => setPhase("ending"), durationMs);
    return () => window.clearTimeout(timer);
  }, [paused, durationMs, phase]);

  return (
    <div
      role={roleOf(tone)}
      data-tone={tone}
      data-state={phase}
      className={cx(
        "gms-toast pointer-events-auto flex max-w-[min(560px,calc(var(--app-vw)-32px))] items-center gap-2.5 min-h-12 rounded-gms-md bg-gms-toast py-3 text-sm leading-5 font-normal text-gms-toast-text shadow-gms-overlay",
        tone === "text" ? "px-4" : "pr-4 pl-3",
      )}
    >
      <ToastMark tone={tone} />
      <p className="min-w-0">{tx(message)}</p>
      {action && (
        <>
          <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" />
          <button
            type="button"
            onClick={() => {
              action.onClick();
              close();
            }}
            className="shrink-0 rounded-gms-sm px-1 font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-toast-text"
          >
            {action.label}
          </button>
        </>
      )}
    </div>
  );
}

export function ToastCard({ toast, onDismiss, paused }: { toast: ToastItem; onDismiss: (id: number) => void; paused?: boolean }) {
  const close = useCallback(() => onDismiss(toast.id), [onDismiss, toast.id]);
  return <ToastView tone={toast.tone} message={toast.message} action={toast.action} durationMs={toastDuration(toast)} onDismiss={close} paused={paused} />;
}

/**
 * Tone of a message from a page that only passes text (the older `Toast`): failures read as errors; owner 2026-12-14:
 * prompts to fill / pick / choose a field read as warnings; done-actions as success.
 */
export function inferToastTone(message: string): ToastTone {
  if (/\b(could ?n[o']t|cannot|can't|failed|error|not allowed|refused|denied|no longer|unavailable|isn't available)\b/i.test(message)) return "error";
  if (/\b(required|fill in|pick|choose|select|enter|at least|missing|invalid|please|must)\b/i.test(message)) return "warning";
  if (/\b(saved|added|removed|deleted|created|updated|copied|approved|restored|sent|exported|printed)\b/i.test(message)) return "success";
  return "text";
}

/**
 * Page-level toast (setToast pages): hands the message to the shell's toast stack and clears the page's state at once,
 * so the timer runs outside the tab (hidden tabs pause their effects) and showing the same message again stacks a new one.
 * Without a provider (tests, isolated renders) it shows the pill in place.
 */
export function Toast({ message: english, onClose, tone }: { message: string; onClose: () => void; tone?: ToastTone }) {
  const api = useContext(ToastContext);
  // FE-I18N-004: the tone is read from the English message; the shown text follows the chosen language.
  const shown = tone ?? inferToastTone(english);
  const message = useDocText()(english);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  // Once per message (Strict Mode runs effects twice in development; refs survive that).
  const sent = useRef("");
  useEffect(() => {
    if (!api) return;
    const key = `${shown}|${message}`;
    if (sent.current === key) return;
    sent.current = key;
    api.show(shown, message);
    closeRef.current();
  }, [api, shown, message]);
  if (api) return null;
  return (
    <div aria-live="polite" aria-atomic="true" className={TOAST_PLACEMENT}>
      <ToastView tone={shown} message={message} durationMs={TOAST_DURATION_MS[shown]} onDismiss={onClose} />
    </div>
  );
}

"use client";

import { Check, Undo2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "./button";

/**
 * Toast Kit (owner 2026-12-11, ERP prototype): two shapes — Icon + Text (success, warning, error, revise, info) and
 * Text-only — on a near-black pill, top right (24 px below the tab bar, 24 px from the right; bottom centre on phones),
 * ONE at a time (a new toast replaces the current one), no close button, gone by itself.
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

export const toastDuration = (toast: Pick<ToastItem, "tone" | "action" | "durationMs">) =>
  toast.durationMs ?? (toast.action ? TOAST_ACTION_MS : TOAST_DURATION_MS[toast.tone]);

/** Top right: 24 px below the 40 px tab bar and 24 px from the right; phones: bottom centre. */
export const TOAST_PLACEMENT =
  "pointer-events-none fixed inset-x-4 bottom-6 z-[70] flex justify-center sm:inset-x-auto sm:right-6 sm:bottom-auto sm:top-[calc(var(--spacing-gms-topbar)+24px)] sm:justify-end";

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>");
  return context;
}

/** C-18 + Toast Kit: one toast at a time inside a polite live region; never takes focus. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToast((current) => (current?.id === id ? null : current)), []);
  const show = useCallback((tone: ToastTone, message: string, action?: ToastAction, options?: { durationMs?: number }) => {
    const id = nextId.current++;
    setToast({ id, tone, message, action, durationMs: options?.durationMs });
  }, []);
  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" aria-atomic="true" className={TOAST_PLACEMENT}>
        {toast && <ToastCard key={toast.id} toast={toast} onDismiss={dismiss} />}
      </div>
    </ToastContext.Provider>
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
      {tone === "warning" && <span className="text-[12px] leading-none font-extrabold">!</span>}
      {tone === "info" && <span className="text-[12px] leading-none font-bold">i</span>}
    </span>
  );
}

/** Motion phases (data-state): starting → shown → ending; the exit lasts TOAST_EXIT_MS before the toast is removed. */
export type ToastPhase = "starting" | "shown" | "ending";
export const TOAST_EXIT_MS = 500;

/** Errors and warnings are alerts; the rest are polite status messages. */
const roleOf = (tone: ToastTone) => (tone === "error" || tone === "warning" ? "alert" : "status");

/**
 * The kit's pill: near-black, 8 px radius, 14 px / 20 px white text; an action sits after a thin divider in bold.
 * Hover pauses the timer (the kit: "6 s · hover pauses"); leaving restarts it.
 * Motion (owner 2026-12-11, like the Base UI toast example, CSS only): it slides in from the edge while fading in and
 * slides back out on dismiss, 500 ms cubic-bezier(0.22, 1, 0.36, 1); `.gms-toast` in globals.css, off for reduced motion.
 */
export function ToastView({ tone, message, action, durationMs, onDismiss }: { tone: ToastTone; message: string; action?: ToastAction; durationMs: number; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const [phase, setPhase] = useState<ToastPhase>("starting");
  // The latest onDismiss without restarting the timer when a page re-renders with a new inline callback.
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);
  // Enter: one frame at the starting style, then the transition runs to the shown style.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setPhase((current) => (current === "starting" ? "shown" : current)));
    return () => cancelAnimationFrame(frame);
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
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={cx(
        "gms-toast pointer-events-auto flex max-w-[min(560px,calc(var(--app-vw)-32px))] items-center gap-2.5 rounded-gms-md bg-gms-toast py-2 text-sm leading-5 font-normal text-gms-toast-text shadow-gms-overlay",
        tone === "text" ? "px-3" : "pr-3 pl-2.5",
      )}
    >
      <ToastMark tone={tone} />
      <p className="min-w-0">{message}</p>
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

export function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: number) => void }) {
  const close = useCallback(() => onDismiss(toast.id), [onDismiss, toast.id]);
  return <ToastView tone={toast.tone} message={toast.message} action={toast.action} durationMs={toastDuration(toast)} onDismiss={close} />;
}

/** Tone of a message from a page that only passes text (the older `Toast`): failures read as errors, done-actions as success. */
export function inferToastTone(message: string): ToastTone {
  if (/\b(could ?n[o']t|cannot|can't|failed|error|invalid|required|not allowed|refused|denied|no longer|unavailable|isn't available)\b/i.test(message)) return "error";
  if (/\b(saved|added|removed|deleted|created|updated|copied|approved|restored|sent|exported|printed)\b/i.test(message)) return "success";
  return "text";
}

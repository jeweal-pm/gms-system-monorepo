"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { authClient } from "@/lib/auth-client";
import { authTrpc } from "@/lib/auth-trpc";
import { renewAccessResult } from "@/lib/domain-trpc-fetch";
import { clearAccountCache } from "@/lib/session-cache";
import { resolveAppEntry } from "./license-session-state";
import { credentialsSchema, type CredentialsValues } from "./schemas";

/**
 * Owner design 2026-12-04: 56 px filled fields (#F3F3F4, radius 8) with the 12 px label inside; hover = 1 px dark border,
 * focus = 2 px dark border; an invalid field keeps a red border and its message (14 px, red) sits under it.
 * Typed text: IBM Plex Sans Thai 16 px / 24 px, 400, letter-spacing 0 (owner 2026-12-04).
 */
const fieldClass =
  "h-14 w-full rounded-lg border border-[#EDEDED] bg-[#F3F3F4] px-4 pt-6 pb-1.5 font-sans text-base leading-6 font-normal tracking-normal text-[#1C252E] outline-none transition hover:border-[#1C252E] focus:border-[#1C252E] focus:ring-1 focus:ring-[#1C252E] aria-[invalid=true]:border-[#DF1016] aria-[invalid=true]:hover:border-[#DF1016] aria-[invalid=true]:focus:ring-[#DF1016]";
const labelClass = "pointer-events-none absolute top-2 left-4 text-xs leading-4 font-medium text-[#1C252E]";
const errorClass = "mt-2 text-sm leading-5 font-normal text-[#DF1016]";
export const WRONG_CREDENTIALS = "That email and password combination is incorrect.";

export function LoginForm({ initialMessage = "" }: Readonly<{ initialMessage?: string }>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const authUtils = authTrpc.useUtils();
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [serverError, setServerError] = useState(initialMessage);
  const [submitting, setSubmitting] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  // Owner 2026-12-04: the fields start empty (no demo prefill, also in development).
  const { register, handleSubmit, formState: { errors } } = useForm<CredentialsValues>({
    resolver: zodResolver(credentialsSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    shouldFocusError: true,
    defaultValues: { username: "", password: "" },
  });

  const ticking = lockoutSeconds > 0;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [ticking]);

  const onSubmit = handleSubmit(async (values) => {
    setServerError("");
    setSubmitting(true);
    try {
      // ADR-0020: username sign-in; the value is already trimmed by the schema and lowercased by the server.
      const result = await authClient.signIn.username({ username: values.username, password: values.password, rememberMe });
      if (result.error) {
        const error = result.error as unknown as {
          status?: number;
          code?: string;
          attemptsRemaining?: number;
          retryAfterSeconds?: number;
          error?: {
            attemptsRemaining?: number;
            retryAfterSeconds?: number;
          };
        };
        const retryAfterSeconds = error.retryAfterSeconds ?? error.error?.retryAfterSeconds;
        if (error.code === "ACCOUNT_INACTIVE") {
          setServerError("This account is disabled. Please contact your administrator.");
        } else if (error.status === 423 || error.status === 429 || retryAfterSeconds) {
          // Owner design 2026-12-04: the "Too many login attempts" notice shows while the wait runs.
          setLockoutSeconds(Math.max(1, retryAfterSeconds ?? 60));
          setServerError("");
        } else {
          setServerError(WRONG_CREDENTIALS);
        }
        return;
      }
      // The QueryClient survives login navigation; never retain the previous account's data on a restricted route.
      clearAccountCache(queryClient);
      const refresh = await renewAccessResult();
      if (refresh === "license-required") {
        router.replace("/license");
        router.refresh();
        return;
      }
      if (refresh === "unauthorized") {
        const decision = await resolveAppEntry(refresh, async () => (await authUtils.license.status.fetch()).state);
        if (decision === "restricted" || decision === "retry") {
          // Keep the Better Auth session only for the restricted license/retry page.
          router.replace("/license");
          router.refresh();
          return;
        }
        await authClient.signOut().catch(() => undefined);
        clearAccountCache(queryClient);
        setServerError("Your secure session could not be started. Please sign in again.");
        return;
      }
      if (refresh === "unavailable") {
        setServerError("We couldn’t check your secure session. Please try again.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setServerError("Couldn't log in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  });

  const locked = lockoutSeconds > 0;
  const waitText = lockoutSeconds >= 60 ? `${Math.ceil(lockoutSeconds / 60)} minute${Math.ceil(lockoutSeconds / 60) === 1 ? "" : "s"}` : `${lockoutSeconds} second${lockoutSeconds === 1 ? "" : "s"}`;
  // A rejected sign-in marks both fields red with the message under Password (design); validation marks only its field.
  const credentialsError = !locked && serverError ? serverError : "";
  const usernameInvalid = Boolean(errors.username) || Boolean(credentialsError);
  const passwordInvalid = Boolean(errors.password) || Boolean(credentialsError);

  return (
    // INV-20261021-012: POST, so a submit before hydration (or without JavaScript) never puts the email and password in
    // the URL (browser history, proxy access logs). Hydrated submits are handled by onSubmit and never reach the server form.
    <form method="post" action="/login" onSubmit={onSubmit} className="w-full min-w-0" noValidate>
      {locked && (
        // Owner design 2026-12-04: amber notice above the fields — 16 px padding, 16 px icon gap; title 16 / 500, body 14 / 400.
        <div role="alert" className="mb-6 flex gap-4 rounded-lg border border-[#D9A21B] bg-[#FBF5E8] p-4">
          <TriangleAlert aria-hidden className="size-6 shrink-0 fill-[#D9A21B] text-white" />
          <div className="min-w-0">
            <p className="text-base leading-6 font-medium text-[#1C252E]">Too many login attempts</p>
            <p className="mt-2 text-sm leading-5 font-normal text-gms-text-secondary">
              {`You’ve exceeded the maximum number of login attempts. Please wait ${waitText} before trying again.`}
            </p>
          </div>
        </div>
      )}

      <div>
        <div className="relative">
          <label className={labelClass} htmlFor="username">Email</label>
          <input id="username" autoComplete="username" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={usernameInvalid ? true : undefined} aria-describedby={errors.username ? "username-error" : undefined} {...register("username")} className={fieldClass} />
        </div>
        {errors.username && <p id="username-error" className={errorClass}>{errors.username.message}</p>}
      </div>

      <div className="mt-5">
        <div className="relative">
          <label className={labelClass} htmlFor="password">Password</label>
          <input id="password" autoComplete="current-password" type={showPassword ? "text" : "password"} aria-invalid={passwordInvalid ? true : undefined} aria-describedby={errors.password || credentialsError ? "password-error" : undefined} {...register("password")} className={`${fieldClass} pr-14`} />
          <button aria-label={showPassword ? "Hide password" : "Show password"} type="button" onClick={() => setShowPassword(!showPassword)} className="absolute inset-y-0 right-2 flex w-10 items-center justify-center text-[#1C252E]">
            {showPassword ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        </div>
        {(errors.password || credentialsError) && (
          <p id="password-error" role={credentialsError ? "alert" : undefined} className={errorClass}>{errors.password?.message ?? credentialsError}</p>
        )}
      </div>

      <label className="mt-5 flex w-fit cursor-pointer items-center gap-3 text-sm leading-5 font-normal text-[#1C252E]">
        <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} className="size-5" />
        Remember this device
      </label>

      <button disabled={submitting || locked} type="submit" className="mt-10 h-14 w-full rounded-lg bg-[#006A70] text-base font-medium text-white transition hover:bg-[#00585D] disabled:cursor-not-allowed">
        {submitting ? "Logging in…" : "Log in"}
      </button>
    </form>
  );
}

"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import {
  IS_FIREBASE_OTP_ENABLED,
  isPhoneLikeInput,
  normalizeIndianPhoneClient,
} from "@/lib/firebase";
import { consumePostLoginRedirect, savePostLoginRedirect } from "@/lib/redirect";
import { useAuthStore } from "@/store/auth";

const COUNTRY_CODES = [
  { code: "+91", label: "India (+91)", shortLabel: "+91" },
  { code: "+1", label: "United States / Canada (+1)", shortLabel: "+1" },
  { code: "+44", label: "United Kingdom (+44)", shortLabel: "+44" },
  { code: "+971", label: "UAE (+971)", shortLabel: "+971" },
  { code: "+61", label: "Australia (+61)", shortLabel: "+61" },
  { code: "+65", label: "Singapore (+65)", shortLabel: "+65" },
];

export default function LoginPage() {
  const router = useRouter();
  const {
    user,
    hydrated,
    isNewUser,
    loading,
    error,
    pendingIdentifier,
    hydrate,
    requestOtp,
    loginDemo,
    clearError,
  } = useAuthStore();

  const [countryCode, setCountryCode] = useState("+91");
  const [identifier, setIdentifier] = useState(() => {
    if (!pendingIdentifier) return "";
    return pendingIdentifier.startsWith("+91")
      ? pendingIdentifier.slice(3)
      : pendingIdentifier;
  });
  const [localError, setLocalError] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const next = new URLSearchParams(window.location.search).get("next");
      if (next) savePostLoginRedirect(next);
    }
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated || !user) return;
    router.replace(isNewUser ? "/profile" : consumePostLoginRedirect("/chats"));
  }, [hydrated, user, isNewUser, router]);

  function resolveIdentifier(raw: string): string {
    const clean = raw.trim();
    if (!clean) return "";
    const compact = clean.replace(/[\s\-()]/g, "");
    if (compact.startsWith("+")) {
      if (/^\+910\d{10}$/.test(compact)) {
        return `+91${compact.slice(4)}`;
      }
      return compact;
    }
    if (/^\d{7,15}$/.test(compact)) {
      if (compact.startsWith("00") && compact.length >= 9) {
        const intl = `+${compact.slice(2)}`;
        return /^\+910\d{10}$/.test(intl) ? `+91${intl.slice(4)}` : intl;
      }
      if (countryCode === "+91" && /^910?\d{10}$/.test(compact)) {
        return `+91${compact.slice(-10)}`;
      }
      const trimmedZero = compact.startsWith("0") ? compact.slice(1) : compact;
      return `${countryCode}${trimmedZero}`;
    }
    return clean;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    clearError();
    setLocalError(null);

    const clean = identifier.trim();
    if (clean.length < 2) {
      setLocalError("Please enter a phone number or username.");
      return;
    }

    let target = resolveIdentifier(clean);
    if (IS_FIREBASE_OTP_ENABLED && isPhoneLikeInput(target)) {
      const normalized = normalizeIndianPhoneClient(target);
      if (!normalized) {
        setLocalError(
          "Only Indian numbers (+91 + 10 digits) are supported for SMS OTP. Select +91 or enter a username."
        );
        return;
      }
      target = normalized;
    }

    try {
      await requestOtp(target, "recaptcha-container");
      router.push("/verify");
    } catch {
      // store holds API / Firebase error
    }
  }

  async function handleDemo(demoId: string) {
    clearError();
    setLocalError(null);
    setDemoLoading(demoId);
    try {
      const res = await loginDemo(demoId);
      router.push(res.isNewUser ? "/profile" : consumePostLoginRedirect("/chats"));
    } catch {
      setDemoLoading(null);
    }
  }

  if (!hydrated || user) {
    return (
      <main className="min-h-[100dvh] flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" />
      </main>
    );
  }

  const displayError = localError ?? error;
  const hasInput = identifier.trim().length >= 2;
  const looksLikeUsername = /[a-zA-Z@]/.test(identifier);

  return (
    <AuthCard
      footerNote={
        IS_FIREBASE_OTP_ENABLED
          ? "Real SMS OTP (+91 India) via Firebase Auth; message encryption is simulated."
          : undefined
      }
    >
      <div className="flex items-center justify-between mb-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-1 -ml-1 text-xs font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </Link>
        <span className="text-xs font-medium text-accent bg-[var(--color-accent-soft)] px-2.5 py-1 rounded-full">
          {IS_FIREBASE_OTP_ENABLED ? "Indian SMS OTP (+91)" : "Demo OTP: 123456"}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-normal text-text-primary tracking-tight">
            Phone number
          </h1>
          <p className="text-sm text-text-secondary">
            {IS_FIREBASE_OTP_ENABLED
              ? "You will receive a verification code. Enter an Indian (+91) number or username (e.g. pavitar)."
              : "Demo mode: no SMS is sent. Enter your phone number or username (e.g. pavitar)."}
          </p>
        </div>

        {/* Two-box Country Code (+91 default) + Phone/Username layout matching phonescreen ui */}
        <div className="space-y-1.5">
          <div className="flex items-stretch gap-2.5">
            <select
              aria-label="Country code"
              value={countryCode}
              disabled={looksLikeUsername}
              onChange={(e) => {
                setCountryCode(e.target.value);
                setLocalError(null);
                clearError();
              }}
              className="w-[96px] sm:w-[104px] min-h-[44px] shrink-0 rounded-lg bg-bg-input border border-divider px-2 text-[16px] md:text-sm font-medium text-text-primary focus:border-accent focus:bg-bg-window focus:outline-none disabled:opacity-50"
            >
              {COUNTRY_CODES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>

            <div className="relative flex-1 min-w-0">
              <label
                htmlFor="login-identifier"
                className="block text-[11px] font-medium text-text-secondary px-3.5 pt-1.5 leading-none bg-bg-input rounded-t-lg border-x border-t border-divider"
              >
                Phone number or username
              </label>
              <input
                id="login-identifier"
                type="text"
                autoFocus
                autoComplete="username"
                placeholder="99999 00001 or pavitar"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (localError || error) {
                    setLocalError(null);
                    clearError();
                  }
                }}
                className={`w-full rounded-b-lg border-x border-b-2 bg-bg-input px-3.5 pb-2 pt-0.5 text-[16px] md:text-base text-text-primary placeholder:text-text-secondary/60 focus:outline-none ${
                  displayError
                    ? "border-red-500"
                    : "border-x-divider border-b-accent focus:border-b-accent focus:bg-bg-window"
                }`}
              />
            </div>
          </div>
          {displayError && <p className="text-xs text-red-600 leading-snug">{displayError}</p>}
        </div>

        <div id="recaptcha-container" />

        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemo("pavitar")}
              className="min-h-[44px] md:min-h-0 inline-flex items-center px-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
            >
              {demoLoading === "pavitar" ? "Signing in..." : "Try Pavitar"}
            </button>
            <span className="text-text-secondary text-xs">·</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemo("maya")}
              className="min-h-[44px] md:min-h-0 inline-flex items-center px-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
            >
              {demoLoading === "maya" ? "Signing in..." : "Try Maya"}
            </button>
          </div>

          <Button
            type="submit"
            pill
            loading={loading && !demoLoading}
            disabled={!hasInput || loading}
            className={
              hasInput
                ? "px-6"
                : "!bg-[var(--color-accent-soft)] !text-text-primary hover:brightness-95 px-6"
            }
          >
            Next
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}

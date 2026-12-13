"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { AuthCard, AuthLoadingScreen } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import {
  IS_FIREBASE_OTP_ENABLED,
  isPhoneLikeInput,
  normalizeIndianPhoneClient,
} from "@/lib/firebaseCore";
import { wakeupBackend } from "@/lib/api";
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
    wakeupBackend();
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

  if (!hydrated || user || demoLoading) {
    return (
      <AuthLoadingScreen
        label={demoLoading ? "Connecting and signing in..." : "Connecting to Relay..."}
      />
    );
  }

  const displayError = localError ?? error;
  const hasInput = identifier.trim().length >= 2;
  const looksLikeUsername = /[a-zA-Z@]/.test(identifier);

  return (
    <AuthCard maxWidthClass="max-w-[560px]">
      <div className="flex items-center justify-between mb-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-1 -ml-1 text-sm font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </Link>
        <span className="text-xs font-medium text-accent bg-[var(--color-accent-soft)] px-3 py-1 rounded-full">
          {IS_FIREBASE_OTP_ENABLED ? "Indian SMS OTP (+91)" : "Demo OTP: 123456"}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-[28px] leading-[1.25] font-medium text-text-primary tracking-tight">
            Phone number
          </h1>
          <p className="text-[16px] leading-relaxed text-text-secondary">
            {IS_FIREBASE_OTP_ENABLED
              ? "You will receive a verification code. Enter an Indian (+91) number or username (e.g. pavitar)."
              : "Demo mode: no SMS is sent. Enter your phone number or username (e.g. pavitar)."}
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-stretch gap-2.5 sm:gap-3">
            {/* Country code outlined box matching 56px input height */}
            <div
              className={`relative h-[56px] w-[100px] shrink-0 rounded-xl border bg-bg-window flex items-center justify-between px-3 transition-colors ${
                looksLikeUsername
                  ? "border-divider opacity-50"
                  : "border-divider focus-within:border-2 focus-within:border-accent"
              }`}
            >
              <span className="text-[16px] font-medium text-text-primary select-none">
                {countryCode}
              </span>
              <ChevronDown className="h-4 w-4 text-text-secondary shrink-0" />
              <select
                aria-label="Country code"
                value={countryCode}
                disabled={looksLikeUsername}
                onChange={(e) => {
                  setCountryCode(e.target.value);
                  setLocalError(null);
                  clearError();
                }}
                className="absolute inset-0 h-full w-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Clean outlined input with notched floating label (no grey strip or overlap) */}
            <div className="relative flex-1 min-w-0">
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
                className={`peer h-[56px] w-full rounded-xl border bg-bg-window px-3.5 sm:px-4 text-[16px] text-text-primary placeholder:text-transparent focus:placeholder:text-text-secondary/55 transition-colors focus:outline-none ${
                  displayError
                    ? "border-2 border-red-500"
                    : "border-divider focus:border-2 focus:border-accent"
                }`}
              />
              <label
                htmlFor="login-identifier"
                className={`pointer-events-none absolute left-3 bg-bg-window px-1.5 whitespace-nowrap max-w-[calc(100%-24px)] truncate transition-all duration-150 ${
                  identifier
                    ? "-top-2.5 text-xs font-medium leading-none"
                    : "top-1/2 -translate-y-1/2 text-[12px] sm:text-[15px] peer-focus:-top-2.5 peer-focus:translate-y-0 peer-focus:text-xs peer-focus:font-medium peer-focus:leading-none"
                } ${
                  displayError
                    ? "text-red-500"
                    : "text-text-secondary peer-focus:text-accent"
                }`}
              >
                Phone number or username
              </label>
            </div>
          </div>
          {displayError && <p className="text-sm text-red-600 leading-snug">{displayError}</p>}
        </div>

        <div id="recaptcha-container" />

        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemo("pavitar")}
              className="min-h-[44px] inline-flex items-center px-1 text-sm font-medium text-accent hover:underline disabled:opacity-50"
            >
              {demoLoading === "pavitar" ? "Signing in..." : "Try Pavitar"}
            </button>
            <span className="text-text-secondary text-sm">·</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemo("maya")}
              className="min-h-[44px] inline-flex items-center px-1 text-sm font-medium text-accent hover:underline disabled:opacity-50"
            >
              {demoLoading === "maya" ? "Signing in..." : "Try Maya"}
            </button>
          </div>

          <Button
            type="submit"
            pill
            loading={loading && !demoLoading}
            disabled={!hasInput || loading}
            className={`h-[48px] min-h-[48px] px-7 text-[15px] shrink-0 ${
              hasInput
                ? ""
                : "!bg-[var(--color-accent-soft)] !text-text-primary hover:brightness-95"
            }`}
          >
            Next
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}

"use client";

import { ClipboardEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { AuthCard, AuthLoadingScreen } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { hasActiveFirebaseConfirmation } from "@/lib/firebaseCore";
import { consumePostLoginRedirect } from "@/lib/redirect";
import { PENDING_RESEND_UNTIL_KEY, useAuthStore } from "@/store/auth";

const OTP_LENGTH = 6;
const RESEND_SECONDS = 60;

type OtpNavigatorCredentials = {
  get: (options: {
    otp: { transport: string[] };
    signal: AbortSignal;
  }) => Promise<{ code?: string } | null>;
};

function readInitialCountdown(hasValidConfirmation: boolean, isFirebasePhone: boolean): number {
  if (isFirebasePhone && !hasValidConfirmation) return 0;
  if (typeof window === "undefined") return RESEND_SECONDS;
  try {
    const raw = window.sessionStorage.getItem(PENDING_RESEND_UNTIL_KEY);
    if (!raw) return RESEND_SECONDS;
    const diff = Math.ceil((Number(raw) - Date.now()) / 1000);
    return Number.isFinite(diff) && diff > 0 ? Math.min(RESEND_SECONDS, diff) : 0;
  } catch {
    return RESEND_SECONDS;
  }
}

function extractOtpDigits(raw: string): string {
  const sixMatch = raw.match(/\b(\d{6})\b/);
  if (sixMatch) return sixMatch[1];
  return raw.replace(/\D/g, "").slice(0, OTP_LENGTH);
}

export default function VerifyPage() {
  const router = useRouter();
  const {
    user,
    hydrated,
    isNewUser,
    pendingIdentifier,
    pendingOtpProvider,
    loading,
    error,
    hydrate,
    verifyOtp,
    requestOtp,
    clearError,
  } = useAuthStore();

  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [countdown, setCountdown] = useState(RESEND_SECONDS);
  const [hasConfirmation, setHasConfirmation] = useState(true);
  const [slowVerifyHint, setSlowVerifyHint] = useState(false);
  const [resentNotice, setResentNotice] = useState<string | null>(null);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const submittingRef = useRef(false);

  const isFirebasePhone = pendingOtpProvider === "firebase";

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    const confirmed = !isFirebasePhone || hasActiveFirebaseConfirmation(pendingIdentifier);
    setHasConfirmation(confirmed);
    setCountdown(readInitialCountdown(confirmed, isFirebasePhone));
  }, [isFirebasePhone, pendingIdentifier]);

  useEffect(() => {
    if (!loading) {
      setSlowVerifyHint(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowVerifyHint(true), 2000);
    return () => window.clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    if (!hydrated) return;
    if (user) {
      router.replace(isNewUser ? "/profile" : consumePostLoginRedirect("/chats"));
      return;
    }
    if (!pendingIdentifier) {
      router.replace("/login");
    }
  }, [hydrated, user, isNewUser, pendingIdentifier, router]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  const submitCode = useCallback(
    async (code: string) => {
      if (!pendingIdentifier || code.length !== OTP_LENGTH || submittingRef.current) return;
      submittingRef.current = true;
      clearError();
      setResentNotice(null);
      try {
        const res = await verifyOtp(pendingIdentifier, code);
        router.push(res.isNewUser ? "/profile" : consumePostLoginRedirect("/chats"));
      } catch {
        // Error displayed from store
      } finally {
        submittingRef.current = false;
      }
    },
    [pendingIdentifier, clearError, verifyOtp, router]
  );

  useEffect(() => {
    if (!isFirebasePhone || !pendingIdentifier || typeof window === "undefined") return;
    if (!("OTPCredential" in window) || !("credentials" in navigator)) return;

    const ac = new AbortController();
    const creds = navigator.credentials as unknown as OtpNavigatorCredentials;
    creds
      .get({ otp: { transport: ["sms"] }, signal: ac.signal })
      .then((otp) => {
        if (otp?.code) {
          const clean = extractOtpDigits(otp.code);
          if (clean.length === OTP_LENGTH) {
            setDigits(clean.split(""));
            void submitCode(clean);
          }
        }
      })
      .catch(() => {
        // User dismissed or WebOTP timed out
      });
    return () => ac.abort();
  }, [isFirebasePhone, pendingIdentifier, submitCode]);

  function handleDigitChange(index: number, raw: string) {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    if (clean.length > 1) {
      applyCodeString(clean, index);
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    clearError();

    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
    const joined = next.join("");
    if (joined.length === OTP_LENGTH && !next.includes("")) {
      void submitCode(joined);
    }
  }

  function applyCodeString(raw: string, startIndex = 0) {
    const clean = extractOtpDigits(raw);
    if (!clean) return;
    const next = [...digits];
    for (let i = 0; i < clean.length && startIndex + i < OTP_LENGTH; i += 1) {
      next[startIndex + i] = clean[i];
    }
    setDigits(next);
    clearError();
    const focusIdx = Math.min(startIndex + clean.length, OTP_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();

    const joined = next.join("");
    if (joined.length === OTP_LENGTH && !next.includes("")) {
      void submitCode(joined);
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text");
    applyCodeString(pasted, 0);
  }

  function handleKeyDown(index: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = "";
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    }
  }

  async function handleAutoFill() {
    if (isFirebasePhone) return;
    const demoDigits = "123456".split("");
    setDigits(demoDigits);
    await submitCode("123456");
  }

  async function handleResend() {
    if (countdown > 0 || !pendingIdentifier || loading) return;
    clearError();
    setResentNotice(null);
    try {
      await requestOtp(pendingIdentifier, "recaptcha-container");
      setHasConfirmation(true);
      setDigits(Array(OTP_LENGTH).fill(""));
      setCountdown(RESEND_SECONDS);
      setResentNotice(
        isFirebasePhone
          ? "A new SMS verification code has been sent."
          : "Demo mode: verification code is still 123456."
      );
      inputRefs.current[0]?.focus();
    } catch {
      // handled in store
    }
  }

  if (!hydrated || user || !pendingIdentifier) {
    return <AuthLoadingScreen label="Connecting to Relay..." />;
  }

  const formattedTimer = `00:${String(countdown).padStart(2, "0")}`;
  const lostSessionOnRefresh = isFirebasePhone && !hasConfirmation;

  return (
    <AuthCard>
      <div className="space-y-2">
        <h1 className="text-2xl font-normal text-text-primary tracking-tight">
          Verification code
        </h1>
        <p className="text-sm text-text-secondary">
          Enter the code we sent to{" "}
          <span className="font-medium text-text-primary">{pendingIdentifier}</span>
        </p>
        {!isFirebasePhone && (
          <p className="text-xs text-text-secondary">
            Demo mode: no SMS is sent. Use code <span className="font-semibold">123456</span>.
          </p>
        )}
        <div>
          <Link
            href="/login"
            onClick={() => clearError()}
            className="inline-flex items-center min-h-[44px] md:min-h-0 text-sm font-medium text-accent hover:underline"
          >
            Wrong number or username?
          </Link>
        </div>
      </div>

      {/* 6-box 3-3 OTP input matching phone otp verification screenshot */}
      <div className="mt-7 flex items-center justify-center gap-1.5 sm:gap-2">
        {digits.map((digit, idx) => (
          <div key={idx} className="flex items-center gap-1.5 sm:gap-2">
            <input
              ref={(el) => {
                inputRefs.current[idx] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={idx === 0 ? "one-time-code" : "off"}
              maxLength={6}
              autoFocus={idx === 0}
              aria-label={`OTP digit ${idx + 1}`}
              value={digit}
              onPaste={handlePaste}
              onChange={(e) => handleDigitChange(idx, e.target.value)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              disabled={loading}
              className="h-[48px] w-[40px] sm:w-[44px] rounded-lg bg-bg-input text-center text-[18px] font-medium text-text-primary border border-transparent focus:border-accent focus:bg-bg-window focus:outline-none transition-colors"
            />
            {idx === 2 && <span className="text-text-secondary font-medium">-</span>}
          </div>
        ))}
      </div>

      <div id="recaptcha-container" />

      <div className="mt-5 flex flex-col items-center gap-3 min-h-[40px]">
        {loading ? (
          <div className="flex flex-col items-center gap-[16px] py-2">
            <span
              role="status"
              aria-label="Verifying code"
              className="h-[48px] w-[48px] rounded-full border-4 border-accent/25 border-t-accent animate-spin"
            />
            <p className="text-[16px] text-text-secondary text-center">
              {slowVerifyHint
                ? "Connecting to server and signing you in..."
                : "Signing in..."}
            </p>
          </div>
        ) : (
          !isFirebasePhone && (
            <Button
              type="button"
              variant="secondary"
              pill
              onClick={handleAutoFill}
              className="text-xs py-1.5 px-4"
            >
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              <span>Auto-fill 123456</span>
            </Button>
          )
        )}

        {error && <p className="text-xs text-[var(--color-danger-text)] text-center">{error}</p>}
        {!error && lostSessionOnRefresh && (
          <p className="text-xs text-amber-500 text-center">
            SMS session expired. Tap Resend Code below to receive a fresh code.
          </p>
        )}
        {resentNotice && !error && (
          <p className="text-xs text-emerald-500 text-center">{resentNotice}</p>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between text-xs pt-2 border-t border-divider">
        <button
          type="button"
          disabled={countdown > 0 || loading}
          onClick={handleResend}
          className={`min-h-[44px] md:min-h-0 px-1 inline-flex items-center font-medium ${
            countdown > 0
              ? "text-text-secondary/70 cursor-not-allowed"
              : "text-accent hover:underline"
          }`}
        >
          {countdown > 0 ? `Resend Code (${formattedTimer})` : "Resend Code"}
        </button>

        <button
          type="button"
          disabled={loading || digits.join("").length !== OTP_LENGTH}
          onClick={() => void submitCode(digits.join(""))}
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2 inline-flex items-center justify-center font-medium text-accent hover:underline disabled:text-text-secondary/60 disabled:no-underline"
        >
          Verify
        </button>
      </div>
    </AuthCard>
  );
}

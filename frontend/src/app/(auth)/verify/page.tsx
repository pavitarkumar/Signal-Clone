"use client";

import { ClipboardEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { hasActiveFirebaseConfirmation } from "@/lib/firebase";
import { useAuthStore } from "@/store/auth";

const OTP_LENGTH = 6;
const RESEND_SECONDS = 60;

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
  const [resentNotice, setResentNotice] = useState<string | null>(null);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const isFirebasePhone = pendingOtpProvider === "firebase";

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    if (user) {
      router.replace(isNewUser ? "/profile" : "/chats");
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
      if (!pendingIdentifier || code.length !== OTP_LENGTH) return;
      clearError();
      setResentNotice(null);
      try {
        const res = await verifyOtp(pendingIdentifier, code);
        router.push(res.isNewUser ? "/profile" : "/chats");
      } catch {
        // Error displayed from store
      }
    },
    [pendingIdentifier, clearError, verifyOtp, router]
  );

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
    const clean = raw.replace(/\D/g, "").slice(0, OTP_LENGTH);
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
    return (
      <main className="min-h-[100dvh] flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" />
      </main>
    );
  }

  const formattedTimer = `00:${String(countdown).padStart(2, "0")}`;
  const lostSessionOnRefresh = isFirebasePhone && !hasActiveFirebaseConfirmation();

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
          <Loader2 className="h-6 w-6 animate-spin text-accent" />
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
            Verification session cleared on refresh. Wait for the timer to resend or go back.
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

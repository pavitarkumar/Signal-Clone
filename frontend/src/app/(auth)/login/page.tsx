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
import { useAuthStore } from "@/store/auth";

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

  const [identifier, setIdentifier] = useState(pendingIdentifier || "");
  const [localError, setLocalError] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated || !user) return;
    router.replace(isNewUser ? "/profile" : "/chats");
  }, [hydrated, user, isNewUser, router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    clearError();
    setLocalError(null);

    const clean = identifier.trim();
    if (clean.length < 2) {
      setLocalError("Please enter a phone number or username.");
      return;
    }

    let target = clean;
    if (IS_FIREBASE_OTP_ENABLED && isPhoneLikeInput(clean)) {
      const normalized = normalizeIndianPhoneClient(clean);
      if (!normalized) {
        setLocalError(
          "Only Indian phone numbers (+91) are supported for SMS OTP. Use a username or demo account."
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
      router.push(res.isNewUser ? "/profile" : "/chats");
    } catch {
      setDemoLoading(null);
    }
  }

  if (!hydrated || user) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" />
      </main>
    );
  }

  const displayError = localError ?? error;
  const hasInput = identifier.trim().length >= 2;

  return (
    <AuthCard>
      <div className="flex items-center justify-between mb-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </Link>
        <span className="text-xs font-medium text-accent bg-blue-50 px-2.5 py-1 rounded-full">
          {IS_FIREBASE_OTP_ENABLED ? "Indian SMS OTP (+91)" : "Demo OTP: 123456"}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-normal text-text-primary tracking-tight">
            Phone number or username
          </h1>
          <p className="text-sm text-text-secondary">
            {IS_FIREBASE_OTP_ENABLED ? (
              <>
                Enter an Indian mobile number (<span className="font-medium text-text-primary">+91</span>) for SMS verification, or a username (e.g.{" "}
                <span className="font-medium text-text-primary">pavitar</span>) with demo code{" "}
                <span className="font-medium text-text-primary">123456</span>.
              </>
            ) : (
              <>
                Demo mode: no SMS is sent. Enter your phone number (e.g.{" "}
                <span className="font-medium text-text-primary">+919306604268</span>) or username (e.g.{" "}
                <span className="font-medium text-text-primary">pavitar</span>).
              </>
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="login-identifier"
            className="block text-xs font-medium text-text-secondary"
          >
            Phone number or username
          </label>
          <input
            id="login-identifier"
            type="text"
            autoFocus
            autoComplete="username"
            placeholder={IS_FIREBASE_OTP_ENABLED ? "+91 98765 43210 or pavitar" : "+91 93066 04268 or pavitar"}
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
              if (localError || error) {
                setLocalError(null);
                clearError();
              }
            }}
            className={`w-full rounded-lg border bg-bg-window px-3.5 py-3 text-base text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 focus:ring-accent/25 ${
              displayError ? "border-red-500" : "border-divider focus:border-accent"
            }`}
          />
          {displayError && <p className="text-xs text-red-600">{displayError}</p>}
        </div>

        <div id="recaptcha-container" />

        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemo("pavitar")}
              className="text-xs font-medium text-accent hover:underline disabled:opacity-50"
            >
              {demoLoading === "pavitar" ? "Signing in..." : "Try Pavitar"}
            </button>
            <span className="text-text-secondary text-xs">·</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemo("maya")}
              className="text-xs font-medium text-accent hover:underline disabled:opacity-50"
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
                : "!bg-[#DCE4F9] !text-text-primary hover:!bg-[#cedaf7] px-6"
            }
          >
            Next
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { AuthCard, AuthLoadingScreen } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { RelayLogo } from "@/components/ui/RelayLogo";
import { consumePostLoginRedirect, savePostLoginRedirect } from "@/lib/redirect";
import { wakeupBackend } from "@/lib/api";
import { useAuthStore } from "@/store/auth";

const DEMO_ACCOUNTS = [
  { label: "Try demo account: Pavitar", identifier: "pavitar", sub: "@pavitar" },
  { label: "Try demo account: Maya Johnson", identifier: "maya", sub: "@maya" },
];

export default function WelcomePage() {
  const router = useRouter();
  const { user, hydrated, isNewUser, loading, error, hydrate, loginDemo, clearError } =
    useAuthStore();
  const [activeDemo, setActiveDemo] = useState<string | null>(null);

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

  async function handleDemo(identifier: string) {
    clearError();
    setActiveDemo(identifier);
    try {
      const res = await loginDemo(identifier);
      router.push(res.isNewUser ? "/profile" : consumePostLoginRedirect("/chats"));
    } catch {
      setActiveDemo(null);
    }
  }

  if (!hydrated || user || activeDemo) {
    return (
      <AuthLoadingScreen
        label={activeDemo ? "Connecting and signing in..." : "Connecting to Relay..."}
      />
    );
  }

  return (
    <AuthCard>
      <div className="flex flex-col items-center text-center space-y-4">
        <RelayLogo size="xl" />
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold text-text-primary">Relay</h1>
          <p className="text-sm text-text-secondary">
            Fast, private-style messaging built for desktop and mobile.
          </p>
        </div>
      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--color-danger-text)]">
          {error}
        </div>
      )}

      <div className="mt-7 space-y-3">
        <Button
          pill
          className="w-full py-3"
          onClick={() => {
            clearError();
            router.push("/login");
          }}
        >
          <span>Continue with phone or username</span>
          <ArrowRight className="h-4 w-4" />
        </Button>

        <div className="relative py-2">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-divider" />
          </div>
          <div className="relative flex justify-center text-xs">
            <span className="bg-bg-window px-2.5 text-text-secondary">or instant demo</span>
          </div>
        </div>

        <div className="space-y-2">
          {DEMO_ACCOUNTS.map((demo) => (
            <Button
              key={demo.identifier}
              variant="secondary"
              pill
              className="w-full justify-between px-4"
              loading={loading && activeDemo === demo.identifier}
              disabled={loading}
              onClick={() => handleDemo(demo.identifier)}
            >
              <span>{demo.label}</span>
              <span className="text-xs text-text-secondary">{demo.sub}</span>
            </Button>
          ))}
        </div>
      </div>
    </AuthCard>
  );
}

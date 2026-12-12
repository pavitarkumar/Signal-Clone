"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, ArrowRight, Loader2 } from "lucide-react";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { useAuthStore } from "@/store/auth";

const DEMO_ACCOUNTS = [
  { label: "Try demo account: Pavitar", identifier: "+919306604268", sub: "@pavitar" },
  { label: "Try demo account: Maya Johnson", identifier: "+14155550101", sub: "@maya" },
];

export default function WelcomePage() {
  const router = useRouter();
  const { user, hydrated, isNewUser, loading, error, hydrate, loginDemo, clearError } =
    useAuthStore();
  const [activeDemo, setActiveDemo] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated || !user) return;
    router.replace(isNewUser ? "/profile" : "/chats");
  }, [hydrated, user, isNewUser, router]);

  async function handleDemo(identifier: string) {
    clearError();
    setActiveDemo(identifier);
    try {
      const res = await loginDemo(identifier);
      router.push(res.isNewUser ? "/profile" : "/chats");
    } catch {
      setActiveDemo(null);
    }
  }

  if (!hydrated || user) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" />
      </main>
    );
  }

  return (
    <AuthCard>
      <div className="flex flex-col items-center text-center space-y-4">
        <div className="h-16 w-16 rounded-2xl bg-accent text-white flex items-center justify-center shadow-sm">
          <MessageCircle className="h-8 w-8" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold text-text-primary">Signal Clone</h1>
          <p className="text-sm text-text-secondary">
            Fast, clean messaging built to match Signal Desktop and mobile.
          </p>
        </div>
      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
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

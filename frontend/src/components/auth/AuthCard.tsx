"use client";

import type { ReactNode } from "react";
import { Lock, Moon, Sun } from "lucide-react";
import { RelayLogo } from "@/components/ui/RelayLogo";
import { useSettingsStore } from "@/store/settings";

interface AuthCardProps {
  children: ReactNode;
  maxWidthClass?: string;
}

export function AuthLoadingScreen({
  label = "Connecting to server and signing in...",
}: {
  label?: string;
}) {
  return (
    <main className="min-h-[100dvh] flex flex-col items-center justify-center gap-[16px] bg-bg-window px-4 text-center">
      <span
        role="status"
        aria-label={label}
        className="h-[48px] w-[48px] rounded-full border-4 border-accent/25 border-t-accent animate-spin"
      />
      <p className="text-[16px] text-text-secondary">{label}</p>
    </main>
  );
}

export function AuthCard({
  children,
  maxWidthClass = "max-w-[420px]",
}: AuthCardProps) {
  const effectiveTheme = useSettingsStore((s) => s.effectiveTheme);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);

  return (
    <main className="min-h-[100dvh] flex flex-col items-center justify-center bg-bg-window sm:bg-bg-sidebar px-4 pt-[calc(4rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] md:py-8 relative">
      <button
        type="button"
        onClick={() => toggleTheme()}
        aria-label={effectiveTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
        title={effectiveTheme === "dark" ? "Light mode" : "Dark mode"}
        className="fixed top-[calc(0.75rem+env(safe-area-inset-top))] right-4 h-[44px] w-[44px] md:h-9 md:w-9 rounded-full border border-divider bg-bg-window text-text-primary flex items-center justify-center hover:bg-bg-hover shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {effectiveTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="mb-[24px] flex items-center justify-center gap-3">
        <RelayLogo size="lg" />
        <span className="text-[30px] leading-none font-bold tracking-tight text-text-primary">
          Relay
        </span>
      </div>

      <div
        className={`w-full ${maxWidthClass} sm:rounded-2xl sm:border sm:border-divider bg-bg-window sm:shadow-sm p-4 sm:p-8`}
      >
        {children}
      </div>

      <div
        className={`mt-4 flex items-center justify-center gap-1.5 text-xs text-text-secondary text-center w-full ${maxWidthClass} px-2`}
      >
        <Lock className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span>Message encryption is simulated.</span>
      </div>
    </main>
  );
}

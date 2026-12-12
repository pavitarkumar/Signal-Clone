"use client";

import type { ReactNode } from "react";
import { Lock, Moon, Sun } from "lucide-react";
import { RelayLogo } from "@/components/ui/RelayLogo";
import { useSettingsStore } from "@/store/settings";

interface AuthCardProps {
  children: ReactNode;
  footerNote?: string;
}

export function AuthCard({ children, footerNote }: AuthCardProps) {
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

      <div className="mb-4 flex items-center gap-2">
        <RelayLogo size="sm" />
        <span className="text-base font-semibold tracking-tight text-text-primary">Relay</span>
      </div>

      <div className="w-full max-w-[420px] sm:rounded-2xl sm:border sm:border-divider bg-bg-window sm:shadow-sm p-4 sm:p-8">
        {children}
      </div>

      <div className="mt-4 flex flex-col items-center gap-1.5 text-xs text-text-secondary text-center max-w-[420px] px-2">
        <div className="flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span>
            {footerNote ?? "Demo mode: encryption is simulated and no real SMS is sent."}
          </span>
        </div>
        <p>
          Student assignment demo inspired by Signal. Not affiliated with Signal. Do not enter
          sensitive information.
        </p>
      </div>
    </main>
  );
}

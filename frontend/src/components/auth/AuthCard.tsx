"use client";

import type { ReactNode } from "react";
import { Lock } from "lucide-react";

interface AuthCardProps {
  children: ReactNode;
  footerNote?: string;
}

export function AuthCard({ children, footerNote }: AuthCardProps) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-bg-window sm:bg-bg-sidebar px-4 py-8">
      <div className="w-full max-w-[420px] sm:rounded-2xl sm:border sm:border-divider bg-bg-window sm:shadow-sm p-6 sm:p-8">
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

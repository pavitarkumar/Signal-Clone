"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost";
  pill?: boolean;
  loading?: boolean;
  children: ReactNode;
}

export function Button({
  variant = "primary",
  pill = false,
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center gap-2 font-medium text-sm min-h-[44px] md:min-h-0 transition-colors focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50 disabled:cursor-not-allowed";
  const shape = pill ? "rounded-full px-5 py-2.5" : "rounded-xl px-4 py-2.5";

  const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
    primary: "bg-accent text-white hover:bg-[var(--color-accent-hover)]",
    secondary: "bg-bg-input text-text-primary hover:bg-bg-hover border border-divider",
    ghost: "text-accent hover:bg-bg-hover",
  };

  return (
    <button
      disabled={disabled || loading}
      className={`${base} ${shape} ${variants[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

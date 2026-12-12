"use client";

import type { InputHTMLAttributes } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string | null;
}

export function Input({ label, error, className = "", id, ...rest }: InputProps) {
  const inputId = id ?? label?.toLowerCase().replace(/\s+/g, "-");
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-medium text-text-secondary">
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={`w-full rounded-xl border bg-bg-window px-3.5 py-2.5 min-h-[44px] md:min-h-0 text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary/70 transition-colors focus:outline-none focus:ring-2 focus:ring-accent/25 ${
          error ? "border-red-500 focus:border-red-500" : "border-divider focus:border-accent"
        } ${className}`}
        {...rest}
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

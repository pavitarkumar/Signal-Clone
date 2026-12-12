"use client";

import { useState } from "react";
import { resolveMediaUrl } from "@/lib/api";

const AVATAR_TONES = [
  "bg-blue-100 text-blue-700",
  "bg-emerald-100 text-emerald-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-800",
  "bg-rose-100 text-rose-700",
];

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function getTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps["size"]>, string> = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-12 w-12 text-base",
  xl: "h-24 w-24 text-3xl",
};

export function Avatar({ name, src, size = "md", className = "" }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveMediaUrl(src);
  const sizeCls = SIZE_CLASSES[size];

  if (resolved && !failed) {
    return (
      <img
        src={resolved}
        alt={name || "Avatar"}
        onError={() => setFailed(true)}
        className={`${sizeCls} rounded-full object-cover shrink-0 bg-bg-input ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name || "Avatar"}
      className={`${sizeCls} ${getTone(name || "S")} rounded-full shrink-0 flex items-center justify-center font-semibold select-none ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}

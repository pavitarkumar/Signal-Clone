"use client";

interface RelayLogoProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl" | "2xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<RelayLogoProps["size"]>, string> = {
  xs: "h-6 w-6 rounded-lg",
  sm: "h-8 w-8 rounded-xl",
  md: "h-11 w-11 rounded-2xl",
  lg: "h-[56px] w-[56px] rounded-2xl",
  xl: "h-20 w-20 rounded-3xl",
  "2xl": "h-[96px] w-[96px] rounded-3xl",
};

export function RelayLogo({ size = "md", className = "" }: RelayLogoProps) {
  const boxCls = SIZE_CLASSES[size];

  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden border border-divider/70 shadow-sm shrink-0 bg-bg-window ${boxCls} ${className}`}
    >
      <img
        src="/relay-logo-light.jpg"
        alt="Relay logo"
        className="relay-logo-light h-full w-full object-cover"
      />
      <img
        src="/relay-logo-dark.jpg"
        alt="Relay logo"
        className="relay-logo-dark h-full w-full object-cover"
      />
    </span>
  );
}

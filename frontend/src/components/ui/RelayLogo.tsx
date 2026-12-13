"use client";

interface RelayLogoProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl" | "2xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<RelayLogoProps["size"]>, string> = {
  xs: "h-6 w-6",
  sm: "h-8 w-8",
  md: "h-11 w-11",
  lg: "h-[56px] w-[56px]",
  xl: "h-20 w-20",
  "2xl": "h-[96px] w-[96px]",
};

export function RelayLogo({ size = "md", className = "" }: RelayLogoProps) {
  const boxCls = SIZE_CLASSES[size];
  const isLarge = size === "lg" || size === "xl" || size === "2xl";
  const lightSrc = isLarge ? "/brand/logo-light-256.png" : "/brand/logo-light-128.png";
  const darkSrc = isLarge ? "/brand/logo-dark-256.png" : "/brand/logo-dark-128.png";
  const lightSrcSet = isLarge
    ? undefined
    : "/brand/logo-light-128.png 1x, /brand/logo-light-256.png 2x";
  const darkSrcSet = isLarge
    ? undefined
    : "/brand/logo-dark-128.png 1x, /brand/logo-dark-256.png 2x";

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 bg-transparent ${boxCls} ${className}`}
    >
      <img
        src={lightSrc}
        srcSet={lightSrcSet}
        alt="Relay logo"
        decoding="async"
        className="relay-logo-light h-full w-full object-contain"
      />
      <img
        src={darkSrc}
        srcSet={darkSrcSet}
        alt="Relay logo"
        decoding="async"
        className="relay-logo-dark h-full w-full object-contain"
      />
    </span>
  );
}

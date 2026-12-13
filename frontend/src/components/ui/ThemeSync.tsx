"use client";

import { useEffect } from "react";
import { useSettingsStore } from "@/store/settings";

function syncFaviconLinks(theme: "light" | "dark"): void {
  if (typeof document === "undefined") return;
  const isDark = theme === "dark";
  const updates: Array<[string, string]> = [
    ["relay-favicon-32", isDark ? "/brand/favicon-dark-32.png" : "/brand/favicon-light-32.png"],
    ["relay-favicon-192", isDark ? "/brand/icon-dark-192.png" : "/brand/icon-light-192.png"],
    ["relay-favicon-512", isDark ? "/brand/icon-dark-512.png" : "/brand/icon-light-512.png"],
  ];
  for (const [id, href] of updates) {
    const link = document.getElementById(id);
    if (link && link.getAttribute("href") !== href) {
      link.setAttribute("href", href);
    }
  }
}

export function ThemeSync() {
  const hydrate = useSettingsStore((s) => s.hydrate);
  const effectiveTheme = useSettingsStore((s) => s.effectiveTheme);
  const syncSystemTheme = useSettingsStore((s) => s.syncSystemTheme);

  useEffect(() => {
    hydrate();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => syncSystemTheme();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [hydrate, syncSystemTheme]);

  useEffect(() => {
    syncFaviconLinks(effectiveTheme);
  }, [effectiveTheme]);

  return null;
}

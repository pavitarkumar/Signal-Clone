"use client";

import { useEffect } from "react";
import { useSettingsStore } from "@/store/settings";

export function ThemeSync() {
  const hydrate = useSettingsStore((s) => s.hydrate);
  const syncSystemTheme = useSettingsStore((s) => s.syncSystemTheme);

  useEffect(() => {
    hydrate();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => syncSystemTheme();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [hydrate, syncSystemTheme]);

  return null;
}

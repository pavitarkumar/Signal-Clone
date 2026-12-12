"use client";

import { create } from "zustand";

export type ThemeMode = "light" | "dark" | "system";

const SETTINGS_STORAGE_KEY = "signal_clone_settings";

interface PersistedSettings {
  theme: ThemeMode;
  readReceipts: boolean;
  typingIndicators: boolean;
  toastAlerts: boolean;
  compactDensity: boolean;
}

const DEFAULT_SETTINGS: PersistedSettings = {
  theme: "light",
  readReceipts: true,
  typingIndicators: true,
  toastAlerts: true,
  compactDensity: false,
};

function loadPersistedSettings(): PersistedSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    const theme: ThemeMode =
      parsed.theme === "dark" || parsed.theme === "system" ? parsed.theme : "light";
    return {
      theme,
      readReceipts: parsed.readReceipts ?? true,
      typingIndicators: parsed.typingIndicators ?? true,
      toastAlerts: parsed.toastAlerts ?? true,
      compactDensity: parsed.compactDensity ?? false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function savePersistedSettings(next: PersistedSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota failures
  }
}

export function resolveEffectiveTheme(theme: ThemeMode): "light" | "dark" {
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

export function applyThemeAttribute(theme: ThemeMode): "light" | "dark" {
  const effective = resolveEffectiveTheme(theme);
  if (typeof document !== "undefined") {
    if (effective === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }
  return effective;
}

interface SettingsState extends PersistedSettings {
  effectiveTheme: "light" | "dark";
  hydrated: boolean;
  hydrate: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => "light" | "dark";
  syncSystemTheme: () => void;
  updateSettings: (patch: Partial<PersistedSettings>) => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  effectiveTheme: "light",
  hydrated: false,

  hydrate: () => {
    const loaded = loadPersistedSettings();
    const effectiveTheme = applyThemeAttribute(loaded.theme);
    set({ ...loaded, effectiveTheme, hydrated: true });
  },

  setTheme: (theme: ThemeMode) => {
    get().updateSettings({ theme });
  },

  toggleTheme: () => {
    const currentEffective = resolveEffectiveTheme(get().theme);
    const nextTheme: ThemeMode = currentEffective === "dark" ? "light" : "dark";
    get().updateSettings({ theme: nextTheme });
    return nextTheme;
  },

  syncSystemTheme: () => {
    if (get().theme !== "system") return;
    const effectiveTheme = applyThemeAttribute("system");
    set({ effectiveTheme });
  },

  updateSettings: (patch) => {
    const current = get();
    const next: PersistedSettings = {
      theme: patch.theme ?? current.theme,
      readReceipts: patch.readReceipts ?? current.readReceipts,
      typingIndicators: patch.typingIndicators ?? current.typingIndicators,
      toastAlerts: patch.toastAlerts ?? current.toastAlerts,
      compactDensity: patch.compactDensity ?? current.compactDensity,
    };
    savePersistedSettings(next);
    const effectiveTheme = applyThemeAttribute(next.theme);
    set({ ...next, effectiveTheme });
  },
}));

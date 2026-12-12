"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { create } from "zustand";
import { useSettingsStore } from "@/store/settings";

export type ToastKind = "success" | "info" | "error";

export interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
}

interface ToastState {
  items: ToastItem[];
  push: (message: string, kind?: ToastKind) => void;
  dismiss: (id: string) => void;
}

let toastSeq = 0;

export const useToastStore = create<ToastState>((set) => ({
  items: [],
  push: (message, kind = "info") => {
    toastSeq += 1;
    const id = `toast-${toastSeq}-${Date.now()}`;
    set((state) => ({
      items: [...state.items.slice(-3), { id, message, kind }],
    }));
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        set((state) => ({
          items: state.items.filter((t) => t.id !== id),
        }));
      }, 3600);
    }
  },
  dismiss: (id) =>
    set((state) => ({
      items: state.items.filter((t) => t.id !== id),
    })),
}));

export function showToast(message: string, kind: ToastKind = "info"): void {
  if (kind !== "error" && !useSettingsStore.getState().toastAlerts) {
    return;
  }
  useToastStore.getState().push(message, kind);
}

export function ToastContainer() {
  const { items, dismiss } = useToastStore();
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-[calc(4rem+env(safe-area-inset-top))] inset-x-3 md:top-auto md:left-auto md:bottom-5 md:right-4 z-50 flex flex-col gap-2 md:max-w-sm pointer-events-none"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-divider bg-bg-window px-3.5 py-2.5 shadow-lg text-sm text-text-primary"
        >
          {item.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
          ) : item.kind === "error" ? (
            <AlertCircle className="h-4 w-4 text-red-500 shrink-0" />
          ) : (
            <Info className="h-4 w-4 text-accent shrink-0" />
          )}
          <span className="flex-1 text-xs font-medium leading-snug">{item.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismiss(item.id)}
            className="h-[44px] w-[44px] -my-2 -mr-2 md:h-auto md:w-auto md:my-0 md:mr-0 flex items-center justify-center text-text-secondary hover:text-text-primary rounded-full md:p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4 md:h-3.5 md:w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

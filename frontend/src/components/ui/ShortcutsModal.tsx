"use client";

import { Keyboard, X } from "lucide-react";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: ["Ctrl / ⌘", "K"], description: "Focus chat & contact search" },
  { keys: ["/"], description: "Quick search when outside input" },
  { keys: ["Alt", "↑ / ↓"], description: "Switch previous or next conversation" },
  { keys: ["Enter"], description: "Send message" },
  { keys: ["Shift", "Enter"], description: "Insert new line in message" },
  { keys: ["Esc"], description: "Cancel reply or close active dialog" },
  { keys: ["?"], description: "Toggle keyboard shortcuts help" },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center md:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full h-[100dvh] md:h-auto md:max-w-md md:rounded-2xl bg-bg-window border border-divider shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-divider">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold text-text-primary">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="h-[44px] w-[44px] md:h-8 md:w-8 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="p-4 space-y-2.5 overflow-y-auto">
          {SHORTCUTS.map((item) => (
            <li
              key={item.description}
              className="flex items-center justify-between gap-3 py-1.5 border-b border-divider/50 last:border-b-0"
            >
              <span className="text-xs text-text-primary">{item.description}</span>
              <span className="flex items-center gap-1 shrink-0">
                {item.keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded-md border border-divider bg-bg-sidebar px-2 py-0.5 text-[11px] font-mono text-text-primary"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

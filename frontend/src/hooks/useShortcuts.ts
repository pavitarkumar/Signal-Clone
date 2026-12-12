"use client";

import { useEffect } from "react";

interface UseShortcutsOptions {
  enabled: boolean;
  onFocusSearch: () => void;
  onPrevConversation: () => void;
  onNextConversation: () => void;
  onEscape: () => void;
  onToggleHelp: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function useShortcuts({
  enabled,
  onFocusSearch,
  onPrevConversation,
  onNextConversation,
  onEscape,
  onToggleHelp,
}: UseShortcutsOptions) {
  useEffect(() => {
    if (!enabled) return;

    function handleKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onFocusSearch();
        return;
      }

      if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        onPrevConversation();
        return;
      }

      if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        onNextConversation();
        return;
      }

      if (e.key === "Escape") {
        onEscape();
        return;
      }

      if (isEditableElement(e.target)) return;

      if (e.key === "/" && !mod && !e.altKey) {
        e.preventDefault();
        onFocusSearch();
        return;
      }

      if (e.key === "?" && !mod && !e.altKey) {
        e.preventDefault();
        onToggleHelp();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, onFocusSearch, onPrevConversation, onNextConversation, onEscape, onToggleHelp]);
}

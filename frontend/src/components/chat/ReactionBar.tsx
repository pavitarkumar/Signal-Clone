"use client";

import type { ReactionSummary } from "@/types/chat";

interface ReactionBarProps {
  reactions: ReactionSummary[];
  currentUserId: number;
  isOwn: boolean;
  isGroup: boolean;
  disabled?: boolean;
  onToggle?: (emoji: string) => void;
}

export function ReactionBar({
  reactions,
  currentUserId,
  isOwn,
  isGroup,
  disabled = false,
  onToggle,
}: ReactionBarProps) {
  if (reactions.length === 0) return null;

  return (
    <div
      className={`flex flex-wrap items-center gap-1 -mt-1.5 z-10 ${
        !isOwn && isGroup ? "ml-11" : isOwn ? "mr-2 justify-end" : "ml-2"
      }`}
    >
      {reactions.map((rx) => {
        const mine = rx.user_ids.includes(currentUserId);
        return (
          <button
            key={rx.emoji}
            type="button"
            disabled={disabled || !onToggle}
            onClick={() => onToggle?.(rx.emoji)}
            aria-label={`${mine ? "Remove" : "React with"} ${rx.emoji} (${rx.count})`}
            aria-pressed={mine}
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-full disabled:cursor-default"
          >
            <span
              className={`inline-flex items-center gap-1 rounded-full border shadow-sm px-2 py-0.5 text-xs transition-colors ${
                mine
                  ? "bg-accent/15 border-accent text-accent font-medium"
                  : "bg-bg-window border-divider text-text-primary hover:bg-bg-hover"
              }`}
            >
              <span>{rx.emoji}</span>
              {rx.count > 1 && (
                <span className="text-[11px] font-medium opacity-85">{rx.count}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

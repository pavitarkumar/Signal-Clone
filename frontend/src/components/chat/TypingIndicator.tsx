import type { TypingUserInfo } from "@/types/chat";

interface TypingIndicatorProps {
  typingUsers: TypingUserInfo[];
}

export function TypingIndicator({ typingUsers }: TypingIndicatorProps) {
  if (typingUsers.length === 0) return null;

  const label =
    typingUsers.length === 1
      ? `${typingUsers[0].displayName.split(" ")[0]} is typing`
      : `${typingUsers.length} people are typing`;

  return (
    <div className="flex items-center gap-2 mt-3" aria-live="polite">
      <div className="inline-flex items-center gap-1 rounded-[18px] bg-bubble-in px-3.5 py-2.5">
        <span className="h-1.5 w-1.5 rounded-full bg-text-secondary animate-bounce [animation-delay:-0.25s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-text-secondary animate-bounce [animation-delay:-0.12s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-text-secondary animate-bounce" />
      </div>
      <span className="text-[11px] text-text-secondary">{label}</span>
    </div>
  );
}

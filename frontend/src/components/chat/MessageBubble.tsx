"use client";

import { Avatar } from "@/components/ui/Avatar";
import { StatusTicks } from "@/components/chat/StatusTicks";
import { formatMessageTime, getSenderColor } from "@/lib/format";
import type { MessageData } from "@/types/chat";

interface MessageBubbleProps {
  message: MessageData;
  isOwn: boolean;
  isGroup: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
}

function bubbleRadius(isOwn: boolean, isFirst: boolean, isLast: boolean): string {
  if (isFirst && isLast) return "rounded-[18px]";
  if (isOwn) {
    if (isFirst) return "rounded-[18px] rounded-br-[6px]";
    if (isLast) return "rounded-[18px] rounded-tr-[6px]";
    return "rounded-[18px] rounded-r-[6px]";
  }
  if (isFirst) return "rounded-[18px] rounded-bl-[6px]";
  if (isLast) return "rounded-[18px] rounded-tl-[6px]";
  return "rounded-[18px] rounded-l-[6px]";
}

export function MessageBubble({
  message,
  isOwn,
  isGroup,
  isFirstInGroup,
  isLastInGroup,
}: MessageBubbleProps) {
  const radiusCls = bubbleRadius(isOwn, isFirstInGroup, isLastInGroup);
  const spacingCls = isFirstInGroup ? "mt-3" : "mt-0.5";

  return (
    <div
      className={`flex flex-col ${isOwn ? "items-end" : "items-start"} ${spacingCls}`}
    >
      <div
        className={`flex items-end gap-2 max-w-[82%] md:max-w-[68%] ${
          isOwn ? "flex-row-reverse" : "flex-row"
        }`}
      >
        {/* Group sender avatar slot aligned to last message in sender's consecutive run */}
        {!isOwn && isGroup && (
          <div className="w-7 shrink-0">
            {isLastInGroup ? (
              <Avatar
                name={message.sender_name}
                src={message.sender_avatar_url}
                size="sm"
                className="!h-7 !w-7 !text-[10px]"
              />
            ) : null}
          </div>
        )}

        <div
          className={`px-3.5 py-2 text-[14px] leading-[1.4] break-words ${radiusCls} ${
            isOwn
              ? "bg-bubble-out text-[var(--color-bubble-out-text)]"
              : "bg-bubble-in text-[var(--color-bubble-in-text)]"
          }`}
        >
          {!isOwn && isGroup && isFirstInGroup && (
            <p
              className="text-xs font-semibold mb-0.5 leading-snug"
              style={{ color: getSenderColor(message.sender_id) }}
            >
              {message.sender_name}
            </p>
          )}

          <div className="flex flex-wrap items-end gap-x-2 gap-y-0.5">
            <span className="whitespace-pre-wrap">{message.body ?? ""}</span>
            <span
              className={`inline-flex items-center gap-1 text-[11px] leading-none ml-auto translate-y-[1px] select-none ${
                isOwn ? "text-white/80" : "text-text-secondary"
              }`}
            >
              <span>{formatMessageTime(message.created_at)}</span>
              {isOwn && <StatusTicks status={message.status} variant="bubble" />}
            </span>
          </div>
        </div>
      </div>

      {message.reactions.length > 0 && (
        <div
          className={`flex items-center gap-1 -mt-1.5 z-10 ${
            !isOwn && isGroup ? "ml-11" : isOwn ? "mr-2" : "ml-2"
          }`}
        >
          {message.reactions.map((rx) => (
            <span
              key={rx.emoji}
              className="inline-flex items-center gap-1 rounded-full bg-bg-window border border-divider shadow-sm px-2 py-0.5 text-xs text-text-primary"
            >
              <span>{rx.emoji}</span>
              {rx.count > 1 && (
                <span className="text-[11px] font-medium text-text-secondary">{rx.count}</span>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

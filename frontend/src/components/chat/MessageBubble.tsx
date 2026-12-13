"use client";

import { memo, useState } from "react";
import { AlertCircle, Reply, RotateCcw, SmilePlus, Timer } from "lucide-react";
import { AttachmentView } from "@/components/chat/AttachmentView";
import { Avatar } from "@/components/ui/Avatar";
import { ReactionBar } from "@/components/chat/ReactionBar";
import { StatusTicks } from "@/components/chat/StatusTicks";
import { QUICK_REACTIONS } from "@/lib/emojis";
import { formatMessageTime, getSenderColor } from "@/lib/format";
import type { MessageData } from "@/types/chat";

interface MessageBubbleProps {
  message: MessageData;
  currentUserId: number;
  isOwn: boolean;
  isGroup: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  compact?: boolean;
  isActionsOpen?: boolean;
  onToggleActions?: (messageId: number) => void;
  onReply?: (message: MessageData) => void;
  onToggleReaction?: (message: MessageData, emoji: string) => void;
  onJumpToMessage?: (messageId: number) => void;
  onRetry?: (clientId: string) => void;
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

export const MessageBubble = memo(function MessageBubble({
  message,
  currentUserId,
  isOwn,
  isGroup,
  isFirstInGroup,
  isLastInGroup,
  compact = false,
  isActionsOpen = false,
  onToggleActions,
  onReply,
  onToggleReaction,
  onJumpToMessage,
  onRetry,
}: MessageBubbleProps) {
  const [pickerOpen, setPickerOpen] = useState(false);

  if (message.type === "system") {
    return (
      <div className="flex justify-center my-2.5">
        <span className="rounded-full bg-bg-sidebar border border-divider/60 px-3.5 py-1 text-xs text-text-secondary text-center max-w-[85%]">
          {message.body}
        </span>
      </div>
    );
  }

  const radiusCls = bubbleRadius(isOwn, isFirstInGroup, isLastInGroup);
  const spacingCls = isFirstInGroup ? (compact ? "mt-2" : "mt-3") : "mt-0.5";
  const paddingCls = compact ? "px-3 py-1.5" : "px-3.5 py-2";
  const canInteract = message.id > 0 && !message.sendFailed;
  const replyPreviewLabel = message.reply_to
    ? message.reply_to.body?.trim() ||
      (message.reply_to.type === "image"
        ? "Photo"
        : message.reply_to.type === "file"
          ? "Attachment"
          : "Message")
    : null;

  return (
    <div
      data-message-id={message.id}
      className={`group flex flex-col ${isOwn ? "items-end" : "items-start"} ${spacingCls}`}
    >
      <div
        className={`flex items-end gap-1.5 w-full ${
          isOwn ? "flex-row-reverse" : "flex-row"
        }`}
      >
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
          onClick={(e) => {
            if (!canInteract || !onToggleActions) return;
            if ((e.target as HTMLElement).closest("button,a")) return;
            onToggleActions(message.id);
          }}
          className={`max-w-[80%] md:max-w-[68%] ${paddingCls} text-[14px] leading-[1.4] break-words [overflow-wrap:anywhere] ${radiusCls} ${
            isOwn
              ? message.sendFailed
                ? "bg-red-600 text-white"
                : "bg-bubble-out text-[var(--color-bubble-out-text)]"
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

          {message.reply_to ? (
            <button
              type="button"
              onClick={() => onJumpToMessage?.(message.reply_to!.id)}
              className={`w-full text-left mb-1.5 rounded-lg px-2.5 py-1.5 border-l-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                isOwn
                  ? "bg-white/15 hover:bg-white/25 border-white/80 text-white"
                  : "bg-bg-window/75 hover:bg-bg-window border-accent text-text-primary"
              }`}
            >
              <p
                className={`text-[11px] font-semibold truncate ${
                  isOwn ? "text-white" : "text-accent"
                }`}
              >
                {message.reply_to.sender_name}
              </p>
              <p
                className={`text-[11px] truncate ${
                  isOwn ? "text-white/85" : "text-text-secondary"
                }`}
              >
                {replyPreviewLabel}
              </p>
            </button>
          ) : message.reply_to_id !== null ? (
            <div
              className={`mb-1.5 rounded-lg px-2.5 py-1 border-l-2 text-[11px] italic ${
                isOwn
                  ? "bg-white/10 border-white/50 text-white/75"
                  : "bg-bg-window/60 border-divider text-text-secondary"
              }`}
            >
              Original message unavailable
            </div>
          ) : null}

          {message.attachments && message.attachments.length > 0 && (
            <div className="space-y-1.5">
              {message.attachments.map((att) => (
                <AttachmentView key={`${att.id}-${att.url}`} attachment={att} isOwn={isOwn} />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-end gap-x-2 gap-y-0.5">
            {message.body && <span className="whitespace-pre-wrap">{message.body}</span>}
            <span
              className={`inline-flex items-center gap-1 text-[11px] leading-none ml-auto translate-y-[1px] select-none ${
                isOwn ? "text-white/80" : "text-text-secondary"
              }`}
            >
              <span>{formatMessageTime(message.created_at)}</span>
              {message.expires_at && (
                <Timer className="h-3 w-3 opacity-80" aria-label="Disappearing message" />
              )}
              {isOwn && !message.sendFailed && (
                <StatusTicks status={message.status} variant="bubble" />
              )}
            </span>
          </div>
        </div>

        {canInteract && (onReply || onToggleReaction) && (
          <div className="relative hidden md:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
            {onToggleReaction && (
              <button
                type="button"
                onClick={() => setPickerOpen((v) => !v)}
                aria-label="Add reaction"
                aria-expanded={pickerOpen}
                title="React"
                className="h-7 w-7 rounded-full inline-flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <SmilePlus className="h-3.5 w-3.5" />
              </button>
            )}
            {onReply && (
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  onReply(message);
                }}
                aria-label="Reply to message"
                title="Reply"
                className="h-7 w-7 rounded-full inline-flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Reply className="h-3.5 w-3.5" />
              </button>
            )}
            {pickerOpen && onToggleReaction && (
              <div
                role="toolbar"
                aria-label="Quick reactions"
                onMouseLeave={() => setPickerOpen(false)}
                className={`absolute bottom-full mb-1.5 z-30 flex items-center gap-0.5 rounded-full bg-bg-window border border-divider shadow-lg px-1.5 py-1 ${
                  isOwn ? "right-0" : "left-0"
                }`}
              >
                {QUICK_REACTIONS.map((emoji) => {
                  const selected = message.reactions.some(
                    (rx) => rx.emoji === emoji && rx.user_ids.includes(currentUserId)
                  );
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setPickerOpen(false);
                        onToggleReaction(message, emoji);
                      }}
                      aria-label={`React ${emoji}`}
                      className={`h-7 w-7 rounded-full flex items-center justify-center text-base transition-transform hover:scale-110 ${
                        selected ? "bg-accent/15" : "hover:bg-bg-hover"
                      }`}
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {canInteract && isActionsOpen && (onReply || onToggleReaction) && (
        <div
          className={`flex md:hidden flex-wrap items-center gap-1.5 mt-1 z-20 ${
            !isOwn && isGroup ? "ml-9" : ""
          }`}
        >
          {onToggleReaction && (
            <div className="inline-flex items-center rounded-full bg-bg-sidebar border border-divider px-1 shadow-sm">
              {QUICK_REACTIONS.map((emoji) => {
                const selected = message.reactions.some(
                  (rx) => rx.emoji === emoji && rx.user_ids.includes(currentUserId)
                );
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onToggleReaction(message, emoji);
                      onToggleActions?.(message.id);
                    }}
                    aria-label={`React ${emoji}`}
                    className={`min-h-[44px] min-w-[38px] px-1 rounded-full flex items-center justify-center text-lg ${
                      selected ? "bg-accent/15" : "active:bg-bg-hover"
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          )}
          {onReply && (
            <button
              type="button"
              onClick={() => {
                onReply(message);
                onToggleActions?.(message.id);
              }}
              aria-label="Reply to message"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-bg-sidebar border border-divider px-3.5 text-xs font-medium text-text-primary shadow-sm active:bg-bg-hover"
            >
              <Reply className="h-4 w-4 text-accent" />
              <span>Reply</span>
            </button>
          )}
        </div>
      )}

      {isOwn && message.sendFailed && (
        <div className="flex items-center gap-1.5 mt-1 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5" />
          <span>Failed to send</span>
          {onRetry && (
            <button
              type="button"
              onClick={() => onRetry(message.client_id)}
              className="inline-flex items-center gap-1 font-semibold underline hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded px-1"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      <ReactionBar
        reactions={message.reactions}
        currentUserId={currentUserId}
        isOwn={isOwn}
        isGroup={isGroup}
        disabled={!canInteract}
        onToggle={canInteract && onToggleReaction ? (emoji) => onToggleReaction(message, emoji) : undefined}
      />
    </div>
  );
});

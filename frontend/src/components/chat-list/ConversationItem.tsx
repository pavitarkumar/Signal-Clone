"use client";

import { memo } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { StatusTicks } from "@/components/chat/StatusTicks";
import { formatConversationTime } from "@/lib/format";
import type { ConversationItemData } from "@/types/chat";

interface ConversationItemProps {
  conversation: ConversationItemData;
  currentUserId: number;
  selected: boolean;
  onSelect: (id: number) => void;
}

export const ConversationItem = memo(function ConversationItem({
  conversation,
  currentUserId,
  selected,
  onSelect,
}: ConversationItemProps) {
  const { last_message: last, unread_count: unreadCount } = conversation;
  const isOutgoingLast = last !== null && last.sender_id === currentUserId;

  let previewText = "No messages yet";
  if (last) {
    const body = last.body?.trim() || (last.type === "text" ? "" : `[${last.type}]`);
    if (last.type === "system") {
      previewText = body;
    } else if (conversation.type === "group" && !isOutgoingLast) {
      const firstName = last.sender_name.split(" ")[0];
      previewText = `${firstName}: ${body}`;
    } else {
      previewText = body;
    }
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(conversation.id)}
      aria-current={selected ? "true" : undefined}
      className={`w-[calc(100%-16px)] mx-2 px-2.5 py-2.5 rounded-xl flex items-center gap-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        selected ? "bg-bg-selected" : "hover:bg-bg-hover"
      }`}
    >
      <div className="relative shrink-0">
        <Avatar name={conversation.title} src={conversation.avatar_url} size="lg" />
        {conversation.type === "direct" && conversation.is_online && (
          <span
            aria-label="Online"
            className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-bg-sidebar"
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-semibold text-sm text-text-primary truncate">
            {conversation.title}
          </span>
          <span className="text-[11px] text-text-secondary shrink-0">
            {formatConversationTime(last?.created_at ?? conversation.updated_at)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 mt-0.5">
          <p
            className={`text-[13px] truncate ${
              unreadCount > 0 ? "font-medium text-text-primary" : "text-text-secondary"
            }`}
          >
            {previewText}
          </p>

          {unreadCount > 0 ? (
            <span
              aria-label={`${unreadCount} unread messages`}
              className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[var(--color-badge-unread)] text-white text-[11px] font-semibold flex items-center justify-center shrink-0"
            >
              {unreadCount}
            </span>
          ) : (
            isOutgoingLast &&
            last.status && (
              <span className="shrink-0">
                <StatusTicks status={last.status} variant="list" />
              </span>
            )
          )}
        </div>
      </div>
    </button>
  );
});

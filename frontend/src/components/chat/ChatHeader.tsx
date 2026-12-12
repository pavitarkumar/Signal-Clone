"use client";

import { ArrowLeft, MoreHorizontal, Phone, Search, Users, Video } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { showToast } from "@/components/ui/Toast";
import { formatLastSeen } from "@/lib/format";
import type { ConversationItemData, TypingUserInfo } from "@/types/chat";

interface ChatHeaderProps {
  conversation: ConversationItemData;
  typingUsers: TypingUserInfo[];
  onBack: () => void;
  onToggleGroupInfo?: () => void;
  onStartVoiceCall?: () => void;
  onStartVideoCall?: () => void;
  callDisabled?: boolean;
}

export function ChatHeader({
  conversation,
  typingUsers,
  onBack,
  onToggleGroupInfo,
  onStartVoiceCall,
  onStartVideoCall,
  callDisabled = false,
}: ChatHeaderProps) {
  let subtitle =
    conversation.type === "direct"
      ? formatLastSeen(conversation.last_seen_at, conversation.is_online)
      : conversation.is_member
        ? `${conversation.member_count} members`
        : "No longer a member";
  let subtitleClass =
    conversation.type === "direct" && conversation.is_online
      ? "text-emerald-600 font-medium"
      : "text-text-secondary";

  if (typingUsers.length > 0) {
    subtitle =
      typingUsers.length === 1
        ? `${typingUsers[0].displayName.split(" ")[0]} is typing...`
        : `${typingUsers.length} people are typing...`;
    subtitleClass = "text-accent font-medium";
  }

  return (
    <header className="min-h-[60px] pt-[env(safe-area-inset-top)] md:pt-0 px-1.5 md:px-4 border-b border-divider bg-bg-window flex items-center justify-between gap-1.5 md:gap-3 shrink-0">
      <div className="flex items-center gap-1.5 md:gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chats"
          className="md:hidden h-[44px] w-[44px] rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={conversation.type === "group" ? onToggleGroupInfo : undefined}
          disabled={conversation.type !== "group"}
          className={`flex items-center gap-2.5 min-w-0 min-h-[44px] md:min-h-0 text-left ${
            conversation.type === "group" ? "hover:opacity-85 cursor-pointer" : "cursor-default"
          }`}
        >
          <Avatar name={conversation.title} src={conversation.avatar_url} size="md" />

          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-text-primary truncate leading-tight">
              {conversation.title}
            </h2>
            <p className={`text-xs truncate leading-tight mt-0.5 ${subtitleClass}`}>{subtitle}</p>
          </div>
        </button>
      </div>

      <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
        {conversation.type === "group" && onToggleGroupInfo && (
          <button
            type="button"
            aria-label="Group info"
            title="Group info"
            onClick={onToggleGroupInfo}
            className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Users className="h-5 w-5" />
          </button>
        )}
        {conversation.type === "direct" && (
          <>
            <button
              type="button"
              aria-label="Voice call"
              title="Voice call"
              disabled={callDisabled}
              onClick={onStartVoiceCall}
              className="h-[44px] w-[44px] md:h-9 md:w-auto md:px-3 md:py-1 rounded-full md:bg-bg-input flex items-center justify-center md:gap-1.5 text-text-primary hover:bg-bg-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Phone className="h-5 w-5 md:h-4 md:w-4 shrink-0" />
              <span className="hidden md:inline text-xs font-medium leading-none">Voice</span>
            </button>
            <button
              type="button"
              aria-label="Video call"
              title="Video call"
              disabled={callDisabled}
              onClick={onStartVideoCall}
              className="h-[44px] w-[44px] md:h-9 md:w-auto md:px-3 md:py-1 rounded-full md:bg-bg-input flex items-center justify-center md:gap-1.5 text-text-primary hover:bg-bg-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Video className="h-5 w-5 md:h-4 md:w-4 shrink-0" />
              <span className="hidden md:inline text-xs font-medium leading-none">Video</span>
            </button>
          </>
        )}
        <button
          type="button"
          aria-label="Search in conversation"
          title="Search in conversation"
          onClick={() => document.getElementById("sidebar-search-input")?.focus()}
          className="hidden md:flex h-9 w-9 rounded-full items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Search className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="Conversation options"
          title="Conversation options"
          onClick={() => {
            if (conversation.type === "group" && onToggleGroupInfo) {
              onToggleGroupInfo();
            } else {
              showToast(`Chatting with ${conversation.title} (simulated encryption)`, "info");
            }
          }}
          className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}

"use client";

import { Lock, MessageSquare } from "lucide-react";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer } from "@/components/chat/Composer";
import { MessageList } from "@/components/chat/MessageList";
import type { ConversationMessagesBucket } from "@/store/messages";
import type { ConversationItemData } from "@/types/chat";

interface ChatPaneProps {
  conversation: ConversationItemData | null;
  currentUserId: number;
  bucket: ConversationMessagesBucket | undefined;
  onBack: () => void;
  onLoadOlder: () => void;
  onRetryMessages: () => void;
}

export function ChatPane({
  conversation,
  currentUserId,
  bucket,
  onBack,
  onLoadOlder,
  onRetryMessages,
}: ChatPaneProps) {
  if (!conversation) {
    return (
      <section
        aria-label="Chat workspace"
        className="hidden md:flex flex-col items-center justify-center h-full bg-bg-window px-8 text-center"
      >
        <div className="h-14 w-14 rounded-2xl bg-bg-sidebar border border-divider flex items-center justify-center text-accent mb-4">
          <MessageSquare className="h-7 w-7" />
        </div>
        <h2 className="text-base font-semibold text-text-primary">
          Select a chat to start messaging
        </h2>
        <p className="text-xs text-text-secondary mt-1 max-w-xs">
          Pick a conversation from the sidebar to read message history.
        </p>
        <p className="inline-flex items-center gap-1.5 text-xs text-text-secondary mt-6">
          <Lock className="h-3.5 w-3.5 text-accent" />
          <span>Encryption is simulated for this demo</span>
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label={`Chat with ${conversation.title}`}
      className="flex flex-col h-full w-full bg-bg-window overflow-hidden"
    >
      <ChatHeader conversation={conversation} onBack={onBack} />

      <MessageList
        conversationId={conversation.id}
        currentUserId={currentUserId}
        isGroup={conversation.type === "group"}
        items={bucket?.items ?? []}
        hasMore={bucket?.hasMore ?? false}
        loadingInitial={bucket?.loadingInitial ?? false}
        loadingMore={bucket?.loadingMore ?? false}
        error={bucket?.error ?? null}
        onLoadOlder={onLoadOlder}
        onRetry={onRetryMessages}
      />

      <Composer />
    </section>
  );
}

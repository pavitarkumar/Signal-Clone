"use client";

import { Lock } from "lucide-react";
import { GroupCallBanner } from "@/components/calls/GroupCallBanner";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer } from "@/components/chat/Composer";
import { MessageList } from "@/components/chat/MessageList";
import { GroupInfoPanel } from "@/components/group/GroupInfoPanel";
import { RelayLogo } from "@/components/ui/RelayLogo";
import type { ConversationMessagesBucket } from "@/store/messages";
import type {
  CallType,
  ConversationItemData,
  GroupCallStateData,
  MessageData,
  PendingAttachmentMeta,
  TypingUserInfo,
} from "@/types/chat";

interface ChatPaneProps {
  conversation: ConversationItemData | null;
  currentUserId: number;
  bucket: ConversationMessagesBucket | undefined;
  typingUsers: TypingUserInfo[];
  replyTo?: MessageData | null;
  activeGroupCall?: GroupCallStateData | null;
  isInThisGroupCall?: boolean;
  showGroupInfo: boolean;
  groupVersion: number;
  onToggleGroupInfo: () => void;
  onConversationUpdated: (conv: ConversationItemData) => void;
  onBack: () => void;
  onLoadOlder: () => void;
  onRetryMessages: () => void;
  onSendMessage: (body: string, attachment?: PendingAttachmentMeta | null) => void;
  onRetrySend: (clientId: string) => void;
  onReplyMessage?: (message: MessageData) => void;
  onCancelReply?: () => void;
  onToggleReaction?: (message: MessageData, emoji: string) => void;
  onUpdateDisappearing?: (seconds: number | null) => void;
  onPruneExpired?: () => void;
  onTypingStart: () => void;
  onTypingStop: () => void;
  onStartVoiceCall?: () => void;
  onStartVideoCall?: () => void;
  onJoinGroupCall?: (callType: CallType) => void;
  callDisabled?: boolean;
}

export function ChatPane({
  conversation,
  currentUserId,
  bucket,
  typingUsers,
  replyTo = null,
  activeGroupCall = null,
  isInThisGroupCall = false,
  showGroupInfo,
  groupVersion,
  onToggleGroupInfo,
  onConversationUpdated,
  onBack,
  onLoadOlder,
  onRetryMessages,
  onSendMessage,
  onRetrySend,
  onReplyMessage,
  onCancelReply,
  onToggleReaction,
  onUpdateDisappearing,
  onPruneExpired,
  onTypingStart,
  onTypingStop,
  onStartVoiceCall,
  onStartVideoCall,
  onJoinGroupCall,
  callDisabled = false,
}: ChatPaneProps) {
  if (!conversation) {
    return (
      <section
        aria-label="Chat workspace"
        className="hidden md:flex flex-col items-center justify-center h-full bg-bg-window px-8 text-center"
      >
        <RelayLogo size="lg" className="mb-4" />
        <h2 className="text-base font-semibold text-text-primary">
          Select a chat to start messaging
        </h2>
        <p className="text-xs text-text-secondary mt-1 max-w-xs">
          Pick a conversation in Relay from the sidebar or start a new group.
        </p>
        <p className="inline-flex items-center gap-1.5 text-xs text-text-secondary mt-6">
          <Lock className="h-3.5 w-3.5 text-accent" />
          <span>Encryption is simulated for this demo</span>
        </p>
      </section>
    );
  }

  const isGroup = conversation.type === "group";

  return (
    <div className="flex h-full w-full min-h-0 overflow-hidden">
      <section
        aria-label={`Chat with ${conversation.title}`}
        className="flex flex-col flex-1 h-full min-w-0 min-h-0 bg-bg-window overflow-hidden"
      >
        <ChatHeader
          conversation={conversation}
          typingUsers={typingUsers}
          groupCallState={isGroup ? activeGroupCall : null}
          onBack={onBack}
          onToggleGroupInfo={isGroup ? onToggleGroupInfo : undefined}
          onUpdateDisappearing={onUpdateDisappearing}
          onStartVoiceCall={
            !isGroup || conversation.is_member ? onStartVoiceCall : undefined
          }
          onStartVideoCall={
            !isGroup || conversation.is_member ? onStartVideoCall : undefined
          }
          callDisabled={callDisabled}
        />

        {isGroup &&
          conversation.is_member &&
          activeGroupCall?.active &&
          !isInThisGroupCall &&
          onJoinGroupCall && (
            <GroupCallBanner
              callState={activeGroupCall}
              currentUserId={currentUserId}
              isBusy={callDisabled}
              onJoin={() => onJoinGroupCall(activeGroupCall.call_type)}
            />
          )}

        <MessageList
          conversationId={conversation.id}
          currentUserId={currentUserId}
          isGroup={isGroup}
          items={bucket?.items ?? []}
          typingUsers={typingUsers}
          hasMore={bucket?.hasMore ?? false}
          loadingInitial={bucket?.loadingInitial ?? false}
          loadingMore={bucket?.loadingMore ?? false}
          error={bucket?.error ?? null}
          onLoadOlder={onLoadOlder}
          onRetryLoad={onRetryMessages}
          onRetrySend={onRetrySend}
          onReply={isGroup && !conversation.is_member ? undefined : onReplyMessage}
          onToggleReaction={isGroup && !conversation.is_member ? undefined : onToggleReaction}
          onPruneExpired={onPruneExpired}
        />

        {isGroup && !conversation.is_member ? (
          <div className="border-t border-divider bg-bg-sidebar px-4 py-3.5 text-center text-xs font-medium text-text-secondary shrink-0">
            You are no longer a member
          </div>
        ) : (
          <Composer
            conversationId={conversation.id}
            replyTo={replyTo}
            onCancelReply={onCancelReply}
            onSend={onSendMessage}
            onTypingStart={onTypingStart}
            onTypingStop={onTypingStop}
          />
        )}
      </section>

      {isGroup && showGroupInfo && (
        <GroupInfoPanel
          conversation={conversation}
          currentUserId={currentUserId}
          groupVersion={groupVersion}
          onClose={onToggleGroupInfo}
          onConversationUpdated={onConversationUpdated}
        />
      )}
    </div>
  );
}

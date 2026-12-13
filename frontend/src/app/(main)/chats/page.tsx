"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Loader2, WifiOff } from "lucide-react";
import { ChatPane } from "@/components/layout/ChatPane";
import { NavRail, type NavTab } from "@/components/layout/NavRail";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/Button";
import { showToast } from "@/components/ui/Toast";
import { useGroupCall } from "@/hooks/useGroupCall";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useSocket } from "@/hooks/useSocket";
import { useWebRTC } from "@/hooks/useWebRTC";
import { chatApi, contactsApi } from "@/lib/api";
import { signalSocket } from "@/lib/socket";
import {
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  useResizableSidebar,
} from "@/hooks/useResizableSidebar";
import { useAuthStore } from "@/store/auth";
import { useConversationsStore } from "@/store/conversations";
import { useMessagesStore } from "@/store/messages";
import { useSettingsStore } from "@/store/settings";
import type { ContactItem, ConversationItemData, MessageData } from "@/types/chat";

const CallOverlay = dynamic(
  () => import("@/components/calls/CallOverlay").then((m) => m.CallOverlay),
  { ssr: false }
);
const GroupCallOverlay = dynamic(
  () => import("@/components/calls/GroupCallOverlay").then((m) => m.GroupCallOverlay),
  { ssr: false }
);
const CallsTabView = dynamic(
  () => import("@/components/calls/CallsTabView").then((m) => m.CallsTabView),
  {
    ssr: false,
    loading: () => (
      <div className="md:col-span-2 flex flex-1 items-center justify-center bg-bg-window">
        <Loader2 className="h-6 w-6 animate-spin text-accent" aria-label="Loading calls" />
      </div>
    ),
  }
);
const SettingsView = dynamic(
  () => import("@/components/settings/SettingsView").then((m) => m.SettingsView),
  { ssr: false }
);
const ComingSoonView = dynamic(
  () => import("@/components/layout/ComingSoonView").then((m) => m.ComingSoonView),
  { ssr: false }
);
const ContactsModal = dynamic(
  () => import("@/components/chat-list/ContactsModal").then((m) => m.ContactsModal),
  { ssr: false }
);
const NewGroupModal = dynamic(
  () => import("@/components/group/NewGroupModal").then((m) => m.NewGroupModal),
  { ssr: false }
);
const ShortcutsModal = dynamic(
  () => import("@/components/ui/ShortcutsModal").then((m) => m.ShortcutsModal),
  { ssr: false }
);

export default function ChatsPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const isNewUser = useAuthStore((s) => s.isNewUser);
  const sessionError = useAuthStore((s) => s.sessionError);
  const hydrate = useAuthStore((s) => s.hydrate);
  const retryHydrate = useAuthStore((s) => s.retryHydrate);
  const logout = useAuthStore((s) => s.logout);

  const conversations = useConversationsStore((s) => s.items);
  const selectedId = useConversationsStore((s) => s.selectedId);
  const searchQuery = useConversationsStore((s) => s.searchQuery);
  const unreadOnly = useConversationsStore((s) => s.unreadOnly);
  const convLoading = useConversationsStore((s) => s.loading);
  const convError = useConversationsStore((s) => s.error);
  const typingByConv = useConversationsStore((s) => s.typingByConv);
  const groupVersion = useConversationsStore((s) => s.groupVersion);
  const fetchConversations = useConversationsStore((s) => s.fetchConversations);
  const selectConversation = useConversationsStore((s) => s.selectConversation);
  const setSearchQuery = useConversationsStore((s) => s.setSearchQuery);
  const toggleUnreadOnly = useConversationsStore((s) => s.toggleUnreadOnly);
  const upsertConversation = useConversationsStore((s) => s.upsertConversation);
  const applyOptimisticPreview = useConversationsStore((s) => s.applyOptimisticPreview);
  const resetConversations = useConversationsStore((s) => s.reset);

  const selectedBucket = useMessagesStore((s) =>
    selectedId !== null ? s.byConv[selectedId] : undefined
  );
  const loadInitial = useMessagesStore((s) => s.loadInitial);
  const loadOlder = useMessagesStore((s) => s.loadOlder);
  const sendMessageOptimistic = useMessagesStore((s) => s.sendMessageOptimistic);
  const retrySendMessage = useMessagesStore((s) => s.retrySendMessage);
  const toggleReaction = useMessagesStore((s) => s.toggleReaction);
  const pruneExpiredMessages = useMessagesStore((s) => s.pruneExpiredMessages);
  const resetMessages = useMessagesStore((s) => s.reset);

  const [activeTab, setActiveTab] = useState<NavTab>("chats");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab === "calls" || tab === "stories" || tab === "settings") {
      setActiveTab(tab);
    }
  }, []);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [contactsModalOpen, setContactsModalOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [replyingTo, setReplyingTo] = useState<MessageData | null>(null);

  const socketStatus = useSocket(token, user && !isNewUser ? user.id : null);
  const webrtc = useWebRTC(user && !isNewUser ? user.id : null);
  const groupCall = useGroupCall(
    user && !isNewUser ? user.id : null,
    Boolean(webrtc.call)
  );

  const cycleConversation = useCallback(
    (delta: -1 | 1) => {
      if (conversations.length === 0) return;
      setActiveTab("chats");
      const idx = conversations.findIndex((c) => c.id === selectedId);
      const nextIdx =
        idx === -1
          ? delta > 0
            ? 0
            : conversations.length - 1
          : (idx + delta + conversations.length) % conversations.length;
      selectConversation(conversations[nextIdx].id);
    },
    [conversations, selectedId, selectConversation]
  );

  useShortcuts({
    enabled: Boolean(user && !isNewUser),
    onFocusSearch: () => {
      setActiveTab("chats");
      requestAnimationFrame(() => {
        document.getElementById("sidebar-search-input")?.focus();
      });
    },
    onPrevConversation: () => cycleConversation(-1),
    onNextConversation: () => cycleConversation(1),
    onEscape: () => {
      if (shortcutsOpen) {
        setShortcutsOpen(false);
      } else if (contactsModalOpen) {
        setContactsModalOpen(false);
      } else if (newGroupOpen) {
        setNewGroupOpen(false);
      } else if (replyingTo) {
        setReplyingTo(null);
      } else if (showGroupInfo) {
        setShowGroupInfo(false);
      }
    },
    onToggleHelp: () => setShortcutsOpen((v) => !v),
  });
  const {
    sidebarWidth,
    isResizing,
    gridStyle,
    handleDividerPointerDown,
    handleDividerKeyDown,
    resetSidebarWidth,
  } = useResizableSidebar();

  const loadContacts = useCallback(async () => {
    try {
      const list = await contactsApi.getContacts();
      setContacts(list);
    } catch {
      // non-fatal sidebar contact list fetch
    }
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    if (!user) {
      setContacts([]);
      if (token && sessionError) return;
      router.replace("/login");
      return;
    }
    if (isNewUser) {
      router.replace("/profile");
      return;
    }
    void fetchConversations();
    void loadContacts();
  }, [hydrated, user, token, sessionError, isNewUser, router, fetchConversations, loadContacts]);

  useEffect(() => {
    setShowGroupInfo(false);
    setReplyingTo(null);
    if (selectedId !== null) {
      void loadInitial(selectedId);
    }
  }, [selectedId, loadInitial]);

  const handleTypingStart = useCallback(() => {
    if (selectedId === null || !useSettingsStore.getState().typingIndicators) return;
    signalSocket.send("typing.start", { conversation_id: selectedId });
  }, [selectedId]);

  const handleTypingStop = useCallback(() => {
    if (selectedId === null || !useSettingsStore.getState().typingIndicators) return;
    signalSocket.send("typing.stop", { conversation_id: selectedId });
  }, [selectedId]);

  function openConversation(conv: ConversationItemData) {
    setActiveTab("chats");
    upsertConversation(conv);
    selectConversation(conv.id);
    void loadInitial(conv.id, true);
  }

  async function handleStartDirectChat(userId: number) {
    try {
      const conv = await chatApi.openDirectConversation(userId);
      openConversation(conv);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not open chat", "error");
    }
  }

  async function handleLogout() {
    webrtc.endCall("disconnect");
    groupCall.leaveCall();
    signalSocket.disconnect();
    resetConversations();
    resetMessages();
    await logout();
    router.replace("/login");
  }

  const selectedConversation = useMemo(
    () => (selectedId !== null ? conversations.find((c) => c.id === selectedId) ?? null : null),
    [conversations, selectedId]
  );
  const unreadChatsCount = useMemo(
    () => conversations.reduce((acc, c) => (c.unread_count > 0 ? acc + 1 : acc), 0),
    [conversations]
  );

  if (!hydrated) {
    return (
      <main className="h-[100dvh] flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" aria-label="Loading workspace" />
      </main>
    );
  }

  if (!user && token && sessionError) {
    return (
      <main className="h-[100dvh] flex items-center justify-center bg-bg-window px-4">
        <div className="max-w-sm w-full rounded-2xl border border-divider bg-bg-sidebar p-6 text-center space-y-4">
          <WifiOff className="h-8 w-8 text-amber-500 mx-auto" />
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-text-primary">Server is waking up</h1>
            <p className="text-xs text-text-secondary">
              {sessionError}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <Button pill onClick={() => void retryHydrate()} className="text-xs py-2 px-5">
              Retry
            </Button>
            <Button
              variant="secondary"
              pill
              onClick={() => void handleLogout()}
              className="text-xs py-2 px-4"
            >
              Sign in again
            </Button>
          </div>
        </div>
      </main>
    );
  }

  if (!user || isNewUser) {
    return (
      <main className="h-[100dvh] flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" aria-label="Loading workspace" />
      </main>
    );
  }

  const isMobileChatOpen = activeTab === "chats" && selectedConversation !== null;

  return (
    <main className="h-[100dvh] w-full overflow-hidden bg-bg-window">
      {socketStatus === "disconnected" && (
        <div
          role="status"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-full bg-amber-600 text-white text-xs px-3.5 py-1.5 shadow-md flex items-center gap-1.5"
        >
          <WifiOff className="h-3.5 w-3.5" />
          <span>Disconnected — reconnecting...</span>
        </div>
      )}

      {contactsModalOpen && (
        <ContactsModal
          open={contactsModalOpen}
          onClose={() => setContactsModalOpen(false)}
          onOpenNewGroup={() => setNewGroupOpen(true)}
          onConversationOpened={openConversation}
          onContactsChanged={() => void loadContacts()}
        />
      )}

      {newGroupOpen && (
        <NewGroupModal
          open={newGroupOpen}
          onClose={() => setNewGroupOpen(false)}
          onCreated={(conv) => {
            openConversation(conv);
            showToast(`Created group "${conv.title}"`, "success");
          }}
        />
      )}

      {shortcutsOpen && (
        <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      )}

      {webrtc.call !== null && (
        <CallOverlay
          call={webrtc.call}
          localStream={webrtc.localStream}
          remoteAudioStream={webrtc.remoteAudioStream}
          remoteVideoStream={webrtc.remoteVideoStream}
          onAccept={() => void webrtc.acceptCall()}
          onReject={() => webrtc.rejectCall()}
          onEnd={() => webrtc.endCall("ended")}
          onToggleMute={() => webrtc.toggleMute()}
          onToggleCamera={() => webrtc.toggleCamera()}
          onReplaceLocalStream={webrtc.replaceLocalStream}
          onFrontCameraChange={webrtc.setIsFrontCamera}
          getPeerConnections={webrtc.getPeerConnections}
        />
      )}

      {(groupCall.session !== null || groupCall.incomingRing !== null) && (
        <GroupCallOverlay
          currentUserId={user.id}
          incomingRing={groupCall.incomingRing}
          session={groupCall.session}
          localStream={groupCall.localStream}
          peerMedia={groupCall.peerMedia}
          spotlightUserId={groupCall.spotlightUserId}
          onSelectSpotlight={groupCall.selectSpotlight}
          onAcceptRing={() => {
            if (groupCall.incomingRing) {
              void groupCall.joinGroupCall(
                groupCall.incomingRing.conversation_id,
                groupCall.incomingRing.call_type
              );
            }
          }}
          onDeclineRing={() => {
            if (groupCall.incomingRing) {
              groupCall.declineGroupRing(groupCall.incomingRing.conversation_id);
            }
          }}
          onLeave={() => groupCall.leaveCall()}
          onToggleMute={() => groupCall.toggleMute()}
          onToggleCamera={() => groupCall.toggleCamera()}
          onReplaceLocalStream={groupCall.replaceLocalStream}
          onFrontCameraChange={groupCall.setIsFrontCamera}
          getPeerConnections={groupCall.getPeerConnections}
          onAfterCameraSwitch={groupCall.reapplyQualityBudget}
        />
      )}

      <div
        style={gridStyle}
        className="h-full w-full md:grid md:grid-cols-[72px_var(--sidebar-w)_1fr]"
      >
        <NavRail
          user={user}
          activeTab={activeTab}
          unreadChatsCount={unreadChatsCount}
          hideMobileNav={isMobileChatOpen}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            if (tab !== "chats") selectConversation(null);
          }}
          onLogout={handleLogout}
        />

        {activeTab === "chats" ? (
          <>
            <div
              className={`${
                isMobileChatOpen ? "hidden md:flex" : "flex"
              } h-full w-full md:w-auto min-w-0 relative overflow-visible`}
            >
              <Sidebar
                user={user}
                conversations={conversations}
                contacts={contacts}
                selectedId={selectedId}
                searchQuery={searchQuery}
                unreadOnly={unreadOnly}
                loading={convLoading}
                error={convError}
                onSelectConversation={(id) => selectConversation(id)}
                onStartDirectChat={(userId) => void handleStartDirectChat(userId)}
                onSearchChange={setSearchQuery}
                onToggleUnread={toggleUnreadOnly}
                onRetry={() => void fetchConversations()}
                onLogout={handleLogout}
                onNewGroup={() => setNewGroupOpen(true)}
                onOpenContacts={() => setContactsModalOpen(true)}
                onOpenSettings={() => setActiveTab("settings")}
                onOpenShortcuts={() => setShortcutsOpen(true)}
              />
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize chat list sidebar"
                aria-valuemin={SIDEBAR_MIN_WIDTH}
                aria-valuemax={SIDEBAR_MAX_WIDTH}
                aria-valuenow={sidebarWidth}
                tabIndex={0}
                title="Drag to resize, double-click to reset"
                onPointerDown={handleDividerPointerDown}
                onDoubleClick={resetSidebarWidth}
                onKeyDown={handleDividerKeyDown}
                className="hidden md:flex items-center justify-center absolute top-0 -right-[4px] bottom-0 w-[8px] z-20 cursor-col-resize select-none touch-none group focus-visible:outline-none"
              >
                <div
                  className={`w-[2px] h-full transition-colors ${
                    isResizing
                      ? "bg-accent"
                      : "bg-transparent group-hover:bg-accent/70 group-focus-visible:bg-accent"
                  }`}
                />
              </div>
            </div>

            <div
              className={`${
                isMobileChatOpen ? "flex" : "hidden md:flex"
              } h-full w-full md:w-auto min-w-0 min-h-0 overflow-hidden`}
            >
              <ChatPane
                conversation={selectedConversation}
                currentUserId={user.id}
                bucket={selectedBucket}
                typingUsers={
                  selectedConversation ? typingByConv[selectedConversation.id] ?? [] : []
                }
                replyTo={replyingTo}
                activeGroupCall={
                  selectedConversation
                    ? groupCall.activeCallsByConv[selectedConversation.id] ?? null
                    : null
                }
                isInThisGroupCall={Boolean(
                  selectedConversation &&
                    groupCall.session?.conversationId === selectedConversation.id
                )}
                showGroupInfo={showGroupInfo}
                groupVersion={groupVersion}
                onToggleGroupInfo={() => setShowGroupInfo((v) => !v)}
                onConversationUpdated={(conv) => upsertConversation(conv)}
                onBack={() => selectConversation(null)}
                onLoadOlder={() => {
                  if (selectedConversation) void loadOlder(selectedConversation.id);
                }}
                onRetryMessages={() => {
                  if (selectedConversation) void loadInitial(selectedConversation.id, true);
                }}
                onSendMessage={(body, attachment) => {
                  if (!selectedConversation) return;
                  const replySnapshot = replyingTo;
                  setReplyingTo(null);
                  void sendMessageOptimistic(
                    selectedConversation.id,
                    user,
                    body,
                    (optMsg) => {
                      applyOptimisticPreview(selectedConversation.id, optMsg);
                    },
                    replySnapshot,
                    attachment
                  );
                }}
                onRetrySend={(clientId) => {
                  if (!selectedConversation) return;
                  void retrySendMessage(selectedConversation.id, clientId);
                }}
                onReplyMessage={(msg) => setReplyingTo(msg)}
                onCancelReply={() => setReplyingTo(null)}
                onToggleReaction={(msg, emoji) => {
                  void toggleReaction(msg.conversation_id, msg.id, user.id, emoji).catch((err) => {
                    showToast(
                      err instanceof Error ? err.message : "Could not update reaction",
                      "error"
                    );
                  });
                }}
                onUpdateDisappearing={(seconds) => {
                  if (!selectedConversation) return;
                  void chatApi
                    .setDisappearingTimer(selectedConversation.id, seconds)
                    .then((updated) => {
                      upsertConversation(updated);
                      void loadInitial(selectedConversation.id, true);
                    })
                    .catch((err) => {
                      showToast(
                        err instanceof Error
                          ? err.message
                          : "Could not update disappearing messages",
                        "error"
                      );
                    });
                }}
                onPruneExpired={() => {
                  if (!selectedConversation) return;
                  pruneExpiredMessages(selectedConversation.id);
                  void fetchConversations();
                }}
                onTypingStart={handleTypingStart}
                onTypingStop={handleTypingStop}
                onStartVoiceCall={() => {
                  if (!selectedConversation) return;
                  if (selectedConversation.type === "group") {
                    void groupCall.startGroupCall(selectedConversation, "audio");
                  } else {
                    void webrtc.startCall(selectedConversation, "audio");
                  }
                }}
                onStartVideoCall={() => {
                  if (!selectedConversation) return;
                  if (selectedConversation.type === "group") {
                    void groupCall.startGroupCall(selectedConversation, "video");
                  } else {
                    void webrtc.startCall(selectedConversation, "video");
                  }
                }}
                onJoinGroupCall={(callType) => {
                  if (!selectedConversation) return;
                  void groupCall.joinGroupCall(selectedConversation.id, callType);
                }}
                callDisabled={Boolean(
                  webrtc.call || groupCall.session || groupCall.incomingRing
                )}
              />
            </div>
          </>
        ) : activeTab === "settings" ? (
          <SettingsView
            user={user}
            onLogout={handleLogout}
            onBackToChats={() => setActiveTab("chats")}
          />
        ) : activeTab === "calls" ? (
          <CallsTabView currentUserId={user.id} onBackToChats={() => setActiveTab("chats")} />
        ) : (
          <ComingSoonView section={activeTab} onBackToChats={() => setActiveTab("chats")} />
        )}
      </div>
    </main>
  );
}

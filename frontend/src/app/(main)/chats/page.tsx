"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Layers, Loader2, Lock, LogOut, Phone, Settings, WifiOff } from "lucide-react";
import { NewGroupModal } from "@/components/group/NewGroupModal";
import { ChatPane } from "@/components/layout/ChatPane";
import { NavRail, type NavTab } from "@/components/layout/NavRail";
import { Sidebar } from "@/components/layout/Sidebar";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { useSocket } from "@/hooks/useSocket";
import { signalSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth";
import { useConversationsStore } from "@/store/conversations";
import { useMessagesStore } from "@/store/messages";

export default function ChatsPage() {
  const router = useRouter();
  const { user, token, hydrated, isNewUser, hydrate, logout } = useAuthStore();
  const {
    items: conversations,
    selectedId,
    searchQuery,
    unreadOnly,
    loading: convLoading,
    error: convError,
    typingByConv,
    groupVersion,
    fetchConversations,
    selectConversation,
    setSearchQuery,
    toggleUnreadOnly,
    upsertConversation,
    applyOptimisticPreview,
    reset: resetConversations,
  } = useConversationsStore();
  const {
    byConv,
    loadInitial,
    loadOlder,
    sendMessageOptimistic,
    retrySendMessage,
    reset: resetMessages,
  } = useMessagesStore();

  const [activeTab, setActiveTab] = useState<NavTab>("chats");
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [showGroupInfo, setShowGroupInfo] = useState(false);

  const socketStatus = useSocket(token, user && !isNewUser ? user.id : null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (isNewUser) {
      router.replace("/profile");
      return;
    }
    void fetchConversations();
  }, [hydrated, user, isNewUser, router, fetchConversations]);

  useEffect(() => {
    setShowGroupInfo(false);
    if (selectedId !== null) {
      void loadInitial(selectedId);
    }
  }, [selectedId, loadInitial]);

  const handleTypingStart = useCallback(() => {
    if (selectedId === null) return;
    signalSocket.send("typing.start", { conversation_id: selectedId });
  }, [selectedId]);

  const handleTypingStop = useCallback(() => {
    if (selectedId === null) return;
    signalSocket.send("typing.stop", { conversation_id: selectedId });
  }, [selectedId]);

  async function handleLogout() {
    signalSocket.disconnect();
    resetConversations();
    resetMessages();
    await logout();
    router.replace("/login");
  }

  if (!hydrated || !user || isNewUser) {
    return (
      <main className="h-screen flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" aria-label="Loading workspace" />
      </main>
    );
  }

  const selectedConversation =
    selectedId !== null ? conversations.find((c) => c.id === selectedId) ?? null : null;
  const unreadChatsCount = conversations.filter((c) => c.unread_count > 0).length;
  const isMobileChatOpen = activeTab === "chats" && selectedConversation !== null;

  return (
    <main className="h-screen w-screen overflow-hidden bg-bg-window">
      {socketStatus === "disconnected" && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-full bg-amber-600 text-white text-xs px-3.5 py-1.5 shadow-md flex items-center gap-1.5"
        >
          <WifiOff className="h-3.5 w-3.5" />
          <span>Disconnected — reconnecting...</span>
        </div>
      )}

      <NewGroupModal
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        onCreated={(conv) => {
          upsertConversation(conv);
          selectConversation(conv.id);
          void loadInitial(conv.id, true);
        }}
      />

      <div className="h-full w-full md:grid md:grid-cols-[72px_320px_1fr]">
        <NavRail
          user={user}
          activeTab={activeTab}
          unreadChatsCount={unreadChatsCount}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            if (tab !== "chats") selectConversation(null);
          }}
          onLogout={handleLogout}
        />

        {activeTab === "chats" ? (
          <>
            <div className={`${isMobileChatOpen ? "hidden md:flex" : "flex"} h-full overflow-hidden`}>
              <Sidebar
                user={user}
                conversations={conversations}
                selectedId={selectedId}
                searchQuery={searchQuery}
                unreadOnly={unreadOnly}
                loading={convLoading}
                error={convError}
                onSelectConversation={(id) => selectConversation(id)}
                onSearchChange={setSearchQuery}
                onToggleUnread={toggleUnreadOnly}
                onRetry={() => void fetchConversations()}
                onLogout={handleLogout}
                onNewGroup={() => setNewGroupOpen(true)}
              />
            </div>

            <div className={`${isMobileChatOpen ? "flex" : "hidden md:flex"} h-full overflow-hidden`}>
              <ChatPane
                conversation={selectedConversation}
                currentUserId={user.id}
                bucket={selectedConversation ? byConv[selectedConversation.id] : undefined}
                typingUsers={
                  selectedConversation ? typingByConv[selectedConversation.id] ?? [] : []
                }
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
                onSendMessage={(body) => {
                  if (!selectedConversation) return;
                  void sendMessageOptimistic(selectedConversation.id, user, body, (optMsg) => {
                    applyOptimisticPreview(selectedConversation.id, optMsg);
                  });
                }}
                onRetrySend={(clientId) => {
                  if (!selectedConversation) return;
                  void retrySendMessage(selectedConversation.id, clientId);
                }}
                onTypingStart={handleTypingStart}
                onTypingStop={handleTypingStop}
              />
            </div>
          </>
        ) : (
          <section className="md:col-span-2 flex flex-col items-center justify-center h-full bg-bg-window px-6 pb-16 md:pb-0 text-center">
            <div className="max-w-sm w-full space-y-4">
              <div className="h-12 w-12 rounded-2xl bg-bg-sidebar border border-divider mx-auto flex items-center justify-center text-accent">
                {activeTab === "calls" ? (
                  <Phone className="h-6 w-6" />
                ) : activeTab === "stories" ? (
                  <Layers className="h-6 w-6" />
                ) : (
                  <Settings className="h-6 w-6" />
                )}
              </div>

              {activeTab === "settings" ? (
                <div className="space-y-4">
                  <div className="flex flex-col items-center gap-2">
                    <Avatar name={user.display_name} src={user.avatar_url} size="lg" />
                    <h2 className="text-lg font-semibold text-text-primary">{user.display_name}</h2>
                    <p className="text-xs text-text-secondary">
                      {user.username ? `@${user.username}` : user.phone}
                    </p>
                  </div>
                  <p className="text-xs text-text-secondary">
                    Full Settings (Privacy, Notifications, Appearance) will be built in Phase 6.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <Link
                      href="/profile"
                      className="rounded-full bg-bg-input px-4 py-2 text-xs font-medium text-text-primary hover:bg-bg-hover border border-divider"
                    >
                      Edit profile
                    </Link>
                    <Button variant="secondary" pill onClick={handleLogout} className="text-xs py-2 px-4">
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Logout</span>
                    </Button>
                  </div>
                  <p className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                    <Lock className="h-3.5 w-3.5 text-accent" />
                    <span>Encryption is simulated</span>
                  </p>
                </div>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-text-primary capitalize">
                    {activeTab} — Coming Soon
                  </h2>
                  <p className="text-xs text-text-secondary">
                    This section is planned as a Coming Soon placeholder in Phase 6.
                  </p>
                  <Button pill onClick={() => setActiveTab("chats")} className="text-xs py-2 px-5">
                    Back to Chats
                  </Button>
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

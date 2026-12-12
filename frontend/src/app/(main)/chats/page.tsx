"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Lock, LogOut, Phone, Layers, Settings } from "lucide-react";
import { ChatPane } from "@/components/layout/ChatPane";
import { NavRail, type NavTab } from "@/components/layout/NavRail";
import { Sidebar } from "@/components/layout/Sidebar";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { useAuthStore } from "@/store/auth";
import { useConversationsStore } from "@/store/conversations";
import { useMessagesStore } from "@/store/messages";

export default function ChatsPage() {
  const router = useRouter();
  const { user, hydrated, isNewUser, hydrate, logout } = useAuthStore();
  const {
    items: conversations,
    selectedId,
    searchQuery,
    unreadOnly,
    loading: convLoading,
    error: convError,
    fetchConversations,
    selectConversation,
    setSearchQuery,
    toggleUnreadOnly,
    reset: resetConversations,
  } = useConversationsStore();
  const { byConv, loadInitial, loadOlder, reset: resetMessages } = useMessagesStore();

  const [activeTab, setActiveTab] = useState<NavTab>("chats");
  const [composeNotice, setComposeNotice] = useState(false);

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
    if (selectedId !== null) {
      void loadInitial(selectedId);
    }
  }, [selectedId, loadInitial]);

  async function handleLogout() {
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
      {composeNotice && (
        <div
          role="status"
          className="fixed top-4 right-4 z-50 rounded-xl bg-text-primary text-white text-xs px-3.5 py-2.5 shadow-lg flex items-center gap-3"
        >
          <span>Starting new chats &amp; contacts comes in Phase 6.</span>
          <button
            type="button"
            onClick={() => setComposeNotice(false)}
            className="text-white/80 hover:text-white font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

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
                onComposeHint={() => setComposeNotice(true)}
              />
            </div>

            <div className={`${isMobileChatOpen ? "flex" : "hidden md:flex"} h-full overflow-hidden`}>
              <ChatPane
                conversation={selectedConversation}
                currentUserId={user.id}
                bucket={selectedConversation ? byConv[selectedConversation.id] : undefined}
                onBack={() => selectConversation(null)}
                onLoadOlder={() => {
                  if (selectedConversation) void loadOlder(selectedConversation.id);
                }}
                onRetryMessages={() => {
                  if (selectedConversation) void loadInitial(selectedConversation.id, true);
                }}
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

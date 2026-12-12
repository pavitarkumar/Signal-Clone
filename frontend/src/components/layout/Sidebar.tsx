"use client";

import { LogOut, MoreHorizontal, MoreVertical, Pencil, Search, SquarePen, Users } from "lucide-react";
import { ConversationItem } from "@/components/chat-list/ConversationItem";
import { SearchBar } from "@/components/chat-list/SearchBar";
import { Avatar } from "@/components/ui/Avatar";
import type { User } from "@/types/auth";
import type { ConversationItemData } from "@/types/chat";

interface SidebarProps {
  user: User;
  conversations: ConversationItemData[];
  selectedId: number | null;
  searchQuery: string;
  unreadOnly: boolean;
  loading: boolean;
  error: string | null;
  onSelectConversation: (id: number) => void;
  onSearchChange: (q: string) => void;
  onToggleUnread: () => void;
  onRetry: () => void;
  onLogout: () => void;
  onNewGroup: () => void;
}

export function Sidebar({
  user,
  conversations,
  selectedId,
  searchQuery,
  unreadOnly,
  loading,
  error,
  onSelectConversation,
  onSearchChange,
  onToggleUnread,
  onRetry,
  onLogout,
  onNewGroup,
}: SidebarProps) {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = conversations.filter((conv) => {
    if (unreadOnly && conv.unread_count === 0) return false;
    if (!normalizedQuery) return true;
    return conv.title.toLowerCase().includes(normalizedQuery);
  });

  return (
    <section
      aria-label="Conversations sidebar"
      className="flex flex-col h-full w-full md:w-[320px] bg-bg-window md:bg-bg-sidebar md:border-r border-divider overflow-hidden relative"
    >
      {/* Desktop Header */}
      <header className="hidden md:flex items-center justify-between px-4 pt-3.5 pb-2.5 shrink-0">
        <h1 className="text-[20px] font-bold text-text-primary tracking-tight">Chats</h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="New group"
            title="New group"
            onClick={onNewGroup}
            className="h-8 w-8 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Users className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            aria-label="New message"
            title="New group"
            onClick={onNewGroup}
            className="h-8 w-8 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <SquarePen className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            aria-label="Chat list options"
            title="More options"
            onClick={onRetry}
            className="h-8 w-8 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <MoreHorizontal className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      {/* Mobile <768px Top Bar matching phone inside app ui */}
      <header className="md:hidden flex items-center justify-between px-4 h-14 shrink-0">
        <div className="flex items-center gap-3">
          <Avatar name={user.display_name || "Me"} src={user.avatar_url} size="sm" />
          <span className="text-xl font-medium text-text-primary">Signal</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Search chats"
            onClick={() => document.getElementById("sidebar-search-input")?.focus()}
            className="h-9 w-9 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Log out"
            title="Log out"
            onClick={onLogout}
            className="h-9 w-9 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <LogOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="More options"
            onClick={onRetry}
            className="h-9 w-9 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <MoreVertical className="h-5 w-5" />
          </button>
        </div>
      </header>

      <SearchBar
        query={searchQuery}
        unreadOnly={unreadOnly}
        onQueryChange={onSearchChange}
        onToggleUnread={onToggleUnread}
      />

      {/* Scrollable Chat List */}
      <div className="flex-1 overflow-y-auto pb-20 md:pb-3 space-y-0.5">
        {loading && conversations.length === 0 ? (
          <div className="px-4 py-3 space-y-3" aria-label="Loading conversations">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="flex items-center gap-3 animate-pulse">
                <div className="h-12 w-12 rounded-full bg-bg-input shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-2/3 rounded bg-bg-input" />
                  <div className="h-3 w-4/5 rounded bg-bg-input" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="m-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 space-y-2">
            <p>{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-1">
            <p className="text-sm font-medium text-text-primary">
              {conversations.length === 0 ? "No chats yet." : "No matching chats"}
            </p>
            <p className="text-xs text-text-secondary">
              {conversations.length === 0
                ? "Get started by messaging a friend."
                : "Try clearing your search or unread filter."}
            </p>
          </div>
        ) : (
          filtered.map((conv) => (
            <ConversationItem
              key={conv.id}
              conversation={conv}
              currentUserId={user.id}
              selected={conv.id === selectedId}
              onSelect={onSelectConversation}
            />
          ))
        )}
      </div>

      {/* Mobile Floating Compose Button matching phone inside app ui */}
      <button
        type="button"
        aria-label="New group"
        onClick={onNewGroup}
        className="md:hidden fixed right-4 bottom-20 h-14 w-14 rounded-2xl bg-[#DCE3F9] text-text-primary shadow-md flex items-center justify-center hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent z-10"
      >
        <Pencil className="h-5 w-5" />
      </button>
    </section>
  );
}

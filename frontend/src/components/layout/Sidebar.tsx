"use client";

import { useMemo, useState } from "react";
import { LogOut, Moon, MoreHorizontal, MoreVertical, Pencil, RefreshCw, Search, Settings, SquarePen, Sun, Users } from "lucide-react";
import { ConversationItem } from "@/components/chat-list/ConversationItem";
import { SearchBar } from "@/components/chat-list/SearchBar";
import { Avatar } from "@/components/ui/Avatar";
import { RelayLogo } from "@/components/ui/RelayLogo";
import { useSettingsStore } from "@/store/settings";
import type { User } from "@/types/auth";
import type { ContactItem, ConversationItemData } from "@/types/chat";

interface SidebarProps {
  user: User;
  conversations: ConversationItemData[];
  contacts: ContactItem[];
  selectedId: number | null;
  searchQuery: string;
  unreadOnly: boolean;
  loading: boolean;
  error: string | null;
  onSelectConversation: (id: number) => void;
  onStartDirectChat: (userId: number) => void;
  onSearchChange: (q: string) => void;
  onToggleUnread: () => void;
  onRetry: () => void;
  onLogout: () => void;
  onNewGroup: () => void;
  onOpenContacts: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts?: () => void;
}

export function Sidebar({
  user,
  conversations,
  contacts,
  selectedId,
  searchQuery,
  unreadOnly,
  loading,
  error,
  onSelectConversation,
  onStartDirectChat,
  onSearchChange,
  onToggleUnread,
  onRetry,
  onLogout,
  onNewGroup,
  onOpenContacts,
  onOpenSettings,
  onOpenShortcuts,
}: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const effectiveTheme = useSettingsStore((s) => s.effectiveTheme);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = useMemo(() => {
    return conversations.filter((conv) => {
      if (unreadOnly && conv.unread_count === 0) return false;
      if (!normalizedQuery) return true;
      const titleMatch = conv.title.toLowerCase().includes(normalizedQuery);
      const bodyMatch = (conv.last_message?.body ?? "").toLowerCase().includes(normalizedQuery);
      return titleMatch || bodyMatch;
    });
  }, [conversations, unreadOnly, normalizedQuery]);

  const matchingContacts = useMemo(() => {
    if (normalizedQuery.length === 0 || unreadOnly) return [];
    return contacts.filter((c) =>
      [c.nickname, c.display_name, c.username, c.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(normalizedQuery))
    );
  }, [contacts, normalizedQuery, unreadOnly]);

  return (
    <section
      aria-label="Conversations sidebar"
      className="flex flex-col h-full w-full bg-bg-window md:bg-bg-sidebar md:border-r border-divider overflow-hidden relative"
    >
      {/* Desktop Header */}
      <header className="hidden md:flex items-center justify-between px-4 pt-3.5 pb-2.5 shrink-0">
        <h1 className="text-[20px] font-bold text-text-primary tracking-tight">Chats</h1>
        <div className="flex items-center gap-1 relative">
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
            title="New message or contact"
            onClick={onOpenContacts}
            className="h-8 w-8 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <SquarePen className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            aria-label="Chat list options"
            title="More options"
            onClick={() => setMenuOpen((v) => !v)}
            className="h-8 w-8 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <MoreHorizontal className="h-[18px] w-[18px]" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-9 w-44 rounded-xl border border-divider bg-bg-window shadow-lg py-1 z-30">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenContacts();
                }}
                className="w-full px-3 py-2 text-left text-xs text-text-primary hover:bg-bg-hover"
              >
                Contacts &amp; add person
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSettings();
                }}
                className="w-full px-3 py-2 text-left text-xs text-text-primary hover:bg-bg-hover"
              >
                Settings
              </button>
              {onOpenShortcuts && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenShortcuts();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-text-primary hover:bg-bg-hover"
                >
                  Keyboard shortcuts
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onRetry();
                }}
                className="w-full px-3 py-2 text-left text-xs text-text-primary hover:bg-bg-hover flex items-center gap-2"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh list</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Mobile <768px Top Bar matching phone inside app ui */}
      <header className="md:hidden flex items-center justify-between px-3 pt-[env(safe-area-inset-top)] min-h-[calc(56px+env(safe-area-inset-top))] shrink-0 relative">
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
          className="flex items-center gap-2.5 min-h-[44px] px-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Avatar name={user.display_name || "Me"} src={user.avatar_url} size="sm" />
          <RelayLogo size="xs" />
          <span className="text-[19px] font-semibold text-text-primary tracking-tight">Relay</span>
        </button>
        <div className="flex items-center gap-0.5 relative">
          <button
            type="button"
            aria-label="Search chats"
            onClick={() => document.getElementById("sidebar-search-input")?.focus()}
            className="h-[44px] w-[44px] rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="More options"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="h-[44px] w-[44px] rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <MoreVertical className="h-5 w-5" />
          </button>

          {mobileMenuOpen && (
            <div className="absolute right-0 top-12 w-52 rounded-2xl border border-divider bg-bg-window shadow-xl py-1.5 z-30">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNewGroup();
                }}
                className="w-full min-h-[44px] px-4 py-2 text-left text-sm text-text-primary hover:bg-bg-hover flex items-center gap-3"
              >
                <Users className="h-4 w-4 text-text-secondary" />
                <span>New group</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenContacts();
                }}
                className="w-full min-h-[44px] px-4 py-2 text-left text-sm text-text-primary hover:bg-bg-hover flex items-center gap-3"
              >
                <SquarePen className="h-4 w-4 text-text-secondary" />
                <span>Contacts &amp; add</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  toggleTheme();
                }}
                className="w-full min-h-[44px] px-4 py-2 text-left text-sm text-text-primary hover:bg-bg-hover flex items-center gap-3"
              >
                {effectiveTheme === "dark" ? (
                  <Sun className="h-4 w-4 text-text-secondary" />
                ) : (
                  <Moon className="h-4 w-4 text-text-secondary" />
                )}
                <span>{effectiveTheme === "dark" ? "Light mode" : "Dark mode"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenSettings();
                }}
                className="w-full min-h-[44px] px-4 py-2 text-left text-sm text-text-primary hover:bg-bg-hover flex items-center gap-3"
              >
                <Settings className="h-4 w-4 text-text-secondary" />
                <span>Settings</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onRetry();
                }}
                className="w-full min-h-[44px] px-4 py-2 text-left text-sm text-text-primary hover:bg-bg-hover flex items-center gap-3"
              >
                <RefreshCw className="h-4 w-4 text-text-secondary" />
                <span>Refresh list</span>
              </button>
              <div className="my-1 border-t border-divider" />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout();
                }}
                className="w-full min-h-[44px] px-4 py-2 text-left text-sm text-red-600 hover:bg-bg-hover flex items-center gap-3"
              >
                <LogOut className="h-4 w-4" />
                <span>Log out</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <SearchBar
        query={searchQuery}
        unreadOnly={unreadOnly}
        onQueryChange={onSearchChange}
        onToggleUnread={onToggleUnread}
      />

      {/* Scrollable Chat & Contact Search List */}
      <div className="flex-1 min-h-0 overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-3 space-y-0.5">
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
          <div className="m-4 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3.5 text-xs text-[var(--color-danger-text)] space-y-2">
            <p>{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] md:min-h-0 px-2 font-semibold text-accent hover:underline"
            >
              Retry
            </button>
          </div>
        ) : filtered.length === 0 && matchingContacts.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-2">
            <p className="text-sm font-medium text-text-primary">
              {conversations.length === 0 ? "No chats yet." : "No matching chats or contacts"}
            </p>
            <p className="text-xs text-text-secondary">
              {conversations.length === 0
                ? "Get started by messaging a friend."
                : "Try searching another name or open Contacts to add someone."}
            </p>
            <button
              type="button"
              onClick={onOpenContacts}
              className="mt-2 inline-flex items-center min-h-[44px] md:min-h-0 rounded-full bg-accent px-5 py-2 md:px-4 md:py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-hover)]"
            >
              Find contacts
            </button>
          </div>
        ) : (
          <>
            {filtered.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                currentUserId={user.id}
                selected={conv.id === selectedId}
                onSelect={onSelectConversation}
              />
            ))}

            {matchingContacts.length > 0 && (
              <div className="pt-2">
                <p className="px-4 py-1 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  Contacts
                </p>
                {matchingContacts.map((c) => {
                  const label = c.nickname || c.display_name || c.username || c.phone || "Contact";
                  return (
                    <button
                      key={`search-c-${c.user_id}`}
                      type="button"
                      onClick={() => onStartDirectChat(c.user_id)}
                      className="w-[calc(100%-16px)] mx-2 px-2.5 py-2.5 min-h-[44px] rounded-xl flex items-center gap-3 text-left hover:bg-bg-hover"
                    >
                      <Avatar name={label} src={c.avatar_url} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-text-primary truncate">{label}</p>
                        <p className="text-xs text-text-secondary truncate">
                          {c.username ? `@${c.username}` : c.phone}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile Floating Compose Button */}
      <button
        type="button"
        aria-label="New message"
        onClick={onOpenContacts}
        className="md:hidden fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] h-14 w-14 rounded-2xl bg-[var(--color-fab-bg)] text-[var(--color-fab-text)] shadow-md flex items-center justify-center hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent z-10"
      >
        <Pencil className="h-5 w-5" />
      </button>
    </section>
  );
}

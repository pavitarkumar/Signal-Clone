"use client";

import { create } from "zustand";
import { ApiError, chatApi } from "@/lib/api";
import { triggerUnauthorized } from "@/lib/sessionEvents";
import type {
  ConversationItemData,
  LastMessagePreview,
  MessageData,
  MessageStatus,
  TypingUserInfo,
} from "@/types/chat";

const STATUS_RANK: Record<MessageStatus, number> = {
  sending: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

function sortByRecent(items: ConversationItemData[]): ConversationItemData[] {
  return [...items].sort((a, b) => {
    const diff = new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    return diff !== 0 ? diff : b.id - a.id;
  });
}

interface ConversationsState {
  items: ConversationItemData[];
  selectedId: number | null;
  searchQuery: string;
  unreadOnly: boolean;
  loading: boolean;
  error: string | null;
  typingByConv: Record<number, TypingUserInfo[]>;
  groupVersion: number;
  fetchConversations: () => Promise<void>;
  selectConversation: (id: number | null) => void;
  setSearchQuery: (q: string) => void;
  toggleUnreadOnly: () => void;
  clearUnread: (convId: number) => void;
  upsertConversation: (conv: ConversationItemData) => void;
  applyOptimisticPreview: (convId: number, msg: MessageData) => void;
  applyIncomingMessage: (
    msg: MessageData,
    currentUserId: number,
    isOpenAndVisible: boolean
  ) => void;
  applyConversationUpdated: (data: {
    conversation_id: number;
    updated_at?: string;
    disappearing_seconds?: number | null;
    last_message?: LastMessagePreview;
    unread_cleared_by?: number;
  }, currentUserId: number) => void;
  applyMessageStatus: (
    convId: number,
    messageId: number,
    status: Exclude<MessageStatus, "sending">
  ) => void;
  applyPresence: (userId: number, isOnline: boolean, lastSeenAt: string | null) => void;
  setTyping: (convId: number, userId: number, displayName: string, isTyping: boolean) => void;
  pruneExpiredTyping: () => void;
  reset: () => void;
}

export const useConversationsStore = create<ConversationsState>((set, get) => ({
  items: [],
  selectedId: null,
  searchQuery: "",
  unreadOnly: false,
  loading: false,
  error: null,
  typingByConv: {},
  groupVersion: 0,

  fetchConversations: async () => {
    set({ loading: true, error: null });
    try {
      const items = await chatApi.getConversations();
      const currentSelected = get().selectedId;
      const stillExists =
        currentSelected !== null && items.some((c) => c.id === currentSelected);
      set({
        items: sortByRecent(items),
        selectedId: stillExists ? currentSelected : null,
        loading: false,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        triggerUnauthorized("Session expired or invalid. Please sign in again.");
      }
      const msg = err instanceof Error ? err.message : "Failed to load conversations";
      set({ loading: false, error: msg });
    }
  },

  selectConversation: (id: number | null) => set({ selectedId: id }),
  setSearchQuery: (q: string) => set({ searchQuery: q }),
  toggleUnreadOnly: () => set((s) => ({ unreadOnly: !s.unreadOnly })),

  clearUnread: (convId: number) =>
    set((s) => ({
      items: s.items.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c)),
    })),

  upsertConversation: (conv: ConversationItemData) =>
    set((s) => {
      const exists = s.items.some((c) => c.id === conv.id);
      const updated = exists
        ? s.items.map((c) => (c.id === conv.id ? conv : c))
        : [conv, ...s.items];
      return {
        items: sortByRecent(updated),
        groupVersion: s.groupVersion + 1,
      };
    }),

  applyOptimisticPreview: (convId: number, msg: MessageData) =>
    set((s) => {
      const updated = s.items.map((c) =>
        c.id === convId
          ? {
              ...c,
              updated_at: msg.created_at,
              last_message: {
                id: msg.id,
                sender_id: msg.sender_id,
                sender_name: msg.sender_name,
                type: msg.type,
                body: msg.body,
                created_at: msg.created_at,
                status: "sent" as const,
              },
            }
          : c
      );
      return { items: sortByRecent(updated) };
    }),

  applyIncomingMessage: (msg, currentUserId, isOpenAndVisible) => {
    const exists = get().items.some((c) => c.id === msg.conversation_id);
    if (!exists) {
      void get().fetchConversations();
      return;
    }

    set((s) => {
      const updated = s.items.map((c) => {
        if (c.id !== msg.conversation_id) return c;
        const alreadyCounted = c.last_message?.id === msg.id;
        const shouldIncrement =
          !alreadyCounted && msg.sender_id !== currentUserId && !isOpenAndVisible;
        return {
          ...c,
          updated_at: msg.created_at,
          unread_count: isOpenAndVisible
            ? 0
            : shouldIncrement
              ? c.unread_count + 1
              : c.unread_count,
          last_message: {
            id: msg.id,
            sender_id: msg.sender_id,
            sender_name: msg.sender_name,
            type: msg.type,
            body: msg.body,
            created_at: msg.created_at,
            status:
              msg.sender_id === currentUserId
                ? msg.status === "sending"
                  ? "sent"
                  : msg.status
                : null,
          },
        };
      });
      return { items: sortByRecent(updated) };
    });
  },

  applyConversationUpdated: (data, currentUserId) =>
    set((s) => {
      const updated = s.items.map((c) => {
        if (c.id !== data.conversation_id) return c;
        return {
          ...c,
          updated_at: data.updated_at ?? c.updated_at,
          disappearing_seconds:
            "disappearing_seconds" in data
              ? data.disappearing_seconds
              : c.disappearing_seconds,
          unread_count:
            data.unread_cleared_by === currentUserId ? 0 : c.unread_count,
          last_message: data.last_message ?? c.last_message,
        };
      });
      return { items: sortByRecent(updated) };
    }),

  applyMessageStatus: (convId, messageId, status) =>
    set((s) => ({
      items: s.items.map((c) => {
        if (c.id !== convId || !c.last_message || c.last_message.id !== messageId) {
          return c;
        }
        const currRank = c.last_message.status ? STATUS_RANK[c.last_message.status] : 0;
        if (STATUS_RANK[status] <= currRank) return c;
        return {
          ...c,
          last_message: { ...c.last_message, status },
        };
      }),
    })),

  applyPresence: (userId, isOnline, lastSeenAt) =>
    set((s) => ({
      items: s.items.map((c) =>
        c.type === "direct" && c.peer_user_id === userId
          ? { ...c, is_online: isOnline, last_seen_at: lastSeenAt ?? c.last_seen_at }
          : c
      ),
    })),

  setTyping: (convId, userId, displayName, isTyping) =>
    set((s) => {
      const current = s.typingByConv[convId] ?? [];
      const others = current.filter((t) => t.userId !== userId);
      const next = isTyping
        ? [...others, { userId, displayName, expiresAt: Date.now() + 4500 }]
        : others;
      return {
        typingByConv: {
          ...s.typingByConv,
          [convId]: next,
        },
      };
    }),

  pruneExpiredTyping: () =>
    set((s) => {
      const now = Date.now();
      let changed = false;
      const nextMap: Record<number, TypingUserInfo[]> = {};
      for (const [cidStr, list] of Object.entries(s.typingByConv)) {
        const alive = list.filter((t) => t.expiresAt > now);
        if (alive.length !== list.length) changed = true;
        if (alive.length > 0) nextMap[Number(cidStr)] = alive;
      }
      return changed ? { typingByConv: nextMap } : s;
    }),

  reset: () =>
    set({
      items: [],
      selectedId: null,
      searchQuery: "",
      unreadOnly: false,
      loading: false,
      error: null,
      typingByConv: {},
      groupVersion: 0,
    }),
}));

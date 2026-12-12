"use client";

import { create } from "zustand";
import { chatApi } from "@/lib/api";
import type { ConversationItemData } from "@/types/chat";

interface ConversationsState {
  items: ConversationItemData[];
  selectedId: number | null;
  searchQuery: string;
  unreadOnly: boolean;
  loading: boolean;
  error: string | null;
  fetchConversations: () => Promise<void>;
  selectConversation: (id: number | null) => void;
  setSearchQuery: (q: string) => void;
  toggleUnreadOnly: () => void;
  reset: () => void;
}

export const useConversationsStore = create<ConversationsState>((set, get) => ({
  items: [],
  selectedId: null,
  searchQuery: "",
  unreadOnly: false,
  loading: false,
  error: null,

  fetchConversations: async () => {
    set({ loading: true, error: null });
    try {
      const items = await chatApi.getConversations();
      const currentSelected = get().selectedId;
      const stillExists =
        currentSelected !== null && items.some((c) => c.id === currentSelected);
      set({
        items,
        selectedId: stillExists ? currentSelected : null,
        loading: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load conversations";
      set({ loading: false, error: msg });
    }
  },

  selectConversation: (id: number | null) => set({ selectedId: id }),
  setSearchQuery: (q: string) => set({ searchQuery: q }),
  toggleUnreadOnly: () => set((s) => ({ unreadOnly: !s.unreadOnly })),
  reset: () =>
    set({
      items: [],
      selectedId: null,
      searchQuery: "",
      unreadOnly: false,
      loading: false,
      error: null,
    }),
}));

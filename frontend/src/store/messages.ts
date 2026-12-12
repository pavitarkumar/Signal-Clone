"use client";

import { create } from "zustand";
import { chatApi } from "@/lib/api";
import type { MessageData } from "@/types/chat";

export interface ConversationMessagesBucket {
  items: MessageData[];
  nextBefore: number | null;
  hasMore: boolean;
  loadingInitial: boolean;
  loadingMore: boolean;
  error: string | null;
}

const EMPTY_BUCKET: ConversationMessagesBucket = {
  items: [],
  nextBefore: null,
  hasMore: false,
  loadingInitial: false,
  loadingMore: false,
  error: null,
};

interface MessagesState {
  byConv: Record<number, ConversationMessagesBucket>;
  loadInitial: (convId: number, force?: boolean) => Promise<void>;
  loadOlder: (convId: number) => Promise<void>;
  reset: () => void;
}

const PAGE_LIMIT = 10;

export const useMessagesStore = create<MessagesState>((set, get) => ({
  byConv: {},

  loadInitial: async (convId: number, force = false) => {
    const existing = get().byConv[convId];
    if (!force && existing && (existing.items.length > 0 || existing.loadingInitial)) {
      return;
    }

    set((state) => ({
      byConv: {
        ...state.byConv,
        [convId]: { ...(existing ?? EMPTY_BUCKET), loadingInitial: true, error: null },
      },
    }));

    try {
      const page = await chatApi.getMessages(convId, null, PAGE_LIMIT);
      set((state) => ({
        byConv: {
          ...state.byConv,
          [convId]: {
            items: page.items,
            nextBefore: page.next_before,
            hasMore: page.has_more,
            loadingInitial: false,
            loadingMore: false,
            error: null,
          },
        },
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load messages";
      set((state) => ({
        byConv: {
          ...state.byConv,
          [convId]: {
            ...(state.byConv[convId] ?? EMPTY_BUCKET),
            loadingInitial: false,
            error: msg,
          },
        },
      }));
    }
  },

  loadOlder: async (convId: number) => {
    const bucket = get().byConv[convId];
    if (!bucket || !bucket.hasMore || bucket.loadingMore || bucket.nextBefore === null) {
      return;
    }

    set((state) => ({
      byConv: {
        ...state.byConv,
        [convId]: { ...bucket, loadingMore: true, error: null },
      },
    }));

    try {
      const page = await chatApi.getMessages(convId, bucket.nextBefore, PAGE_LIMIT);
      set((state) => {
        const current = state.byConv[convId] ?? EMPTY_BUCKET;
        const existingIds = new Set(current.items.map((m) => m.id));
        const olderUnique = page.items.filter((m) => !existingIds.has(m.id));
        return {
          byConv: {
            ...state.byConv,
            [convId]: {
              items: [...olderUnique, ...current.items],
              nextBefore: page.next_before,
              hasMore: page.has_more,
              loadingInitial: false,
              loadingMore: false,
              error: null,
            },
          },
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load older messages";
      set((state) => ({
        byConv: {
          ...state.byConv,
          [convId]: {
            ...(state.byConv[convId] ?? EMPTY_BUCKET),
            loadingMore: false,
            error: msg,
          },
        },
      }));
    }
  },

  reset: () => set({ byConv: {} }),
}));

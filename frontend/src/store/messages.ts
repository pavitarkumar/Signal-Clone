"use client";

import { create } from "zustand";
import { chatApi } from "@/lib/api";
import type { User } from "@/types/auth";
import type {
  MessageData,
  MessageStatus,
  PendingAttachmentMeta,
  ReactionSummary,
} from "@/types/chat";

export interface ConversationMessagesBucket {
  items: MessageData[];
  nextBefore: number | null;
  hasMore: boolean;
  loadingInitial: boolean;
  loadingMore: boolean;
  stale?: boolean;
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

const PAGE_LIMIT = 15;
const STATUS_RANK: Record<MessageStatus, number> = {
  sending: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `cid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function higherStatus(a: MessageStatus, b: MessageStatus): MessageStatus {
  return STATUS_RANK[a] >= STATUS_RANK[b] ? a : b;
}

function mergeMessageIntoList(items: MessageData[], incoming: MessageData): MessageData[] {
  const byClientIdx = items.findIndex((m) => m.client_id === incoming.client_id);
  const byIdIdx = items.findIndex((m) => m.id === incoming.id);
  const idx = byClientIdx !== -1 ? byClientIdx : byIdIdx;

  if (idx !== -1) {
    const prev = items[idx];
    const next = [...items];
    next[idx] = {
      ...incoming,
      status: higherStatus(prev.status, incoming.status),
      sendFailed: false,
    };
    return next;
  }

  const next = [...items, { ...incoming, sendFailed: false }];
  next.sort((a, b) => {
    if (a.id > 0 && b.id > 0) return a.id - b.id;
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
  return next;
}

interface MessagesState {
  byConv: Record<number, ConversationMessagesBucket>;
  loadInitial: (convId: number, force?: boolean) => Promise<void>;
  loadOlder: (convId: number) => Promise<void>;
  markStaleExcept: (activeConvId: number | null) => void;
  sendMessageOptimistic: (
    convId: number,
    user: User,
    body: string,
    onOptimisticCreated?: (msg: MessageData) => void,
    replyTo?: MessageData | null,
    attachment?: PendingAttachmentMeta | null
  ) => Promise<MessageData | null>;
  retrySendMessage: (convId: number, clientId: string) => Promise<MessageData | null>;
  receiveWsMessage: (msg: MessageData) => void;
  updateMessageStatus: (
    convId: number,
    messageId: number,
    status: Exclude<MessageStatus, "sending">
  ) => void;
  applyReactionUpdated: (
    convId: number,
    messageId: number,
    reactions: ReactionSummary[]
  ) => void;
  toggleReaction: (
    convId: number,
    messageId: number,
    userId: number,
    emoji: string
  ) => Promise<void>;
  pruneExpiredMessages: (convId: number) => void;
  reset: () => void;
}

export const useMessagesStore = create<MessagesState>((set, get) => ({
  byConv: {},

  loadInitial: async (convId: number, force = false) => {
    const existing = get().byConv[convId];
    if (
      !force &&
      existing &&
      !existing.stale &&
      (existing.items.length > 0 || existing.loadingInitial)
    ) {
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
      set((state) => {
        const current = state.byConv[convId] ?? EMPTY_BUCKET;
        let merged = [...current.items];
        for (const srv of page.items) {
          merged = mergeMessageIntoList(merged, srv);
        }
        const hadOlderLoaded =
          current.items.some((m) => m.id > 0) &&
          page.items.length > 0 &&
          current.items[0].id < page.items[0].id;
        return {
          byConv: {
            ...state.byConv,
            [convId]: {
              items: merged,
              nextBefore: hadOlderLoaded ? current.nextBefore : page.next_before,
              hasMore: hadOlderLoaded ? current.hasMore : page.has_more,
              loadingInitial: false,
              loadingMore: false,
              stale: false,
              error: null,
            },
          },
        };
      });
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

  sendMessageOptimistic: async (convId, user, body, onOptimisticCreated, replyTo, attachment) => {
    const clean = body.trim();
    if (!clean && !attachment) return null;

    const clientId = makeClientId();
    const optimistic: MessageData = {
      id: -Date.now() - Math.floor(Math.random() * 1000),
      conversation_id: convId,
      sender_id: user.id,
      sender_name: user.display_name || user.username || user.phone || "You",
      sender_avatar_url: user.avatar_url,
      client_id: clientId,
      type: attachment ? attachment.kind : "text",
      body: clean || null,
      reply_to_id: replyTo?.id ?? null,
      reply_to: replyTo
        ? {
            id: replyTo.id,
            sender_id: replyTo.sender_id,
            sender_name: replyTo.sender_name,
            type: replyTo.type,
            body: replyTo.body,
          }
        : null,
      created_at: new Date().toISOString(),
      expires_at: null,
      status: "sending",
      reactions: [],
      attachments: attachment
        ? [
            {
              id: -1,
              file_name: attachment.file_name,
              mime_type: attachment.mime_type,
              size: attachment.size,
              url: attachment.previewUrl ?? "",
            },
          ]
        : [],
      pendingAttachment: attachment
        ? { upload_key: attachment.upload_key, file_name: attachment.file_name }
        : null,
      sendFailed: false,
    };

    set((state) => {
      const bucket = state.byConv[convId] ?? EMPTY_BUCKET;
      return {
        byConv: {
          ...state.byConv,
          [convId]: { ...bucket, items: [...bucket.items, optimistic] },
        },
      };
    });
    onOptimisticCreated?.(optimistic);

    try {
      const saved = await chatApi.sendMessage(convId, {
        client_id: clientId,
        type: attachment ? attachment.kind : "text",
        body: clean,
        reply_to_id: replyTo?.id ?? null,
        attachment: attachment
          ? { upload_key: attachment.upload_key, file_name: attachment.file_name }
          : null,
      });
      set((state) => {
        const bucket = state.byConv[convId] ?? EMPTY_BUCKET;
        return {
          byConv: {
            ...state.byConv,
            [convId]: { ...bucket, items: mergeMessageIntoList(bucket.items, saved) },
          },
        };
      });
      return saved;
    } catch {
      set((state) => {
        const bucket = state.byConv[convId] ?? EMPTY_BUCKET;
        return {
          byConv: {
            ...state.byConv,
            [convId]: {
              ...bucket,
              items: bucket.items.map((m) =>
                m.client_id === clientId ? { ...m, sendFailed: true } : m
              ),
            },
          },
        };
      });
      return null;
    }
  },

  retrySendMessage: async (convId, clientId) => {
    const bucket = get().byConv[convId];
    const target = bucket?.items.find((m) => m.client_id === clientId);
    if (!target || (!target.body && !target.pendingAttachment)) return null;

    set((state) => {
      const curr = state.byConv[convId] ?? EMPTY_BUCKET;
      return {
        byConv: {
          ...state.byConv,
          [convId]: {
            ...curr,
            items: curr.items.map((m) =>
              m.client_id === clientId ? { ...m, sendFailed: false, status: "sending" } : m
            ),
          },
        },
      };
    });

    try {
      const saved = await chatApi.sendMessage(convId, {
        client_id: clientId,
        type: target.type,
        body: target.body ?? "",
        reply_to_id: target.reply_to_id,
        attachment: target.pendingAttachment ?? null,
      });
      set((state) => {
        const curr = state.byConv[convId] ?? EMPTY_BUCKET;
        return {
          byConv: {
            ...state.byConv,
            [convId]: { ...curr, items: mergeMessageIntoList(curr.items, saved) },
          },
        };
      });
      return saved;
    } catch {
      set((state) => {
        const curr = state.byConv[convId] ?? EMPTY_BUCKET;
        return {
          byConv: {
            ...state.byConv,
            [convId]: {
              ...curr,
              items: curr.items.map((m) =>
                m.client_id === clientId ? { ...m, sendFailed: true } : m
              ),
            },
          },
        };
      });
      return null;
    }
  },

  receiveWsMessage: (msg) => {
    set((state) => {
      const bucket = state.byConv[msg.conversation_id];
      if (!bucket) return state;
      return {
        byConv: {
          ...state.byConv,
          [msg.conversation_id]: {
            ...bucket,
            items: mergeMessageIntoList(bucket.items, msg),
          },
        },
      };
    });
  },

  updateMessageStatus: (convId, messageId, status) => {
    set((state) => {
      const bucket = state.byConv[convId];
      if (!bucket) return state;
      let changed = false;
      const nextItems = bucket.items.map((m) => {
        if (m.id !== messageId) return m;
        const nextStatus = higherStatus(m.status, status);
        if (nextStatus === m.status) return m;
        changed = true;
        return { ...m, status: nextStatus };
      });
      if (!changed) return state;
      return {
        byConv: {
          ...state.byConv,
          [convId]: { ...bucket, items: nextItems },
        },
      };
    });
  },

  applyReactionUpdated: (convId, messageId, reactions) => {
    set((state) => {
      const bucket = state.byConv[convId];
      if (!bucket) return state;
      let found = false;
      const nextItems = bucket.items.map((m) => {
        if (m.id !== messageId) return m;
        found = true;
        return { ...m, reactions };
      });
      if (!found) return state;
      return {
        byConv: {
          ...state.byConv,
          [convId]: { ...bucket, items: nextItems },
        },
      };
    });
  },

  toggleReaction: async (convId, messageId, userId, emoji) => {
    const target = get().byConv[convId]?.items.find((m) => m.id === messageId);
    const prevReactions = target?.reactions ?? [];
    const alreadyMine = prevReactions.some(
      (r) => r.emoji === emoji && r.user_ids.includes(userId)
    );

    const optimistic: ReactionSummary[] = [];
    let incremented = false;
    for (const rx of prevReactions) {
      const withoutMe = rx.user_ids.filter((id) => id !== userId);
      if (!alreadyMine && rx.emoji === emoji) {
        const nextIds = [...withoutMe, userId];
        optimistic.push({ emoji: rx.emoji, count: nextIds.length, user_ids: nextIds });
        incremented = true;
      } else if (withoutMe.length > 0) {
        optimistic.push({ emoji: rx.emoji, count: withoutMe.length, user_ids: withoutMe });
      }
    }
    if (!alreadyMine && !incremented) {
      optimistic.push({ emoji, count: 1, user_ids: [userId] });
    }
    get().applyReactionUpdated(convId, messageId, optimistic);

    try {
      const res = alreadyMine
        ? await chatApi.deleteReaction(messageId)
        : await chatApi.putReaction(messageId, emoji);
      get().applyReactionUpdated(convId, messageId, res.reactions);
    } catch (err) {
      get().applyReactionUpdated(convId, messageId, prevReactions);
      throw err;
    }
  },

  pruneExpiredMessages: (convId) =>
    set((state) => {
      const bucket = state.byConv[convId];
      if (!bucket) return state;
      const now = Date.now();
      const expiredIds = new Set<number>();
      for (const m of bucket.items) {
        if (m.expires_at && new Date(m.expires_at).getTime() <= now) {
          expiredIds.add(m.id);
        }
      }
      if (expiredIds.size === 0) return state;
      const nextItems = bucket.items
        .filter((m) => !expiredIds.has(m.id))
        .map((m) =>
          m.reply_to && expiredIds.has(m.reply_to.id) ? { ...m, reply_to: null } : m
        );
      return {
        byConv: {
          ...state.byConv,
          [convId]: { ...bucket, items: nextItems },
        },
      };
    }),

  reset: () => set({ byConv: {} }),

  markStaleExcept: (activeConvId: number | null) =>
    set((state) => {
      const next: Record<number, ConversationMessagesBucket> = {};
      for (const [key, bucket] of Object.entries(state.byConv)) {
        const cid = Number(key);
        next[cid] = cid === activeConvId ? bucket : { ...bucket, stale: true };
      }
      return { byConv: next };
    }),
}));

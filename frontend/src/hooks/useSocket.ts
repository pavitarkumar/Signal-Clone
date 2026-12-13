"use client";

import { useCallback, useEffect, useState } from "react";
import { showToast } from "@/components/ui/Toast";
import { ApiError, authApi } from "@/lib/api";
import { signalSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth";
import { useConversationsStore } from "@/store/conversations";
import { useMessagesStore } from "@/store/messages";
import { useSettingsStore } from "@/store/settings";

export function useSocket(token: string | null, userId: number | null) {
  const [socketStatus, setSocketStatus] = useState<
    "disconnected" | "connecting" | "connected"
  >(() => signalSocket.getStatus());

  const selectedId = useConversationsStore((s) => s.selectedId);
  const selectedHasMessages = useMessagesStore((s) =>
    selectedId !== null ? (s.byConv[selectedId]?.items.length ?? 0) > 0 : false
  );

  useEffect(() => {
    if (!token || !userId) {
      signalSocket.disconnect();
      return;
    }

    const unsubStatus = signalSocket.onStatusChange(setSocketStatus);

    const unsubEvents = signalSocket.subscribe((event) => {
      const convStore = useConversationsStore.getState();
      const msgStore = useMessagesStore.getState();

      if (event.type === "auth.error") {
        void (async () => {
          try {
            await authApi.getMe();
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
              signalSocket.disconnect();
              convStore.reset();
              msgStore.reset();
              showToast("Session expired or server restarted — please sign in again", "error");
              useAuthStore.getState().handleUnauthorized();
            }
          }
        })();
        return;
      }

      if (event.type === "message.new") {
        const msg = event.data;
        const isOpenAndVisible =
          convStore.selectedId === msg.conversation_id &&
          typeof document !== "undefined" &&
          document.visibilityState === "visible";

        msgStore.receiveWsMessage(msg);
        convStore.applyIncomingMessage(msg, userId, isOpenAndVisible);
        convStore.setTyping(msg.conversation_id, msg.sender_id, msg.sender_name, false);

        if (msg.sender_id !== userId) {
          signalSocket.send("message.delivered", {
            conversation_id: msg.conversation_id,
            message_ids: [msg.id],
          });
          if (isOpenAndVisible) {
            if (useSettingsStore.getState().readReceipts) {
              signalSocket.send("message.read", {
                conversation_id: msg.conversation_id,
                message_ids: [msg.id],
              });
            }
            convStore.clearUnread(msg.conversation_id);
          }
        }
        return;
      }

      if (event.type === "message.status") {
        const { conversation_id, message_id, status } = event.data;
        msgStore.updateMessageStatus(conversation_id, message_id, status);
        convStore.applyMessageStatus(conversation_id, message_id, status);
        return;
      }

      if (event.type === "typing") {
        const { conversation_id, user_id, display_name, is_typing } = event.data;
        if (user_id !== userId) {
          convStore.setTyping(conversation_id, user_id, display_name, is_typing);
        }
        return;
      }

      if (event.type === "presence") {
        const { user_id, is_online, last_seen_at } = event.data;
        convStore.applyPresence(user_id, is_online, last_seen_at);
        return;
      }

      if (event.type === "conversation.updated") {
        convStore.applyConversationUpdated(event.data, userId);
        return;
      }

      if (event.type === "group.updated") {
        const updatedConv = event.data.conversation;
        const wasActiveOpen =
          convStore.selectedId === updatedConv.id &&
          typeof document !== "undefined" &&
          document.visibilityState === "visible";
        convStore.upsertConversation(
          wasActiveOpen ? { ...updatedConv, unread_count: 0 } : updatedConv
        );
        if (!updatedConv.is_member) {
          convStore.setTyping(updatedConv.id, userId, "", false);
        }
        return;
      }

      if (event.type === "reaction.updated") {
        const { conversation_id, message_id, reactions } = event.data;
        msgStore.applyReactionUpdated(conversation_id, message_id, reactions);
      }
    });

    const unsubReconnect = signalSocket.onReconnect(() => {
      const convStore = useConversationsStore.getState();
      const msgStore = useMessagesStore.getState();
      msgStore.markStaleExcept(convStore.selectedId);
      void convStore.fetchConversations();
      if (convStore.selectedId !== null) {
        void msgStore.loadInitial(convStore.selectedId, true);
      }
    });

    const pruneTimer = window.setInterval(() => {
      const store = useConversationsStore.getState();
      if (Object.keys(store.typingByConv).length > 0) {
        store.pruneExpiredTyping();
      }
    }, 1000);

    signalSocket.connect(token);

    return () => {
      window.clearInterval(pruneTimer);
      unsubStatus();
      unsubEvents();
      unsubReconnect();
    };
  }, [token, userId]);

  const markVisibleMessagesRead = useCallback(() => {
    if (
      !token ||
      !userId ||
      selectedId === null ||
      socketStatus !== "connected" ||
      typeof document === "undefined" ||
      document.visibilityState !== "visible"
    ) {
      return;
    }
    const conv = useConversationsStore
      .getState()
      .items.find((c) => c.id === selectedId);
    if (conv && !conv.is_member) return;
    const msgs = useMessagesStore.getState().byConv[selectedId]?.items ?? [];
    const incomingIds = msgs
      .filter((m) => m.id > 0 && m.sender_id !== userId)
      .map((m) => m.id);

    if (incomingIds.length === 0) return;
    const latestIncoming = Math.max(...incomingIds);
    if (useSettingsStore.getState().readReceipts) {
      signalSocket.send("message.read", {
        conversation_id: selectedId,
        message_ids: incomingIds,
        up_to_id: latestIncoming,
      });
    }
    useConversationsStore.getState().clearUnread(selectedId);
  }, [token, userId, selectedId, socketStatus]);

  // Mark messages read ONLY when that chat is open AND the browser tab is visible
  useEffect(() => {
    if (!token || !userId || selectedId === null || socketStatus !== "connected") return;

    document.addEventListener("visibilitychange", markVisibleMessagesRead);
    window.addEventListener("focus", markVisibleMessagesRead);
    return () => {
      document.removeEventListener("visibilitychange", markVisibleMessagesRead);
      window.removeEventListener("focus", markVisibleMessagesRead);
    };
  }, [token, userId, selectedId, socketStatus, markVisibleMessagesRead]);

  useEffect(() => {
    if (selectedHasMessages) {
      markVisibleMessagesRead();
    }
  }, [selectedHasMessages, markVisibleMessagesRead]);

  return socketStatus;
}

"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { TypingIndicator } from "@/components/chat/TypingIndicator";
import { formatDateSeparator, getDateKey } from "@/lib/format";
import { useSettingsStore } from "@/store/settings";
import type { MessageData, TypingUserInfo } from "@/types/chat";

interface MessageListProps {
  conversationId: number;
  currentUserId: number;
  isGroup: boolean;
  items: MessageData[];
  typingUsers: TypingUserInfo[];
  hasMore: boolean;
  loadingInitial: boolean;
  loadingMore: boolean;
  error: string | null;
  onLoadOlder: () => void;
  onRetryLoad: () => void;
  onRetrySend: (clientId: string) => void;
  onReply?: (message: MessageData) => void;
  onToggleReaction?: (message: MessageData, emoji: string) => void;
  onPruneExpired?: () => void;
}

export function MessageList({
  conversationId,
  currentUserId,
  isGroup,
  items,
  typingUsers,
  hasMore,
  loadingInitial,
  loadingMore,
  error,
  onLoadOlder,
  onRetryLoad,
  onRetrySend,
  onReply,
  onToggleReaction,
  onPruneExpired,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastConvRef = useRef<number | null>(null);
  const initialAnchoredRef = useRef(false);
  const isNearBottomRef = useRef(true);
  const lastTailKeyRef = useRef<string | null>(null);
  const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<number | null>(null);
  const compactDensity = useSettingsStore((s) => s.compactDensity);

  useEffect(() => {
    setActiveMessageId(null);
  }, [conversationId]);

  useEffect(() => {
    if (!onPruneExpired) return;
    let soonestMs = Number.POSITIVE_INFINITY;
    const now = Date.now();
    for (const msg of items) {
      if (!msg.expires_at) continue;
      const ms = new Date(msg.expires_at).getTime() - now;
      if (ms < soonestMs) soonestMs = ms;
    }
    if (!Number.isFinite(soonestMs)) return;
    const delay = Math.max(150, Math.min(soonestMs + 100, 60000));
    const timer = window.setTimeout(() => {
      onPruneExpired();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [items, onPruneExpired]);

  function handleJumpToMessage(messageId: number) {
    const container = containerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("ring-2", "ring-accent/60", "rounded-2xl");
    window.setTimeout(() => {
      target.classList.remove("ring-2", "ring-accent/60", "rounded-2xl");
    }, 1200);
  }

  if (lastConvRef.current !== conversationId) {
    lastConvRef.current = conversationId;
    initialAnchoredRef.current = false;
    isNearBottomRef.current = true;
    lastTailKeyRef.current = null;
    prependAnchorRef.current = null;
  }

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || items.length === 0) return;

    if (prependAnchorRef.current) {
      const { scrollHeight, scrollTop } = prependAnchorRef.current;
      el.scrollTop = scrollTop + (el.scrollHeight - scrollHeight);
      prependAnchorRef.current = null;
      return;
    }

    const tailMsg = items[items.length - 1];
    const tailKey = `${tailMsg.client_id}:${tailMsg.id}`;

    if (!initialAnchoredRef.current) {
      el.scrollTop = el.scrollHeight;
      initialAnchoredRef.current = true;
      lastTailKeyRef.current = tailKey;
      return;
    }

    if (lastTailKeyRef.current !== tailKey) {
      lastTailKeyRef.current = tailKey;
      if (isNearBottomRef.current || tailMsg.sender_id === currentUserId) {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [conversationId, items, currentUserId, typingUsers.length]);

  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const onViewportResize = () => {
      const el = containerRef.current;
      if (el && isNearBottomRef.current) {
        el.scrollTop = el.scrollHeight;
      }
    };
    vv.addEventListener("resize", onViewportResize);
    return () => vv.removeEventListener("resize", onViewportResize);
  }, []);

  function triggerLoadOlder() {
    const el = containerRef.current;
    if (!el || !hasMore || loadingMore || loadingInitial) return;
    prependAnchorRef.current = {
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    };
    onLoadOlder();
  }

  function handleScroll() {
    const el = containerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 110;
    if (el.scrollTop < 72 && hasMore && !loadingMore && !loadingInitial) {
      triggerLoadOlder();
    }
  }

  if (loadingInitial && items.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center bg-bg-window">
        <Loader2 className="h-6 w-6 animate-spin text-accent" aria-label="Loading messages" />
      </div>
    );
  }

  if (error && items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 bg-bg-window px-6 text-center">
        <p className="text-sm text-red-600">{error}</p>
        <button
          type="button"
          onClick={onRetryLoad}
          className="min-h-[44px] md:min-h-0 px-3 text-xs font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded py-1"
        >
          Try again
        </button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-bg-window px-6 text-center space-y-1">
        <p className="text-sm font-medium text-text-primary">No messages here yet</p>
        <p className="text-xs text-text-secondary">
          Send a message below to start the conversation.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className={`flex-1 min-h-0 overflow-y-auto px-3 md:px-6 ${compactDensity ? "py-2.5" : "py-4"} bg-bg-window`}
    >
      {hasMore && (
        <div className="flex justify-center pb-3">
          {loadingMore ? (
            <Loader2
              className="h-4 w-4 animate-spin text-text-secondary"
              aria-label="Loading older messages"
            />
          ) : (
            <button
              type="button"
              onClick={triggerLoadOlder}
              className="min-h-[44px] md:min-h-0 px-4 md:px-3 text-xs font-medium text-accent hover:underline bg-bg-sidebar py-1 rounded-full border border-divider focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Load older messages
            </button>
          )}
        </div>
      )}

      {items.map((msg, idx) => {
        const prev = idx > 0 ? items[idx - 1] : null;
        const next = idx < items.length - 1 ? items[idx + 1] : null;

        const currDateKey = getDateKey(msg.created_at);
        const prevDateKey = prev ? getDateKey(prev.created_at) : null;
        const nextDateKey = next ? getDateKey(next.created_at) : null;

        const showDateSeparator = currDateKey !== prevDateKey;
        const isFirstInGroup =
          !prev || prev.sender_id !== msg.sender_id || currDateKey !== prevDateKey;
        const isLastInGroup =
          !next || next.sender_id !== msg.sender_id || currDateKey !== nextDateKey;

        return (
          <Fragment key={msg.client_id || msg.id}>
            {showDateSeparator && (
              <div className="flex justify-center my-3">
                <span className="rounded-full bg-bg-sidebar px-3 py-1 text-[11px] font-medium text-text-secondary">
                  {formatDateSeparator(msg.created_at)}
                </span>
              </div>
            )}

            <MessageBubble
              message={msg}
              currentUserId={currentUserId}
              isOwn={msg.sender_id === currentUserId}
              isGroup={isGroup}
              isFirstInGroup={isFirstInGroup}
              isLastInGroup={isLastInGroup}
              compact={compactDensity}
              isActionsOpen={activeMessageId === msg.id}
              onToggleActions={(id) =>
                setActiveMessageId((prevId) => (prevId === id ? null : id))
              }
              onReply={(targetMsg) => {
                setActiveMessageId(null);
                onReply?.(targetMsg);
              }}
              onToggleReaction={onToggleReaction}
              onJumpToMessage={handleJumpToMessage}
              onRetry={onRetrySend}
            />
          </Fragment>
        );
      })}

      <TypingIndicator typingUsers={typingUsers} />
    </div>
  );
}

"use client";

import { Fragment, useLayoutEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { formatDateSeparator, getDateKey } from "@/lib/format";
import type { MessageData } from "@/types/chat";

interface MessageListProps {
  conversationId: number;
  currentUserId: number;
  isGroup: boolean;
  items: MessageData[];
  hasMore: boolean;
  loadingInitial: boolean;
  loadingMore: boolean;
  error: string | null;
  onLoadOlder: () => void;
  onRetry: () => void;
}

export function MessageList({
  conversationId,
  currentUserId,
  isGroup,
  items,
  hasMore,
  loadingInitial,
  loadingMore,
  error,
  onLoadOlder,
  onRetry,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastConvRef = useRef<number | null>(null);
  const initialAnchoredRef = useRef(false);
  const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);

  if (lastConvRef.current !== conversationId) {
    lastConvRef.current = conversationId;
    initialAnchoredRef.current = false;
    prependAnchorRef.current = null;
  }

  // Keep scroll position stable when older messages prepend, and start at bottom on initial load
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || items.length === 0) return;

    if (prependAnchorRef.current) {
      const { scrollHeight, scrollTop } = prependAnchorRef.current;
      const delta = el.scrollHeight - scrollHeight;
      el.scrollTop = scrollTop + delta;
      prependAnchorRef.current = null;
      return;
    }

    if (!initialAnchoredRef.current) {
      el.scrollTop = el.scrollHeight;
      initialAnchoredRef.current = true;
    }
  }, [conversationId, items]);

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
          onClick={onRetry}
          className="text-xs font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded px-2 py-1"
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
          Messages in this conversation will appear here.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-4 md:px-6 py-4 bg-bg-window"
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
              className="text-xs font-medium text-accent hover:underline bg-bg-sidebar px-3 py-1 rounded-full border border-divider focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
          <Fragment key={msg.id}>
            {showDateSeparator && (
              <div className="flex justify-center my-3">
                <span className="rounded-full bg-bg-sidebar px-3 py-1 text-[11px] font-medium text-text-secondary">
                  {formatDateSeparator(msg.created_at)}
                </span>
              </div>
            )}

            <MessageBubble
              message={msg}
              isOwn={msg.sender_id === currentUserId}
              isGroup={isGroup}
              isFirstInGroup={isFirstInGroup}
              isLastInGroup={isLastInGroup}
            />
          </Fragment>
        );
      })}
    </div>
  );
}

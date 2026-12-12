"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { Mic, Plus, SendHorizontal, Smile, X } from "lucide-react";
import type { MessageData } from "@/types/chat";

interface ComposerProps {
  conversationId: number;
  replyTo?: MessageData | null;
  onCancelReply?: () => void;
  onSend: (body: string) => void;
  onTypingStart: () => void;
  onTypingStop: () => void;
}

export function Composer({
  conversationId,
  replyTo = null,
  onCancelReply,
  onSend,
  onTypingStart,
  onTypingStop,
}: ComposerProps) {
  const [draft, setDraft] = useState("");
  const [featureHint, setFeatureHint] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastTypingEmitRef = useRef(0);
  const stopTypingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft("");
    setFeatureHint(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    return () => {
      if (stopTypingTimerRef.current !== null) {
        window.clearTimeout(stopTypingTimerRef.current);
        stopTypingTimerRef.current = null;
      }
      onTypingStop();
    };
  }, [conversationId, onTypingStop]);

  useEffect(() => {
    if (replyTo) {
      textareaRef.current?.focus();
    }
  }, [replyTo]);

  function resizeTextarea(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }

  function scheduleTypingStop() {
    if (stopTypingTimerRef.current !== null) {
      window.clearTimeout(stopTypingTimerRef.current);
    }
    stopTypingTimerRef.current = window.setTimeout(() => {
      stopTypingTimerRef.current = null;
      onTypingStop();
    }, 2500);
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    if (featureHint) setFeatureHint(false);
    if (textareaRef.current) resizeTextarea(textareaRef.current);

    if (!value.trim()) {
      if (stopTypingTimerRef.current !== null) {
        window.clearTimeout(stopTypingTimerRef.current);
        stopTypingTimerRef.current = null;
      }
      onTypingStop();
      return;
    }

    const now = Date.now();
    if (now - lastTypingEmitRef.current > 2000) {
      lastTypingEmitRef.current = now;
      onTypingStart();
    }
    scheduleTypingStop();
  }

  function submitDraft() {
    const clean = draft.trim();
    if (!clean) return;
    if (stopTypingTimerRef.current !== null) {
      window.clearTimeout(stopTypingTimerRef.current);
      stopTypingTimerRef.current = null;
    }
    lastTypingEmitRef.current = 0;
    onTypingStop();
    onSend(clean);
    setDraft("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Escape" && replyTo && onCancelReply) {
      e.preventDefault();
      onCancelReply();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitDraft();
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitDraft();
  }

  const replyPreview = replyTo
    ? replyTo.body?.trim() ||
      (replyTo.type === "image"
        ? "Photo"
        : replyTo.type === "file"
          ? "Attachment"
          : "Message")
    : "";

  return (
    <div className="border-t border-divider bg-bg-window px-2.5 md:px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:py-2.5 shrink-0">
      {replyTo && (
        <div className="flex items-center justify-between gap-2 mb-2 rounded-xl bg-bg-sidebar border border-divider/70 border-l-4 border-l-accent px-3 py-1.5">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-accent truncate">
              Replying to {replyTo.sender_name}
            </p>
            <p className="text-xs text-text-secondary truncate">{replyPreview}</p>
          </div>
          {onCancelReply && (
            <button
              type="button"
              onClick={onCancelReply}
              aria-label="Cancel reply"
              title="Cancel reply"
              className="h-[44px] w-[44px] md:h-7 md:w-7 rounded-full inline-flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {featureHint && (
        <p className="text-[11px] text-text-secondary mb-1.5 px-2">
          Attachments and emoji picker are planned in Phase 7.
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex items-end gap-1.5 md:gap-2">
        <button
          type="button"
          aria-label="Attach file"
          title="Attachments (Phase 7)"
          onClick={() => setFeatureHint(true)}
          className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
        >
          <Plus className="h-5 w-5" />
        </button>

        <div className="flex-1 flex items-center md:items-end min-w-0 rounded-[22px] bg-bg-input px-3 md:px-3.5 py-1.5 md:py-2 border border-transparent focus-within:border-accent/40 focus-within:bg-bg-window transition-colors">
          <button
            type="button"
            aria-label="Insert emoji"
            title="Emoji"
            onClick={() => setFeatureHint(true)}
            className="h-[44px] w-[44px] -my-2 -ml-1.5 mr-1 md:h-auto md:w-auto md:my-0 md:ml-0 md:mr-2 md:mb-0.5 flex items-center justify-center text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-full shrink-0"
          >
            <Smile className="h-5 w-5" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Signal message"
            aria-label="Message input"
            className="flex-1 min-w-0 resize-none bg-transparent text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary focus:outline-none max-h-28 leading-[22px] md:leading-5 py-1 md:py-0"
          />
        </div>

        {draft.trim() ? (
          <button
            type="submit"
            aria-label="Send message"
            title="Send message"
            className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full bg-accent text-white flex items-center justify-center hover:bg-[var(--color-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
          >
            <SendHorizontal className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Voice message"
            title="Voice message"
            onClick={() => setFeatureHint(true)}
            className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
          >
            <Mic className="h-5 w-5" />
          </button>
        )}
      </form>
    </div>
  );
}

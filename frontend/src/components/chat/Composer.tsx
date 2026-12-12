"use client";

import { ChangeEvent, FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { FileText, Loader2, Plus, SendHorizontal, Smile, X } from "lucide-react";
import { authApi } from "@/lib/api";
import { COMPOSER_EMOJIS } from "@/lib/emojis";
import type { MessageData, PendingAttachmentMeta } from "@/types/chat";

const IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const DOC_EXT_RE = /\.(pdf|txt|csv|json|zip|docx|xlsx)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif)$/i;
const MAX_IMG_BYTES = 5 * 1024 * 1024;
const MAX_DOC_BYTES = 10 * 1024 * 1024;

interface ComposerProps {
  conversationId: number;
  replyTo?: MessageData | null;
  onCancelReply?: () => void;
  onSend: (body: string, attachment?: PendingAttachmentMeta | null) => void;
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
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [stagedFile, setStagedFile] = useState<{ file: File; previewUrl?: string } | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const emojiContainerRef = useRef<HTMLDivElement | null>(null);
  const lastTypingEmitRef = useRef(0);
  const stopTypingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft("");
    setEmojiOpen(false);
    setAttachError(null);
    setStagedFile((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    if (!el) {
      handleDraftChange(`${draft}${emoji}`);
      setEmojiOpen(false);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const nextValue = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    handleDraftChange(nextValue);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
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
    function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    if (!el) {
      handleDraftChange(`${draft}${emoji}`);
      setEmojiOpen(false);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const nextValue = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    handleDraftChange(nextValue);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  }

  return () => {
      if (stagedFile?.previewUrl) URL.revokeObjectURL(stagedFile.previewUrl);
    };
  }, [stagedFile]);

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

  useEffect(() => {
    if (!emojiOpen) return;
    function onDocClick(e: MouseEvent) {
      if (emojiContainerRef.current && !emojiContainerRef.current.contains(e.target as Node)) {
        setEmojiOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [emojiOpen]);

  function handleDraftChange(value: string) {
    setDraft(value);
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

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setAttachError(null);

    const isImg = IMAGE_MIME_TYPES.has(picked.type) || IMAGE_EXT_RE.test(picked.name);
    const isDoc =
      !isImg &&
      (DOC_EXT_RE.test(picked.name) ||
        [
          "application/pdf",
          "text/plain",
          "text/csv",
          "application/json",
          "application/zip",
          "application/x-zip-compressed",
        ].includes(picked.type));

    if (!isImg && !isDoc) {
      setAttachError("Only images (JPG/PNG/WebP/GIF) or PDF/TXT/CSV/JSON/ZIP/DOCX/XLSX are allowed.");
      return;
    }
    if (picked.size === 0) {
      setAttachError("Cannot send an empty file.");
      return;
    }
    if (isImg && picked.size > MAX_IMG_BYTES) {
      setAttachError("Images must be 5 MB or smaller.");
      return;
    }
    if (!isImg && picked.size > MAX_DOC_BYTES) {
      setAttachError("Files must be 10 MB or smaller.");
      return;
    }

    const previewUrl = isImg ? URL.createObjectURL(picked) : undefined;
    setStagedFile({ file: picked, previewUrl });
  }

  function clearStagedFile() {
    setStagedFile((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setAttachError(null);
  }

  async function submitDraft() {
    if (uploading) return;
    const clean = draft.trim();
    if (!clean && !stagedFile) return;

    let uploadedMeta: PendingAttachmentMeta | null = null;
    if (stagedFile) {
      setUploading(true);
      setAttachError(null);
      try {
        const res = await authApi.uploadAttachment(stagedFile.file);
        uploadedMeta = {
          upload_key: res.upload_key,
          file_name: res.file_name,
          mime_type: res.mime_type,
          size: res.size,
          kind: res.kind,
        };
      } catch (err) {
        setAttachError(err instanceof Error ? err.message : "Failed to upload attachment");
        setUploading(false);
        return;
      }
      setUploading(false);
    }

    if (stopTypingTimerRef.current !== null) {
      window.clearTimeout(stopTypingTimerRef.current);
      stopTypingTimerRef.current = null;
    }
    lastTypingEmitRef.current = 0;
    onTypingStop();
    onSend(clean, uploadedMeta);
    setDraft("");
    setStagedFile(null);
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
      void submitDraft();
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitDraft();
  }

  const replyPreview = replyTo
    ? replyTo.body?.trim() ||
      (replyTo.type === "image"
        ? "Photo"
        : replyTo.type === "file"
          ? "Attachment"
          : "Message")
    : "";

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    if (!el) {
      handleDraftChange(`${draft}${emoji}`);
      setEmojiOpen(false);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const nextValue = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    handleDraftChange(nextValue);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  }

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

      {stagedFile && (
        <div className="flex items-center justify-between gap-2 mb-2 rounded-xl bg-bg-sidebar border border-divider/70 px-3 py-1.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {stagedFile.previewUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={stagedFile.previewUrl}
                alt={stagedFile.file.name}
                className="h-10 w-10 rounded-lg object-cover shrink-0 border border-divider/60"
              />
            ) : (
              <div className="h-9 w-9 rounded-lg bg-accent/15 text-accent flex items-center justify-center shrink-0">
                <FileText className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-text-primary truncate">
                {stagedFile.file.name}
              </p>
              <p className="text-[11px] text-text-secondary">
                {(stagedFile.file.size / 1024).toFixed(1)} KB
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearStagedFile}
            disabled={uploading}
            aria-label="Remove attachment"
            title="Remove attachment"
            className="h-[44px] w-[44px] md:h-7 md:w-7 rounded-full inline-flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {attachError && (
        <p role="alert" className="text-xs text-red-500 mb-1.5 px-2">
          {attachError}
        </p>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,.pdf,.txt,.csv,.json,.zip,.docx,.xlsx"
        onChange={handleFileSelected}
        className="hidden"
        aria-hidden="true"
      />

      <form onSubmit={handleSubmit} className="flex items-end gap-1.5 md:gap-2 relative">
        <button
          type="button"
          aria-label="Attach file"
          title="Attach image (5 MB) or file (10 MB)"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0 disabled:opacity-50"
        >
          <Plus className="h-5 w-5" />
        </button>

        <div
          ref={emojiContainerRef}
          className="relative flex-1 flex items-center md:items-end min-w-0 rounded-[22px] bg-bg-input px-3 md:px-3.5 py-1.5 md:py-2 border border-transparent focus-within:border-accent/40 focus-within:bg-bg-window transition-colors"
        >
          <button
            type="button"
            aria-label="Insert emoji"
            aria-expanded={emojiOpen}
            title="Insert emoji"
            onClick={() => setEmojiOpen((v) => !v)}
            className="h-[44px] w-[44px] -my-2 -ml-1.5 mr-1 md:h-auto md:w-auto md:my-0 md:ml-0 md:mr-2 md:mb-0.5 flex items-center justify-center text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-full shrink-0"
          >
            <Smile className="h-5 w-5" />
          </button>

          {emojiOpen && (
            <div
              role="dialog"
              aria-label="Emoji picker"
              className="absolute left-0 bottom-full mb-2 z-40 grid grid-cols-6 gap-1 rounded-2xl border border-divider bg-bg-window p-2 shadow-xl"
            >
              {COMPOSER_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => insertEmoji(emoji)}
                  aria-label={`Insert ${emoji}`}
                  className="min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] rounded-xl flex items-center justify-center text-lg hover:bg-bg-hover active:scale-95 transition-transform"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Relay message"
            aria-label="Message input"
            className="flex-1 min-w-0 resize-none bg-transparent text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary focus:outline-none max-h-28 leading-[22px] md:leading-5 py-1 md:py-0"
          />
        </div>

        <button
          type="submit"
          disabled={uploading || (!draft.trim() && !stagedFile)}
          aria-label="Send message"
          title="Send message"
          className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full bg-accent text-white flex items-center justify-center hover:bg-[var(--color-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <SendHorizontal className="h-4 w-4" />
          )}
        </button>
      </form>
    </div>
  );
}

"use client";

import { FormEvent, useState } from "react";
import { Mic, Plus, SendHorizontal, Smile } from "lucide-react";

export function Composer() {
  const [draft, setDraft] = useState("");
  const [phaseHint, setPhaseHint] = useState(false);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setPhaseHint(true);
  }

  return (
    <div className="border-t border-divider bg-bg-window px-3 md:px-4 py-2.5 shrink-0">
      {phaseHint && (
        <p className="text-[11px] text-text-secondary mb-1.5 px-2">
          Composer layout preview — real-time sending will be enabled in Phase 4.
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Attach file"
          title="Attachments (Phase 7)"
          onClick={() => setPhaseHint(true)}
          className="h-9 w-9 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
        >
          <Plus className="h-5 w-5" />
        </button>

        <div className="flex-1 flex items-center rounded-full bg-bg-input px-3.5 py-1.5 border border-transparent focus-within:border-accent/40 focus-within:bg-bg-window transition-colors">
          <button
            type="button"
            aria-label="Insert emoji"
            title="Emoji"
            onClick={() => setPhaseHint(true)}
            className="text-text-secondary hover:text-text-primary mr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-full"
          >
            <Smile className="h-5 w-5" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (phaseHint) setPhaseHint(false);
            }}
            placeholder="Signal message"
            aria-label="Message input"
            className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-secondary focus:outline-none"
          />
        </div>

        {draft.trim() ? (
          <button
            type="submit"
            aria-label="Send message"
            title="Send message (Phase 4)"
            className="h-9 w-9 rounded-full bg-accent text-white flex items-center justify-center hover:bg-[var(--color-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
          >
            <SendHorizontal className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Voice message"
            title="Voice message"
            onClick={() => setPhaseHint(true)}
            className="h-9 w-9 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
          >
            <Mic className="h-5 w-5" />
          </button>
        )}
      </form>
    </div>
  );
}

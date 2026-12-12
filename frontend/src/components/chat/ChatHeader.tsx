"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  MoreHorizontal,
  Phone,
  Search,
  Timer,
  Users,
  Video,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { formatLastSeen } from "@/lib/format";
import type { ConversationItemData, GroupCallStateData, TypingUserInfo } from "@/types/chat";

const TIMER_PRESETS: Array<{ seconds: number | null; label: string; shortLabel: string }> = [
  { seconds: null, label: "Off", shortLabel: "Off" },
  { seconds: 30, label: "30 seconds", shortLabel: "30s" },
  { seconds: 300, label: "5 minutes", shortLabel: "5m" },
  { seconds: 3600, label: "1 hour", shortLabel: "1h" },
  { seconds: 86400, label: "24 hours", shortLabel: "24h" },
  { seconds: 604800, label: "7 days", shortLabel: "7d" },
];

function formatTimerShort(seconds: number | null | undefined): string | null {
  if (!seconds) return null;
  return TIMER_PRESETS.find((t) => t.seconds === seconds)?.shortLabel ?? `${seconds}s`;
}

interface ChatHeaderProps {
  conversation: ConversationItemData;
  typingUsers: TypingUserInfo[];
  groupCallState?: GroupCallStateData | null;
  onBack: () => void;
  onToggleGroupInfo?: () => void;
  onUpdateDisappearing?: (seconds: number | null) => void;
  onStartVoiceCall?: () => void;
  onStartVideoCall?: () => void;
  callDisabled?: boolean;
}

export function ChatHeader({
  conversation,
  typingUsers,
  groupCallState = null,
  onBack,
  onToggleGroupInfo,
  onUpdateDisappearing,
  onStartVoiceCall,
  onStartVideoCall,
  callDisabled = false,
}: ChatHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [conversation.id]);

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  const canChangeTimer =
    Boolean(onUpdateDisappearing) &&
    conversation.is_member &&
    (conversation.type === "direct" || conversation.my_role === "admin");
  const shortTimer = formatTimerShort(conversation.disappearing_seconds);
  let subtitle =
    conversation.type === "direct"
      ? formatLastSeen(conversation.last_seen_at, conversation.is_online)
      : conversation.is_member
        ? `${conversation.member_count} members`
        : "No longer a member";
  let subtitleClass =
    conversation.type === "direct" && conversation.is_online
      ? "text-[var(--color-online)] font-medium"
      : "text-text-secondary";

  if (typingUsers.length > 0) {
    subtitle =
      typingUsers.length === 1
        ? `${typingUsers[0].displayName.split(" ")[0]} is typing...`
        : `${typingUsers.length} people are typing...`;
    subtitleClass = "text-accent font-medium";
  }

  return (
    <header className="min-h-[60px] pt-[env(safe-area-inset-top)] md:pt-0 px-1.5 md:px-4 border-b border-divider bg-bg-window flex items-center justify-between gap-1.5 md:gap-3 shrink-0">
      <div className="flex items-center gap-1.5 md:gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chats"
          className="md:hidden h-[44px] w-[44px] rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={conversation.type === "group" ? onToggleGroupInfo : undefined}
          disabled={conversation.type !== "group"}
          className={`flex items-center gap-2.5 min-w-0 min-h-[44px] md:min-h-0 text-left ${
            conversation.type === "group" ? "hover:opacity-85 cursor-pointer" : "cursor-default"
          }`}
        >
          <Avatar name={conversation.title} src={conversation.avatar_url} size="md" />

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-[15px] font-semibold text-text-primary truncate leading-tight">
                {conversation.title}
              </h2>
              {shortTimer && (
                <span
                  title={`Disappearing messages: ${shortTimer}`}
                  className="inline-flex items-center gap-0.5 rounded-full bg-accent/12 text-accent px-1.5 py-0.5 text-[10px] font-semibold shrink-0"
                >
                  <Timer className="h-3 w-3" />
                  <span>{shortTimer}</span>
                </span>
              )}
            </div>
            <p className={`text-xs truncate leading-tight mt-0.5 ${subtitleClass}`}>{subtitle}</p>
          </div>
        </button>
      </div>

      <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
        {conversation.type === "group" && onToggleGroupInfo && (
          <button
            type="button"
            aria-label="Group info"
            title="Group info"
            onClick={onToggleGroupInfo}
            className="hidden sm:flex h-[44px] w-[44px] md:h-9 md:w-9 rounded-full items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Users className="h-5 w-5" />
          </button>
        )}
        {(conversation.type === "direct" ||
          (conversation.type === "group" && conversation.is_member)) && (
          <>
            <button
              type="button"
              aria-label="Voice call"
              title={
                conversation.type === "group" && groupCallState?.is_full
                  ? "Call is full"
                  : conversation.type === "group" && groupCallState?.active
                    ? "Join group voice call"
                    : "Voice call"
              }
              disabled={callDisabled || Boolean(groupCallState?.active && groupCallState.is_full)}
              onClick={onStartVoiceCall}
              className="h-[44px] w-[44px] md:h-9 md:w-auto md:px-3 md:py-1 rounded-full md:bg-bg-input flex items-center justify-center md:gap-1.5 text-text-primary hover:bg-bg-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Phone className="h-5 w-5 md:h-4 md:w-4 shrink-0" />
              <span className="hidden md:inline text-xs font-medium leading-none">Voice</span>
            </button>
            <button
              type="button"
              aria-label="Video call"
              title={
                conversation.type === "group" && groupCallState?.is_full
                  ? "Call is full"
                  : conversation.type === "group" && groupCallState?.active
                    ? "Join group video call"
                    : "Video call"
              }
              disabled={callDisabled || Boolean(groupCallState?.active && groupCallState.is_full)}
              onClick={onStartVideoCall}
              className="h-[44px] w-[44px] md:h-9 md:w-auto md:px-3 md:py-1 rounded-full md:bg-bg-input flex items-center justify-center md:gap-1.5 text-text-primary hover:bg-bg-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Video className="h-5 w-5 md:h-4 md:w-4 shrink-0" />
              <span className="hidden md:inline text-xs font-medium leading-none">Video</span>
            </button>
          </>
        )}
        <button
          type="button"
          aria-label="Search in conversation"
          title="Search in conversation"
          onClick={() => document.getElementById("sidebar-search-input")?.focus()}
          className="hidden md:flex h-9 w-9 rounded-full items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Search className="h-5 w-5" />
        </button>
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            aria-label="Conversation options"
            aria-expanded={menuOpen}
            title="Conversation options"
            onClick={() => setMenuOpen((v) => !v)}
            className="h-[44px] w-[44px] md:h-9 md:w-9 rounded-full flex items-center justify-center text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Conversation options menu"
              className="absolute right-0 top-full mt-1.5 w-60 rounded-2xl border border-divider bg-bg-window shadow-xl py-2 z-50"
            >
              {conversation.type === "group" && onToggleGroupInfo && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleGroupInfo();
                  }}
                  className="w-full min-h-[44px] md:min-h-[36px] px-3.5 text-left text-xs font-medium text-text-primary hover:bg-bg-hover flex items-center gap-2"
                >
                  <Users className="h-4 w-4 text-text-secondary" />
                  <span>Group members &amp; info</span>
                </button>
              )}

              <div className="px-3.5 pt-1.5 pb-1 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  <Timer className="h-3.5 w-3.5 text-accent" />
                  Disappearing messages
                </span>
              </div>

              {!canChangeTimer && (
                <p className="px-3.5 pb-1.5 text-[11px] text-text-secondary">
                  {conversation.is_member
                    ? "Only group admins can change timer."
                    : "You are no longer a member."}
                </p>
              )}

              {TIMER_PRESETS.map((preset) => {
                const active = (conversation.disappearing_seconds ?? null) === preset.seconds;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    disabled={!canChangeTimer}
                    onClick={() => {
                      setMenuOpen(false);
                      onUpdateDisappearing?.(preset.seconds);
                    }}
                    className={`w-full min-h-[44px] md:min-h-[34px] px-3.5 text-left text-xs flex items-center justify-between transition-colors ${
                      canChangeTimer
                        ? "hover:bg-bg-hover text-text-primary"
                        : "opacity-55 cursor-not-allowed text-text-secondary"
                    }`}
                  >
                    <span>{preset.label}</span>
                    {active && <Check className="h-3.5 w-3.5 text-accent" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

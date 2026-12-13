"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Clock,
  Copy,
  Link2,
  Loader2,
  Phone,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  UserMinus,
  Users,
  Video,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { showToast } from "@/components/ui/Toast";
import { callLinksApi } from "@/lib/api";
import {
  forgetCreatedCallLink,
  getRememberedSharePath,
  rememberCreatedCallLink,
} from "@/lib/callLinksStorage";
import type { CallLinkCallType, CallLinkCreated, CallLinkItem } from "@/types/callLink";

interface CallsTabViewProps {
  currentUserId: number;
  onBackToChats: () => void;
}

function formatExpiryRemaining(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "Expired";
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `Expires in ${mins}m`;
  const hours = Math.round(mins / 60);
  return `Expires in ${hours}h`;
}

function buildFullUrl(sharePath: string): string {
  if (typeof window === "undefined") return sharePath;
  return `${window.location.origin}${sharePath}`;
}

export function CallsTabView({ currentUserId, onBackToChats }: CallsTabViewProps) {
  const router = useRouter();
  const [links, setLinks] = useState<CallLinkItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [linkName, setLinkName] = useState("");
  const [callType, setCallType] = useState<CallLinkCallType>("video");
  const [creating, setCreating] = useState(false);
  const [latestCreated, setLatestCreated] = useState<CallLinkCreated | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLinks = useCallback(async (quiet = false) => {
    if (quiet) {
      setRefreshing(true);
    } else {
      setLoadingList(true);
    }
    try {
      const items = await callLinksApi.listMine();
      setLinks(items);
      setErrorMsg(null);
    } catch (err) {
      if (!quiet) {
        setErrorMsg(err instanceof Error ? err.message : "Could not load call links");
      }
    } finally {
      setLoadingList(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadLinks(false);
    const timer = window.setInterval(() => {
      void loadLinks(true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [loadLinks]);

  async function handleCreateLink() {
    setCreating(true);
    setErrorMsg(null);
    try {
      const created = await callLinksApi.create({
        name: linkName.trim() || null,
        call_type: callType,
      });
      rememberCreatedCallLink(created.id, created.share_path);
      setLatestCreated(created);
      setLinkName("");
      showToast("Call link created", "success");
      await loadLinks(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not create call link";
      setErrorMsg(msg);
      showToast(msg, "error");
    } finally {
      setCreating(false);
    }
  }

  async function copySharePath(linkId: number, sharePath: string) {
    const url = buildFullUrl(sharePath);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(linkId);
      showToast("Call link copied", "success");
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === linkId ? null : prev));
      }, 2000);
    } catch {
      showToast("Could not copy link automatically", "error");
    }
  }

  async function shareLink(linkId: number, title: string | null, sharePath: string) {
    const url = buildFullUrl(sharePath);
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: title || "Relay Call Link",
          text: "Join my Relay call",
          url,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
      }
    }
    await copySharePath(linkId, sharePath);
  }

  async function handleDeleteLink(linkId: number) {
    setDeletingId(linkId);
    try {
      await callLinksApi.remove(linkId);
      forgetCreatedCallLink(linkId);
      setLinks((prev) => prev.filter((item) => item.id !== linkId));
      setLatestCreated((prev) => (prev?.id === linkId ? null : prev));
      setConfirmDeleteId(null);
      showToast("Call link deleted and ended", "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete call link", "error");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleRemoveParticipant(linkId: number, userId: number, displayName: string) {
    const key = `${linkId}:${userId}`;
    setRemovingKey(key);
    try {
      await callLinksApi.removeParticipant(linkId, userId);
      showToast(`Removed ${displayName} from call`, "info");
      await loadLinks(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not remove participant", "error");
    } finally {
      setRemovingKey(null);
    }
  }

  return (
    <section className="md:col-span-2 flex flex-col h-full min-h-0 w-full overflow-x-hidden bg-bg-window">
      {/* Header */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 pt-[calc(0.875rem+env(safe-area-inset-top))] pb-3.5 sm:px-6 sm:pt-3.5 border-b border-divider bg-bg-window">
        <div>
          <h1 className="text-lg font-semibold text-text-primary">Calls</h1>
          <p className="text-xs text-text-secondary">
            Share a temporary link to start a 1-to-5 voice or video call
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLinks(true)}
            aria-label="Refresh call links"
            className="h-11 w-11 md:h-9 md:w-9 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <Button variant="secondary" onClick={onBackToChats} className="hidden md:inline-flex">
            Back to chats
          </Button>
        </div>
      </header>

      {/* Scrollable content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6 space-y-5 max-w-3xl w-full mx-auto">
        {/* Top CTA row: Create a Call Link */}
        <div className="rounded-2xl border border-divider bg-bg-sidebar p-3.5 sm:p-4 space-y-3 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 rounded-full bg-[var(--color-accent-soft)] text-accent flex items-center justify-center shrink-0">
              <Link2 className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-text-primary">Create a Call Link</h2>
              <p className="text-xs text-text-secondary">
                Anyone with a Relay account and this link can join (max 5). Link expires in 24 hours.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={linkName}
              maxLength={80}
              onChange={(e) => setLinkName(e.target.value)}
              placeholder="Optional call name (e.g. Weekend catchup)"
              aria-label="Call link name (optional)"
              className="flex-1 min-h-[44px] rounded-xl border border-divider bg-bg-input px-3.5 text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary/65 focus:border-accent focus:bg-bg-window focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
              <div
                role="group"
                aria-label="Call type"
                className="inline-flex rounded-xl border border-divider bg-bg-input p-1"
              >
                <button
                  type="button"
                  onClick={() => setCallType("video")}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-medium transition ${
                    callType === "video"
                      ? "bg-accent text-white shadow-sm"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <Video className="h-3.5 w-3.5" />
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCallType("audio")}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-medium transition ${
                    callType === "audio"
                      ? "bg-accent text-white shadow-sm"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>Voice</span>
                </button>
              </div>

              <Button
                type="button"
                pill
                loading={creating}
                onClick={() => void handleCreateLink()}
                className="min-h-[44px] px-4 shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Create link</span>
              </Button>
            </div>
          </div>

          {latestCreated && (
            <div className="rounded-xl border border-accent/25 bg-bg-window p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-text-primary truncate">
                  {latestCreated.name || "Relay Call Link"}
                </p>
                <p className="text-xs text-accent truncate font-mono">
                  {buildFullUrl(latestCreated.share_path)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => void copySharePath(latestCreated.id, latestCreated.share_path)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 rounded-full border border-divider bg-bg-sidebar hover:bg-bg-hover text-xs font-medium text-text-primary"
                >
                  {copiedId === latestCreated.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === latestCreated.id ? "Copied" : "Copy"}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void shareLink(latestCreated.id, latestCreated.name, latestCreated.share_path)
                  }
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 rounded-full border border-divider bg-bg-sidebar hover:bg-bg-hover text-xs font-medium text-text-primary"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share</span>
                </button>
                <Button
                  type="button"
                  pill
                  onClick={() => router.push(latestCreated.share_path)}
                  className="min-h-[44px] md:min-h-[36px] px-4"
                >
                  Join
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* My Links */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-text-primary">
              My Links ({links.length})
            </h2>
            {errorMsg && <span className="text-xs text-red-500">{errorMsg}</span>}
          </div>

          {loadingList ? (
            <div className="py-10 flex items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-accent" />
            </div>
          ) : links.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-divider px-6 py-10 text-center space-y-1.5">
              <p className="text-sm font-medium text-text-primary">No active call links</p>
              <p className="text-xs text-text-secondary">
                Create a link above to copy, share, and invite up to 5 participants.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {links.map((item) => {
                const sharePath = getRememberedSharePath(item.id);
                const isConfirmingDelete = confirmDeleteId === item.id;
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-divider bg-bg-sidebar p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent-soft)] text-accent px-2 py-0.5 text-[11px] font-medium">
                            {item.call_type === "audio" ? (
                              <Phone className="h-3 w-3" />
                            ) : (
                              <Video className="h-3 w-3" />
                            )}
                            <span>{item.call_type === "audio" ? "Voice" : "Video"}</span>
                          </span>
                          <h3 className="text-sm font-semibold text-text-primary truncate">
                            {item.name || "Relay Call Link"}
                          </h3>
                        </div>

                        <div className="flex items-center gap-3 text-xs text-text-secondary flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />
                            {formatExpiryRemaining(item.expires_at)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3.5 w-3.5" />
                            {item.participant_count}/{item.max_participants} in call
                          </span>
                        </div>
                        {!sharePath && (
                          <p className="text-[11px] text-text-secondary/80">
                            Token is hashed on the server — Copy/Join are shown only in the session that created the link.
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap shrink-0">
                        {sharePath && (
                          <>
                            <button
                              type="button"
                              onClick={() => void copySharePath(item.id, sharePath)}
                              aria-label={`Copy ${item.name || "call link"}`}
                              className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 rounded-full border border-divider bg-bg-window hover:bg-bg-hover text-xs font-medium text-text-primary"
                            >
                              {copiedId === item.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === item.id ? "Copied" : "Copy"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void shareLink(item.id, item.name, sharePath)}
                              aria-label={`Share ${item.name || "call link"}`}
                              className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 rounded-full border border-divider bg-bg-window hover:bg-bg-hover text-xs font-medium text-text-primary"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                              <span>Share</span>
                            </button>
                            <Button
                              type="button"
                              pill
                              onClick={() => router.push(sharePath)}
                              className="min-h-[44px] md:min-h-[34px] px-3.5"
                            >
                              Join
                            </Button>
                          </>
                        )}

                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => void handleDeleteLink(item.id)}
                              className="min-h-[44px] md:min-h-[34px] px-3 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-semibold disabled:opacity-60"
                            >
                              {deletingId === item.id ? "Deleting..." : "Confirm delete"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[44px] md:min-h-[34px] px-2.5 rounded-full border border-divider text-xs text-text-secondary hover:text-text-primary"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            aria-label={`Delete ${item.name || "call link"}`}
                            className="inline-flex items-center justify-center h-[44px] w-[44px] md:h-[34px] md:w-[34px] rounded-full border border-divider text-red-500 hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Active participants list with creator Remove control */}
                    {item.participants.length > 0 && (
                      <div className="pt-2 border-t border-divider space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                          Active participants
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {item.participants.map((p) => {
                            const key = `${item.id}:${p.user_id}`;
                            const isSelf = p.user_id === currentUserId;
                            return (
                              <div
                                key={p.user_id}
                                className="inline-flex items-center gap-2 rounded-full border border-divider bg-bg-window pl-1.5 pr-2.5 py-1"
                              >
                                <Avatar
                                  name={p.display_name}
                                  src={p.avatar_url}
                                  size="sm"
                                  className="!h-6 !w-6 !text-[10px]"
                                />
                                <span className="text-xs font-medium text-text-primary">
                                  {isSelf ? `${p.display_name} (You)` : p.display_name}
                                </span>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    disabled={removingKey === key}
                                    onClick={() =>
                                      void handleRemoveParticipant(item.id, p.user_id, p.display_name)
                                    }
                                    aria-label={`Remove ${p.display_name}`}
                                    title={`Remove ${p.display_name}`}
                                    className="inline-flex items-center gap-1 rounded-full bg-red-500/10 hover:bg-red-500/20 text-red-600 px-2 py-0.5 text-[11px] font-medium disabled:opacity-50"
                                  >
                                    <UserMinus className="h-3 w-3" />
                                    <span>{removingKey === key ? "..." : "Remove"}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

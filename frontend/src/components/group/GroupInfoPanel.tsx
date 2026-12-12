"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, LogOut, Shield, UserPlus, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { ConfirmModal, Modal } from "@/components/ui/Modal";
import { chatApi, usersApi } from "@/lib/api";
import type { User } from "@/types/auth";
import type { ConversationItemData, GroupMemberData } from "@/types/chat";

interface GroupInfoPanelProps {
  conversation: ConversationItemData;
  currentUserId: number;
  groupVersion: number;
  onClose: () => void;
  onConversationUpdated: (conv: ConversationItemData) => void;
}

export function GroupInfoPanel({
  conversation,
  currentUserId,
  groupVersion,
  onClose,
  onConversationUpdated,
}: GroupInfoPanelProps) {
  const [members, setMembers] = useState<GroupMemberData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [candidates, setCandidates] = useState<User[]>([]);
  const [addSearch, setAddSearch] = useState("");
  const [pickedIds, setPickedIds] = useState<number[]>([]);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<GroupMemberData | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const isAdmin = conversation.is_member && conversation.my_role === "admin";

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await chatApi.getGroupMembers(conversation.id);
      setMembers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load members");
    } finally {
      setLoading(false);
    }
  }, [conversation.id]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers, groupVersion, conversation.member_count, conversation.is_member]);

  useEffect(() => {
    if (!addOpen) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const users = await usersApi.search(addSearch);
        const existingIds = new Set(members.map((m) => m.user_id));
        if (active) {
          setCandidates(users.filter((u) => !existingIds.has(u.id)));
        }
      } catch {
        // handled silently in picker
      }
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [addOpen, addSearch, members]);

  async function handleConfirmAdd() {
    if (pickedIds.length === 0) return;
    setSubmittingAdd(true);
    setError(null);
    try {
      const updated = await chatApi.addGroupMembers(conversation.id, pickedIds);
      setMembers(updated);
      setAddOpen(false);
      setPickedIds([]);
      setAddSearch("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add members");
    } finally {
      setSubmittingAdd(false);
    }
  }

  async function handleConfirmRemove() {
    if (!removeTarget) return;
    setActionLoading(true);
    setError(null);
    try {
      const updatedConv = await chatApi.removeOrLeaveMember(
        conversation.id,
        removeTarget.user_id
      );
      onConversationUpdated(updatedConv);
      setMembers((prev) => prev.filter((m) => m.user_id !== removeTarget.user_id));
      setRemoveTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleConfirmLeave() {
    setActionLoading(true);
    setError(null);
    try {
      const updatedConv = await chatApi.removeOrLeaveMember(conversation.id, currentUserId);
      onConversationUpdated(updatedConv);
      setLeaveConfirmOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not leave group");
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <aside
      aria-label="Group info"
      className="fixed inset-0 z-30 md:static md:inset-auto md:z-auto w-full md:w-[320px] h-[100dvh] md:h-full border-l border-divider bg-bg-window flex flex-col shrink-0"
    >
      <header className="min-h-[60px] pt-[env(safe-area-inset-top)] md:pt-0 px-3 md:px-4 border-b border-divider flex items-center justify-between shrink-0">
        <h3 className="text-[15px] font-semibold text-text-primary">Group info</h3>
        <button
          type="button"
          aria-label="Close group info"
          onClick={onClose}
          className="h-[44px] w-[44px] md:h-8 md:w-8 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        <div className="flex flex-col items-center text-center gap-2 pt-2">
          <Avatar name={conversation.title} src={conversation.avatar_url} size="xl" className="!h-16 !w-16 !text-xl" />
          <div>
            <h4 className="text-base font-semibold text-text-primary">{conversation.title}</h4>
            <p className="text-xs text-text-secondary mt-0.5">
              {conversation.is_member
                ? `${conversation.member_count} members`
                : "You are no longer a member"}
            </p>
          </div>
        </div>

        {isAdmin && (
          <Button
            variant="secondary"
            pill
            onClick={() => {
              setPickedIds([]);
              setAddSearch("");
              setAddOpen(true);
            }}
            className="w-full"
          >
            <UserPlus className="h-4 w-4 text-accent" />
            <span>Add members</span>
          </Button>
        )}

        {error && (
          <p className="text-xs text-[var(--color-danger-text)] bg-[var(--color-danger-bg)] border border-[var(--color-danger-border)] rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="space-y-2">
          <h5 className="text-xs font-semibold uppercase tracking-wider text-text-secondary px-1">
            Members ({members.length})
          </h5>

          {loading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-accent" />
            </div>
          ) : (
            <div className="space-y-1">
              {members.map((m) => {
                const isSelf = m.user_id === currentUserId;
                return (
                  <div
                    key={m.user_id}
                    className="flex items-center justify-between gap-2 px-2 py-2 rounded-xl hover:bg-bg-hover"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={m.display_name} src={m.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-medium text-text-primary truncate">
                            {m.display_name}
                            {isSelf ? " (You)" : ""}
                          </span>
                          {m.role === "admin" && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--color-accent-soft)] text-accent px-2 py-0.5 text-[10px] font-semibold shrink-0">
                              <Shield className="h-2.5 w-2.5" />
                              Admin
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-text-secondary truncate">
                          {m.username ? `@${m.username}` : m.phone}
                        </p>
                      </div>
                    </div>

                    {isAdmin && !isSelf && (
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(m)}
                        aria-label={`Remove ${m.display_name}`}
                        className="min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1 text-xs font-medium text-[var(--color-danger-text)] hover:bg-[var(--color-danger-bg)] rounded-full shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {conversation.is_member && (
        <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-4 border-t border-divider shrink-0">
          <Button
            variant="secondary"
            pill
            onClick={() => setLeaveConfirmOpen(true)}
            className="w-full !text-[var(--color-danger-text)] hover:!bg-[var(--color-danger-bg)]"
          >
            <LogOut className="h-4 w-4" />
            <span>Leave group</span>
          </Button>
        </div>
      )}

      <Modal open={addOpen} title="Add members" onClose={() => setAddOpen(false)}>
        <div className="flex flex-col h-full md:block space-y-4">
          <input
            type="text"
            value={addSearch}
            onChange={(e) => setAddSearch(e.target.value)}
            placeholder="Search people..."
            aria-label="Search people to add to group"
            className="w-full rounded-full bg-bg-input px-4 py-2.5 md:py-2 min-h-[44px] md:min-h-0 text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent/35"
          />
          <div className="flex-1 min-h-0 md:flex-none md:max-h-60 overflow-y-auto divide-y divide-divider/60 border border-divider rounded-xl">
            {candidates.length === 0 ? (
              <p className="py-6 text-center text-xs text-text-secondary">
                No additional users available
              </p>
            ) : (
              candidates.map((u) => {
                const picked = pickedIds.includes(u.id);
                const label = u.display_name || u.username || u.phone || `User ${u.id}`;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() =>
                      setPickedIds((prev) =>
                        prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                      )
                    }
                    className="w-full px-3 py-2.5 min-h-[48px] flex items-center justify-between hover:bg-bg-hover text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={label} src={u.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-text-primary truncate">{label}</p>
                        <p className="text-xs text-text-secondary truncate">
                          {u.username ? `@${u.username}` : u.phone}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`h-5 w-5 rounded-full flex items-center justify-center border shrink-0 ${
                        picked ? "bg-accent border-accent text-white" : "border-text-secondary/40"
                      }`}
                    >
                      {picked && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" pill onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              pill
              loading={submittingAdd}
              disabled={pickedIds.length === 0}
              onClick={handleConfirmAdd}
            >
              Add ({pickedIds.length})
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={removeTarget !== null}
        title="Remove member"
        description={
          removeTarget
            ? `Remove ${removeTarget.display_name} from ${conversation.title}? They will stop receiving new messages.`
            : ""
        }
        confirmLabel="Remove"
        danger
        loading={actionLoading}
        onConfirm={handleConfirmRemove}
        onClose={() => setRemoveTarget(null)}
      />

      <ConfirmModal
        open={leaveConfirmOpen}
        title="Leave group"
        description={`Leave ${conversation.title}? You can still read older messages, and an admin can re-add you later.`}
        confirmLabel="Leave group"
        danger
        loading={actionLoading}
        onConfirm={handleConfirmLeave}
        onClose={() => setLeaveConfirmOpen(false)}
      />
    </aside>
  );
}

"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, Check, Loader2, Search, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { chatApi, usersApi } from "@/lib/api";
import type { User } from "@/types/auth";
import type { ConversationItemData } from "@/types/chat";

interface NewGroupModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (conv: ConversationItemData) => void;
}

export function NewGroupModal({ open, onClose, onCreated }: NewGroupModalProps) {
  const [step, setStep] = useState<"members" | "name">("members");
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<User[]>([]);
  const [selected, setSelected] = useState<User[]>([]);
  const [groupName, setGroupName] = useState("");
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep("members");
    setQuery("");
    setSelected([]);
    setGroupName("");
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const users = await usersApi.search(query);
        if (active) setCandidates(users);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load users");
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  function toggleUser(user: User) {
    setError(null);
    setSelected((prev) =>
      prev.some((u) => u.id === user.id)
        ? prev.filter((u) => u.id !== user.id)
        : [...prev, user]
    );
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const clean = groupName.trim();
    if (!clean) {
      setError("Group name is required");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const conv = await chatApi.createGroup(
        clean,
        selected.map((u) => u.id)
      );
      onCreated(conv);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group");
    } finally {
      setCreating(false);
    }
  }

  return (
    <Modal open={open} title="New group" onClose={onClose}>
      {step === "members" ? (
        <div className="flex flex-col h-full md:block space-y-4">
          <div className="relative">
            <Search className="h-4 w-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people by name or username"
              aria-label="Search people to add"
              className="w-full rounded-full bg-bg-input pl-9 pr-4 py-2.5 md:py-2 min-h-[44px] md:min-h-0 text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent/35"
            />
          </div>

          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {selected.map((u) => (
                <span
                  key={u.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-accent-soft)] border border-accent/30 px-2.5 py-1 text-xs font-medium text-text-primary"
                >
                  <span>{u.display_name || u.username || u.phone}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${u.display_name}`}
                    onClick={() => toggleUser(u)}
                    className="text-text-secondary hover:text-text-primary rounded-full"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-0 md:flex-none md:max-h-64 overflow-y-auto divide-y divide-divider/60 border border-divider rounded-xl">
            {searching && candidates.length === 0 ? (
              <div className="py-8 flex justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-accent" />
              </div>
            ) : candidates.length === 0 ? (
              <p className="py-6 text-center text-xs text-text-secondary">
                No users found
              </p>
            ) : (
              candidates.map((u) => {
                const checked = selected.some((s) => s.id === u.id);
                const label = u.display_name || u.username || u.phone || `User ${u.id}`;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u)}
                    className="w-full px-3 py-2.5 min-h-[48px] flex items-center justify-between gap-3 hover:bg-bg-hover text-left transition-colors"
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
                        checked
                          ? "bg-accent border-accent text-white"
                          : "border-text-secondary/40"
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-text-secondary">
              {selected.length} selected
            </span>
            <Button
              pill
              disabled={selected.length === 0}
              onClick={() => {
                setError(null);
                setStep("name");
              }}
            >
              Next
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreate} className="space-y-4">
          <button
            type="button"
            onClick={() => setStep("members")}
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to members ({selected.length})</span>
          </button>

          <Input
            label="Group name"
            placeholder="e.g. Weekend Builders"
            value={groupName}
            onChange={(e) => {
              setGroupName(e.target.value);
              if (error) setError(null);
            }}
            maxLength={160}
            autoFocus
            error={error}
          />

          <p className="text-xs text-text-secondary">
            You will be the group admin. Total members: {selected.length + 1}.
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" pill type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" pill loading={creating} disabled={!groupName.trim()}>
              Create group
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

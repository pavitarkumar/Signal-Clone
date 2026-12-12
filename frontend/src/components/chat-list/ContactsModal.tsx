"use client";

import { FormEvent, useEffect, useState } from "react";
import { Loader2, Search, UserPlus, Users, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { showToast } from "@/components/ui/Toast";
import { chatApi, contactsApi, usersApi } from "@/lib/api";
import type { User } from "@/types/auth";
import type { ContactItem, ConversationItemData } from "@/types/chat";

interface ContactsModalProps {
  open: boolean;
  onClose: () => void;
  onOpenNewGroup: () => void;
  onConversationOpened: (conv: ConversationItemData) => void;
  onContactsChanged: () => void;
}

export function ContactsModal({
  open,
  onClose,
  onOpenNewGroup,
  onConversationOpened,
  onContactsChanged,
}: ContactsModalProps) {
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [people, setPeople] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [nickname, setNickname] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setShowAddForm(false);
    setIdentifier("");
    setNickname("");
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const [savedList, userList] = await Promise.all([
          contactsApi.getContacts(),
          usersApi.search(query),
        ]);
        if (!active) return;
        setContacts(savedList);
        setPeople(userList);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load contacts");
      } finally {
        if (active) setLoading(false);
      }
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  async function handleStartChat(userId: number) {
    setOpeningId(userId);
    setError(null);
    try {
      const conv = await chatApi.openDirectConversation(userId);
      onConversationOpened(conv);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not start conversation";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setOpeningId(null);
    }
  }

  async function handleAddContact(e: FormEvent) {
    e.preventDefault();
    if (!identifier.trim()) {
      setError("Enter a phone number or @username");
      return;
    }
    setAdding(true);
    setError(null);
    try {
      const saved = await contactsApi.addContact({
        identifier: identifier.trim(),
        nickname: nickname.trim() || null,
      });
      setContacts((prev) => [saved, ...prev.filter((c) => c.user_id !== saved.user_id)]);
      setIdentifier("");
      setNickname("");
      setShowAddForm(false);
      onContactsChanged();
      showToast(`${saved.nickname || saved.display_name} saved to contacts`, "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add contact");
    } finally {
      setAdding(false);
    }
  }

  async function handleQuickSave(user: User) {
    try {
      const saved = await contactsApi.addContact({ user_id: user.id });
      setContacts((prev) => [saved, ...prev.filter((c) => c.user_id !== saved.user_id)]);
      onContactsChanged();
      showToast(`${user.display_name || user.username} added to contacts`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save contact", "error");
    }
  }

  const normalized = query.trim().toLowerCase();
  const filteredContacts = contacts.filter((c) => {
    if (!normalized) return true;
    return [c.nickname, c.display_name, c.username, c.phone]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(normalized));
  });
  const savedIds = new Set(contacts.map((c) => c.user_id));
  const otherPeople = people.filter((p) => !savedIds.has(p.id));

  return (
    <Modal open={open} title="New message" onClose={onClose}>
        <div className="flex flex-col h-full md:block space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, @username, or number"
            aria-label="Search contacts"
            className="w-full rounded-full bg-bg-input pl-9 pr-4 py-2.5 md:py-2 min-h-[44px] md:min-h-0 text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent/35"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenNewGroup();
            }}
            className="flex items-center justify-center md:justify-start gap-2 min-h-[44px] md:min-h-0 rounded-xl border border-divider px-3 py-2 text-xs font-medium text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Users className="h-4 w-4 text-accent" />
            <span>New group</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowAddForm((v) => !v);
            }}
            className="flex items-center justify-center md:justify-start gap-2 min-h-[44px] md:min-h-0 rounded-xl border border-divider px-3 py-2 text-xs font-medium text-text-primary hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {showAddForm ? (
              <X className="h-4 w-4 text-text-secondary" />
            ) : (
              <UserPlus className="h-4 w-4 text-accent" />
            )}
            <span>{showAddForm ? "Close form" : "Add contact"}</span>
          </button>
        </div>

        {showAddForm && (
          <form onSubmit={handleAddContact} className="rounded-xl border border-divider bg-bg-sidebar p-3 space-y-2.5">
            <Input
              label="Phone or @username"
              placeholder="+15550101001 or aarav"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
            />
            <Input
              label="Nickname (optional)"
              placeholder="e.g. Aarav Work"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
            <div className="flex justify-end">
              <Button type="submit" pill loading={adding} className="text-xs py-1.5 px-4">
                Save contact
              </Button>
            </div>
          </form>
        )}

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="flex-1 min-h-0 md:flex-none md:max-h-72 overflow-y-auto border border-divider rounded-xl divide-y divide-divider/60">
          {loading && contacts.length === 0 && people.length === 0 ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-accent" />
            </div>
          ) : filteredContacts.length === 0 && otherPeople.length === 0 ? (
            <p className="py-6 text-center text-xs text-text-secondary">
              No contacts or users found
            </p>
          ) : (
            <>
              {filteredContacts.length > 0 && (
                <div>
                  <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-secondary bg-bg-sidebar">
                    Saved contacts
                  </p>
                  {filteredContacts.map((c) => {
                    const label = c.nickname || c.display_name || c.username || c.phone || "User";
                    return (
                      <button
                        key={`c-${c.user_id}`}
                        type="button"
                        disabled={openingId === c.user_id}
                        onClick={() => void handleStartChat(c.user_id)}
                        className="w-full px-3 py-2.5 min-h-[48px] flex items-center justify-between gap-3 hover:bg-bg-hover text-left transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={label} src={c.avatar_url} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-text-primary truncate">{label}</p>
                            <p className="text-xs text-text-secondary truncate">
                              {c.username ? `@${c.username}` : c.phone}
                            </p>
                          </div>
                        </div>
                        {openingId === c.user_id && <Loader2 className="h-4 w-4 animate-spin text-accent shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {otherPeople.length > 0 && (
                <div>
                  <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-secondary bg-bg-sidebar">
                    People on Relay
                  </p>
                  {otherPeople.map((u) => {
                    const label = u.display_name || u.username || u.phone || `User ${u.id}`;
                    return (
                      <div
                        key={`u-${u.id}`}
                        className="px-3 py-2 min-h-[48px] flex items-center justify-between gap-2 hover:bg-bg-hover"
                      >
                        <button
                          type="button"
                          disabled={openingId === u.id}
                          onClick={() => void handleStartChat(u.id)}
                          className="flex-1 flex items-center gap-2.5 min-w-0 min-h-[44px] md:min-h-0 text-left"
                        >
                          <Avatar name={label} src={u.avatar_url} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-text-primary truncate">{label}</p>
                            <p className="text-xs text-text-secondary truncate">
                              {u.username ? `@${u.username}` : u.phone}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickSave(u)}
                          aria-label={`Save ${label} to contacts`}
                          title="Add to contacts"
                          className="h-[44px] w-[44px] md:h-7 md:w-7 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-selected hover:text-accent shrink-0"
                        >
                          <UserPlus className="h-4 w-4 md:h-3.5 md:w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

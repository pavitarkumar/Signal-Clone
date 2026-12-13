import type {
  AuthSessionResponse,
  ProfileUpdatePayload,
  RequestOtpResponse,
  UploadResponse,
  User,
} from "@/types/auth";
import type {
  ContactItem,
  ConversationItemData,
  CreateMessagePayload,
  GroupCallStateData,
  GroupMemberData,
  IceServerConfig,
  MessageData,
  MessagesPageResponse,
  ReactionSummary,
} from "@/types/chat";
import type {
  CallLinkCallType,
  CallLinkCreated,
  CallLinkItem,
  CallLinkResolve,
} from "@/types/callLink";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(
  /\/+$/,
  ""
);
export const TOKEN_STORAGE_KEY = "signal_clone_token";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("blob:")) {
    return url;
  }
  return `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

let lastWakeupAt = 0;

/** Fire-and-forget /health ping so Render free-tier instances start waking while the user signs in. */
export function wakeupBackend(): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (now - lastWakeupAt < 30_000) return;
  lastWakeupAt = now;
  void fetch(`${API_URL}/health`, { method: "GET", cache: "no-store" }).catch(() => {
    // Non-fatal background warmup
  });
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);

  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.detail === "string") {
        detail = errBody.detail;
      } else if (Array.isArray(errBody?.detail) && errBody.detail[0]?.msg) {
        detail = errBody.detail[0].msg;
      }
    } catch {
      // keep generic error message
    }
    throw new ApiError(detail, res.status);
  }

  return res.json() as Promise<T>;
}

export const authApi = {
  requestOtp(identifier: string) {
    return apiFetch<RequestOtpResponse>("/auth/request-otp", {
      method: "POST",
      body: JSON.stringify({ identifier }),
    });
  },
  verifyOtp(identifier: string, code: string) {
    return apiFetch<AuthSessionResponse>("/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ identifier, code }),
    });
  },
  verifyFirebase(idToken: string) {
    return apiFetch<AuthSessionResponse>("/auth/firebase", {
      method: "POST",
      body: JSON.stringify({ id_token: idToken }),
    });
  },
  logout() {
    return apiFetch<{ ok: boolean }>("/auth/logout", { method: "POST" });
  },
  getMe() {
    return apiFetch<User>("/me");
  },
  updateMe(payload: ProfileUpdatePayload) {
    return apiFetch<User>("/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  uploadImage(file: File) {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<UploadResponse>("/uploads", {
      method: "POST",
      body: form,
    });
  },
  uploadAttachment(file: File) {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<{
      upload_key: string;
      file_name: string;
      mime_type: string;
      size: number;
      kind: "image" | "file";
      url: string;
    }>("/uploads?kind=attachment", {
      method: "POST",
      body: form,
    });
  },
};

export const chatApi = {
  getConversations() {
    return apiFetch<ConversationItemData[]>("/conversations");
  },
  openDirectConversation(userId: number) {
    return apiFetch<ConversationItemData>("/conversations/direct", {
      method: "POST",
      body: JSON.stringify({ user_id: userId }),
    });
  },
  getMessages(conversationId: number, before?: number | null, limit = 10) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before !== undefined && before !== null) {
      params.set("before", String(before));
    }
    return apiFetch<MessagesPageResponse>(
      `/conversations/${conversationId}/messages?${params.toString()}`
    );
  },
  sendMessage(conversationId: number, payload: CreateMessagePayload) {
    return apiFetch<MessageData>(`/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  createGroup(name: string, memberIds: number[]) {
    return apiFetch<ConversationItemData>("/conversations/group", {
      method: "POST",
      body: JSON.stringify({ name, member_ids: memberIds }),
    });
  },
  getGroupMembers(conversationId: number) {
    return apiFetch<GroupMemberData[]>(`/conversations/${conversationId}/members`);
  },
  addGroupMembers(conversationId: number, userIds: number[]) {
    return apiFetch<GroupMemberData[]>(`/conversations/${conversationId}/members`, {
      method: "POST",
      body: JSON.stringify({ user_ids: userIds }),
    });
  },
  removeOrLeaveMember(conversationId: number, userId: number) {
    return apiFetch<ConversationItemData>(
      `/conversations/${conversationId}/members/${userId}`,
      { method: "DELETE" }
    );
  },
  putReaction(messageId: number, emoji: string) {
    return apiFetch<{ conversation_id: number; message_id: number; reactions: ReactionSummary[] }>(
      `/messages/${messageId}/reaction`,
      { method: "PUT", body: JSON.stringify({ emoji }) }
    );
  },
  deleteReaction(messageId: number) {
    return apiFetch<{ conversation_id: number; message_id: number; reactions: ReactionSummary[] }>(
      `/messages/${messageId}/reaction`,
      { method: "DELETE" }
    );
  },
  setDisappearingTimer(conversationId: number, seconds: number | null) {
    return apiFetch<ConversationItemData>(`/conversations/${conversationId}/disappearing`, {
      method: "PATCH",
      body: JSON.stringify({ seconds }),
    });
  },
};

export const usersApi = {
  search(query = "") {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    return apiFetch<User[]>(`/users/search${qs ? `?${qs}` : ""}`);
  },
};

export const contactsApi = {
  getContacts() {
    return apiFetch<ContactItem[]>("/contacts");
  },
  addContact(payload: { user_id?: number; identifier?: string; nickname?: string | null }) {
    return apiFetch<ContactItem>("/contacts", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};

export const callsApi = {
  getIceServers() {
    return apiFetch<{ ice_servers: IceServerConfig[]; has_turn?: boolean }>("/calls/ice-servers");
  },
  getActiveGroupCalls() {
    return apiFetch<{ active_calls: GroupCallStateData[] }>("/calls/group-active");
  },
};

export const callLinksApi = {
  create(payload: { name?: string | null; call_type?: CallLinkCallType }) {
    return apiFetch<CallLinkCreated>("/call-links", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  listMine() {
    return apiFetch<CallLinkItem[]>("/call-links");
  },
  resolve(token: string) {
    return apiFetch<CallLinkResolve>(`/call-links/resolve/${encodeURIComponent(token)}`);
  },
  remove(linkId: number) {
    return apiFetch<{ ok: boolean }>(`/call-links/${linkId}`, {
      method: "DELETE",
    });
  },
  removeParticipant(linkId: number, userId: number) {
    return apiFetch<{ ok: boolean }>(`/call-links/${linkId}/participants/${userId}`, {
      method: "DELETE",
    });
  },
};

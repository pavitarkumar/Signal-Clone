export type MessageStatus = "sending" | "sent" | "delivered" | "read";

export interface LastMessagePreview {
  id: number;
  sender_id: number;
  sender_name: string;
  type: string;
  body: string | null;
  created_at: string;
  status: Exclude<MessageStatus, "sending"> | null;
}

export interface ConversationItemData {
  id: number;
  type: "direct" | "group";
  title: string;
  avatar_url: string | null;
  peer_user_id: number | null;
  is_online: boolean;
  last_seen_at: string | null;
  unread_count: number;
  updated_at: string;
  last_message: LastMessagePreview | null;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  user_ids: number[];
}

export interface MessageData {
  id: number;
  conversation_id: number;
  sender_id: number;
  sender_name: string;
  sender_avatar_url: string | null;
  client_id: string;
  type: string;
  body: string | null;
  reply_to_id: number | null;
  created_at: string;
  expires_at: string | null;
  status: MessageStatus;
  reactions: ReactionSummary[];
}

export interface MessagesPageResponse {
  items: MessageData[];
  next_before: number | null;
  has_more: boolean;
}

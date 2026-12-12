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
  is_member: boolean;
  my_role: "admin" | "member" | null;
  member_count: number;
  updated_at: string;
  last_message: LastMessagePreview | null;
}

export interface GroupMemberData {
  user_id: number;
  display_name: string;
  username: string | null;
  phone: string | null;
  avatar_url: string | null;
  role: "admin" | "member";
  is_online: boolean;
  joined_at: string;
}

export interface ContactItem {
  user_id: number;
  display_name: string;
  nickname: string | null;
  username: string | null;
  phone: string | null;
  avatar_url: string | null;
  about: string | null;
  is_online: boolean;
  last_seen_at: string | null;
  created_at: string;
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
  sendFailed?: boolean;
}

export interface MessagesPageResponse {
  items: MessageData[];
  next_before: number | null;
  has_more: boolean;
}

export interface CreateMessagePayload {
  client_id: string;
  type: string;
  body: string;
  reply_to_id?: number | null;
}

export interface TypingUserInfo {
  userId: number;
  displayName: string;
  expiresAt: number;
}

export type WsServerEvent =
  | { type: "auth.ok"; data: { user_id: number } }
  | { type: "auth.error"; data: { detail: string } }
  | { type: "message.new"; data: MessageData }
  | {
      type: "message.status";
      data: {
        conversation_id: number;
        message_id: number;
        status: Exclude<MessageStatus, "sending">;
      };
    }
  | {
      type: "typing";
      data: {
        conversation_id: number;
        user_id: number;
        display_name: string;
        is_typing: boolean;
      };
    }
  | {
      type: "presence";
      data: {
        user_id: number;
        is_online: boolean;
        last_seen_at: string | null;
      };
    }
  | {
      type: "conversation.updated";
      data: {
        conversation_id: number;
        updated_at?: string;
        last_message?: LastMessagePreview;
        unread_cleared_by?: number;
      };
    }
  | {
      type: "group.updated";
      data: {
        conversation: ConversationItemData;
      };
    };

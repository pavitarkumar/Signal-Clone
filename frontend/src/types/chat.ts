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
  disappearing_seconds?: number | null;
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

export interface ReplyPreviewData {
  id: number;
  sender_id: number;
  sender_name: string;
  type: string;
  body: string | null;
}

export interface AttachmentData {
  id: number;
  file_name: string;
  mime_type: string;
  size: number;
  url: string;
}

export interface AttachmentInputPayload {
  upload_key: string;
  file_name: string;
}

export interface PendingAttachmentMeta {
  upload_key: string;
  file_name: string;
  mime_type: string;
  size: number;
  kind: "image" | "file";
  previewUrl?: string;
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
  reply_to?: ReplyPreviewData | null;
  created_at: string;
  expires_at: string | null;
  status: MessageStatus;
  reactions: ReactionSummary[];
  attachments?: AttachmentData[];
  pendingAttachment?: AttachmentInputPayload | null;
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
  attachment?: AttachmentInputPayload | null;
}

export interface TypingUserInfo {
  userId: number;
  displayName: string;
  expiresAt: number;
}

export type CallType = "audio" | "video";
export type CallStatus = "idle" | "outgoing" | "incoming" | "connecting" | "active";

export interface GroupCallParticipantData {
  user_id: number;
  display_name: string;
  username?: string | null;
  avatar_url: string | null;
  muted: boolean;
  camera_off: boolean;
  joined_seq: number;
}

export interface GroupCallStateData {
  active: boolean;
  call_id: string | null;
  conversation_id: number;
  call_type: CallType;
  started_by: number;
  started_by_name: string;
  participant_count: number;
  max_participants: number;
  is_full: boolean;
  participants: GroupCallParticipantData[];
}

export interface GroupCallRingData {
  call_id: string;
  conversation_id: number;
  call_type: CallType;
  caller_id: number;
  caller_name: string;
  caller_avatar_url: string | null;
  group_title: string;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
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
        disappearing_seconds?: number | null;
        last_message?: LastMessagePreview;
        unread_cleared_by?: number;
      };
    }
  | {
      type: "group.updated";
      data: {
        conversation: ConversationItemData;
      };
    }
  | {
      type: "reaction.updated";
      data: {
        conversation_id: number;
        message_id: number;
        reactions: ReactionSummary[];
      };
    }
  | {
      type: "call.invite";
      data: {
        call_id: string;
        conversation_id: number;
        caller_id: number;
        callee_id: number;
        call_type: CallType;
        caller_name: string;
        caller_avatar_url: string | null;
        ack?: boolean;
      };
    }
  | {
      type: "call.accept";
      data: {
        call_id: string;
        conversation_id: number;
        accepted_by: number;
      };
    }
  | {
      type: "call.reject";
      data: {
        call_id: string;
        conversation_id: number;
        rejected_by: number;
      };
    }
  | {
      type: "call.busy";
      data: {
        call_id: string;
        conversation_id: number;
        from_user_id: number;
        reason?: string;
      };
    }
  | {
      type: "call.end";
      data: {
        call_id: string;
        conversation_id: number;
        ended_by: number | null;
        reason?: string;
      };
    }
  | {
      type: "call.offer";
      data: {
        call_id: string;
        conversation_id: number;
        from_user_id: number;
        sdp: RTCSessionDescriptionInit;
      };
    }
  | {
      type: "call.answer";
      data: {
        call_id: string;
        conversation_id: number;
        from_user_id: number;
        sdp: RTCSessionDescriptionInit;
      };
    }
  | {
      type: "call.ice";
      data: {
        call_id: string;
        conversation_id: number;
        from_user_id: number;
        candidate: RTCIceCandidateInit;
      };
    }
  | {
      type: "call.error";
      data: {
        call_id?: string;
        conversation_id?: number;
        detail: string;
      };
    }
  | {
      type: "gcall.state";
      data: GroupCallStateData;
    }
  | {
      type: "gcall.ring";
      data: GroupCallRingData;
    }
  | {
      type: "gcall.ring_dismissed";
      data: { conversation_id: number };
    }
  | {
      type: "gcall.joined";
      data: {
        call_id: string;
        conversation_id: number;
        call_type: CallType;
        group_title: string;
        existing_peers: GroupCallParticipantData[];
        participants: GroupCallParticipantData[];
        max_participants: number;
      };
    }
  | {
      type: "gcall.peer_joined";
      data: {
        call_id: string;
        conversation_id: number;
        participant: GroupCallParticipantData;
        participants: GroupCallParticipantData[];
      };
    }
  | {
      type: "gcall.peer_left";
      data: {
        call_id: string;
        conversation_id: number;
        user_id: number;
        reason?: string;
        participants: GroupCallParticipantData[];
      };
    }
  | {
      type: "gcall.media";
      data: {
        call_id: string;
        conversation_id: number;
        user_id: number;
        muted: boolean;
        camera_off: boolean;
      };
    }
  | {
      type: "gcall.spotlight";
      data: {
        call_id: string;
        conversation_id: number;
        viewer_user_id: number;
        target_user_id: number | null;
      };
    }
  | {
      type: "gcall.removed";
      data: {
        call_id: string;
        conversation_id: number;
        reason?: string;
      };
    }
  | {
      type: "gcall.offer";
      data: {
        call_id: string;
        conversation_id: number;
        from_user_id: number;
        to_user_id: number;
        sdp: RTCSessionDescriptionInit;
      };
    }
  | {
      type: "gcall.answer";
      data: {
        call_id: string;
        conversation_id: number;
        from_user_id: number;
        to_user_id: number;
        sdp: RTCSessionDescriptionInit;
      };
    }
  | {
      type: "gcall.ice";
      data: {
        call_id: string;
        conversation_id: number;
        from_user_id: number;
        to_user_id: number;
        candidate: RTCIceCandidateInit;
      };
    }
  | {
      type: "gcall.error";
      data: {
        call_id?: string;
        conversation_id?: number;
        reason?: string;
        detail: string;
      };
    }
  | {
      type: "lcall.joined";
      data: {
        link_id: number;
        creator_id: number;
        is_creator: boolean;
        title: string;
        call_type: CallType;
        max_participants: number;
        expires_at: string;
        participants: Array<{
          user_id: number;
          display_name: string;
          avatar_url: string | null;
          muted: boolean;
          camera_off: boolean;
          is_creator: boolean;
        }>;
        existing_peers: number[];
        spotlight_user_id: number | null;
      };
    }
  | {
      type: "lcall.peer_joined";
      data: {
        link_id: number;
        participant: {
          user_id: number;
          display_name: string;
          avatar_url: string | null;
          muted: boolean;
          camera_off: boolean;
          is_creator: boolean;
        };
      };
    }
  | {
      type: "lcall.peer_left";
      data: {
        link_id: number;
        user_id: number;
        reason?: string;
      };
    }
  | {
      type: "lcall.media";
      data: {
        link_id: number;
        user_id: number;
        muted: boolean;
        camera_off: boolean;
      };
    }
  | {
      type: "lcall.spotlight";
      data: {
        link_id: number;
        target_user_id: number | null;
      };
    }
  | {
      type: "lcall.removed";
      data: {
        link_id: number;
        reason?: string;
      };
    }
  | {
      type: "lcall.ended";
      data: {
        link_id: number;
        reason?: string;
      };
    }
  | {
      type: "lcall.offer";
      data: {
        link_id: number;
        from_user_id: number;
        sdp: RTCSessionDescriptionInit;
      };
    }
  | {
      type: "lcall.answer";
      data: {
        link_id: number;
        from_user_id: number;
        sdp: RTCSessionDescriptionInit;
      };
    }
  | {
      type: "lcall.ice";
      data: {
        link_id: number;
        from_user_id: number;
        candidate: RTCIceCandidateInit;
      };
    }
  | {
      type: "lcall.error";
      data: {
        link_id?: number;
        code: string;
        message: string;
      };
    };

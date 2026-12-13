export type CallLinkCallType = "audio" | "video";

export interface CallLinkParticipant {
  user_id: number;
  display_name: string;
  avatar_url: string | null;
  is_creator: boolean;
  muted?: boolean;
  camera_off?: boolean;
}

export interface CallLinkCreated {
  id: number;
  name: string | null;
  call_type: CallLinkCallType;
  token: string;
  share_path: string;
  created_at: string;
  expires_at: string;
  participant_count: number;
  max_participants: number;
}

export interface CallLinkItem {
  id: number;
  name: string | null;
  call_type: CallLinkCallType;
  created_at: string;
  expires_at: string;
  participant_count: number;
  max_participants: number;
  participants: CallLinkParticipant[];
}

export interface CallLinkResolve {
  link_id: number;
  name: string | null;
  call_type: CallLinkCallType;
  is_creator: boolean;
  expires_at: string;
  participant_count: number;
  max_participants: number;
  is_full: boolean;
  already_joined: boolean;
}

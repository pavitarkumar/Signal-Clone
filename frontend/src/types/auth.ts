export interface User {
  id: number;
  phone: string | null;
  username: string | null;
  display_name: string;
  avatar_url: string | null;
  about: string | null;
  last_seen_at: string | null;
  created_at: string;
}

export interface RequestOtpResponse {
  ok: boolean;
  identifier: string;
  identifier_type: "phone" | "username";
  otp_provider?: "mock" | "firebase";
  message: string;
}

export interface AuthSessionResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
  is_new_user: boolean;
  user: User;
}

export interface UploadResponse {
  file_name: string;
  mime_type: string;
  size: number;
  url: string;
}

export interface ProfileUpdatePayload {
  display_name?: string;
  username?: string;
  about?: string;
  avatar_url?: string;
}

"use client";

import { create } from "zustand";
import { ApiError, authApi, getStoredToken, setStoredToken } from "@/lib/api";
import { clearStoredFirebaseVerificationState } from "@/lib/firebaseCore";
import { registerUnauthorizedHandler } from "@/lib/sessionEvents";
import { useConversationsStore } from "@/store/conversations";
import { useMessagesStore } from "@/store/messages";
import type { ProfileUpdatePayload, User } from "@/types/auth";

function resetChatCaches(): void {
  useConversationsStore.getState().reset();
  useMessagesStore.getState().reset();
}

export const PENDING_ID_KEY = "signal_clone_pending_identifier";
export const PENDING_PROVIDER_KEY = "signal_clone_pending_provider";
export const PENDING_RESEND_UNTIL_KEY = "signal_clone_pending_resend_until";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

interface AuthState {
  user: User | null;
  token: string | null;
  hydrated: boolean;
  hydrating: boolean;
  loading: boolean;
  error: string | null;
  sessionError: string | null;
  pendingIdentifier: string;
  pendingOtpProvider: "mock" | "firebase";
  isNewUser: boolean;
  clearError: () => void;
  setPendingOtpSession: (id: string, provider: "mock" | "firebase") => void;
  hydrate: () => Promise<void>;
  retryHydrate: () => Promise<void>;
  handleUnauthorized: (notice?: string) => void;
  requestOtp: (identifier: string, recaptchaContainerId?: string) => Promise<string>;
  verifyOtp: (identifier: string, code: string) => Promise<{ isNewUser: boolean }>;
  loginDemo: (identifier: string) => Promise<{ isNewUser: boolean }>;
  updateProfile: (payload: ProfileUpdatePayload) => Promise<User>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  hydrated: false,
  hydrating: false,
  loading: false,
  error: null,
  sessionError: null,
  pendingIdentifier:
    typeof window !== "undefined" ? window.sessionStorage.getItem(PENDING_ID_KEY) ?? "" : "",
  pendingOtpProvider:
    typeof window !== "undefined" &&
    window.sessionStorage.getItem(PENDING_PROVIDER_KEY) === "firebase"
      ? "firebase"
      : "mock",
  isNewUser: false,

  clearError: () => set({ error: null }),

  setPendingOtpSession: (id: string, provider: "mock" | "firebase") => {
    if (typeof window !== "undefined") {
      if (id) {
        window.sessionStorage.setItem(PENDING_ID_KEY, id);
        window.sessionStorage.setItem(PENDING_PROVIDER_KEY, provider);
        window.sessionStorage.setItem(PENDING_RESEND_UNTIL_KEY, String(Date.now() + 60_000));
      } else {
        window.sessionStorage.removeItem(PENDING_ID_KEY);
        window.sessionStorage.removeItem(PENDING_PROVIDER_KEY);
        window.sessionStorage.removeItem(PENDING_RESEND_UNTIL_KEY);
      }
    }
    set({ pendingIdentifier: id, pendingOtpProvider: provider });
  },

  handleUnauthorized: (notice?: string) => {
    setStoredToken(null);
    resetChatCaches();
    set({
      user: null,
      token: null,
      isNewUser: false,
      hydrated: true,
      hydrating: false,
      sessionError: null,
      error: notice ?? null,
    });
  },

  hydrate: async () => {
    if (get().hydrated || get().hydrating) return;
    const token = getStoredToken();
    if (!token) {
      set({ user: null, token: null, sessionError: null, hydrated: true, hydrating: false });
      return;
    }

    set({ hydrating: true, token, sessionError: null });
    const retryDelays = [1500, 3000];

    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      try {
        const user = await authApi.getMe();
        const needsProfile = !user.display_name || user.display_name.trim() === "";
        set({
          user,
          token,
          isNewUser: needsProfile,
          sessionError: null,
          hydrated: true,
          hydrating: false,
        });
        return;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setStoredToken(null);
          set({
            user: null,
            token: null,
            isNewUser: false,
            sessionError: null,
            hydrated: true,
            hydrating: false,
          });
          return;
        }
        if (attempt < retryDelays.length) {
          await sleep(retryDelays[attempt]);
          continue;
        }
        // Network error or Render cold-start 5xx: preserve local token and allow retry instead of logging out
        const msg =
          err instanceof Error
            ? err.message
            : "Could not reach server (it may be waking up from sleep).";
        set({
          user: null,
          token,
          isNewUser: false,
          sessionError: msg,
          hydrated: true,
          hydrating: false,
        });
      }
    }
  },

  retryHydrate: async () => {
    set({ hydrated: false, hydrating: false, sessionError: null });
    await get().hydrate();
  },

  requestOtp: async (identifier: string, recaptchaContainerId = "recaptcha-container") => {
    set({ loading: true, error: null });
    try {
      const res = await authApi.requestOtp(identifier);
      const provider = res.otp_provider === "firebase" ? "firebase" : "mock";
      if (provider === "firebase") {
        const { sendFirebasePhoneOtp } = await import("@/lib/firebase");
        await sendFirebasePhoneOtp(res.identifier, recaptchaContainerId);
      } else {
        clearStoredFirebaseVerificationState();
      }
      get().setPendingOtpSession(res.identifier, provider);
      set({ loading: false });
      return res.identifier;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not request verification code";
      set({ loading: false, error: msg });
      throw err;
    }
  },

  verifyOtp: async (identifier: string, code: string) => {
    set({ loading: true, error: null });
    try {
      const provider = get().pendingOtpProvider;
      let res;
      if (provider === "firebase") {
        const { confirmFirebasePhoneOtp, markFirebaseSessionConsumed } = await import(
          "@/lib/firebase"
        );
        const idToken = await confirmFirebasePhoneOtp(code, identifier);
        const retryDelays = [1500, 3000];
        let lastErr: unknown = null;
        for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
          try {
            res = await authApi.verifyFirebase(idToken);
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            if (err instanceof ApiError && (err.status === 401 || err.status === 422)) {
              break;
            }
            if (attempt < retryDelays.length) {
              await sleep(retryDelays[attempt]);
            }
          }
        }
        if (!res) {
          throw lastErr instanceof Error
            ? lastErr
            : new Error("Could not finish sign in. Tap Verify to retry.");
        }
        markFirebaseSessionConsumed();
      } else {
        res = await authApi.verifyOtp(identifier, code);
      }

      resetChatCaches();
      setStoredToken(res.access_token);
      get().setPendingOtpSession("", "mock");
      set({
        user: res.user,
        token: res.access_token,
        isNewUser: res.is_new_user,
        sessionError: null,
        hydrated: true,
        loading: false,
      });
      return { isNewUser: res.is_new_user };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Verification failed";
      set({ loading: false, error: msg });
      throw err;
    }
  },

  loginDemo: async (identifier: string) => {
    set({ loading: true, error: null });
    try {
      clearStoredFirebaseVerificationState();
      const otpRes = await authApi.requestOtp(identifier);
      const sessionRes = await authApi.verifyOtp(otpRes.identifier, "123456");
      resetChatCaches();
      setStoredToken(sessionRes.access_token);
      get().setPendingOtpSession("", "mock");
      set({
        user: sessionRes.user,
        token: sessionRes.access_token,
        isNewUser: sessionRes.is_new_user,
        sessionError: null,
        hydrated: true,
        loading: false,
      });
      return { isNewUser: sessionRes.is_new_user };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Demo login failed";
      set({ loading: false, error: msg });
      throw err;
    }
  },

  updateProfile: async (payload: ProfileUpdatePayload) => {
    set({ loading: true, error: null });
    try {
      const user = await authApi.updateMe(payload);
      set({ user, isNewUser: false, loading: false });
      return user;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save profile";
      set({ loading: false, error: msg });
      throw err;
    }
  },

  logout: async () => {
    set({ loading: true, error: null });
    try {
      if (getStoredToken()) {
        await authApi.logout();
      }
    } catch {
      // Clear local session regardless of network/expiry
    } finally {
      if (get().pendingOtpProvider === "firebase") {
        void import("@/lib/firebase")
          .then((fb) => fb.clearFirebaseOtpSession())
          .catch(() => {
            clearStoredFirebaseVerificationState();
          });
      } else {
        clearStoredFirebaseVerificationState();
      }
      setStoredToken(null);
      resetChatCaches();
      get().setPendingOtpSession("", "mock");
      set({
        user: null,
        token: null,
        isNewUser: false,
        sessionError: null,
        loading: false,
        hydrated: true,
      });
    }
  },
}));

registerUnauthorizedHandler((notice?: string) => {
  useAuthStore.getState().handleUnauthorized(notice);
});

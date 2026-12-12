"use client";

import { create } from "zustand";
import { ApiError, authApi, getStoredToken, setStoredToken } from "@/lib/api";
import type { ProfileUpdatePayload, User } from "@/types/auth";

export const PENDING_ID_KEY = "signal_clone_pending_identifier";

interface AuthState {
  user: User | null;
  token: string | null;
  hydrated: boolean;
  hydrating: boolean;
  loading: boolean;
  error: string | null;
  pendingIdentifier: string;
  isNewUser: boolean;
  clearError: () => void;
  setPendingIdentifier: (id: string) => void;
  hydrate: () => Promise<void>;
  requestOtp: (identifier: string) => Promise<string>;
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
  pendingIdentifier:
    typeof window !== "undefined" ? window.sessionStorage.getItem(PENDING_ID_KEY) ?? "" : "",
  isNewUser: false,

  clearError: () => set({ error: null }),

  setPendingIdentifier: (id: string) => {
    if (typeof window !== "undefined") {
      if (id) window.sessionStorage.setItem(PENDING_ID_KEY, id);
      else window.sessionStorage.removeItem(PENDING_ID_KEY);
    }
    set({ pendingIdentifier: id });
  },

  hydrate: async () => {
    if (get().hydrated || get().hydrating) return;
    const token = getStoredToken();
    if (!token) {
      set({ user: null, token: null, hydrated: true, hydrating: false });
      return;
    }

    set({ hydrating: true, token });
    try {
      const user = await authApi.getMe();
      const needsProfile = !user.display_name || user.display_name.trim() === "";
      set({ user, token, isNewUser: needsProfile, hydrated: true, hydrating: false });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
      }
      set({ user: null, token: null, isNewUser: false, hydrated: true, hydrating: false });
    }
  },

  requestOtp: async (identifier: string) => {
    set({ loading: true, error: null });
    try {
      const res = await authApi.requestOtp(identifier);
      get().setPendingIdentifier(res.identifier);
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
      const res = await authApi.verifyOtp(identifier, code);
      setStoredToken(res.access_token);
      get().setPendingIdentifier("");
      set({
        user: res.user,
        token: res.access_token,
        isNewUser: res.is_new_user,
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
      const otpRes = await authApi.requestOtp(identifier);
      const sessionRes = await authApi.verifyOtp(otpRes.identifier, "123456");
      setStoredToken(sessionRes.access_token);
      get().setPendingIdentifier("");
      set({
        user: sessionRes.user,
        token: sessionRes.access_token,
        isNewUser: sessionRes.is_new_user,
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
      setStoredToken(null);
      get().setPendingIdentifier("");
      set({ user: null, token: null, isNewUser: false, loading: false, hydrated: true });
    }
  },
}));

"use client";

export const IS_FIREBASE_OTP_ENABLED =
  process.env.NEXT_PUBLIC_OTP_PROVIDER === "firebase";

export const FB_VERIFICATION_ID_KEY = "signal_clone_fb_verification_id";
export const FB_VERIFICATION_PHONE_KEY = "signal_clone_fb_verification_phone";
export const FB_VERIFIED_TOKEN_KEY = "signal_clone_fb_verified_token";
export const FB_VERIFIED_PHONE_KEY = "signal_clone_fb_verified_phone";

export function readFirebaseSessionItem(key: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function writeFirebaseSessionItem(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    if (value) {
      window.sessionStorage.setItem(key, value);
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function clearStoredFirebaseVerificationState(): void {
  writeFirebaseSessionItem(FB_VERIFICATION_ID_KEY, "");
  writeFirebaseSessionItem(FB_VERIFICATION_PHONE_KEY, "");
  writeFirebaseSessionItem(FB_VERIFIED_TOKEN_KEY, "");
  writeFirebaseSessionItem(FB_VERIFIED_PHONE_KEY, "");
}

export function hasActiveFirebaseConfirmation(expectedPhone?: string): boolean {
  const savedId = readFirebaseSessionItem(FB_VERIFICATION_ID_KEY);
  const savedPhone = readFirebaseSessionItem(FB_VERIFICATION_PHONE_KEY);
  if (savedId && (!expectedPhone || !savedPhone || savedPhone === expectedPhone)) {
    return true;
  }
  const verifiedToken = readFirebaseSessionItem(FB_VERIFIED_TOKEN_KEY);
  const verifiedPhone = readFirebaseSessionItem(FB_VERIFIED_PHONE_KEY);
  return Boolean(
    verifiedToken && (!expectedPhone || !verifiedPhone || verifiedPhone === expectedPhone)
  );
}

export function isPhoneLikeInput(raw: string): boolean {
  const compact = raw.trim().replace(/[\s\-()]/g, "");
  return /^\+?\d{7,15}$/.test(compact);
}

export function normalizeIndianPhoneClient(raw: string): string | null {
  const compact = raw.trim().replace(/[\s\-()]/g, "");
  if (/^\+91\d{10}$/.test(compact)) return compact;
  if (/^\+910\d{10}$/.test(compact)) return `+91${compact.slice(4)}`;
  if (/^00910?\d{10}$/.test(compact)) return `+91${compact.slice(-10)}`;
  if (/^910?\d{10}$/.test(compact)) return `+91${compact.slice(-10)}`;
  if (/^0\d{10}$/.test(compact)) return `+91${compact.slice(1)}`;
  if (/^\d{10}$/.test(compact)) return `+91${compact}`;
  return null;
}

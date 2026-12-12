"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  PhoneAuthProvider,
  RecaptchaVerifier,
  signInWithCredential,
  signInWithPhoneNumber,
  signOut,
  type Auth,
  type ConfirmationResult,
} from "firebase/auth";

export const IS_FIREBASE_OTP_ENABLED =
  process.env.NEXT_PUBLIC_OTP_PROVIDER === "firebase";

const FB_VERIFICATION_ID_KEY = "signal_clone_fb_verification_id";
const FB_VERIFICATION_PHONE_KEY = "signal_clone_fb_verification_phone";
const FB_VERIFIED_TOKEN_KEY = "signal_clone_fb_verified_token";
const FB_VERIFIED_PHONE_KEY = "signal_clone_fb_verified_phone";

const FIREBASE_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

let activeRecaptcha: RecaptchaVerifier | null = null;
let activeConfirmation: ConfirmationResult | null = null;

function getFirebaseAuth(): Auth {
  if (
    !FIREBASE_CONFIG.apiKey ||
    !FIREBASE_CONFIG.authDomain ||
    !FIREBASE_CONFIG.projectId ||
    !FIREBASE_CONFIG.appId
  ) {
    throw new Error("Firebase web config is incomplete in environment variables.");
  }
  const app: FirebaseApp = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  return getAuth(app);
}

export function clearRecaptcha(): void {
  if (activeRecaptcha) {
    try {
      activeRecaptcha.clear();
    } catch {
      // ignore if already unmounted
    }
    activeRecaptcha = null;
  }
}

function readSessionItem(key: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeSessionItem(key: string, value: string): void {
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

function clearStoredVerificationState(): void {
  writeSessionItem(FB_VERIFICATION_ID_KEY, "");
  writeSessionItem(FB_VERIFICATION_PHONE_KEY, "");
  writeSessionItem(FB_VERIFIED_TOKEN_KEY, "");
  writeSessionItem(FB_VERIFIED_PHONE_KEY, "");
}

export function clearFirebaseOtpSession(): void {
  activeConfirmation = null;
  clearStoredVerificationState();
  clearRecaptcha();
  if (typeof window !== "undefined" && getApps().length > 0) {
    void signOut(getAuth(getApp())).catch(() => {
      // ignore Firebase signOut errors
    });
  }
}

export function markFirebaseSessionConsumed(): void {
  activeConfirmation = null;
  clearStoredVerificationState();
  clearRecaptcha();
}

export function hasActiveFirebaseConfirmation(expectedPhone?: string): boolean {
  if (activeConfirmation !== null) return true;
  const savedId = readSessionItem(FB_VERIFICATION_ID_KEY);
  const savedPhone = readSessionItem(FB_VERIFICATION_PHONE_KEY);
  if (savedId && (!expectedPhone || !savedPhone || savedPhone === expectedPhone)) {
    return true;
  }
  const verifiedToken = readSessionItem(FB_VERIFIED_TOKEN_KEY);
  const verifiedPhone = readSessionItem(FB_VERIFIED_PHONE_KEY);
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

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "auth/invalid-phone-number":
      return "Enter a valid Indian mobile number (+91 followed by 10 digits).";
    case "auth/too-many-requests":
      return "Too many OTP attempts. Please wait a minute and try again.";
    case "auth/quota-exceeded":
      return "SMS quota reached for this demo project. Try a username or demo button.";
    case "auth/captcha-check-failed":
      return "reCAPTCHA verification failed. Please try again.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Console Auth settings (add localhost and 127.0.0.1).";
    case "auth/invalid-app-credential":
      return "Firebase rejected app verification (auth/invalid-app-credential). In Firebase Console -> Authentication -> Sign-in method enable Phone, add localhost/127.0.0.1 under Authorized domains, use Blaze or Phone numbers for testing, and disable ad-blockers.";
    case "auth/billing-not-enabled":
      return "Firebase live SMS requires Blaze billing in Firebase Console, or add a test number under Authentication -> Sign-in method -> Phone -> Phone numbers for testing.";
    case "auth/invalid-verification-code":
      return "Incorrect verification code. Please check the 6-digit SMS code.";
    case "auth/code-expired":
    case "auth/session-expired":
      return "Verification code expired. Tap Resend Code to get a new SMS.";
    case "auth/network-request-failed":
      return "Network error contacting Firebase. Check your connection and try again.";
    default:
      return err instanceof Error ? err.message : "Phone verification failed. Try again.";
  }
}

export async function sendFirebasePhoneOtp(
  phoneE164: string,
  containerId = "recaptcha-container"
): Promise<void> {
  if (typeof window === "undefined") return;
  const container = document.getElementById(containerId);
  if (!container) {
    throw new Error("reCAPTCHA container is not ready. Please try again.");
  }

  clearRecaptcha();
  activeConfirmation = null;
  clearStoredVerificationState();
  container.replaceChildren();
  const mountNode = document.createElement("div");
  container.appendChild(mountNode);

  const auth = getFirebaseAuth();
  const verifier = new RecaptchaVerifier(auth, mountNode, {
    size: "invisible",
    "expired-callback": () => {
      clearRecaptcha();
    },
  });
  activeRecaptcha = verifier;

  try {
    const confirmation = await signInWithPhoneNumber(auth, phoneE164, verifier);
    activeConfirmation = confirmation;
    writeSessionItem(FB_VERIFICATION_ID_KEY, confirmation.verificationId);
    writeSessionItem(FB_VERIFICATION_PHONE_KEY, phoneE164);
    clearRecaptcha();
    container.replaceChildren();
  } catch (err) {
    clearRecaptcha();
    container.replaceChildren();
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function confirmFirebasePhoneOtp(
  code: string,
  expectedPhone?: string
): Promise<string> {
  const auth = getFirebaseAuth();

  // If OTP was already verified by Firebase (e.g. backend wake-up failed earlier), reuse token
  const cachedToken = readSessionItem(FB_VERIFIED_TOKEN_KEY);
  const cachedPhone = readSessionItem(FB_VERIFIED_PHONE_KEY);
  if (cachedToken && (!expectedPhone || cachedPhone === expectedPhone)) {
    if (auth.currentUser && (!expectedPhone || auth.currentUser.phoneNumber === expectedPhone)) {
      const freshToken = await auth.currentUser.getIdToken(true);
      writeSessionItem(FB_VERIFIED_TOKEN_KEY, freshToken);
      return freshToken;
    }
    return cachedToken;
  }

  const savedId = readSessionItem(FB_VERIFICATION_ID_KEY);
  const savedPhone = readSessionItem(FB_VERIFICATION_PHONE_KEY);
  const canUseSavedId = Boolean(savedId && (!expectedPhone || !savedPhone || savedPhone === expectedPhone));

  if (!activeConfirmation && !canUseSavedId) {
    throw new Error(
      "Verification session expired. Tap Resend Code to receive a new SMS."
    );
  }

  try {
    const credential = activeConfirmation
      ? await activeConfirmation.confirm(code)
      : await signInWithCredential(auth, PhoneAuthProvider.credential(savedId, code));
    const idToken = await credential.user.getIdToken(true);
    writeSessionItem(FB_VERIFIED_TOKEN_KEY, idToken);
    if (expectedPhone || credential.user.phoneNumber) {
      writeSessionItem(FB_VERIFIED_PHONE_KEY, expectedPhone || credential.user.phoneNumber || "");
    }
    clearRecaptcha();
    return idToken;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}
